import React, { useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, ScrollView, Alert, ActivityIndicator,
  KeyboardAvoidingView, Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth, useClerk } from '@clerk/expo';
import { getMeApi, onboardOrganizationApi, syncUserApi } from '../../src/api/auth.api';
import { useAuthStore } from '../../src/store/auth.store';
import type { AuthProfile } from '../../src/store/auth.store';

// ─── Constants ───────────────────────────────────────────────────────────────

const INDUSTRIES = [
  'Agriculture & Farming', 'Construction', 'Education', 'Food & Beverage',
  'Healthcare', 'Hospitality', 'Manufacturing', 'Retail & Wholesale',
  'Technology', 'Transportation & Logistics', 'Other',
];

const COUNTRIES = [
  'Kenya', 'Uganda', 'Tanzania', 'Ethiopia', 'Rwanda', 'Ghana',
  'Nigeria', 'South Africa', 'India', 'United Kingdom', 'United States', 'Other',
];

const COUNTRY_DEFAULTS: Record<string, { currency: string; timezone: string; fiscalMonth: number }> = {
  'Kenya':          { currency: 'KES', timezone: 'Africa/Nairobi',       fiscalMonth: 7 },
  'Uganda':         { currency: 'UGX', timezone: 'Africa/Kampala',       fiscalMonth: 7 },
  'Tanzania':       { currency: 'TZS', timezone: 'Africa/Dar_es_Salaam', fiscalMonth: 7 },
  'Ethiopia':       { currency: 'ETB', timezone: 'Africa/Addis_Ababa',   fiscalMonth: 7 },
  'Rwanda':         { currency: 'RWF', timezone: 'Africa/Kigali',        fiscalMonth: 7 },
  'Ghana':          { currency: 'GHS', timezone: 'Africa/Accra',         fiscalMonth: 1 },
  'Nigeria':        { currency: 'NGN', timezone: 'Africa/Lagos',         fiscalMonth: 1 },
  'South Africa':   { currency: 'ZAR', timezone: 'Africa/Johannesburg',  fiscalMonth: 4 },
  'India':          { currency: 'INR', timezone: 'Asia/Kolkata',         fiscalMonth: 4 },
  'United Kingdom': { currency: 'GBP', timezone: 'Europe/London',        fiscalMonth: 4 },
  'United States':  { currency: 'USD', timezone: 'America/New_York',     fiscalMonth: 1 },
  'Other':          { currency: 'USD', timezone: 'UTC',                  fiscalMonth: 1 },
};

const BUSINESS_TYPES = [
  { type: 'Retail',         icon: '🛍️', desc: 'Selling products to consumers' },
  { type: 'Wholesale',      icon: '📦', desc: 'Selling in bulk to businesses' },
  { type: 'Manufacturing',  icon: '🏭', desc: 'Producing goods from materials' },
  { type: 'Services',       icon: '🤝', desc: 'Providing professional services' },
  { type: 'E-commerce',     icon: '🌐', desc: 'Online sales and fulfillment' },
  { type: 'Other',          icon: '✨', desc: 'Different business model' },
];

const TEAM_SIZES = ['Just me', '2–10', '11–50', '51–200', '200+'];

const MODULES = [
  { id: 'inventory',  icon: '📦', name: 'Inventory',   desc: 'Stock & warehouse' },
  { id: 'sales',      icon: '🛒', name: 'Sales & POS', desc: 'Invoicing & orders' },
  { id: 'fleet',      icon: '🚚', name: 'Fleet',        desc: 'Vehicles & trips' },
  { id: 'purchasing', icon: '💼', name: 'Purchasing',   desc: 'POs & suppliers' },
  { id: 'accounting', icon: '🏦', name: 'Finance',      desc: 'Expenses & payments' },
  { id: 'crm',        icon: '👥', name: 'CRM',          desc: 'Customers & CRM' },
  { id: 'reports',    icon: '📊', name: 'Reports',      desc: 'Analytics & KPIs' },
  { id: 'admin',      icon: '🔐', name: 'Admin',        desc: 'Users & roles' },
];

