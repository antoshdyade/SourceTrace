import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  EyeOff,
  FileDown,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { ExclusionFilters, SimilarityReport, UserRole } from '../types/report';
import { EffectiveFeatures } from '../types/billing';
import { CalculatedReportMetrics, computeReportMetrics } from '../utils/similarityEngine';

interface RepositoryManagerProps {
  reports: SimilarityReport[];
  role: UserRole;
  isAdmin: boolean;
  filters: ExclusionFilters;
  effectiveFeatures?: EffectiveFeatures;
  onOpenReport: (id: string) => void;
  onToggleIndex: (id: string) => void;
  onDeleteReport: (id: string) => void;
  onUnindexAll: () => Promise<void>;
  onPurgeRepository: () => Promise<void>;
  onExportPdf: (report: SimilarityReport, metrics: CalculatedReportMetrics) => void;
}

export const RepositoryManager: React.FC<RepositoryManagerProps> = ({
  reports,
  role,
  isAdmin,
  filters,
  effectiveFeatures,
  onOpenReport,
  onToggleIndex,
  onDeleteReport,
  onUnindexAll,
  onPurgeRepository,
  onExportPdf,
}) => {
  const canExportPdf = !effectiveFeatures || effectiveFeatures.pdfExportIncluded;
  const [query, setQuery] = useState('');
  const [receiptQuery, setReceiptQuery] = useState('');
  const [verifiedMatch, setVerifiedMatch] = useState<SimilarityReport | null | 'not_found'>(null);
  const [confirmAction, setConfirmAction] = useState<'unindex' | 'purge' | null>(null);
  const [repoBusy, setRepoBusy] = useState(false);

  const filtered = reports.filter((r) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      r.title.toLowerCase().includes(q) ||
      r.author.toLowerCase().includes(q) ||
      r.digitalReceiptId.toLowerCase().includes(q)
    );
  });

  const indexedCount = reports.filter((r) => r.indexInRepository).length;

  const handleVerifyReceipt = (e: React.FormEvent) => {
    e.preventDefault();
    const q = receiptQuery.trim().toLowerCase();
    if (!q) return;
    const hit = reports.find(
      (r) => r.digitalReceiptId.toLowerCase() === q || r.digitalReceiptId.toLowerCase().startsWith(q),
    );
    setVerifiedMatch(hit ?? 'not_found');
  };

  const executeRepoAction = async () => {
    if (!confirmAction) return;
    setRepoBusy(true);
    try {
      if (confirmAction === 'unindex') {
        await onUnindexAll();
      } else {
        await onPurgeRepository();
      }
      setConfirmAction(null);
    } finally {
      setRepoBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Submission Queue &amp; Document Repository
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage indexed comparison papers ({indexedCount} indexed · {reports.length} total), download PDF reports, or clear your repository.
            {isAdmin ? ' Admin view active.' : ` Role: ${role}.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search title, author, or receipt ID..."
            className="w-64 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
          />
          {reports.length > 0 && (
            <>
              <button
                type="button"
                disabled={indexedCount === 0 || repoBusy}
                onClick={() => setConfirmAction('unindex')}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
              >
                <EyeOff className="h-3.5 w-3.5" />
                Unindex All
              </button>
              <button
                type="button"
                disabled={repoBusy}
                onClick={() => setConfirmAction('purge')}
                className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-50 whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Repository
              </button>
            </>
          )}
        </div>
      </div>

      {confirmAction && (
        <div
          role="alertdialog"
          aria-label="Confirm repository action"
          className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <div>
              <div className="font-semibold">
                {confirmAction === 'purge'
                  ? `Permanently delete all ${reports.length} document(s) from your repository?`
                  : `Convert all ${indexedCount} indexed paper(s) to ephemeral/private mode?`}
              </div>
              <p className="mt-0.5 text-red-700">
                {confirmAction === 'purge'
                  ? 'This deletes all stored paper texts, matched excerpts, and reports in your workspace so they will never be matched again. This cannot be undone.'
                  : 'Your existing reports remain viewable, but future checks will not match against them.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={repoBusy}
              onClick={() => setConfirmAction(null)}
              className="rounded-md border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={repoBusy}
              onClick={() => void executeRepoAction()}
              className="rounded-md bg-red-600 px-3 py-1.5 font-medium text-white hover:bg-red-700 disabled:opacity-60"
            >
              {repoBusy
                ? 'Processing...'
                : confirmAction === 'purge'
                  ? 'Confirm Delete Repository'
                  : 'Confirm Unindex All'}
            </button>
          </div>
        </div>
      )}

      {/* Standard SaaS Digital Receipt Authenticity Verifier */}
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <form onSubmit={handleVerifyReceipt} className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
            <ShieldCheck className="h-4 w-4 text-slate-700" />
            <span>Digital Receipt Authenticity Verifier</span>
          </div>
          <div className="flex flex-1 max-w-md items-center gap-2">
            <input
              type="text"
              value={receiptQuery}
              onChange={(e) => {
                setReceiptQuery(e.target.value);
                if (verifiedMatch) setVerifiedMatch(null);
              }}
              placeholder="Paste full or prefix Digital Receipt UUID (e.g. 8f3c91a4)..."
              className="flex-1 rounded-md border border-slate-200 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
            <button
              type="submit"
              className="whitespace-nowrap rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              Verify Receipt
            </button>
          </div>
        </form>

        {verifiedMatch && verifiedMatch !== 'not_found' && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs text-emerald-800">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>
                Verified Authentic: <strong>{verifiedMatch.title}</strong> by {verifiedMatch.author} · Submitted{' '}
                {new Date(verifiedMatch.submittedAt).toLocaleString()} ({verifiedMatch.wordCount} words)
              </span>
            </div>
            <button
              type="button"
              onClick={() => onOpenReport(verifiedMatch.id)}
              className="font-medium text-slate-900 underline"
            >
              Inspect Report
            </button>
          </div>
        )}
        {verifiedMatch === 'not_found' && (
          <div className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-3 text-xs text-red-700">
            <XCircle className="h-4 w-4 text-red-600 shrink-0" />
            <span>No submission record found matching that Digital Receipt UUID.</span>
          </div>
        )}
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
              <th className="px-4 py-3">Document &amp; Receipt ID</th>
              <th className="px-4 py-3">Author</th>
              <th className="px-4 py-3">Repository</th>
              <th className="px-4 py-3 text-right">Words</th>
              <th className="px-4 py-3 text-right">Similarity</th>
              <th className="px-4 py-3 text-right">AI Prob.</th>
              <th className="px-4 py-3 text-right">Grammar</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-500">
                  {reports.length === 0
                    ? 'Your repository is empty. Upload or paste a paper in Submit Check to begin.'
                    : 'No submissions match your search filter.'}
                </td>
              </tr>
            ) : (
              filtered.map((rep) => {
                const metrics = computeReportMetrics(rep, filters);
                return (
                  <tr key={rep.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{rep.title}</div>
                      <div className="mt-0.5 font-mono text-xs tabular-nums text-slate-500">
                        {rep.digitalReceiptId} · {rep.sourceFormat.toUpperCase()}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{rep.author}</td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => onToggleIndex(rep.id)}
                        className="text-xs font-medium text-slate-700 underline-offset-2 hover:underline"
                      >
                        {rep.indexInRepository ? 'Indexed (Permanent)' : 'Ephemeral (Private)'}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700">
                      {rep.wordCount.toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-sm font-semibold tabular-nums text-slate-900">
                      {metrics.overallPct}%
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-sm font-semibold tabular-nums text-violet-700">
                      {rep.aiWriting.probabilityPct}%
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700">
                      {rep.grammarCheckEnabled && rep.grammarScore !== null && rep.grammarScore !== undefined
                        ? `${rep.grammarScore}/100`
                        : 'Skipped'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-3">
                        {canExportPdf && (
                          <button
                            type="button"
                            onClick={() => onExportPdf(rep, metrics)}
                            title="Download PDF Report"
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap"
                          >
                            <FileDown className="h-3.5 w-3.5" />
                            PDF
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenReport(rep.id)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline whitespace-nowrap"
                        >
                          Open <ExternalLink className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteReport(rep.id)}
                          aria-label={`Delete ${rep.title}`}
                          title="Delete paper from repository"
                          className="text-slate-400 hover:text-red-600 transition-colors"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
