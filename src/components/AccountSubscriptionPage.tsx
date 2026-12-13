import React, { useState } from 'react';
import { CalendarClock, CheckCircle2, FileDown, LogOut, PlusCircle, RefreshCw } from 'lucide-react';
import {
  BillingCycle,
  EffectiveFeatures,
  Invoice,
  PlatformAccountingSettings,
  SubscriptionPlan,
  TenantSubscription,
  UserAccount,
} from '../types/billing';
import { FEATURE_CATALOG, resolveEffectiveFeatures } from '../utils/featureEntitlements';
import { apiFetch, readJsonSafe } from '../utils/apiClient';
import { downloadInvoicePdf } from '../utils/pdfReportGenerator';

interface AccountSubscriptionPageProps {
  user: UserAccount;
  tenant: TenantSubscription | null;
  plan: SubscriptionPlan | null;
  effectiveFeatures?: EffectiveFeatures;
  allPlans: SubscriptionPlan[];
  invoices: Invoice[];
  currencySymbol: string;
  brandName: string;
  onUpdated: () => Promise<void>;
  onLogout: () => Promise<void>;
}

export const AccountSubscriptionPage: React.FC<AccountSubscriptionPageProps> = ({
  user,
  tenant,
  plan,
  effectiveFeatures,
  allPlans,
  invoices,
  currencySymbol,
  brandName,
  onUpdated,
  onLogout,
}) => {
  const features = effectiveFeatures ?? resolveEffectiveFeatures(plan, tenant, user.role === 'admin');
  const [selectedPlanId, setSelectedPlanId] = useState(plan?.id ?? allPlans[0]?.id ?? '');
  const [billingCycle, setBillingCycle] = useState<BillingCycle>(tenant?.billingCycle ?? 'monthly');
  const [profileName, setProfileName] = useState(user.fullName);
  const [profileOrg, setProfileOrg] = useState(tenant?.organizationName ?? '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const daysRemaining = tenant
    ? Math.max(0, Math.ceil((new Date(tenant.currentPeriodEnd).getTime() - Date.now()) / 86400000))
    : 0;
  const totalWordCap = tenant ? tenant.monthlyWordQuota + tenant.extraCreditWords : 0;
  const totalPaperCap = tenant ? tenant.maxPapersQuota + tenant.extraCreditPapers : 0;
  const wordsPct = tenant ? Math.min(100, Math.round((tenant.wordsUsedThisCycle / Math.max(1, totalWordCap)) * 100)) : 0;
  const papersPct = tenant ? Math.min(100, Math.round((tenant.papersUsedThisCycle / Math.max(1, totalPaperCap)) * 100)) : 0;

  const runSubAction = async (payload: Record<string, unknown>, successMsg: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/auth/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await readJsonSafe<{ error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Subscription update failed.');
      await onUpdated();
      setNotice(successMsg);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to update subscription.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/auth/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: profileName,
          organizationName: profileOrg,
          currentPassword: newPassword ? currentPassword : undefined,
          newPassword: newPassword || undefined,
        }),
      });
      const data = await readJsonSafe<{ error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Could not update profile.');
      setCurrentPassword('');
      setNewPassword('');
      await onUpdated();
      setNotice('Account profile and security settings updated.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save profile changes.');
    } finally {
      setBusy(false);
    }
  };

  const fallbackSettings: PlatformAccountingSettings = {
    brandName,
    legalEntityName: brandName,
    companyAddress: '',
    taxLabel: 'Tax',
    taxIdNumber: '',
    defaultTaxRatePct: 18,
    currencyCode: 'USD',
    currencySymbol: currencySymbol as '$' | '₹' | '€' | '£',
    invoicePrefix: 'VRC-INV',
    paymentGatewayMode: 'stripe_razorpay_live',
    stripeWebhookEnabled: true,
    razorpayWebhookEnabled: true,
  };

  return (
    <div className="mx-auto max-w-6xl px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Account, Subscription &amp; Usage Quotas
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Signed in as <strong>{user.fullName}</strong> ({user.email}) · Role: <span className="capitalize">{user.role}</span>
            {tenant ? ` · Workspace: ${tenant.organizationName}` : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void onLogout()}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {error}
        </div>
      )}

      {tenant && (
        <>
          {/* 4-Column Subscription Meters */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Days to Expire</span>
                <CalendarClock className="h-4 w-4 text-slate-400" />
              </div>
              <div className={`mt-1 font-mono text-2xl font-bold tabular-nums ${daysRemaining <= 3 ? 'text-red-600' : 'text-slate-900'}`}>
                {daysRemaining} days
              </div>
              <div className="mt-1 text-xs text-slate-500 tabular-nums">
                Expires {new Date(tenant.currentPeriodEnd).toLocaleDateString()} · <span className="capitalize">{tenant.status}</span>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Papers Checked</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {tenant.papersUsedThisCycle} / {totalPaperCap}
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div className="h-full bg-slate-900" style={{ width: `${papersPct}%` }} />
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Words Checked</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {tenant.wordsUsedThisCycle.toLocaleString()}
              </div>
              <div className="mt-1 text-xs text-slate-500 tabular-nums">
                of {totalWordCap.toLocaleString()} words ({wordsPct}%)
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Active Plan &amp; Doc Cap</div>
              <div className="mt-1 text-base font-semibold text-slate-900">{plan?.name ?? tenant.planId}</div>
              <div className="mt-1 text-xs text-slate-500 tabular-nums">
                Max {tenant.maxWordsPerDocument.toLocaleString()} words/doc · {plan?.maxFileSizeMb ?? 25} MB/file
              </div>
            </div>
          </div>

          {/* Self-Service Renewal, Upgrade & Credit Top-Ups */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
              <h2 className="text-sm font-semibold text-slate-900">Renew or Upgrade Subscription</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Plan Tier</label>
                  <select
                    value={selectedPlanId}
                    onChange={(e) => setSelectedPlanId(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  >
                    {allPlans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({currencySymbol}{p.monthlyPrice}/mo · {p.maxPapersQuota} papers)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Billing Cycle</label>
                  <select
                    value={billingCycle}
                    onChange={(e) => setBillingCycle(e.target.value as BillingCycle)}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  >
                    <option value="monthly">Monthly (30 days)</option>
                    <option value="annual">Annual (365 days)</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runSubAction(
                      { action: 'upgrade', planId: selectedPlanId, billingCycle },
                      'Subscription plan updated and activated.',
                    )
                  }
                  className="rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  Switch / Activate Plan
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runSubAction(
                      { action: 'renew', planId: tenant.planId, billingCycle: tenant.billingCycle },
                      'Subscription expiry extended.',
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Extend Current Cycle
                </button>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
              <h2 className="text-sm font-semibold text-slate-900">Purchase Paper &amp; Word Credit Packs</h2>
              <p className="text-xs text-slate-600">
                Add instant extra papers and word allowance without waiting for your next billing reset.
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runSubAction(
                      { action: 'topup', addPapers: 25, addWords: 100000 },
                      'Added +25 papers and +100,000 word credits.',
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-900 hover:bg-slate-100"
                >
                  <PlusCircle className="h-3.5 w-3.5" />
                  +25 Papers / +100k Words
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runSubAction(
                      { action: 'topup', addPapers: 100, addWords: 500000 },
                      'Added +100 papers and +500,000 word credits.',
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-900 hover:bg-slate-100"
                >
                  <PlusCircle className="h-3.5 w-3.5" />
                  +100 Papers / +500k Words
                </button>
              </div>

              <div className="border-t border-slate-100 pt-3">
                <div className="mb-2 text-xs font-semibold text-slate-900">
                  Active Feature Entitlements
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-[11px]">
                  {FEATURE_CATALOG.map((f) => {
                    const enabled = features[f.key];
                    const ov = tenant.featureOverrides?.[f.key];
                    return (
                      <div
                        key={f.key}
                        className="flex items-center justify-between rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5"
                      >
                        <span className="font-medium text-slate-800">{f.shortLabel}</span>
                        <span
                          className={`font-semibold ${
                            enabled ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {ov === true
                            ? 'Granted'
                            : ov === false
                              ? 'Revoked'
                              : enabled
                                ? 'Included'
                                : 'Off'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Account Profile & Password Security */}
          <form onSubmit={handleSaveProfile} className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">Profile &amp; Account Security</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <div>
                <label className="block text-xs font-medium text-slate-700">Full Name</label>
                <input
                  required
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Workspace / Organization</label>
                <input
                  value={profileOrg}
                  onChange={(e) => setProfileOrg(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Current Password (if changing)</label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Required only for new password"
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">New Password (min 6 chars)</label>
                <input
                  type="password"
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Leave blank to keep unchanged"
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="rounded-md bg-slate-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
              >
                Save Profile Settings
              </button>
            </div>
          </form>

          {/* Subscriber Invoices */}
          <div className="rounded-lg border border-slate-200 bg-white overflow-x-auto">
            <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-semibold text-slate-900">
              Billing History &amp; Tax Invoices ({invoices.length})
            </div>
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-4 py-2.5">Invoice #</th>
                  <th className="px-4 py-2.5">Description</th>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5 text-right">Total</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                      No invoices issued yet for this workspace.
                    </td>
                  </tr>
                ) : (
                  invoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{inv.invoiceNumber}</td>
                      <td className="px-4 py-2.5 text-slate-700">{inv.planName}</td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-slate-600">
                        {new Date(inv.issuedAt).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900">
                        {currencySymbol}{inv.total.toFixed(2)}
                      </td>
                      <td className="px-4 py-2.5 capitalize text-slate-700">{inv.status}</td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => downloadInvoicePdf(inv, tenant, fallbackSettings)}
                          className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <FileDown className="h-3 w-3" />
                          PDF
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