const SALES_METHODS = [
  { method: 'In-store / POS',          icon: '🏪', desc: 'Physical retail location' },
  { method: 'Online',                   icon: '🛒', desc: 'E-commerce / marketplace' },
  { method: 'Both (In-store + Online)', icon: '🔄', desc: 'Omnichannel retail' },
  { method: 'B2B Sales',                icon: '🤝', desc: 'Direct sales to businesses' },
];

const PLANS = [
  {
    id: 'starter' as const,
    name: 'Starter',
    price: '$0',
    sub: 'Free forever',
    btnLabel: 'Get started free',
    featured: false,
    features: ['Up to 2 users', 'Basic inventory', '20 invoices/mo'],
  },
  {
    id: 'growth' as const,
    name: 'Growth',
    price: '$49/mo',
    sub: '14-day free trial',
    btnLabel: 'Start free trial',
    featured: true,
    features: ['Up to 15 users', 'Full inventory', 'Unlimited invoicing'],
  },
  {
    id: 'enterprise' as const,
    name: 'Enterprise',
    price: '$149/mo',
    sub: 'Contact sales',
    btnLabel: 'Contact sales',
    featured: false,
    features: ['Unlimited users', 'Everything in Growth', 'Custom integrations'],
  },
];

const TOTAL_STEPS = 8;

// ─── Shared Styles ────────────────────────────────────────────────────────────

const inputStyle = {
  backgroundColor: 'rgba(0,0,0,0.3)',
  borderRadius: 10,
  borderWidth: 1,
  borderColor: 'rgba(255,255,255,0.15)',
  color: '#ffffff',
  paddingHorizontal: 14,
  paddingVertical: 12,
  fontSize: 15,
} as const;

// ─── Main Component ───────────────────────────────────────────────────────────

type ClerkWithOrgs = {
  createOrganization: (p: { name: string }) => Promise<{ id: string; slug: string | null; name: string }>;
  setActive: (p: { session?: string | null; organization?: string | null }) => Promise<void>;
  user?: {
    getOrganizationMemberships: () => Promise<{
      data: Array<{ organization: { id: string; name: string; slug: string | null } }>;
    }>;
  } | null;
};

