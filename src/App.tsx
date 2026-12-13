import { useCallback, useEffect, useState } from 'react';
import { ExclusionFilters, SimilarityReport, UserRole } from './types/report';
import {
  EffectiveFeatures,
  Invoice,
  SaasAdminState,
  SubscriptionPlan,
  TenantSubscription,
  UserAccount,
} from './types/billing';
import { resolveEffectiveFeatures } from './utils/featureEntitlements';
import { CalculatedReportMetrics, computeReportMetrics } from './utils/similarityEngine';
import { downloadDetailedReportPdf } from './utils/pdfReportGenerator';
import { apiFetch, setAuthToken } from './utils/apiClient';
import { BrandLogo } from './components/BrandLogo';
import { AuthPages } from './components/AuthPages';
import { AccountSubscriptionPage } from './components/AccountSubscriptionPage';
import { SplitReportViewer } from './components/SplitReportViewer';
import { SubmissionConsole } from './components/SubmissionConsole';
import { PlagiarismRemoverStudio, type StudioPrefill } from './components/PlagiarismRemoverStudio';
import { RepositoryManager } from './components/RepositoryManager';
import { AccountingAdminModule } from './components/AccountingAdminModule';
import { ComplianceAndCode } from './components/ComplianceAndCode';
import { SiteFooter } from './components/SiteFooter';
import { IntegrityLockScreen, useAttributionWatchdog } from './components/IntegrityLockScreen';

type WorkspaceView = 'viewer' | 'submit' | 'studio' | 'repository' | 'account' | 'admin' | 'compliance';

