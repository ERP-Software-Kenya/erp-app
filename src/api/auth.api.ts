import { apiClient } from './client';
import type { AuthProfile } from '../store/auth.store';

export interface DeviceSessionRequest {
  deviceId: string;
  deviceName: string;
  platform: string;
  appVersion?: string;
}

export async function syncUserApi(): Promise<void> {
  await apiClient.post('/v1/auth/sync');
}

export async function getMeApi(): Promise<AuthProfile> {
  const response = await apiClient.get<AuthProfile>('/v1/auth/me');
  return response.data;
}

export async function upsertDeviceSessionApi(device: DeviceSessionRequest): Promise<void> {
  await apiClient.post('/v1/auth/sessions', device);
}

export async function endCurrentSessionApi(): Promise<void> {
  await apiClient.post('/v1/auth/sessions/current/end');
}

export interface OnboardOrgRequest {
  name: string;
  slug: string;
  clerkOrgId: string;
  country?: string;
  industry?: string;
  businessType?: string;
  teamSize?: string;
  modules?: string[];
  salesMethod?: string;
  taxId?: string;
  baseCurrencyCode?: string;
  timeZone?: string;
  fiscalYearStartMonth?: number;
}

export interface OnboardOrgResult {
  organizationId: string;
  organizationName: string;
  membershipId: string;
  role: string;
}

export async function onboardOrganizationApi(data: OnboardOrgRequest, preToken?: string): Promise<OnboardOrgResult> {
  if (preToken) {
    const baseURL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000/api';
    const res = await fetch(`${baseURL}/v1/auth/organizations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${preToken}` },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({})) as { message?: string };
      throw new Error(err.message ?? `Request failed with status ${res.status}`);
    }
    return res.json() as Promise<OnboardOrgResult>;
  }
  const response = await apiClient.post<OnboardOrgResult>('/v1/auth/organizations', data);
  return response.data;
}

export async function registerDeviceTokenApi(expoPushToken: string): Promise<void> {
  await apiClient.post('/v1/notifications/register-device', {
    token: expoPushToken,
    platform: 'expo',
  });
}