export default function OnboardingScreen(): React.ReactElement {
  const insets = useSafeAreaInsets();
  const clerk = useClerk() as unknown as ClerkWithOrgs;
  const { getToken } = useAuth();
  const { setProfile } = useAuthStore();

  const [step, setStep] = useState(1);
  const [creating, setCreating] = useState(false);
  const [completedProfile, setCompletedProfile] = useState<AuthProfile | null>(null);

  // Wizard data
  const [orgName, setOrgName] = useState('');
  const [industry, setIndustry] = useState('');
  const [country, setCountry] = useState('');
  const [taxId, setTaxId] = useState('');
  const [baseCurrencyCode, setBaseCurrencyCode] = useState('USD');
  const [timeZone, setTimeZone] = useState('UTC');
  const [fiscalYearStartMonth, setFiscalYearStartMonth] = useState(1);
  const [businessType, setBusinessType] = useState('');
  const [teamSize, setTeamSize] = useState('');
  const [modules, setModules] = useState<string[]>([]);
  const [salesMethod, setSalesMethod] = useState('');

  const goNext = (): void => setStep((s) => Math.min(s + 1, TOTAL_STEPS));
  const goBack = (): void => setStep((s) => Math.max(s - 1, 1));

  const handleSelectCountry = (c: string): void => {
    setCountry(c);
    const defaults = COUNTRY_DEFAULTS[c];
    if (defaults) {
      setBaseCurrencyCode(defaults.currency);
      setTimeZone(defaults.timezone);
      setFiscalYearStartMonth(defaults.fiscalMonth);
    }
  };

  const toggleModule = (id: string): void => {
    setModules((prev) =>
      prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id],
    );
  };

  const handleCreateOrg = async (plan: 'starter' | 'growth' | 'enterprise'): Promise<void> => {
    setCreating(true);
    try {
      // Pre-fetch token BEFORE createOrganization() — SDK clears lastActiveToken after org creation
      const preToken = await getToken();
      if (!preToken) throw new Error('Session expired — please sign in again.');

      // Reuse existing org if already created (e.g. retry)
      const memberships = await clerk.user?.getOrganizationMemberships();
      const existing = memberships?.data.find(
        (m) => m.organization.name.trim().toLowerCase() === orgName.trim().toLowerCase(),
      );
      const clerkOrg = existing?.organization ?? await clerk.createOrganization({ name: orgName.trim() });

      const slug = clerkOrg.slug
        ?? orgName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

      const body: Record<string, unknown> = {
        name: orgName.trim(),
        slug,
        clerkOrgId: clerkOrg.id,
      };
      if (country) body.country = country;
      if (industry) body.industry = industry;
      if (businessType) body.businessType = businessType;
      if (teamSize) body.teamSize = teamSize;
      if (modules.length) body.modules = modules;
      if (salesMethod) body.salesMethod = salesMethod;
      if (taxId.trim()) body.taxId = taxId.trim();
      if (baseCurrencyCode) body.baseCurrencyCode = baseCurrencyCode;
      if (timeZone) body.timeZone = timeZone;
      if (fiscalYearStartMonth) body.fiscalYearStartMonth = fiscalYearStartMonth;

      // Use preToken directly — apiClient's getToken() would fail after createOrganization()
      const result = await onboardOrganizationApi(body as Parameters<typeof onboardOrganizationApi>[0], preToken);
      if (result.role !== 'org_admin') {
        throw new Error('Workspace created but admin role was not assigned.');
      }

      // setActive AFTER backend confirms success — not before
      await clerk.setActive({ organization: clerkOrg.id });
      await syncUserApi();
      const profile = await getMeApi();
      setCompletedProfile(profile);
      goNext(); // → step 8 (done)
    } catch (err) {
      const e = err as { message?: string };
      Alert.alert('Setup failed', e?.message ?? 'Could not create workspace. Please try again.');
    } finally {
      setCreating(false);
    }
  };

  const handleGoToDashboard = (): void => {
    if (completedProfile) {
      setProfile(completedProfile); // triggers routing effect → /(org-admin)
    }
  };

  // ─── Step validation ───────────────────────────────────────────────────────

  const stepTitle: Record<number, string> = {
    1: 'Workspace name',
    2: 'Your industry',
    3: 'Your country',
    4: 'Business type',
    5: 'Team size',
    6: 'Select modules',
    7: 'How do you sell?',
    8: "You're all set!",
  };

  const canContinue = (): boolean => {
    if (step === 1) return orgName.trim().length > 0;
    if (step === 2) return !!industry;
    if (step === 3) return !!country;
    if (step === 4) return !!businessType;
    if (step === 5) return !!teamSize;
    if (step === 6) return modules.length > 0;
    if (step === 7) return !!salesMethod;
    return false;
  };

  // ─── Step content ──────────────────────────────────────────────────────────

  const renderStep = (): React.ReactElement => {
    switch (step) {
      case 1:
        return (
          <View style={{ gap: 16 }}>
            <Text style={{ color: '#94a3b8', fontSize: 14, lineHeight: 20 }}>
              Give your ERP workspace a name. This is usually your business or company name.
            </Text>
            <View>
              <Text style={{ color: '#cbd5e1', fontSize: 12, fontWeight: '600', marginBottom: 6 }}>WORKSPACE NAME</Text>
              <TextInput
                value={orgName}
                onChangeText={setOrgName}
                placeholder="e.g. Nexus Innovations"
                placeholderTextColor="#475569"
                autoFocus
                autoCapitalize="words"
                style={inputStyle}
              />
            </View>
            <View>
              <Text style={{ color: '#cbd5e1', fontSize: 12, fontWeight: '600', marginBottom: 6 }}>TAX ID (OPTIONAL)</Text>
              <TextInput
                value={taxId}
                onChangeText={setTaxId}
                placeholder="VAT No. / GST No. / TIN"
                placeholderTextColor="#475569"
                style={inputStyle}
              />
            </View>
          </View>
        );

      case 2:
        return (
          <View style={{ gap: 8 }}>
            {INDUSTRIES.map((ind) => (
              <TouchableOpacity
                key={ind}
                onPress={() => setIndustry(ind)}
                style={{
                  flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
                  paddingHorizontal: 14, paddingVertical: 13, borderRadius: 10, borderWidth: 2,
                  borderColor: industry === ind ? '#3b74f5' : 'rgba(255,255,255,0.12)',
                  backgroundColor: industry === ind ? 'rgba(59,116,245,0.12)' : 'rgba(255,255,255,0.05)',
                }}
              >
                <Text style={{ color: '#ffffff', fontSize: 14, fontWeight: industry === ind ? '600' : '400' }}>{ind}</Text>
                {industry === ind && <Text style={{ color: '#3b74f5', fontSize: 16 }}>✓</Text>}
              </TouchableOpacity>
            ))}
          </View>
        );

      case 3:
        return (
          <View style={{ gap: 8 }}>
            {country ? (
              <Text style={{ color: '#64748b', fontSize: 12, marginBottom: 4 }}>
                Currency, timezone and fiscal year auto-set for {country}
              </Text>
            ) : null}
            {COUNTRIES.map((c) => (
              <TouchableOpacity
                key={c}
                onPress={() => handleSelectCountry(c)}
                style={{
                  flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
                  paddingHorizontal: 14, paddingVertical: 13, borderRadius: 10, borderWidth: 2,
                  borderColor: country === c ? '#3b74f5' : 'rgba(255,255,255,0.12)',
                  backgroundColor: country === c ? 'rgba(59,116,245,0.12)' : 'rgba(255,255,255,0.05)',
                }}
              >
                <Text style={{ color: '#ffffff', fontSize: 14, fontWeight: country === c ? '600' : '400' }}>{c}</Text>
                {country === c && <Text style={{ color: '#3b74f5', fontSize: 16 }}>✓</Text>}
              </TouchableOpacity>
            ))}
          </View>
        );

      case 4:
        return (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {BUSINESS_TYPES.map((bt) => {
              const selected = businessType === bt.type;
              return (
                <TouchableOpacity
                  key={bt.type}
                  onPress={() => setBusinessType(bt.type)}
                  style={{
                    width: '47%', padding: 14, borderRadius: 12, borderWidth: 2,
                    borderColor: selected ? '#3b74f5' : 'rgba(255,255,255,0.12)',
                    backgroundColor: selected ? 'rgba(59,116,245,0.12)' : 'rgba(255,255,255,0.05)',
                  }}
                >
                  <Text style={{ fontSize: 24, marginBottom: 6 }}>{bt.icon}</Text>
                  <Text style={{ color: '#ffffff', fontWeight: '600', fontSize: 13 }}>{bt.type}</Text>
                  <Text style={{ color: '#64748b', fontSize: 11, marginTop: 2 }}>{bt.desc}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        );

      case 5:
        return (
          <View style={{ gap: 8 }}>
            {TEAM_SIZES.map((size) => (
              <TouchableOpacity
                key={size}
                onPress={() => setTeamSize(size)}
                style={{
                  flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
                  paddingHorizontal: 16, paddingVertical: 14, borderRadius: 10, borderWidth: 2,
                  borderColor: teamSize === size ? '#3b74f5' : 'rgba(255,255,255,0.12)',
                  backgroundColor: teamSize === size ? 'rgba(59,116,245,0.12)' : 'rgba(255,255,255,0.05)',
                }}
              >
                <Text style={{ color: '#ffffff', fontSize: 15, fontWeight: teamSize === size ? '600' : '400' }}>{size}</Text>
                {teamSize === size && <Text style={{ color: '#3b74f5', fontSize: 16 }}>✓</Text>}
              </TouchableOpacity>
            ))}
          </View>
        );

      case 6:
        return (
          <View>
            <Text style={{ color: '#94a3b8', fontSize: 13, marginBottom: 12 }}>
              Pick what your business needs. You can add more later.
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {MODULES.map((m) => {
                const selected = modules.includes(m.id);
                return (
                  <TouchableOpacity
                    key={m.id}
                    onPress={() => toggleModule(m.id)}
                    style={{
                      width: '47%', padding: 12, borderRadius: 12, borderWidth: 2,
                      borderColor: selected ? '#3b74f5' : 'rgba(255,255,255,0.12)',
                      backgroundColor: selected ? 'rgba(59,116,245,0.12)' : 'rgba(255,255,255,0.05)',
                    }}
                  >
                    <Text style={{ fontSize: 20, marginBottom: 4 }}>{m.icon}</Text>
                    <Text style={{ color: '#ffffff', fontWeight: '600', fontSize: 12 }}>{m.name}</Text>
                    <Text style={{ color: '#64748b', fontSize: 11, marginTop: 1 }}>{m.desc}</Text>
                    {selected && (
                      <View style={{
                        position: 'absolute', top: 8, right: 8, width: 16, height: 16,
                        borderRadius: 8, backgroundColor: '#3b74f5', alignItems: 'center', justifyContent: 'center',
                      }}>
                        <Text style={{ color: '#fff', fontSize: 10, fontWeight: '700' }}>✓</Text>
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        );

      case 7:
        return (
          <View style={{ gap: 8 }}>
            <Text style={{ color: '#94a3b8', fontSize: 13, marginBottom: 4 }}>
              We'll set up your sales channels accordingly.
            </Text>
            {SALES_METHODS.map((sm) => (
              <TouchableOpacity
                key={sm.method}
                onPress={() => setSalesMethod(sm.method)}
                style={{
                  flexDirection: 'row', alignItems: 'center', gap: 12,
                  paddingHorizontal: 14, paddingVertical: 13, borderRadius: 10, borderWidth: 2,
                  borderColor: salesMethod === sm.method ? '#3b74f5' : 'rgba(255,255,255,0.12)',
                  backgroundColor: salesMethod === sm.method ? 'rgba(59,116,245,0.12)' : 'rgba(255,255,255,0.05)',
                }}
              >
                <Text style={{ fontSize: 20 }}>{sm.icon}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: '#ffffff', fontWeight: salesMethod === sm.method ? '600' : '400', fontSize: 14 }}>{sm.method}</Text>
                  <Text style={{ color: '#64748b', fontSize: 12, marginTop: 1 }}>{sm.desc}</Text>
                </View>
                {salesMethod === sm.method && <Text style={{ color: '#3b74f5', fontSize: 16 }}>✓</Text>}
              </TouchableOpacity>
            ))}
          </View>
        );

      case 8:
        if (completedProfile) {
          // Done screen
          return (
            <View style={{ alignItems: 'center', paddingVertical: 16, gap: 16 }}>
              <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: 'rgba(59,116,245,0.2)', alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontSize: 36 }}>✅</Text>
              </View>
              <Text style={{ color: '#ffffff', fontWeight: '800', fontSize: 20, textAlign: 'center' }}>
                {completedProfile.organization?.name ?? orgName} is live!
              </Text>
              <Text style={{ color: '#94a3b8', fontSize: 14, textAlign: 'center', lineHeight: 20 }}>
                Your workspace has been configured and is ready to use.
              </Text>
              {modules.length > 0 && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 }}>
                  {modules.map((m) => (
                    <View key={m} style={{ backgroundColor: 'rgba(59,116,245,0.2)', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 4 }}>
                      <Text style={{ color: '#3b74f5', fontSize: 12, fontWeight: '600' }}>{m}</Text>
                    </View>
                  ))}
                </View>
              )}
              <TouchableOpacity
                onPress={handleGoToDashboard}
                style={{ backgroundColor: '#3b74f5', borderRadius: 12, paddingVertical: 14, paddingHorizontal: 40, marginTop: 8 }}
              >
                <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 15 }}>Go to Dashboard →</Text>
              </TouchableOpacity>
            </View>
          );
        }
        // Plan selection step
        return (
          <View style={{ gap: 12 }}>
            <Text style={{ color: '#94a3b8', fontSize: 13, textAlign: 'center' }}>
              Start free. Upgrade as you grow. Cancel anytime.
            </Text>
            {creating && (
              <View style={{ alignItems: 'center', paddingVertical: 24, gap: 12 }}>
                <ActivityIndicator color="#3b74f5" size="large" />
                <Text style={{ color: '#94a3b8', fontSize: 14 }}>Creating your workspace…</Text>
              </View>
            )}
            {!creating && PLANS.map((plan) => (
              <View
                key={plan.id}
                style={{
                  borderRadius: 14, borderWidth: 2, padding: 16,
                  borderColor: plan.featured ? '#3b74f5' : 'rgba(255,255,255,0.12)',
                  backgroundColor: plan.featured ? 'rgba(59,116,245,0.08)' : 'rgba(255,255,255,0.05)',
                }}
              >
                {plan.featured && (
                  <View style={{ alignSelf: 'center', backgroundColor: '#3b74f5', borderRadius: 20, paddingHorizontal: 10, paddingVertical: 3, marginBottom: 10 }}>
                    <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>MOST POPULAR</Text>
                  </View>
                )}
                <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 16 }}>{plan.name}</Text>
                <Text style={{ color: '#3b74f5', fontWeight: '800', fontSize: 24, marginVertical: 4 }}>{plan.price}</Text>
                <Text style={{ color: '#64748b', fontSize: 12, marginBottom: 10 }}>{plan.sub}</Text>
                {plan.features.map((f) => (
                  <Text key={f} style={{ color: '#94a3b8', fontSize: 13, marginBottom: 3 }}>• {f}</Text>
                ))}
                <TouchableOpacity
                  onPress={() => { void handleCreateOrg(plan.id); }}
                  disabled={creating}
                  style={{
                    marginTop: 12, borderRadius: 10, paddingVertical: 12, alignItems: 'center',
                    backgroundColor: plan.featured ? '#3b74f5' : 'rgba(255,255,255,0.1)',
                  }}
                >
                  <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 14 }}>{plan.btnLabel}</Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        );

      default:
        return <View />;
    }
  };

  const isDoneScreen = step === 8 && !!completedProfile;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={{ flex: 1, backgroundColor: '#0d1b3e' }}
    >
      {/* Background blobs */}
      <View style={{ position: 'absolute', top: -80, left: -60, width: 256, height: 256, borderRadius: 128, backgroundColor: '#3b74f5', opacity: 0.15 }} />
      <View style={{ position: 'absolute', bottom: -60, right: -30, width: 224, height: 224, borderRadius: 112, backgroundColor: '#1e3a8a', opacity: 0.2 }} />

      <ScrollView
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 24, paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Progress bar */}
        {!isDoneScreen && (
          <View style={{ marginBottom: 24 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
              <Text style={{ color: '#64748b', fontSize: 12 }}>Step {step} of {TOTAL_STEPS}</Text>
              <Text style={{ color: '#3b74f5', fontSize: 12, fontWeight: '600' }}>{Math.round((step / TOTAL_STEPS) * 100)}%</Text>
            </View>
            <View style={{ height: 4, backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 2 }}>
              <View style={{ height: 4, width: `${(step / TOTAL_STEPS) * 100}%`, backgroundColor: '#3b74f5', borderRadius: 2 }} />
            </View>
          </View>
        )}

        {/* Title */}
        {!isDoneScreen && (
          <View style={{ marginBottom: 20 }}>
            <Text style={{ color: '#ffffff', fontWeight: '800', fontSize: 22 }}>{stepTitle[step]}</Text>
          </View>
        )}

        {/* Step content */}
        <View style={{ flex: 1 }}>
          {renderStep()}
        </View>

        {/* Navigation buttons */}
        {!isDoneScreen && step < 8 && (
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 28 }}>
            {step > 1 && (
              <TouchableOpacity
                onPress={goBack}
                style={{ flex: 1, borderRadius: 12, paddingVertical: 14, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)' }}
              >
                <Text style={{ color: '#94a3b8', fontWeight: '600', fontSize: 15 }}>← Back</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={goNext}
              disabled={!canContinue()}
              style={{ flex: step > 1 ? 2 : 1, borderRadius: 12, paddingVertical: 14, alignItems: 'center', backgroundColor: canContinue() ? '#3b74f5' : '#1e40af', opacity: canContinue() ? 1 : 0.6 }}
            >
              <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 15 }}>Continue →</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Step 8 plan selection has its own buttons inside renderStep */}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
