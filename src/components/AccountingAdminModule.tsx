import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  FileDown,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  AccountRole,
  BillingCycle,
  FeatureKey,
  FeatureOverrides,
  Invoice,
  InvoiceStatus,
  PlatformAccountingSettings,
  SaasAdminState,
  SubscriptionPlan,
  SubscriptionStatus,
  TenantSubscription,
  UserAccount,
} from '../types/billing';
import {
  FEATURE_CATALOG,
  resolveEffectiveFeatures,
  resolvePlanFeatureDefaults,
  summarizeFeatureOverrides,
} from '../utils/featureEntitlements';
import { downloadInvoicePdf } from '../utils/pdfReportGenerator';
import { apiFetch, readJsonSafe } from '../utils/apiClient';

interface FeatureAccessMatrixProps {
  plan?: SubscriptionPlan;
  overrides: FeatureOverrides;
  onChange: (next: FeatureOverrides) => void;
  title?: string;
}

const FeatureAccessMatrix: React.FC<FeatureAccessMatrixProps> = ({
  plan,
  overrides,
  onChange,
  title = 'Module & Feature Access Controls (Grant / Revoke)',
}) => {
  const planDefaults = resolvePlanFeatureDefaults(plan);

  const setOverride = (key: FeatureKey, mode: 'default' | 'grant' | 'revoke') => {
    const next: FeatureOverrides = { ...overrides };
    if (mode === 'default') {
      delete next[key];
    } else {
      next[key] = mode === 'grant';
    }
    onChange(next);
  };

  const handleGrantAll = () => {
    const next: FeatureOverrides = {};
    for (const item of FEATURE_CATALOG) {
      next[item.key] = true;
    }
    onChange(next);
  };

  const handleRevokeRemovers = () => {
    onChange({
      ...overrides,
      plagiarismRemoverIncluded: false,
      aiRemoverIncluded: false,
      grammarCheckIncluded: false,
    });
  };

  return (
    <div className="rounded-md border border-slate-200 bg-white p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
        <div>
          <div className="text-xs font-semibold text-slate-900">{title}</div>
          <div className="text-[11px] text-slate-500">
            Override the plan ({plan?.name ?? 'Default'}) by explicitly granting extra modules or revoking access for this user/workspace.
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleGrantAll}
            className="rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100"
          >
            Grant All
          </button>
          <button
            type="button"
            onClick={handleRevokeRemovers}
            className="rounded border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-medium text-red-700 hover:bg-red-100"
          >
            Revoke Removers &amp; Grammar
          </button>
          <button
            type="button"
            onClick={() => onChange({})}
            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
          >
            Reset to Plan Default
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURE_CATALOG.map((item) => {
          const ov = overrides[item.key];
          const mode: 'default' | 'grant' | 'revoke' =
            ov === true ? 'grant' : ov === false ? 'revoke' : 'default';
          const effective = typeof ov === 'boolean' ? ov : planDefaults[item.key];

          return (
            <div
              key={item.key}
              className="flex flex-col justify-between gap-2 rounded-md border border-slate-200 bg-slate-50/50 p-3"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900">{item.label}</span>
                  <span
                    className={`text-[11px] font-semibold ${
                      effective ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {effective ? 'Active' : 'Revoked'}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] leading-snug text-slate-500">{item.description}</p>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[10px] text-slate-500">
                  {mode === 'default'
                    ? `Plan: ${planDefaults[item.key] ? 'On' : 'Off'}`
                    : mode === 'grant'
                      ? 'Admin Granted'
                      : 'Admin Revoked'}
                </span>
                <div className="inline-flex overflow-hidden rounded border border-slate-200 bg-white text-[11px]">
                  <button
                    type="button"
                    onClick={() => setOverride(item.key, 'default')}
                    className={`px-2 py-0.5 font-medium transition-colors ${
                      mode === 'default' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Default
                  </button>
                  <button
                    type="button"
                    onClick={() => setOverride(item.key, 'grant')}
                    className={`border-l border-slate-200 px-2 py-0.5 font-medium transition-colors ${
                      mode === 'grant' ? 'bg-emerald-700 text-white' : 'text-slate-600 hover:bg-emerald-50'
                    }`}
                  >
                    Grant
                  </button>
                  <button
                    type="button"
                    onClick={() => setOverride(item.key, 'revoke')}
                    className={`border-l border-slate-200 px-2 py-0.5 font-medium transition-colors ${
                      mode === 'revoke' ? 'bg-red-700 text-white' : 'text-slate-600 hover:bg-red-50'
                    }`}
                  >
                    Revoke
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

interface AccountingAdminModuleProps {
  adminState: SaasAdminState;
  currentUserId?: string;
  onRefresh: () => Promise<void>;
}

type AdminSection = 'overview' | 'users' | 'subscribers' | 'invoices' | 'plans' | 'settings';

export const AccountingAdminModule: React.FC<AccountingAdminModuleProps> = ({
  adminState,
  currentUserId,
  onRefresh,
}) => {
  const [section, setSection] = useState<AdminSection>('overview');
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Subscriber creation state
  const [showNewTenant, setShowNewTenant] = useState(false);
  const [newOrgName, setNewOrgName] = useState('');
  const [newContactName, setNewContactName] = useState('');
  const [newContactEmail, setNewContactEmail] = useState('');
  const [newTaxId, setNewTaxId] = useState('');
  const [newPlanId, setNewPlanId] = useState(adminState.plans[1]?.id ?? adminState.plans[0]?.id ?? '');
  const [newCycle, setNewCycle] = useState<BillingCycle>('monthly');

  // Invoice creation & filtering state
  const [invoiceFilter, setInvoiceFilter] = useState<'all' | InvoiceStatus>('all');
  const [showNewInvoice, setShowNewInvoice] = useState(false);
  const [invTenantId, setInvTenantId] = useState(adminState.tenants[0]?.id ?? '');
  const [invDesc, setInvDesc] = useState('Monthly Subscription Renewal');
  const [invSubtotal, setInvSubtotal] = useState('99');
  const [invDiscount, setInvDiscount] = useState('0');
  const [invMethod, setInvMethod] = useState<Invoice['paymentMethod']>('stripe');

  // Plan creation & complete plan editing state
  const [showNewPlan, setShowNewPlan] = useState(false);
  const [planName, setPlanName] = useState('');
  const [planAudience, setPlanAudience] = useState('');
  const [planMonthly, setPlanMonthly] = useState('149');
  const [planAnnual, setPlanAnnual] = useState('1490');
  const [planDurationDays, setPlanDurationDays] = useState('30');
  const [planQuota, setPlanQuota] = useState('1000000');
  const [planPapersQuota, setPlanPapersQuota] = useState('400');
  const [planMaxWordsDoc, setPlanMaxWordsDoc] = useState('40000');
  const [planFileSizeMb, setPlanFileSizeMb] = useState('25');
  const [planSeats, setPlanSeats] = useState('25');
  const [planAiDetect, setPlanAiDetect] = useState(true);
  const [planGrammar, setPlanGrammar] = useState(true);
  const [planPlagiarismRemover, setPlanPlagiarismRemover] = useState(true);
  const [planAiRemover, setPlanAiRemover] = useState(true);
  const [planWebSearch, setPlanWebSearch] = useState(true);
  const [planBulkUpload, setPlanBulkUpload] = useState(true);
  const [planPdfExport, setPlanPdfExport] = useState(true);
  const [planApiAccess, setPlanApiAccess] = useState(false);
  const [planWhiteLabel, setPlanWhiteLabel] = useState(false);

  const [editingPlan, setEditingPlan] = useState<SubscriptionPlan | null>(null);
  const [syncExistingOnPlanEdit, setSyncExistingOnPlanEdit] = useState(true);
  const [confirmDeletePlanId, setConfirmDeletePlanId] = useState<string | null>(null);

  // Registered Users Management state (includes user type, plan, cycle, quotas & status)
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | AccountRole>('all');
  const [showNewUser, setShowNewUser] = useState(false);
  const [newUserFullName, setNewUserFullName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRole, setNewUserRole] = useState<AccountRole>('subscriber');
  const [newUserStatus, setNewUserStatus] = useState<'active' | 'suspended'>('active');
  const [newUserTenantId, setNewUserTenantId] = useState('');
  const [newUserOrgName, setNewUserOrgName] = useState('');
  const [newUserPlanId, setNewUserPlanId] = useState(adminState.plans[0]?.id ?? 'plan-trial');
  const [newUserBillingCycle, setNewUserBillingCycle] = useState<BillingCycle>('monthly');
  const [newUserDurationDays, setNewUserDurationDays] = useState('30');
  const [newUserGenInvoice, setNewUserGenInvoice] = useState(false);
  const [newUserFeatureOverrides, setNewUserFeatureOverrides] = useState<FeatureOverrides>({});
  const [editingTenantFeaturesId, setEditingTenantFeaturesId] = useState<string | null>(null);
  const [tenantFeatureDraft, setTenantFeatureDraft] = useState<FeatureOverrides>({});
  const [editingUser, setEditingUser] = useState<
    | (UserAccount & {
        newPassword?: string;
        organizationName?: string;
        planId?: string;
        billingCycle?: BillingCycle;
        subscriptionStatus?: SubscriptionStatus;
        maxPapersQuota?: number;
        monthlyWordQuota?: number;
        extraCreditPapers?: number;
        extraCreditWords?: number;
        extendDays?: string;
        resetUsage?: boolean;
        featureOverrides?: FeatureOverrides;
      })
    | null
  >(null);
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);

  // API key state
  const [keyTenantId, setKeyTenantId] = useState(adminState.tenants[0]?.id ?? '');
  const [keyLabel, setKeyLabel] = useState('Production Webhook Integration');
  const [revealedPlainKey, setRevealedPlainKey] = useState<string | null>(null);

  // Settings form state
  const [settingsDraft, setSettingsDraft] = useState<PlatformAccountingSettings>(adminState.settings);

  const sym = adminState.settings.currencySymbol;

  const kpis = useMemo(() => {
    const planMap = new Map<string, SubscriptionPlan>();
    for (const p of adminState.plans) planMap.set(p.id, p);

    let mrr = 0;
    let activeSubscribers = 0;
    for (const t of adminState.tenants) {
      if (t.status === 'active' || t.status === 'past_due') {
        activeSubscribers++;
        const plan = planMap.get(t.planId);
        if (plan) {
          mrr += t.billingCycle === 'annual' ? plan.annualPrice / 12 : plan.monthlyPrice;
        }
      }
    }

    let collectedRevenue = 0;
    let collectedTax = 0;
    let outstandingAmount = 0;
    for (const inv of adminState.invoices) {
      if (inv.status === 'paid') {
        collectedRevenue += inv.total;
        collectedTax += inv.taxAmount;
      } else if (inv.status === 'pending' || inv.status === 'overdue') {
        outstandingAmount += inv.total;
      }
    }

    const totalApiCogs = adminState.apiCostLedger.reduce((sum, e) => sum + e.estimatedApiCost, 0);
    const totalWordsProcessed = adminState.apiCostLedger.reduce((sum, e) => sum + e.wordsAnalyzed, 0);

    return {
      mrr,
      arr: mrr * 12,
      activeSubscribers,
      collectedRevenue,
      collectedTax,
      outstandingAmount,
      totalApiCogs,
      totalWordsProcessed,
    };
  }, [adminState]);

  const runAction = async (label: string, fn: () => Promise<void>) => {
    setError(null);
    setBusyMessage(label);
    try {
      await fn();
      await onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleCreateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction('Creating subscriber...', async () => {
      const res = await apiFetch('/api/admin/tenants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationName: newOrgName,
          contactName: newContactName,
          contactEmail: newContactEmail,
          taxId: newTaxId,
          planId: newPlanId,
          billingCycle: newCycle,
          status: 'active',
        }),
      });
      if (!res.ok) {
        const errData = await readJsonSafe<{ error?: string }>(res);
        throw new Error(errData.error || 'Failed to add subscriber.');
      }
      setShowNewTenant(false);
      setNewOrgName('');
      setNewContactName('');
      setNewContactEmail('');
      setNewTaxId('');
    });
  };

  const handleUpdateTenant = async (
    id: string,
    payload: {
      planId?: string;
      status?: SubscriptionStatus;
      addCreditWords?: number;
      addCreditPapers?: number;
      extendDays?: number;
      resetUsage?: boolean;
      featureOverrides?: FeatureOverrides;
      resetFeatureOverrides?: boolean;
    },
  ) => {
    await runAction('Updating subscription...', async () => {
      const res = await apiFetch(`/api/admin/tenants/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errData = await readJsonSafe<{ error?: string }>(res);
        throw new Error(errData.error || 'Failed to update subscriber.');
      }
    });
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction('Generating tax invoice...', async () => {
      const res = await apiFetch('/api/admin/invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: invTenantId,
          planName: invDesc,
          subtotal: Number(invSubtotal),
          discountAmount: Number(invDiscount),
          paymentMethod: invMethod,
          status: 'pending',
        }),
      });
      if (!res.ok) {
        const errData = await readJsonSafe<{ error?: string }>(res);
        throw new Error(errData.error || 'Failed to issue invoice.');
      }
      setShowNewInvoice(false);
    });
  };

  const handleInvoiceStatus = async (id: string, status: InvoiceStatus) => {
    await runAction(`Marking invoice ${status}...`, async () => {
      const res = await apiFetch(`/api/admin/invoices/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const errData = await readJsonSafe<{ error?: string }>(res);
        throw new Error(errData.error || 'Failed to update invoice.');
      }
    });
  };

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction('Creating plan...', async () => {
      const res = await apiFetch('/api/admin/plans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: planName,
          targetAudience: planAudience,
          monthlyPrice: Number(planMonthly),
          annualPrice: Number(planAnnual),
          durationDays: Number(planDurationDays),
          monthlyWordQuota: Number(planQuota),
          maxPapersQuota: Number(planPapersQuota),
          maxWordsPerDocument: Number(planMaxWordsDoc),
          maxFileSizeMb: Number(planFileSizeMb),
          seatsIncluded: Number(planSeats),
          aiDetectionIncluded: planAiDetect,
          grammarCheckIncluded: planGrammar,
          plagiarismRemoverIncluded: planPlagiarismRemover,
          aiRemoverIncluded: planAiRemover,
          webSearchIncluded: planWebSearch,
          bulkUploadIncluded: planBulkUpload,
          pdfExportIncluded: planPdfExport,
          apiAccessIncluded: planApiAccess,
          whiteLabelPdfIncluded: planWhiteLabel,
        }),
      });
      const data = await readJsonSafe<{ error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Failed to create plan.');
      setShowNewPlan(false);
      setPlanName('');
      setPlanAudience('');
    });
  };

  const handleSaveEditedPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlan) return;
    await runAction(`Updating plan "${editingPlan.name}"...`, async () => {
      const res = await apiFetch(`/api/admin/plans/${editingPlan.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...editingPlan,
          syncExistingSubscribers: syncExistingOnPlanEdit,
        }),
      });
      const data = await readJsonSafe<{ error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Failed to save plan changes.');
      setEditingPlan(null);
    });
  };

  const handleDeletePlan = async (planId: string) => {
    await runAction('Deleting plan...', async () => {
      const res = await apiFetch(`/api/admin/plans/${planId}`, { method: 'DELETE' });
      const data = await readJsonSafe<{ error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Failed to delete plan.');
      setConfirmDeletePlanId(null);
    });
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction('Creating registered user...', async () => {
      const res = await apiFetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: newUserFullName,
          email: newUserEmail,
          password: newUserPassword,
          role: newUserRole,
          status: newUserStatus,
          tenantId: newUserTenantId || undefined,
          organizationName: newUserTenantId ? undefined : newUserOrgName,
          planId: newUserTenantId ? undefined : newUserPlanId,
          billingCycle: newUserTenantId ? undefined : newUserBillingCycle,
          durationDays: newUserTenantId ? undefined : Number(newUserDurationDays || 30),
          generateInvoice: newUserTenantId ? false : newUserGenInvoice,
          featureOverrides: newUserTenantId ? undefined : newUserFeatureOverrides,
        }),
      });
      const data = await readJsonSafe<{ error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Failed to register user.');
      setShowNewUser(false);
      setNewUserFullName('');
      setNewUserEmail('');
      setNewUserPassword('');
      setNewUserRole('subscriber');
      setNewUserStatus('active');
      setNewUserTenantId('');
      setNewUserOrgName('');
      setNewUserGenInvoice(false);
      setNewUserFeatureOverrides({});
    });
  };

  const handleSaveEditedUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    await runAction(`Updating user "${editingUser.fullName}"...`, async () => {
      const res = await apiFetch(`/api/admin/users/${editingUser.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: editingUser.fullName,
          email: editingUser.email,
          role: editingUser.role,
          tenantId: editingUser.tenantId,
          status: editingUser.status ?? 'active',
          newPassword: editingUser.newPassword || undefined,
          organizationName: editingUser.organizationName,
          planId: editingUser.planId,
          billingCycle: editingUser.billingCycle,
          subscriptionStatus: editingUser.subscriptionStatus,
          maxPapersQuota: editingUser.maxPapersQuota,
          monthlyWordQuota: editingUser.monthlyWordQuota,
          extraCreditPapers: editingUser.extraCreditPapers,
          extraCreditWords: editingUser.extraCreditWords,
          extendDays: editingUser.extendDays ? Number(editingUser.extendDays) : undefined,
          resetUsage: editingUser.resetUsage ?? false,
          featureOverrides: editingUser.featureOverrides ?? {},
        }),
      });
      const data = await readJsonSafe<{ error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Failed to update user.');
      setEditingUser(null);
    });
  };

  const handleQuickUserPlanChange = async (u: UserAccount, planId: string) => {
    await runAction(`Assigning plan to ${u.fullName}...`, async () => {
      const res = await apiFetch(`/api/admin/users/${u.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId }),
      });
      const data = await readJsonSafe<{ error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Failed to assign plan.');
    });
  };

  const handleToggleUserStatus = async (u: UserAccount) => {
    const nextStatus = u.status === 'suspended' ? 'active' : 'suspended';
    await runAction(`${nextStatus === 'suspended' ? 'Suspending' : 'Activating'} user...`, async () => {
      const res = await apiFetch(`/api/admin/users/${u.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await readJsonSafe<{ error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Failed to change user status.');
    });
  };

  const handleDeleteUser = async (userId: string) => {
    await runAction('Deleting registered user...', async () => {
      const res = await apiFetch(`/api/admin/users/${userId}`, { method: 'DELETE' });
      const data = await readJsonSafe<{ error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Failed to delete user.');
      setConfirmDeleteUserId(null);
    });
  };

  const handleIssueApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction('Generating API key...', async () => {
      const res = await apiFetch('/api/admin/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId: keyTenantId, label: keyLabel }),
      });
      const data = await readJsonSafe<{ error?: string; plainKeyOnce?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Failed to create API key.');
      if (data.plainKeyOnce) setRevealedPlainKey(data.plainKeyOnce);
    });
  };

  const handleRevokeApiKey = async (id: string) => {
    await runAction('Revoking API key...', async () => {
      const res = await apiFetch(`/api/admin/api-keys/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to revoke API key.');
    });
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction('Saving accounting & branding settings...', async () => {
      const res = await apiFetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settingsDraft),
      });
      if (!res.ok) throw new Error('Failed to save settings.');
    });
  };

  const exportAccountingCsv = () => {
    const header = [
      'Invoice Number',
      'Organization',
      'Description',
      'Billing Cycle',
      'Issued At',
      'Due At',
      'Paid At',
      'Subtotal',
      'Discount',
      'Tax Rate %',
      'Tax Amount',
      'Total',
      'Currency',
      'Status',
      'Payment Method',
      'Transaction Ref',
    ];
    const rows = adminState.invoices.map((inv) => [
      inv.invoiceNumber,
      `"${inv.organizationName.replace(/"/g, '""')}"`,
      `"${inv.planName.replace(/"/g, '""')}"`,
      inv.billingCycle,
      inv.issuedAt.slice(0, 10),
      inv.dueAt.slice(0, 10),
      inv.paidAt ? inv.paidAt.slice(0, 10) : '',
      inv.subtotal.toFixed(2),
      inv.discountAmount.toFixed(2),
      inv.taxRatePct.toFixed(2),
      inv.taxAmount.toFixed(2),
      inv.total.toFixed(2),
      inv.currency,
      inv.status,
      inv.paymentMethod,
      inv.transactionRef,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vericite-accounting-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const filteredInvoices =
    invoiceFilter === 'all'
      ? adminState.invoices
      : adminState.invoices.filter((i) => i.status === invoiceFilter);

  return (
    <div className="mx-auto max-w-7xl px-6 py-8 space-y-6">
      {/* Header & Section Tabs */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            SaaS Accounting, Subscriptions &amp; Admin Console
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage subscription tiers, subscriber word quotas, tax invoices, API cost margins, and white-label PDF branding.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 text-xs font-medium">
          {(
            [
              ['overview', 'Revenue & Ledger'],
              ['users', `Registered Users (${adminState.users?.length ?? 0})`],
              ['subscribers', 'Subscribers & Quotas'],
              ['invoices', 'Invoices & Tax'],
              ['plans', 'Plans & Pricing'],
              ['settings', 'API Keys & Branding'],
            ] as Array<[AdminSection, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSection(key)}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 transition-colors ${
                section === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {error}
        </div>
      )}

      {busyMessage && (
        <div className="text-xs font-medium text-slate-600">{busyMessage}</div>
      )}

      {/* 4-Column Financial KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Monthly Recurring Revenue (MRR)</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {sym}{kpis.mrr.toFixed(2)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            ARR: {sym}{kpis.arr.toFixed(0)} · {kpis.activeSubscribers} active orgs
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Collected Revenue (Incl. Tax)</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700">
            {sym}{kpis.collectedRevenue.toFixed(2)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {adminState.settings.taxLabel} Collected: {sym}{kpis.collectedTax.toFixed(2)}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Accounts Receivable (Pending / Overdue)</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-amber-700">
            {sym}{kpis.outstandingAmount.toFixed(2)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {adminState.invoices.filter((i) => i.status === 'overdue').length} overdue invoices
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Est. AI API COGS &amp; Net Margin</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {sym}{kpis.totalApiCogs.toFixed(2)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Net Collected: {sym}{(kpis.collectedRevenue - kpis.totalApiCogs).toFixed(2)} ({kpis.totalWordsProcessed.toLocaleString()} words)
          </div>
        </div>
      </div>

      {/* SECTION 1: OVERVIEW & P&L LEDGER */}
      {section === 'overview' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-slate-900">Document AI &amp; Grammar Cost Ledger</h2>
              <span className="text-xs text-slate-500">Per-check API unit economics</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-4 py-2.5">Subscriber &amp; Document</th>
                    <th className="px-4 py-2.5 text-right">Words</th>
                    <th className="px-4 py-2.5">Grammar</th>
                    <th className="px-4 py-2.5 text-right">Est. Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {adminState.apiCostLedger.slice(0, 10).map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-900 truncate max-w-[240px]">{entry.documentTitle}</div>
                        <div className="text-slate-500">{entry.organizationName}</div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {entry.wordsAnalyzed.toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {entry.grammarCheckUsed ? 'Included' : 'Skipped'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900">
                        {sym}{entry.estimatedApiCost.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-slate-900">Immutable Accounting &amp; Security Audit Log</h2>
              <span className="text-xs text-slate-500">Latest events</span>
            </div>
            <div className="divide-y divide-slate-100 max-h-[380px] overflow-y-auto">
              {adminState.auditLogs.slice(0, 15).map((log) => (
                <div key={log.id} className="px-5 py-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-slate-900">{log.action}</span>
                    <span className="font-mono tabular-nums text-slate-400">
                      {new Date(log.timestamp).toLocaleString()}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-600">{log.detail}</p>
                  <div className="mt-0.5 text-[11px] text-slate-400">Actor: {log.actor}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 1B: REGISTERED USERS MANAGEMENT */}
      {section === 'users' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Complete User, Type &amp; Plan Management ({adminState.users?.length ?? 0})
              </h2>
              <p className="text-xs text-slate-500">
                Manage registered users, user types (Admin, Subscriber, Instructor, Student), assigned plans, quotas, expiry days, and account status.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-white p-0.5 text-xs">
                {(['all', 'admin', 'subscriber', 'instructor', 'student'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setUserRoleFilter(r)}
                    className={`rounded px-2.5 py-1 capitalize transition-colors ${
                      userRoleFilter === r ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <input
                type="search"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search name, email, or plan..."
                className="w-52 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setShowNewUser((v) => !v);
                  setEditingUser(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Add User
              </button>
            </div>
          </div>

          {showNewUser && (
            <form onSubmit={handleCreateUser} className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
              <div className="text-sm font-semibold text-slate-900">Register New User, Type &amp; Subscription Plan</div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Full Name</label>
                  <input
                    required
                    value={newUserFullName}
                    onChange={(e) => setNewUserFullName(e.target.value)}
                    placeholder="Dr. Emily Watson"
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Email Address</label>
                  <input
                    type="email"
                    required
                    value={newUserEmail}
                    onChange={(e) => setNewUserEmail(e.target.value)}
                    placeholder="emily@university.edu"
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Password (min 6 chars)</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newUserPassword}
                    onChange={(e) => setNewUserPassword(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">User Type / Role</label>
                  <select
                    value={newUserRole}
                    onChange={(e) => setNewUserRole(e.target.value as AccountRole)}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  >
                    <option value="subscriber">Subscriber (Customer Owner)</option>
                    <option value="instructor">Instructor (Faculty Reviewer)</option>
                    <option value="student">Student (Submitter)</option>
                    <option value="admin">Admin (Full Portal Access)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Account Status</label>
                  <select
                    value={newUserStatus}
                    onChange={(e) => setNewUserStatus(e.target.value as 'active' | 'suspended')}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  >
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Assign Organization / Workspace</label>
                  <select
                    value={newUserTenantId}
                    onChange={(e) => setNewUserTenantId(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  >
                    <option value="">Create new dedicated workspace + plan</option>
                    {adminState.tenants.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.organizationName} ({t.contactEmail})
                      </option>
                    ))}
                  </select>
                </div>

                {!newUserTenantId && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">New Workspace Name</label>
                      <input
                        value={newUserOrgName}
                        onChange={(e) => setNewUserOrgName(e.target.value)}
                        placeholder="Leave blank for personal workspace"
                        className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">Subscription Plan</label>
                      <select
                        value={newUserPlanId}
                        onChange={(e) => {
                          const p = adminState.plans.find((x) => x.id === e.target.value);
                          setNewUserPlanId(e.target.value);
                          if (p) setNewUserDurationDays(String(p.durationDays));
                        }}
                        className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                      >
                        {adminState.plans.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({sym}{p.monthlyPrice}/mo · {p.maxPapersQuota} papers)
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-700">Billing Cycle</label>
                        <select
                          value={newUserBillingCycle}
                          onChange={(e) => setNewUserBillingCycle(e.target.value as BillingCycle)}
                          className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                        >
                          <option value="trial">Trial</option>
                          <option value="monthly">Monthly</option>
                          <option value="annual">Annual</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700">Validity Days</label>
                        <input
                          type="number"
                          min="1"
                          value={newUserDurationDays}
                          onChange={(e) => setNewUserDurationDays(e.target.value)}
                          className="mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
                        />
                      </div>
                    </div>
                  </>
                )}
              </div>

              {!newUserTenantId && (
                <FeatureAccessMatrix
                  plan={adminState.plans.find((p) => p.id === newUserPlanId)}
                  overrides={newUserFeatureOverrides}
                  onChange={setNewUserFeatureOverrides}
                  title="Initial Module Permissions (Plagiarism Remover, AI Remover, Grammar & More)"
                />
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {!newUserTenantId ? (
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={newUserGenInvoice}
                      onChange={(e) => setNewUserGenInvoice(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300"
                    />
                    <span>Record paid invoice automatically for paid plan</span>
                  </label>
                ) : (
                  <span />
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNewUser(false)}
                    className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-md bg-slate-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                  >
                    Create User &amp; Provision Plan
                  </button>
                </div>
              </div>
            </form>
          )}

          {editingUser && (
            <form onSubmit={handleSaveEditedUser} className="rounded-lg border border-blue-200 bg-blue-50/40 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="text-sm font-semibold text-slate-900">
                  Complete User, Type &amp; Subscription Plan Editor — {editingUser.email}
                </div>
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="text-xs font-medium text-slate-500 hover:text-slate-900"
                >
                  Close
                </button>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Full Name</label>
                  <input
                    required
                    value={editingUser.fullName}
                    onChange={(e) => setEditingUser({ ...editingUser, fullName: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Email Address</label>
                  <input
                    type="email"
                    required
                    value={editingUser.email}
                    onChange={(e) => setEditingUser({ ...editingUser, email: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">User Type / Role</label>
                  <select
                    value={editingUser.role}
                    onChange={(e) => setEditingUser({ ...editingUser, role: e.target.value as AccountRole })}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  >
                    <option value="subscriber">Subscriber</option>
                    <option value="instructor">Instructor</option>
                    <option value="student">Student</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Account Access Status</label>
                  <select
                    value={editingUser.status ?? 'active'}
                    onChange={(e) =>
                      setEditingUser({ ...editingUser, status: e.target.value as 'active' | 'suspended' })
                    }
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  >
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Reset Password (Optional)</label>
                  <input
                    type="password"
                    minLength={6}
                    placeholder="Leave blank to keep current"
                    value={editingUser.newPassword ?? ''}
                    onChange={(e) => setEditingUser({ ...editingUser, newPassword: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Assigned Organization</label>
                  <select
                    value={editingUser.tenantId}
                    onChange={(e) => {
                      const t = adminState.tenants.find((x) => x.id === e.target.value);
                      setEditingUser({
                        ...editingUser,
                        tenantId: e.target.value,
                        organizationName: t?.organizationName,
                        planId: t?.planId,
                        billingCycle: t?.billingCycle,
                        subscriptionStatus: t?.status,
                        maxPapersQuota: t?.maxPapersQuota,
                        monthlyWordQuota: t?.monthlyWordQuota,
                        extraCreditPapers: t?.extraCreditPapers,
                        extraCreditWords: t?.extraCreditWords,
                        featureOverrides: t?.featureOverrides ?? {},
                      });
                    }}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  >
                    {adminState.tenants.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.organizationName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Workspace Name</label>
                  <input
                    value={editingUser.organizationName ?? ''}
                    onChange={(e) => setEditingUser({ ...editingUser, organizationName: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Subscription Plan</label>
                  <select
                    value={editingUser.planId ?? ''}
                    onChange={(e) => {
                      const p = adminState.plans.find((x) => x.id === e.target.value);
                      setEditingUser({
                        ...editingUser,
                        planId: e.target.value,
                        maxPapersQuota: p ? p.maxPapersQuota : editingUser.maxPapersQuota,
                        monthlyWordQuota: p ? p.monthlyWordQuota : editingUser.monthlyWordQuota,
                      });
                    }}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  >
                    {adminState.plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({sym}{p.monthlyPrice}/mo)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Billing Cycle</label>
                  <select
                    value={editingUser.billingCycle ?? 'monthly'}
                    onChange={(e) => setEditingUser({ ...editingUser, billingCycle: e.target.value as BillingCycle })}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  >
                    <option value="trial">Trial</option>
                    <option value="monthly">Monthly</option>
                    <option value="annual">Annual</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Subscription Status</label>
                  <select
                    value={editingUser.subscriptionStatus ?? 'active'}
                    onChange={(e) =>
                      setEditingUser({ ...editingUser, subscriptionStatus: e.target.value as SubscriptionStatus })
                    }
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  >
                    <option value="active">Active</option>
                    <option value="trial">Trial</option>
                    <option value="past_due">Past Due</option>
                    <option value="expired">Expired</option>
                    <option value="suspended">Suspended</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Papers Quota</label>
                  <input
                    type="number"
                    min="1"
                    value={editingUser.maxPapersQuota ?? 100}
                    onChange={(e) => setEditingUser({ ...editingUser, maxPapersQuota: Number(e.target.value) })}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Word Quota</label>
                  <input
                    type="number"
                    min="1000"
                    value={editingUser.monthlyWordQuota ?? 100000}
                    onChange={(e) => setEditingUser({ ...editingUser, monthlyWordQuota: Number(e.target.value) })}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Extra Credit Papers</label>
                  <input
                    type="number"
                    min="0"
                    value={editingUser.extraCreditPapers ?? 0}
                    onChange={(e) => setEditingUser({ ...editingUser, extraCreditPapers: Number(e.target.value) })}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Extra Credit Words</label>
                  <input
                    type="number"
                    min="0"
                    value={editingUser.extraCreditWords ?? 0}
                    onChange={(e) => setEditingUser({ ...editingUser, extraCreditWords: Number(e.target.value) })}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Extend Validity (+Days)</label>
                  <input
                    type="number"
                    min="0"
                    placeholder="e.g. 30"
                    value={editingUser.extendDays ?? ''}
                    onChange={(e) => setEditingUser({ ...editingUser, extendDays: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div className="flex items-end pb-1">
                  <label className="flex items-center gap-2 text-xs text-slate-800">
                    <input
                      type="checkbox"
                      checked={editingUser.resetUsage ?? false}
                      onChange={(e) => setEditingUser({ ...editingUser, resetUsage: e.target.checked })}
                      className="h-4 w-4 rounded border-slate-300"
                    />
                    <span>Reset used papers &amp; words to 0</span>
                  </label>
                </div>
              </div>

              <FeatureAccessMatrix
                plan={adminState.plans.find((p) => p.id === editingUser.planId)}
                overrides={editingUser.featureOverrides ?? {}}
                onChange={(next) => setEditingUser({ ...editingUser, featureOverrides: next })}
                title="Per-User Feature Grant / Revoke Overrides"
              />

              <div className="flex justify-end gap-2 border-t border-blue-200/70 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-slate-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                >
                  Save User, Type &amp; Plan Changes
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-4 py-3">User &amp; Email</th>
                  <th className="px-4 py-3">User Type</th>
                  <th className="px-4 py-3">Organization &amp; Plan</th>
                  <th className="px-4 py-3">Quotas &amp; Expiry</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(adminState.users ?? [])
                  .filter((u) => {
                    if (userRoleFilter !== 'all' && u.role !== userRoleFilter) return false;
                    const q = userSearch.trim().toLowerCase();
                    if (!q) return true;
                    const org = adminState.tenants.find((t) => t.id === u.tenantId);
                    const orgPlan = org ? adminState.plans.find((p) => p.id === org.planId) : undefined;
                    return (
                      u.fullName.toLowerCase().includes(q) ||
                      u.email.toLowerCase().includes(q) ||
                      u.role.toLowerCase().includes(q) ||
                      (org?.organizationName ?? '').toLowerCase().includes(q) ||
                      (orgPlan?.name ?? '').toLowerCase().includes(q)
                    );
                  })
                  .map((u) => {
                    const org = adminState.tenants.find((t) => t.id === u.tenantId);
                    const isSelf = u.id === currentUserId;
                    const isSuspended = u.status === 'suspended';
                    const daysLeft = org
                      ? Math.max(0, Math.ceil((new Date(org.currentPeriodEnd).getTime() - Date.now()) / 86400000))
                      : 0;
                    const paperCap = org ? (org.maxPapersQuota ?? 0) + (org.extraCreditPapers ?? 0) : 0;
                    const wordCap = org ? org.monthlyWordQuota + org.extraCreditWords : 0;

                    return (
                      <tr key={u.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">
                            {u.fullName} {isSelf && <span className="font-normal text-blue-600">(You)</span>}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">{u.email}</div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            Last login: {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleDateString() : 'Never'}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-medium capitalize text-slate-800">{u.role}</td>
                        <td className="px-4 py-3 space-y-1">
                          <div className="font-medium text-slate-900">{org?.organizationName ?? 'Unassigned'}</div>
                          {org && (
                            <>
                              <select
                                aria-label={`Plan for ${u.email}`}
                                value={org.planId}
                                onChange={(e) => void handleQuickUserPlanChange(u, e.target.value)}
                                className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-800"
                              >
                                {adminState.plans.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name}
                                  </option>
                                ))}
                              </select>
                              {(() => {
                                const orgPlan = adminState.plans.find((p) => p.id === org.planId);
                                const ov = summarizeFeatureOverrides(org.featureOverrides);
                                const eff = resolveEffectiveFeatures(orgPlan, org, u.role === 'admin');
                                const activeCount = FEATURE_CATALOG.filter((f) => eff[f.key]).length;
                                return (
                                  <div className="text-[11px] leading-tight text-slate-500">
                                    <span>{activeCount}/{FEATURE_CATALOG.length} tools active</span>
                                    {ov.granted.length > 0 && (
                                      <span className="ml-1.5 font-medium text-emerald-700">
                                        +{ov.granted.join(', +')}
                                      </span>
                                    )}
                                    {ov.revoked.length > 0 && (
                                      <span className="ml-1.5 font-medium text-red-700">
                                        -{ov.revoked.join(', -')}
                                      </span>
                                    )}
                                  </div>
                                );
                              })()}
                            </>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-[11px] text-slate-600">
                          {org ? (
                            <>
                              <div>
                                <span className={daysLeft <= 3 ? 'font-semibold text-red-700' : 'text-slate-800'}>
                                  {daysLeft}d left
                                </span>{' '}
                                · {org.billingCycle} · <span className="capitalize">{org.status}</span>
                              </div>
                              <div>
                                {org.papersUsedThisCycle ?? 0}/{paperCap} papers · {org.wordsUsedThisCycle.toLocaleString()}/
                                {wordCap.toLocaleString()} w
                              </div>
                            </>
                          ) : (
                            '-'
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`font-medium ${isSuspended ? 'text-red-700' : 'text-emerald-700'}`}>
                            {isSuspended ? 'Suspended' : 'Active'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {confirmDeleteUserId === u.id ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handleDeleteUser(u.id)}
                                className="rounded bg-red-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-red-700"
                              >
                                Confirm Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUserId(null)}
                                className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingUser({
                                    ...u,
                                    newPassword: '',
                                    organizationName: org?.organizationName,
                                    planId: org?.planId,
                                    billingCycle: org?.billingCycle,
                                    subscriptionStatus: org?.status,
                                    maxPapersQuota: org?.maxPapersQuota,
                                    monthlyWordQuota: org?.monthlyWordQuota,
                                    extraCreditPapers: org?.extraCreditPapers,
                                    extraCreditWords: org?.extraCreditWords,
                                    extendDays: '',
                                    resetUsage: false,
                                    featureOverrides: org?.featureOverrides ?? {},
                                  });
                                  setShowNewUser(false);
                                }}
                                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Pencil className="h-3 w-3" />
                                Edit &amp; Features
                              </button>
                              {!isSelf && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleToggleUserStatus(u)}
                                    className={`rounded border px-2.5 py-1 text-[11px] font-medium ${
                                      isSuspended
                                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                        : 'border-amber-200 bg-amber-50 text-amber-800'
                                    }`}
                                  >
                                    {isSuspended ? 'Activate' : 'Suspend'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteUserId(u.id)}
                                    aria-label={`Delete ${u.email}`}
                                    className="text-slate-400 hover:text-red-600 p-1"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 2: SUBSCRIBERS & QUOTAS */}
      {section === 'subscribers' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Subscriber Organizations ({adminState.tenants.length})
            </h2>
            <button
              type="button"
              onClick={() => setShowNewTenant((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Subscriber
            </button>
          </div>

          {showNewTenant && (
            <form onSubmit={handleCreateTenant} className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
              <div className="text-sm font-semibold text-slate-900">Onboard New Subscription Customer</div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Organization / Customer Name</label>
                  <input
                    required
                    value={newOrgName}
                    onChange={(e) => setNewOrgName(e.target.value)}
                    placeholder="e.g. Oxford Clinical Research"
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Billing Contact Name</label>
                  <input
                    required
                    value={newContactName}
                    onChange={(e) => setNewContactName(e.target.value)}
                    placeholder="Dr. James Carter"
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Billing Email</label>
                  <input
                    type="email"
                    required
                    value={newContactEmail}
                    onChange={(e) => setNewContactEmail(e.target.value)}
                    placeholder="accounts@org.edu"
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Customer Tax ID / GSTIN (Optional)</label>
                  <input
                    value={newTaxId}
                    onChange={(e) => setNewTaxId(e.target.value)}
                    placeholder="VAT / EIN / GSTIN"
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Subscription Plan</label>
                  <select
                    value={newPlanId}
                    onChange={(e) => setNewPlanId(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  >
                    {adminState.plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({sym}{p.monthlyPrice}/mo)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Billing Cycle</label>
                  <select
                    value={newCycle}
                    onChange={(e) => setNewCycle(e.target.value as BillingCycle)}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="annual">Annual</option>
                  </select>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewTenant(false)}
                  className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-slate-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                >
                  Create Subscriber &amp; Generate Invoice
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-4 py-3">Organization &amp; Contact</th>
                  <th className="px-4 py-3">Plan &amp; Expiry Days</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Paper &amp; Word Quotas</th>
                  <th className="px-4 py-3 text-right">Management Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {adminState.tenants.map((t: TenantSubscription) => {
                  const totalQuota = t.monthlyWordQuota + t.extraCreditWords;
                  const totalPapers = (t.maxPapersQuota ?? 0) + (t.extraCreditPapers ?? 0);
                  const pct = Math.min(100, Math.round((t.wordsUsedThisCycle / Math.max(1, totalQuota)) * 100));
                  const papersPct = Math.min(100, Math.round(((t.papersUsedThisCycle ?? 0) / Math.max(1, totalPapers)) * 100));
                  const daysLeft = Math.max(0, Math.ceil((new Date(t.currentPeriodEnd).getTime() - Date.now()) / 86400000));
                  const ov = summarizeFeatureOverrides(t.featureOverrides);
                  const isEditingFeatures = editingTenantFeaturesId === t.id;
                  const tenantPlan = adminState.plans.find((p) => p.id === t.planId);
                  return (
                    <React.Fragment key={t.id}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{t.organizationName}</div>
                          <div className="text-slate-500">
                            {t.contactName} · {t.contactEmail}
                          </div>
                          {t.taxId && <div className="font-mono text-[11px] text-slate-400">Tax ID: {t.taxId}</div>}
                          {(ov.granted.length > 0 || ov.revoked.length > 0) && (
                            <div className="mt-1 text-[11px]">
                              {ov.granted.length > 0 && (
                                <span className="font-medium text-emerald-700 mr-2">
                                  Granted: {ov.granted.join(', ')}
                                </span>
                              )}
                              {ov.revoked.length > 0 && (
                                <span className="font-medium text-red-700">
                                  Revoked: {ov.revoked.join(', ')}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <select
                            aria-label={`Plan for ${t.organizationName}`}
                            value={t.planId}
                            onChange={(e) => handleUpdateTenant(t.id, { planId: e.target.value })}
                            className="rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900"
                          >
                            {adminState.plans.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                          <div className="mt-1 font-mono tabular-nums text-[11px] text-slate-600">
                            <span className={daysLeft <= 3 ? 'font-semibold text-red-700' : ''}>
                              {daysLeft}d left
                            </span>{' '}
                            · Ends {new Date(t.currentPeriodEnd).toLocaleDateString()}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center gap-1 font-medium capitalize ${
                              t.status === 'active'
                                ? 'text-emerald-700'
                                : t.status === 'past_due' || t.status === 'suspended' || t.status === 'expired'
                                  ? 'text-red-700'
                                  : 'text-amber-700'
                            }`}
                          >
                            {t.status === 'active' ? (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            ) : (
                              <ShieldAlert className="h-3.5 w-3.5" />
                            )}
                            {t.status.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="px-4 py-3 min-w-[220px] space-y-2">
                          <div>
                            <div className="flex justify-between font-mono tabular-nums text-[11px] text-slate-700">
                              <span>{(t.papersUsedThisCycle ?? 0).toLocaleString()} papers</span>
                              <span>{totalPapers.toLocaleString()} cap</span>
                            </div>
                            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className={`h-full ${papersPct > 90 ? 'bg-red-600' : 'bg-blue-600'}`}
                                style={{ width: `${papersPct}%` }}
                              />
                            </div>
                          </div>
                          <div>
                            <div className="flex justify-between font-mono tabular-nums text-[11px] text-slate-700">
                              <span>{t.wordsUsedThisCycle.toLocaleString()} words</span>
                              <span>{totalQuota.toLocaleString()} cap</span>
                            </div>
                            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className={`h-full ${pct > 90 ? 'bg-red-600' : 'bg-slate-900'}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditingFeatures) {
                                  setEditingTenantFeaturesId(null);
                                } else {
                                  setEditingTenantFeaturesId(t.id);
                                  setTenantFeatureDraft(t.featureOverrides ?? {});
                                }
                              }}
                              className={`rounded border px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                                isEditingFeatures
                                  ? 'border-slate-900 bg-slate-900 text-white'
                                  : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                              }`}
                            >
                              {isEditingFeatures ? 'Close Features' : 'Grant / Revoke Features'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleUpdateTenant(t.id, { extendDays: 30 })}
                              className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                            >
                              +30 Days
                            </button>
                            <button
                              type="button"
                              onClick={() => handleUpdateTenant(t.id, { addCreditPapers: 50 })}
                              className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                            >
                              +50 Papers
                            </button>
                            <button
                              type="button"
                              onClick={() => handleUpdateTenant(t.id, { addCreditWords: 250000 })}
                              className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                            >
                              +250k Words
                            </button>
                            <button
                              type="button"
                              onClick={() => handleUpdateTenant(t.id, { resetUsage: true })}
                              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                            >
                              <RefreshCw className="h-3 w-3" />
                              Reset
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateTenant(t.id, {
                                  status: t.status === 'suspended' ? 'active' : 'suspended',
                                })
                              }
                              className={`rounded border px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                                t.status === 'suspended'
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                  : 'border-red-200 bg-red-50 text-red-700'
                              }`}
                            >
                              {t.status === 'suspended' ? 'Reactivate' : 'Suspend'}
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isEditingFeatures && (
                        <tr>
                          <td colSpan={5} className="bg-blue-50/40 px-4 py-4">
                            <div className="space-y-3">
                              <FeatureAccessMatrix
                                plan={tenantPlan}
                                overrides={tenantFeatureDraft}
                                onChange={setTenantFeatureDraft}
                                title={`Feature Access Overrides — ${t.organizationName}`}
                              />
                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingTenantFeaturesId(null)}
                                  className="rounded border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await handleUpdateTenant(t.id, {
                                      featureOverrides: tenantFeatureDraft,
                                    });
                                    setEditingTenantFeaturesId(null);
                                  }}
                                  className="rounded bg-slate-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                                >
                                  Save Organization Features
                                </button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 3: INVOICES & ACCOUNTING */}
      {section === 'invoices' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-white p-1 text-xs">
              {(['all', 'paid', 'pending', 'overdue', 'refunded'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setInvoiceFilter(st)}
                  className={`rounded px-2.5 py-1 capitalize transition-colors ${
                    invoiceFilter === st ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={exportAccountingCsv}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV Ledger
              </button>
              <button
                type="button"
                onClick={() => setShowNewInvoice((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Issue Invoice
              </button>
            </div>
          </div>

          {showNewInvoice && (
            <form onSubmit={handleCreateInvoice} className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
              <div className="text-sm font-semibold text-slate-900">Create Tax Invoice</div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700">Subscriber</label>
                  <select
                    value={invTenantId}
                    onChange={(e) => setInvTenantId(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  >
                    {adminState.tenants.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.organizationName}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700">Line Item Description</label>
                  <input
                    required
                    value={invDesc}
                    onChange={(e) => setInvDesc(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Payment Method</label>
                  <select
                    value={invMethod}
                    onChange={(e) => setInvMethod(e.target.value as Invoice['paymentMethod'])}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  >
                    <option value="stripe">Stripe</option>
                    <option value="razorpay">Razorpay</option>
                    <option value="paypal">PayPal</option>
                    <option value="bank_transfer">Bank Wire</option>
                    <option value="manual">Manual / Cash</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Subtotal ({sym})</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={invSubtotal}
                    onChange={(e) => setInvSubtotal(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Discount ({sym})</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={invDiscount}
                    onChange={(e) => setInvDiscount(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div className="flex items-end text-xs text-slate-500">
                  +{adminState.settings.defaultTaxRatePct}% {adminState.settings.taxLabel} auto-applied
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewInvoice(false)}
                  className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-slate-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                >
                  Generate Invoice
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-4 py-3">Invoice # &amp; Ref</th>
                  <th className="px-4 py-3">Customer &amp; Line Item</th>
                  <th className="px-4 py-3">Issued / Due</th>
                  <th className="px-4 py-3 text-right">Subtotal</th>
                  <th className="px-4 py-3 text-right">Tax</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredInvoices.map((inv) => {
                  const tenant = adminState.tenants.find((t) => t.id === inv.tenantId);
                  return (
                    <tr key={inv.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3">
                        <div className="font-mono font-semibold text-slate-900">{inv.invoiceNumber}</div>
                        <div className="font-mono text-[11px] text-slate-400">{inv.transactionRef}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{inv.organizationName}</div>
                        <div className="text-slate-500">
                          {inv.planName} · {inv.paymentMethod.replace('_', ' ')}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-slate-600">
                        <div>{new Date(inv.issuedAt).toLocaleDateString()}</div>
                        <div className="text-[11px] text-slate-400">Due {new Date(inv.dueAt).toLocaleDateString()}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                        {sym}{(inv.subtotal - inv.discountAmount).toFixed(2)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600">
                        {sym}{inv.taxAmount.toFixed(2)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                        {sym}{inv.total.toFixed(2)}
                      </td>
                      <td className="px-4 py-3 font-medium capitalize">
                        <span
                          className={
                            inv.status === 'paid'
                              ? 'text-emerald-700'
                              : inv.status === 'overdue'
                                ? 'text-red-700'
                                : inv.status === 'refunded'
                                  ? 'text-slate-500'
                                  : 'text-amber-700'
                          }
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => downloadInvoicePdf(inv, tenant, adminState.settings)}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                          >
                            <FileDown className="h-3 w-3" />
                            PDF
                          </button>
                          {(inv.status === 'pending' || inv.status === 'overdue') && (
                            <button
                              type="button"
                              onClick={() => handleInvoiceStatus(inv.id, 'paid')}
                              className="rounded bg-slate-900 px-2 py-1 text-[11px] font-medium text-white hover:bg-slate-800 whitespace-nowrap"
                            >
                              Mark Paid
                            </button>
                          )}
                          {inv.status === 'paid' && (
                            <button
                              type="button"
                              onClick={() => handleInvoiceStatus(inv.id, 'refunded')}
                              className="rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-red-700 whitespace-nowrap"
                            >
                              Refund
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 4: PLANS & PRICING */}
      {section === 'plans' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Commercial Subscription Catalog</h2>
              <p className="text-xs text-slate-500">
                Create, fully edit, activate/deactivate, or delete plans with complete quota and feature control.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowNewPlan((v) => !v);
                setEditingPlan(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              New Plan Tier
            </button>
          </div>

          {showNewPlan && (
            <form onSubmit={handleCreatePlan} className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
              <div className="text-sm font-semibold text-slate-900">Create New Subscription Plan</div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Plan Name</label>
                  <input
                    required
                    value={planName}
                    onChange={(e) => setPlanName(e.target.value)}
                    placeholder="Journal Editorial Suite"
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700">Target Audience</label>
                  <input
                    required
                    value={planAudience}
                    onChange={(e) => setPlanAudience(e.target.value)}
                    placeholder="For peer-reviewed journals & publishers"
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Monthly Price ({sym})</label>
                  <input
                    type="number"
                    required
                    min="0"
                    value={planMonthly}
                    onChange={(e) => setPlanMonthly(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Annual Price ({sym})</label>
                  <input
                    type="number"
                    required
                    min="0"
                    value={planAnnual}
                    onChange={(e) => setPlanAnnual(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Validity Duration (Days)</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={planDurationDays}
                    onChange={(e) => setPlanDurationDays(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Papers Quota / Cycle</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={planPapersQuota}
                    onChange={(e) => setPlanPapersQuota(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Monthly Word Quota</label>
                  <input
                    type="number"
                    required
                    min="1000"
                    value={planQuota}
                    onChange={(e) => setPlanQuota(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Max Words / Paper</label>
                  <input
                    type="number"
                    required
                    min="500"
                    value={planMaxWordsDoc}
                    onChange={(e) => setPlanMaxWordsDoc(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Max File Size (MB)</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={planFileSizeMb}
                    onChange={(e) => setPlanFileSizeMb(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Included User Seats</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={planSeats}
                    onChange={(e) => setPlanSeats(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 font-mono text-xs"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-5 pt-1 text-xs text-slate-700">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={planAiDetect}
                    onChange={(e) => setPlanAiDetect(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>AI Detection</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={planGrammar}
                    onChange={(e) => setPlanGrammar(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>Grammar Checker</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={planPlagiarismRemover}
                    onChange={(e) => setPlanPlagiarismRemover(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>Plagiarism Remover</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={planAiRemover}
                    onChange={(e) => setPlanAiRemover(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>AI Plagiarism Remover</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={planWebSearch}
                    onChange={(e) => setPlanWebSearch(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>Live Web Search</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={planBulkUpload}
                    onChange={(e) => setPlanBulkUpload(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>Multi-Paper Bulk Upload</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={planPdfExport}
                    onChange={(e) => setPlanPdfExport(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>PDF Export</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={planApiAccess}
                    onChange={(e) => setPlanApiAccess(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>REST API Access</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={planWhiteLabel}
                    onChange={(e) => setPlanWhiteLabel(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>White-Label PDF</span>
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewPlan(false)}
                  className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-slate-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                >
                  Save Plan
                </button>
              </div>
            </form>
          )}

          {editingPlan && (
            <form onSubmit={handleSaveEditedPlan} className="rounded-lg border border-blue-200 bg-blue-50/40 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="text-sm font-semibold text-slate-900">
                  Complete Plan Editor — {editingPlan.name} ({editingPlan.id})
                </div>
                <button
                  type="button"
                  onClick={() => setEditingPlan(null)}
                  className="text-xs font-medium text-slate-500 hover:text-slate-900"
                >
                  Close
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Plan Name</label>
                  <input
                    required
                    value={editingPlan.name}
                    onChange={(e) => setEditingPlan({ ...editingPlan, name: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-700">Target Audience Description</label>
                  <input
                    required
                    value={editingPlan.targetAudience}
                    onChange={(e) => setEditingPlan({ ...editingPlan, targetAudience: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Monthly Price ({sym})</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={editingPlan.monthlyPrice}
                    onChange={(e) => setEditingPlan({ ...editingPlan, monthlyPrice: Number(e.target.value) })}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Annual Price ({sym})</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={editingPlan.annualPrice}
                    onChange={(e) => setEditingPlan({ ...editingPlan, annualPrice: Number(e.target.value) })}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Validity Duration (Days)</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={editingPlan.durationDays}
                    onChange={(e) => setEditingPlan({ ...editingPlan, durationDays: Number(e.target.value) })}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Papers Quota / Cycle</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={editingPlan.maxPapersQuota}
                    onChange={(e) => setEditingPlan({ ...editingPlan, maxPapersQuota: Number(e.target.value) })}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Word Quota / Cycle</label>
                  <input
                    type="number"
                    min="1000"
                    required
                    value={editingPlan.monthlyWordQuota}
                    onChange={(e) => setEditingPlan({ ...editingPlan, monthlyWordQuota: Number(e.target.value) })}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Max Words / Paper</label>
                  <input
                    type="number"
                    min="500"
                    required
                    value={editingPlan.maxWordsPerDocument}
                    onChange={(e) => setEditingPlan({ ...editingPlan, maxWordsPerDocument: Number(e.target.value) })}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Max File Upload (MB)</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={editingPlan.maxFileSizeMb}
                    onChange={(e) => setEditingPlan({ ...editingPlan, maxFileSizeMb: Number(e.target.value) })}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">User Seats Included</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={editingPlan.seatsIncluded}
                    onChange={(e) => setEditingPlan({ ...editingPlan, seatsIncluded: Number(e.target.value) })}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-5 border-t border-blue-200/70 pt-3 text-xs text-slate-800">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingPlan.isActive}
                    onChange={(e) => setEditingPlan({ ...editingPlan, isActive: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span className="font-medium">Active (Visible on Sign-Up &amp; Upgrade)</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingPlan.aiDetectionIncluded}
                    onChange={(e) => setEditingPlan({ ...editingPlan, aiDetectionIncluded: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>AI Detection</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingPlan.grammarCheckIncluded}
                    onChange={(e) => setEditingPlan({ ...editingPlan, grammarCheckIncluded: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>Grammar Checker</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingPlan.plagiarismRemoverIncluded ?? true}
                    onChange={(e) => setEditingPlan({ ...editingPlan, plagiarismRemoverIncluded: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>Plagiarism Remover</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingPlan.aiRemoverIncluded ?? true}
                    onChange={(e) => setEditingPlan({ ...editingPlan, aiRemoverIncluded: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>AI Plagiarism Remover</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingPlan.webSearchIncluded}
                    onChange={(e) => setEditingPlan({ ...editingPlan, webSearchIncluded: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>Live Web Search</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingPlan.bulkUploadIncluded}
                    onChange={(e) => setEditingPlan({ ...editingPlan, bulkUploadIncluded: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>Bulk Multi-Paper Upload</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingPlan.pdfExportIncluded}
                    onChange={(e) => setEditingPlan({ ...editingPlan, pdfExportIncluded: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>PDF Report Export</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingPlan.apiAccessIncluded}
                    onChange={(e) => setEditingPlan({ ...editingPlan, apiAccessIncluded: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>REST API Access</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingPlan.whiteLabelPdfIncluded}
                    onChange={(e) => setEditingPlan({ ...editingPlan, whiteLabelPdfIncluded: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>White-Label PDF</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-blue-200/70 pt-3">
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={syncExistingOnPlanEdit}
                    onChange={(e) => setSyncExistingOnPlanEdit(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>Also apply updated paper &amp; word limits to existing subscribers on this plan</span>
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingPlan(null)}
                    className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-md bg-slate-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                  >
                    Save All Plan Changes
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-5">
            {adminState.plans.map((plan) => (
              <div
                key={plan.id}
                className={`flex flex-col justify-between rounded-lg border bg-white p-5 ${
                  plan.isActive ? 'border-slate-200' : 'border-amber-200 bg-amber-50/20'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-base font-semibold text-slate-900">{plan.name}</h3>
                    {!plan.isActive && (
                      <span className="text-[11px] font-medium text-amber-700">Hidden</span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{plan.targetAudience}</p>

                  <div className="mt-4 flex items-baseline gap-1">
                    <span className="font-mono text-2xl font-bold tabular-nums text-slate-900">
                      {sym}{plan.monthlyPrice}
                    </span>
                    <span className="text-xs text-slate-500">/ {plan.durationDays}d</span>
                  </div>
                  <div className="text-xs text-slate-500 tabular-nums">
                    or {sym}{plan.annualPrice} / year
                  </div>

                  <dl className="mt-4 space-y-2 border-t border-slate-100 pt-4 text-xs">
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Papers Quota</dt>
                      <dd className="font-mono font-medium tabular-nums text-slate-900">
                        {(plan.maxPapersQuota ?? 0).toLocaleString()}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Word Quota</dt>
                      <dd className="font-mono font-medium tabular-nums text-slate-900">
                        {plan.monthlyWordQuota.toLocaleString()}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Max / Paper</dt>
                      <dd className="font-mono font-medium tabular-nums text-slate-900">
                        {(plan.maxWordsPerDocument ?? 25000).toLocaleString()} w
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Validity</dt>
                      <dd className="font-mono font-medium tabular-nums text-slate-900">{plan.durationDays} days</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Max File Upload</dt>
                      <dd className="font-mono font-medium tabular-nums text-slate-900">{plan.maxFileSizeMb} MB</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">User Seats</dt>
                      <dd className="font-mono font-medium tabular-nums text-slate-900">{plan.seatsIncluded}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">AI Detection</dt>
                      <dd className="font-medium text-slate-900">{plan.aiDetectionIncluded ? 'Included' : 'No'}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Live Web Search</dt>
                      <dd className="font-medium text-slate-900">{plan.webSearchIncluded ? 'Included' : 'No'}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Bulk Upload</dt>
                      <dd className="font-medium text-slate-900">{plan.bulkUploadIncluded ? 'Included' : 'No'}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Grammar Check</dt>
                      <dd className="font-medium text-slate-900">{plan.grammarCheckIncluded ? 'Included' : 'Add-on'}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Plagiarism Remover</dt>
                      <dd className="font-medium text-slate-900">
                        {plan.plagiarismRemoverIncluded !== false ? 'Included' : 'No'}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">AI Remover</dt>
                      <dd className="font-medium text-slate-900">
                        {plan.aiRemoverIncluded !== false ? 'Included' : 'No'}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">PDF Export</dt>
                      <dd className="font-medium text-slate-900">{plan.pdfExportIncluded ? 'Included' : 'No'}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">White-Label PDF</dt>
                      <dd className="font-medium text-slate-900">{plan.whiteLabelPdfIncluded ? 'Included' : 'No'}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">REST API Access</dt>
                      <dd className="font-medium text-slate-900">{plan.apiAccessIncluded ? 'Enabled' : 'No'}</dd>
                    </div>
                  </dl>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPlan({ ...plan });
                      setShowNewPlan(false);
                    }}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit Plan
                  </button>
                  {confirmDeletePlanId === plan.id ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleDeletePlan(plan.id)}
                        className="rounded bg-red-600 px-2 py-1.5 text-[11px] font-medium text-white"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeletePlanId(null)}
                        className="rounded border border-slate-200 px-2 py-1.5 text-[11px] text-slate-600"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeletePlanId(plan.id)}
                      aria-label={`Delete ${plan.name}`}
                      title="Delete plan"
                      className="rounded-md border border-slate-200 p-1.5 text-slate-400 hover:border-red-200 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 5: API KEYS, TAX & WHITE-LABEL SETTINGS */}
      {section === 'settings' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Accounting, Tax & White-Label PDF Branding */}
          <form onSubmit={handleSaveSettings} className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Tax, Currency &amp; White-Label PDF Report Branding
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">White-Label Brand Name (PDF Header)</label>
                <input
                  value={settingsDraft.brandName}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, brandName: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Legal Billing Entity</label>
                <input
                  value={settingsDraft.legalEntityName}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, legalEntityName: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Registered Business Address</label>
                <input
                  value={settingsDraft.companyAddress}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, companyAddress: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Tax Label (GST / VAT / Tax)</label>
                <input
                  value={settingsDraft.taxLabel}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, taxLabel: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Default Tax Rate (%)</label>
                <input
                  type="number"
                  step="0.1"
                  value={settingsDraft.defaultTaxRatePct}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, defaultTaxRatePct: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Company Tax ID / GSTIN</label>
                <input
                  value={settingsDraft.taxIdNumber}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, taxIdNumber: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Billing Currency</label>
                <select
                  value={settingsDraft.currencyCode}
                  onChange={(e) => {
                    const code = e.target.value as PlatformAccountingSettings['currencyCode'];
                    const symMap: Record<typeof code, PlatformAccountingSettings['currencySymbol']> = {
                      USD: '$',
                      INR: '₹',
                      EUR: '€',
                      GBP: '£',
                    };
                    setSettingsDraft({
                      ...settingsDraft,
                      currencyCode: code,
                      currencySymbol: symMap[code],
                    });
                  }}
                  className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
                >
                  <option value="USD">USD ($)</option>
                  <option value="INR">INR (₹)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Invoice Number Prefix</label>
                <input
                  value={settingsDraft.invoicePrefix}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, invoicePrefix: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 font-mono text-xs"
                />
              </div>
            </div>

            <div className="space-y-2 border-t border-slate-100 pt-3 text-xs">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={settingsDraft.stripeWebhookEnabled}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, stripeWebhookEnabled: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-slate-300"
                />
                <span>Enable Stripe Subscription Webhook (/api/v1/webhooks/stripe)</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={settingsDraft.razorpayWebhookEnabled}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, razorpayWebhookEnabled: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-slate-300"
                />
                <span>Enable Razorpay Subscription Webhook (/api/v1/webhooks/razorpay)</span>
              </label>
            </div>

            <button
              type="submit"
              className="rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
            >
              Save Accounting &amp; Branding Config
            </button>
          </form>

          {/* Tenant REST API Keys */}
          <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <KeyRound className="h-4 w-4 text-slate-700" />
              <span>B2B Tenant REST API Keys</span>
            </div>

            <form onSubmit={handleIssueApiKey} className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto]">
              <select
                value={keyTenantId}
                onChange={(e) => setKeyTenantId(e.target.value)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              >
                {adminState.tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.organizationName}
                  </option>
                ))}
              </select>
              <input
                required
                value={keyLabel}
                onChange={(e) => setKeyLabel(e.target.value)}
                placeholder="Key label (e.g. Moodle LTI)"
                className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="whitespace-nowrap rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
              >
                Issue Key
              </button>
            </form>

            {revealedPlainKey && (
              <div className="flex items-center justify-between gap-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                <span className="font-mono break-all">Copy once: {revealedPlainKey}</span>
                <button
                  type="button"
                  onClick={() => navigator.clipboard.writeText(revealedPlainKey)}
                  className="inline-flex shrink-0 items-center gap-1 font-medium underline"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </button>
              </div>
            )}

            <div className="divide-y divide-slate-100 border-t border-slate-100">
              {adminState.apiKeys.map((k) => (
                <div key={k.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                  <div>
                    <div className="font-medium text-slate-900">{k.label}</div>
                    <div className="text-slate-500">
                      {k.organizationName} · <code className="font-mono">{k.maskedKey}</code>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono tabular-nums text-slate-500">{k.requestsCount} calls</span>
                    <button
                      type="button"
                      onClick={() => handleRevokeApiKey(k.id)}
                      aria-label={`Revoke ${k.label}`}
                      className="text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
