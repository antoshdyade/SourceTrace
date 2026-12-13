import React, { useEffect, useState } from 'react';
import { Check, Loader2, LogIn, UserPlus } from 'lucide-react';
import { BillingCycle, SubscriptionPlan, TenantSubscription, UserAccount } from '../types/billing';
import { apiFetch, readJsonSafe, setAuthToken } from '../utils/apiClient';
import { BrandLogo } from './BrandLogo';
import { SiteFooter } from './SiteFooter';
import { IntegrityLockScreen, useAttributionWatchdog } from './IntegrityLockScreen';

interface AuthPagesProps {
  onAuthenticated: (payload: {
    user: UserAccount;
    tenant?: TenantSubscription;
    plan?: SubscriptionPlan;
  }) => void;
}

export const AuthPages: React.FC<AuthPagesProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [currencySymbol, setCurrencySymbol] = useState('$');

  // Login form
  const [loginEmail, setLoginEmail] = useState('admin@sourcetrace.io');
  const [loginPassword, setLoginPassword] = useState('Admin@1234');

  // Register form
  const [fullName, setFullName] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [selectedPlanId, setSelectedPlanId] = useState('plan-trial');
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manualLockdown, setManualLockdown] = useState<string | null>(null);
  const watchdogFailure = useAttributionWatchdog(true);
  const integrityFailure = manualLockdown ?? watchdogFailure;

  useEffect(() => {
    fetch('/api/plans')
      .then((r) => readJsonSafe<{ plans?: SubscriptionPlan[]; currencySymbol?: string }>(r))
      .then((data) => {
        if (Array.isArray(data.plans)) setPlans(data.plans);
        if (data.currencySymbol) setCurrencySymbol(data.currencySymbol);
      })
      .catch(() => {});
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      const data = await readJsonSafe<{
        error?: string;
        token: string;
        user: UserAccount;
        tenant?: TenantSubscription;
        plan?: SubscriptionPlan;
      }>(res);
      if (!res.ok) throw new Error(data.error || 'Sign in failed.');
      setAuthToken(data.token);
      onAuthenticated({ user: data.user, tenant: data.tenant, plan: data.plan });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      const res = await apiFetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          organizationName,
          email: regEmail,
          password: regPassword,
          planId: selectedPlanId,
          billingCycle,
        }),
      });
      const data = await readJsonSafe<{
        error?: string;
        token: string;
        user: UserAccount;
        tenant?: TenantSubscription;
        plan?: SubscriptionPlan;
      }>(res);
      if (!res.ok) throw new Error(data.error || 'Registration failed.');
      setAuthToken(data.token);
      onAuthenticated({ user: data.user, tenant: data.tenant, plan: data.plan });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (integrityFailure) {
    return <IntegrityLockScreen reason={integrityFailure} />;
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <div className="mx-auto w-full max-w-5xl flex-1 space-y-8 px-6 py-10">
        {/* Clean Brand Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5">
          <BrandLogo />
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`whitespace-nowrap rounded-md px-4 py-1.5 transition-colors ${
                mode === 'login' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`whitespace-nowrap rounded-md px-4 py-1.5 transition-colors ${
                mode === 'register' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Create Account
            </button>
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
            {error}
          </div>
        )}

        {mode === 'login' ? (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-[420px_minmax(0,1fr)] items-start">
            <form onSubmit={handleLogin} className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
              <div className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <LogIn className="h-4 w-4" />
                <span>Sign In to Your Workspace</span>
              </div>

              <div>
                <label htmlFor="login-email" className="block text-xs font-medium text-slate-700">
                  Email Address
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="login-password" className="block text-xs font-medium text-slate-700">
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="flex w-full items-center justify-center gap-2 rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                <span>Sign In</span>
              </button>

              <div className="border-t border-slate-100 pt-4 space-y-2">
                <div className="text-xs font-medium text-slate-500">Quick Demo Access</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setLoginEmail('admin@sourcetrace.io');
                      setLoginPassword('Admin@1234');
                    }}
                    className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Fill SaaS Admin
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLoginEmail('sarah@northbridge-bio.edu');
                      setLoginPassword('User@1234');
                    }}
                    className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Fill Subscriber User
                  </button>
                </div>
              </div>
            </form>

            <div className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
              <h2 className="text-base font-semibold text-slate-900">Included Detection &amp; SaaS Capabilities</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs text-slate-600">
                <div className="border-t border-slate-100 pt-3">
                  <div className="font-semibold text-slate-900">Multi-Algorithm Plagiarism Engine</div>
                  <p className="mt-1">Combines 4-gram shingle hashing, sentence-level fuzzy Jaccard/Dice matching, semantic AI paraphrase detection, and live Google Search web grounding.</p>
                </div>
                <div className="border-t border-slate-100 pt-3">
                  <div className="font-semibold text-slate-900">DOCX, PDF &amp; URL Imports</div>
                  <p className="mt-1">Upload .docx, .pdf, .rtf, .txt files or webpage URLs, then export detailed multi-page PDF plagiarism reports.</p>
                </div>
                <div className="border-t border-slate-100 pt-3">
                  <div className="font-semibold text-slate-900">Plagiarism &amp; AI Remover</div>
                  <p className="mt-1">Rewrite copied passages, humanize robotic AI cadence, and verify similarity reduction before submission.</p>
                </div>
                <div className="border-t border-slate-100 pt-3">
                  <div className="font-semibold text-slate-900">Grammar Checker &amp; SaaS Quotas</div>
                  <p className="mt-1">Check grammar, spelling, punctuation, and readability while managing expiry days, papers, and word limits.</p>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <form onSubmit={handleRegister} className="grid grid-cols-1 gap-8 lg:grid-cols-[400px_minmax(0,1fr)] items-start">
            <div className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
              <div className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <UserPlus className="h-4 w-4" />
                <span>Create SaaS Account</span>
              </div>

              <div>
                <label htmlFor="reg-name" className="block text-xs font-medium text-slate-700">
                  Full Name
                </label>
                <input
                  id="reg-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Dr. Alex Morgan"
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="reg-org" className="block text-xs font-medium text-slate-700">
                  Organization / Institution Name
                </label>
                <input
                  id="reg-org"
                  type="text"
                  required
                  value={organizationName}
                  onChange={(e) => setOrganizationName(e.target.value)}
                  placeholder="Cambridge Editorial Lab"
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="reg-email" className="block text-xs font-medium text-slate-700">
                  Work / Academic Email
                </label>
                <input
                  id="reg-email"
                  type="email"
                  required
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="alex@university.edu"
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="reg-password" className="block text-xs font-medium text-slate-700">
                  Password (min 6 characters)
                </label>
                <input
                  id="reg-password"
                  type="password"
                  minLength={6}
                  required
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-700">Billing Cadence</span>
                <div className="mt-1 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setBillingCycle('monthly')}
                    className={`rounded-md border px-3 py-1.5 text-xs font-medium ${
                      billingCycle === 'monthly'
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    Monthly
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingCycle('annual')}
                    className={`rounded-md border px-3 py-1.5 text-xs font-medium ${
                      billingCycle === 'annual'
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    Annual (Save ~17%)
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="flex w-full items-center justify-center gap-2 rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                <span>Create Account &amp; Activate Plan</span>
              </button>
            </div>

            {/* Subscription Plan Picker */}
            <div className="space-y-3">
              <div className="text-sm font-semibold text-slate-900">Select Subscription Plan</div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {plans.map((p) => {
                  const isSelected = selectedPlanId === p.id;
                  const price = billingCycle === 'annual' ? p.annualPrice : p.monthlyPrice;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPlanId(p.id)}
                      className={`flex flex-col justify-between rounded-lg border p-4 text-left transition-colors ${
                        isSelected ? 'border-slate-900 bg-white ring-1 ring-slate-900' : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-semibold text-slate-900">{p.name}</span>
                          {isSelected && <Check className="h-4 w-4 text-slate-900" />}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">{p.targetAudience}</p>
                        <div className="mt-3 font-mono text-xl font-bold tabular-nums text-slate-900">
                          {price === 0 ? 'Free' : `${currencySymbol}${price}`}
                          {price > 0 && (
                            <span className="ml-1 font-sans text-xs font-normal text-slate-500">
                              /{billingCycle === 'annual' ? 'year' : 'month'}
                            </span>
                          )}
                        </div>
                      </div>

                      <dl className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-[11px] text-slate-600 tabular-nums">
                        <div className="flex justify-between">
                          <dt>Validity</dt>
                          <dd className="font-medium text-slate-900">
                            {billingCycle === 'annual' && p.monthlyPrice > 0 ? Math.max(365, p.durationDays) : p.durationDays} days
                          </dd>
                        </div>
                        <div className="flex justify-between">
                          <dt>Papers Limit</dt>
                          <dd className="font-medium text-slate-900">{p.maxPapersQuota.toLocaleString()} papers</dd>
                        </div>
                        <div className="flex justify-between">
                          <dt>Word Quota</dt>
                          <dd className="font-medium text-slate-900">{p.monthlyWordQuota.toLocaleString()} words</dd>
                        </div>
                        <div className="flex justify-between">
                          <dt>Max Words / Doc</dt>
                          <dd className="font-medium text-slate-900">{p.maxWordsPerDocument.toLocaleString()} words</dd>
                        </div>
                      </dl>
                    </button>
                  );
                })}
              </div>
            </div>
          </form>
        )}
      </div>
      <SiteFooter onIntegrityViolation={(reason) => setManualLockdown(reason)} />
    </div>
  );
};
