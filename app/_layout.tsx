import '../global.css';
import 'expo-dev-client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Stack, router, useSegments } from 'expo-router';
import { ClerkProvider, useAuth, useClerk } from '@clerk/expo';
import { tokenCache } from '@clerk/expo/token-cache';
import NetInfo from '@react-native-community/netinfo';
import { QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as Notifications from 'expo-notifications';
import { ActivityIndicator, AppState, Text, TouchableOpacity, View, type AppStateStatus } from 'react-native';
import * as Application from 'expo-application';
import { getLatestRelease, type ReleaseMetadata } from '../src/api/releases.api';
import { UpdateRequired } from '../src/components/UpdateRequired';
import { buildMmkvPersister } from '../src/utils/mmkv-persister';
import { useAuthStore } from '../src/store/auth.store';
import {
  getMeApi,
  registerDeviceTokenApi,
  syncUserApi,
  upsertDeviceSessionApi,
} from '../src/api/auth.api';
import { configureApiAuth } from '../src/api/client';
import { getDeviceSession } from '../src/auth/device-session';
import { useQueueStore } from '../src/store/queue.store';
import { clearActiveTripId } from '../src/store/active-trip';
import { getPendingInvitationToken } from '../src/auth/pending-invitation';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      gcTime: 1000 * 60 * 60 * 24,
    },
  },
});

const persister = buildMmkvPersister();

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