export default function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [user, setUser] = useState<UserAccount | null>(null);
  const [activeTenant, setActiveTenant] = useState<TenantSubscription | null>(null);
  const [activePlan, setActivePlan] = useState<SubscriptionPlan | null>(null);
  const [effectiveFeatures, setEffectiveFeatures] = useState<EffectiveFeatures | null>(null);
  const [allPlans, setAllPlans] = useState<SubscriptionPlan[]>([]);
  const [myInvoices, setMyInvoices] = useState<Invoice[]>([]);
  const [brandName, setBrandName] = useState('SourceTrace');
  const [currencySymbol, setCurrencySymbol] = useState('$');

  const [reports, setReports] = useState<SimilarityReport[]>([]);
  const [activeReportId, setActiveReportId] = useState<string>('');
  const [view, setView] = useState<WorkspaceView>('viewer');
  const [role, setRole] = useState<UserRole>('instructor');
  const [adminState, setAdminState] = useState<SaasAdminState | null>(null);
  const [selectedTenantId, setSelectedTenantId] = useState<string>('ten-northbridge');
  const [studioPrefill, setStudioPrefill] = useState<StudioPrefill | null>(null);
  const [scannerPrefill, setScannerPrefill] = useState<{ title: string; text: string } | null>(null);
  const [manualLockdown, setManualLockdown] = useState<string | null>(null);
  const watchdogFailure = useAttributionWatchdog(authChecked);
  const integrityFailure = manualLockdown ?? watchdogFailure;

  const [filters, setFilters] = useState<ExclusionFilters>({
    excludeQuotes: false,
    excludeBibliography: false,
    minWords: 0,
    excludedDomains: [],
    excludedSourceGroups: [],
  });

  const loadWorkspaceData = useCallback(async (loggedInUser?: UserAccount | null) => {
    const currentUser = loggedInUser ?? user;
    if (!currentUser) return;

    const reqs: Array<Promise<Response>> = [
      apiFetch('/api/reports'),
      apiFetch('/api/auth/me'),
      fetch('/api/plans'),
    ];
    if (currentUser.role === 'admin') {
      reqs.push(apiFetch('/api/admin/state'));
    }

    const [repRes, meRes, plansRes, admRes] = await Promise.all(reqs);

    if (repRes.ok) {
      const repData = await repRes.json();
      const nextReports: SimilarityReport[] = Array.isArray(repData.reports) ? repData.reports : [];
      setReports(nextReports);
      setActiveReportId((prev) =>
        nextReports.some((r) => r.id === prev) ? prev : (nextReports[0]?.id ?? ''),
      );
    }

    if (meRes.ok) {
      const meData = await meRes.json();
      if (meData.user) setUser(meData.user);
      setActiveTenant(meData.tenant ?? null);
      setActivePlan(meData.plan ?? null);
      setEffectiveFeatures(meData.effectiveFeatures ?? null);
      setMyInvoices(Array.isArray(meData.invoices) ? meData.invoices : []);
      if (meData.brandName) setBrandName(meData.brandName);
      if (meData.currencySymbol) setCurrencySymbol(meData.currencySymbol);
    }

    if (plansRes.ok) {
      const pData = await plansRes.json();
      if (Array.isArray(pData.plans)) setAllPlans(pData.plans);
    }

    if (admRes && admRes.ok) {
      const admData = (await admRes.json()) as SaasAdminState;
      setAdminState(admData);
      if (admData.tenants.length > 0) {
        setSelectedTenantId((prev) =>
          admData.tenants.some((t) => t.id === prev) ? prev : admData.tenants[0].id,
        );
      }
    }
  }, [user]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [meRes, plansRes] = await Promise.all([
          apiFetch('/api/auth/me'),
          fetch('/api/plans'),
        ]);
        if (plansRes.ok && mounted) {
          const pData = await plansRes.json();
          if (Array.isArray(pData.plans)) setAllPlans(pData.plans);
          if (pData.brandName) setBrandName(pData.brandName);
          if (pData.currencySymbol) setCurrencySymbol(pData.currencySymbol);
        }
        if (meRes.ok && mounted) {
          const meData = await meRes.json();
          setUser(meData.user);
          setRole(meData.user.role === 'admin' ? 'admin' : 'instructor');
          setActiveTenant(meData.tenant ?? null);
          setActivePlan(meData.plan ?? null);
          setEffectiveFeatures(meData.effectiveFeatures ?? null);
          setMyInvoices(Array.isArray(meData.invoices) ? meData.invoices : []);
          await loadWorkspaceData(meData.user);
        }
      } catch {
        // Unauthenticated fallback
      } finally {
        if (mounted) setAuthChecked(true);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const handleAuthenticated = async (payload: {
    user: UserAccount;
    tenant?: TenantSubscription;
    plan?: SubscriptionPlan;
    effectiveFeatures?: EffectiveFeatures;
  }) => {
    setUser(payload.user);
    setRole(payload.user.role === 'admin' ? 'admin' : 'instructor');
    setActiveTenant(payload.tenant ?? null);
    setActivePlan(payload.plan ?? null);
    setEffectiveFeatures(payload.effectiveFeatures ?? null);
    setView('submit');
    await loadWorkspaceData(payload.user);
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors on sign out
    }
    setAuthToken(null);
    setUser(null);
    setActiveTenant(null);
    setActivePlan(null);
    setEffectiveFeatures(null);
    setAdminState(null);
    setReports([]);
    setMyInvoices([]);
    setActiveReportId('');
    setView('viewer');
  };

  if (integrityFailure) {
    return <IntegrityLockScreen reason={integrityFailure} />;
  }

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Verifying session...
      </div>
    );
  }

  if (!user) {
    return <AuthPages onAuthenticated={(payload) => void handleAuthenticated(payload)} />;
  }

  const isAdmin = user.role === 'admin';
  const resolvedFeatures =
    effectiveFeatures ?? resolveEffectiveFeatures(activePlan, activeTenant, isAdmin);
  const activeReport = reports.find((r) => r.id === activeReportId) ?? reports[0];

  const handleExportPdf = (rep?: SimilarityReport, metrics?: CalculatedReportMetrics) => {
    const target = rep ?? activeReport;
    if (!target) return;
    const computed = metrics ?? computeReportMetrics(target, filters);
    downloadDetailedReportPdf(target, computed, filters, adminState?.settings.brandName || brandName);

    void apiFetch('/api/admin/audit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        actor: user.email,
        action: 'PDF_REPORT_EXPORTED',
        target: target.digitalReceiptId,
        detail: `Exported detailed plagiarism PDF report for "${target.title}".`,
      }),
    }).then(() => loadWorkspaceData(user));
  };

  const handleReportCreated = (newReport: SimilarityReport, stayInSubmit?: boolean) => {
    setReports((prev) => [newReport, ...prev]);
    setActiveReportId(newReport.id);
    if (!stayInSubmit) {
      setView('viewer');
    }
    void loadWorkspaceData(user);
  };

  const handleReportUpdated = (updated: SimilarityReport) => {
    setReports((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    void loadWorkspaceData(user);
  };

  const handleToggleIndex = async (id: string) => {
    setReports((prev) =>
      prev.map((r) => (r.id === id ? { ...r, indexInRepository: !r.indexInRepository } : r)),
    );
    await apiFetch(`/api/reports/${id}/toggle-index`, { method: 'POST' });
    void loadWorkspaceData(user);
  };

  const handleDeleteReport = async (id: string) => {
    setReports((prev) => {
      const next = prev.filter((r) => r.id !== id);
      if (activeReportId === id) {
        setActiveReportId(next[0]?.id ?? '');
      }
      return next;
    });
    await apiFetch(`/api/reports/${id}`, { method: 'DELETE' });
    void loadWorkspaceData(user);
  };

  const handleUnindexAll = async () => {
    await apiFetch('/api/repository?mode=unindex', { method: 'DELETE' });
    await loadWorkspaceData(user);
  };

  const handlePurgeRepository = async () => {
    await apiFetch('/api/repository?mode=purge', { method: 'DELETE' });
    setReports([]);
    setActiveReportId('');
    await loadWorkspaceData(user);
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      {/* Three-Zone Top Bar */}
      <header className="no-print sticky top-0 z-30 flex items-center justify-between gap-6 border-b border-slate-200 bg-white px-6 py-2.5">
        <a
          href="#viewer"
          onClick={(e) => {
            e.preventDefault();
            setView('viewer');
          }}
          className="whitespace-nowrap shrink-0"
        >
          <BrandLogo compact showTagline />
        </a>

        <nav className="flex items-center gap-6 overflow-x-auto text-sm font-medium text-slate-600" aria-label="Primary">
          <button
            type="button"
            onClick={() => setView('viewer')}
            className={`whitespace-nowrap shrink-0 transition-colors ${
              view === 'viewer' ? 'text-slate-900 underline decoration-2 underline-offset-8' : 'hover:text-slate-900'
            }`}
          >
            Report Viewer
          </button>
          <button
            type="button"
            onClick={() => setView('submit')}
            className={`whitespace-nowrap shrink-0 transition-colors ${
              view === 'submit' ? 'text-slate-900 underline decoration-2 underline-offset-8' : 'hover:text-slate-900'
            }`}
          >
            Submit Check
          </button>
          <button
            type="button"
            onClick={() => setView('studio')}
            className={`whitespace-nowrap shrink-0 transition-colors ${
              view === 'studio' ? 'text-slate-900 underline decoration-2 underline-offset-8' : 'hover:text-slate-900'
            }`}
          >
            Remover &amp; Grammar
          </button>
          <button
            type="button"
            onClick={() => setView('repository')}
            className={`whitespace-nowrap shrink-0 transition-colors ${
              view === 'repository' ? 'text-slate-900 underline decoration-2 underline-offset-8' : 'hover:text-slate-900'
            }`}
          >
            Repository
          </button>
          {!isAdmin && (
            <button
              type="button"
              onClick={() => setView('account')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                view === 'account' ? 'text-slate-900 underline decoration-2 underline-offset-8' : 'hover:text-slate-900'
              }`}
            >
              Account &amp; Plan
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={() => setView('admin')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                view === 'admin' ? 'text-slate-900 underline decoration-2 underline-offset-8' : 'hover:text-slate-900'
              }`}
            >
              Admin &amp; Billing
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={() => setView('compliance')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                view === 'compliance' ? 'text-slate-900 underline decoration-2 underline-offset-8' : 'hover:text-slate-900'
              }`}
            >
              Deploy &amp; Code
            </button>
          )}
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
          >
            Sign Out
          </button>
        </div>
      </header>

      <main className="flex-1">
        {view === 'viewer' && (
          reports.length > 0 ? (
            <SplitReportViewer
              reports={reports}
              activeReportId={activeReportId}
              onSelectReport={setActiveReportId}
              filters={filters}
              onChangeFilters={setFilters}
              effectiveFeatures={resolvedFeatures}
              onExportPdf={(rep, metrics) => handleExportPdf(rep, metrics)}
              onReportUpdated={handleReportUpdated}
              onOpenInRemover={(rep) => {
                setStudioPrefill({
                  reportId: rep.id,
                  title: rep.title,
                  text: rep.extractedText,
                  mode: 'hybrid_full_clean',
                  flaggedExcerpts: [
                    ...rep.matches.map((m) => m.submittedExcerpt),
                    ...rep.aiWriting.markers.map((m) => m.text),
                  ].slice(0, 12),
                });
                setView('studio');
              }}
            />
          ) : (
            <div className="mx-auto max-w-2xl px-6 py-16 text-center space-y-4">
              <h1 className="text-xl font-semibold text-slate-900">No Reports in Your Repository Yet</h1>
              <p className="text-sm text-slate-600">
                Upload a `.docx`, `.pdf`, `.rtf`, `.txt` file or paste paper text to generate a full similarity, AI-content, and grammar report.
              </p>
              <button
                type="button"
                onClick={() => setView('submit')}
                className="rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
              >
                Check Your First Paper
              </button>
            </div>
          )
        )}

        {view === 'submit' && (
          <SubmissionConsole
            role={role}
            isAdmin={isAdmin}
            reports={reports}
            tenants={adminState?.tenants ?? (activeTenant ? [activeTenant] : [])}
            selectedTenantId={selectedTenantId}
            activeTenant={activeTenant}
            activePlan={activePlan}
            effectiveFeatures={resolvedFeatures}
            prefillDraft={scannerPrefill}
            onConsumePrefillDraft={() => setScannerPrefill(null)}
            onSelectTenant={setSelectedTenantId}
            onChangeRole={setRole}
            onReportCreated={handleReportCreated}
          />
        )}

        {view === 'studio' && (
          <PlagiarismRemoverStudio
            reports={reports}
            activePlan={activePlan}
            effectiveFeatures={resolvedFeatures}
            brandName={adminState?.settings.brandName || brandName}
            prefill={studioPrefill}
            onConsumePrefill={() => setStudioPrefill(null)}
            onSendToScanner={(payload) => {
              setScannerPrefill(payload);
              setView('submit');
            }}
          />
        )}

        {view === 'repository' && (
          <RepositoryManager
            reports={reports}
            role={role}
            isAdmin={isAdmin}
            filters={filters}
            effectiveFeatures={resolvedFeatures}
            onOpenReport={(id) => {
              setActiveReportId(id);
              setView('viewer');
            }}
            onToggleIndex={handleToggleIndex}
            onDeleteReport={handleDeleteReport}
            onUnindexAll={handleUnindexAll}
            onPurgeRepository={handlePurgeRepository}
            onExportPdf={(rep, metrics) => handleExportPdf(rep, metrics)}
          />
        )}

        {view === 'account' && (
          <AccountSubscriptionPage
            user={user}
            tenant={activeTenant}
            plan={activePlan}
            effectiveFeatures={resolvedFeatures}
            allPlans={allPlans}
            invoices={myInvoices}
            currencySymbol={currencySymbol}
            brandName={brandName}
            onUpdated={() => loadWorkspaceData(user)}
            onLogout={handleLogout}
          />
        )}

        {view === 'admin' && isAdmin && (
          adminState ? (
            <AccountingAdminModule
              adminState={adminState}
              currentUserId={user.id}
              onRefresh={() => loadWorkspaceData(user)}
            />
          ) : (
            <div className="mx-auto max-w-xl px-6 py-16 text-center space-y-3">
              <div className="text-sm font-medium text-slate-700">Loading Admin &amp; Accounting console...</div>
              <button
                type="button"
                onClick={() => void loadWorkspaceData(user)}
                className="rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
              >
                Retry Loading Console
              </button>
            </div>
          )
        )}

        {view === 'compliance' && isAdmin && <ComplianceAndCode />}
      </main>
      <SiteFooter
        brandName={adminState?.settings.brandName || brandName}
        onIntegrityViolation={(reason) => setManualLockdown(reason)}
      />
    </div>
  );
}