function RootNavigator(): React.ReactElement {
  const segments = useSegments();
  const isInviteRoute = (segments as readonly string[]).includes('invite');
  const { isLoaded, isSignedIn, userId: clerkUserId, getToken } = useAuth();
  const { signOut, user: clerkUser } = useClerk();
  const { isReady, role, isOnboarded, setProfile, markReady, clearAuth } = useAuthStore();
  const { loadFromStorage, flush, clear: clearQueue } = useQueueStore();
  const appState = useRef(AppState.currentState);
  const lastClerkUserId = useRef<string | null>(null);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [latestRelease, setLatestRelease] = useState<ReleaseMetadata | null>(null);
  // null = bootstrap hasn't checked yet; false = no Clerk org (show wizard); true = already in a Clerk org (show pending-role)
  const [hasClerkOrg, setHasClerkOrg] = useState<boolean | null>(null);

  const bootstrap = useCallback(async (): Promise<void> => {
    if (!isSignedIn) {
      queryClient.clear();
      await persister.removeClient();
      clearQueue();
      clearActiveTripId();
      clearAuth();
      setHasClerkOrg(null);
      lastClerkUserId.current = null;
      return;
    }
    // If a different Clerk user signed in (session swap without sign-out), clear stale cache
    if (clerkUserId && lastClerkUserId.current && lastClerkUserId.current !== clerkUserId) {
      queryClient.clear();
      await persister.removeClient();
    }
    lastClerkUserId.current = clerkUserId ?? null;
    setBootstrapError(null);
    await syncUserApi();
    const profile = await getMeApi();
    if (!profile.isOnboarded) {
      queryClient.clear();
      await persister.removeClient();
      const memberships = await clerkUser?.getOrganizationMemberships?.();
      const isInvitedStaff = (memberships?.data?.length ?? 0) > 0;
      setHasClerkOrg(isInvitedStaff);
      markReady();
      router.replace(isInvitedStaff ? '/(auth)/pending-role' : '/(auth)/onboarding');
      return;
    }
    if (!profile.roles.some(r => ['packer','driver','org-admin','branch-manager','super-admin'].includes(r))) {
      // Clear stale cache — user has no org/role so any persisted data belongs to a prior session
      queryClient.clear();
      await persister.removeClient();
      markReady(); router.replace('/(auth)/pending-role'); return;
    }
    setProfile(profile);
    await upsertDeviceSessionApi(await getDeviceSession());
    await registerExpoToken();
    await flush();
  }, [isSignedIn, clerkUserId, clerkUser, clearAuth, clearQueue, setProfile, flush]);

  useEffect(() => {
    void (async (): Promise<void> => {
      try {
        const latest = await getLatestRelease();
        const running = Application.nativeBuildVersion;
        if (!running) return;
        if (parseInt(latest.buildNumber, 10) > parseInt(running, 10)) {
          setLatestRelease(latest);
        }
      } catch {
        // Network error or no release published — don't block the user
      }
    })();
  }, []);

  useEffect(() => {
    loadFromStorage();
  }, [loadFromStorage]);

  useEffect(() => NetInfo.addEventListener((state) => {
    if (state.isConnected && state.isInternetReachable !== false) void flush();
  }), [flush]);

  useEffect(() => configureApiAuth({
    getToken,
    onSessionInvalid: () => {
      clearAuth();
      void signOut();
    },
  }), [getToken, clearAuth, signOut]);

  useEffect(() => {
    if (!isLoaded || isInviteRoute) return;
    void getPendingInvitationToken().then((token) => {
      if (token) router.replace(`/(auth)/invite/${encodeURIComponent(token)}` as never);
    });
  }, [isLoaded, isInviteRoute]);

  useEffect(() => {
    if (!isLoaded) return;
    if (isInviteRoute) {
      markReady();
      return;
    }
    void bootstrap().catch((error: unknown) => {
      markReady();
      setBootstrapError(error instanceof Error ? error.message : 'Unable to load your account.');
      router.replace('/(auth)/pending-role');
    });
  }, [isLoaded, isInviteRoute, bootstrap, markReady]);

  useEffect(() => {
    if (!isSignedIn) return;
    const interval = setInterval(() => {
      void getDeviceSession()
        .then((device) => upsertDeviceSessionApi(device))
        .catch(() => undefined);
    }, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [isSignedIn]);

  useEffect(() => {
    if (!isSignedIn) return;
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      const returning = appState.current.match(/background|inactive/) && nextState === 'active';
      appState.current = nextState;
      if (!returning) return;
      void getToken({ skipCache: true })
        .then((token) => token ? bootstrap() : undefined)
        .catch(() => undefined);
    });
    return () => subscription.remove();
  }, [isSignedIn, getToken, bootstrap]);

  useEffect(() => {
    if (!isLoaded || !isReady || bootstrapError) return;
    if (isInviteRoute) return;
    if (!isSignedIn) {
      router.replace('/(auth)/login');
      return;
    }
    if (!isOnboarded) {
      if (hasClerkOrg === null) return; // bootstrap hasn't finished checking Clerk memberships yet
      router.replace(hasClerkOrg ? '/(auth)/pending-role' : '/(auth)/onboarding');
      return;
    }
    if (role === 'packer') {
      router.replace('/(picker)');
    } else if (role === 'driver') {
      router.replace('/(driver)');
    } else if (role === 'org-admin') {
      router.replace('/(org-admin)');
    } else if (role === 'branch-manager') {
      router.replace('/(branch-manager)');
    } else if (role === 'super-admin') {
      router.replace('/(super-admin)');
    } else {
      router.replace('/(auth)/pending-role');
    }
  }, [isLoaded, isReady, isSignedIn, role, bootstrapError, isInviteRoute, isOnboarded, hasClerkOrg]);

  if (latestRelease !== null) {
    return <UpdateRequired latest={latestRelease} />;
  }

  if (!isLoaded || !isReady) {
    return <View className="flex-1 items-center justify-center"><ActivityIndicator size="large" /></View>;
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(auth)" />
      <Stack.Screen name="(picker)" />
      <Stack.Screen name="(driver)" />
      <Stack.Screen name="(shared)" />
      <Stack.Screen name="(org-admin)" />
      <Stack.Screen name="(branch-manager)" />
      <Stack.Screen name="(super-admin)" />
    </Stack>
  );
}

async function registerExpoToken(): Promise<void> {
  try {
    const { status } = await Notifications.requestPermissionsAsync();
    if (status !== 'granted') return;
    const tokenData = await Notifications.getExpoPushTokenAsync();
    await registerDeviceTokenApi(tokenData.data);
  } catch {
    // Non-fatal: push registration failure should not crash the app
  }
}

export default function RootLayout(): React.ReactElement {
  const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;
  if (!publishableKey) {
    throw new Error('EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY is required');
  }
  return (
    <ClerkProvider publishableKey={publishableKey} tokenCache={tokenCache}>
      <PersistQueryClientProvider
        client={queryClient}
        persistOptions={{ persister }}
      >
        <SafeAreaProvider>
          <RootNavigator />
        </SafeAreaProvider>
      </PersistQueryClientProvider>
    </ClerkProvider>
  );
}
