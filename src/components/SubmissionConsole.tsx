import React, { useEffect, useState } from 'react';
import { FileStack, FileUp, Globe, Loader2, SearchCheck, ShieldCheck, SpellCheck } from 'lucide-react';
import { SimilarityReport, UserRole } from '../types/report';
import { EffectiveFeatures, SubscriptionPlan, TenantSubscription } from '../types/billing';
import { resolveEffectiveFeatures } from '../utils/featureEntitlements';
import { apiFetch, readJsonSafe } from '../utils/apiClient';

interface SubmissionConsoleProps {
  role: UserRole;
  isAdmin: boolean;
  reports: SimilarityReport[];
  tenants: TenantSubscription[];
  selectedTenantId: string;
  activeTenant: TenantSubscription | null;
  activePlan: SubscriptionPlan | null;
  effectiveFeatures?: EffectiveFeatures;
  prefillDraft?: { title: string; text: string } | null;
  onConsumePrefillDraft?: () => void;
  onSelectTenant: (id: string) => void;
  onChangeRole: (role: UserRole) => void;
  onReportCreated: (report: SimilarityReport, stayInSubmit?: boolean) => void;
}

const SAMPLE_DRAFT = `Modern clinical triage systems increasingly rely on transformer-based language models to synthesize unstructured emergency department intake notes into structured acuity scores. However, deployment in high-stakes hospital environments requires rigorous calibration against demographic drift and transparent uncertainty quantification.

Across metropolitan hospitals, automated prioritization pipelines have demonstrated substantial reductions in emergency wait times. Furthermore, it is worth noting that implementing standardized intake scoring protocols creates a seamless bridge between initial nursing assessments and diagnostic resource allocation.

As recent consensus studies emphasize, "automated triage models must preserve clinician override authority and display calibrated confidence intervals" (Patel et al., 2024).

References
Patel, R., Lindstrom, H., & Okafor, C. (2024). Calibrated Clinical Acuity Scoring in Emergency Medicine.`;

export const SubmissionConsole: React.FC<SubmissionConsoleProps> = ({
  role,
  isAdmin,
  reports,
  tenants,
  selectedTenantId,
  activeTenant,
  activePlan,
  effectiveFeatures,
  prefillDraft,
  onConsumePrefillDraft,
  onSelectTenant,
  onChangeRole,
  onReportCreated,
}) => {
  const features = effectiveFeatures ?? resolveEffectiveFeatures(activePlan, activeTenant, isAdmin);
  const [title, setTitle] = useState('Clinical Triage Draft — Pre-Submission Audit');
  const [author, setAuthor] = useState(activeTenant?.contactName ?? 'Dr. Sarah Chen');
  const [text, setText] = useState(SAMPLE_DRAFT);
  const [sourceFormat, setSourceFormat] = useState<SimilarityReport['sourceFormat']>('raw_text');
  const [indexInRepository, setIndexInRepository] = useState(true);
  const [includeGrammarCheck, setIncludeGrammarCheck] = useState(false);
  const [languageVariant, setLanguageVariant] = useState('en-US');
  const [enableWebSearch, setEnableWebSearch] = useState(true);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [urlInput, setUrlInput] = useState('');
  const [isParsingFile, setIsParsingFile] = useState(false);
  const [isFetchingUrl, setIsFetchingUrl] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [batchProgress, setBatchProgress] = useState<string | null>(null);
  const [parseNotice, setParseNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!prefillDraft) return;
    setTitle(prefillDraft.title);
    setText(prefillDraft.text);
    setSourceFormat('raw_text');
    setParseNotice('Loaded cleaned manuscript text ready for full plagiarism & AI verification.');
    onConsumePrefillDraft?.();
  }, [prefillDraft, onConsumePrefillDraft]);

  const currentTenant = isAdmin
    ? (tenants.find((t) => t.id === selectedTenantId) ?? activeTenant)
    : activeTenant;
  const remainingWords = currentTenant
    ? Math.max(0, currentTenant.monthlyWordQuota + currentTenant.extraCreditWords - currentTenant.wordsUsedThisCycle)
    : 0;
  const remainingPapers = currentTenant
    ? Math.max(0, currentTenant.maxPapersQuota + currentTenant.extraCreditPapers - currentTenant.papersUsedThisCycle)
    : 0;
  const daysRemaining = currentTenant
    ? Math.max(0, Math.ceil((new Date(currentTenant.currentPeriodEnd).getTime() - Date.now()) / 86400000))
    : 0;

  const fileToBase64 = async (file: File): Promise<string> => {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  };

  const parseUploadedFile = async (file: File) => {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!['docx', 'pdf', 'txt', 'md', 'rtf'].includes(ext)) {
      throw new Error(`Unsupported file type "${file.name}". Upload .docx, .pdf, .rtf, .txt, or .md.`);
    }

    const formData = new FormData();
    formData.append('file', file);
    const res = await apiFetch('/api/parse-file', { method: 'POST', body: formData });
    const contentType = res.headers.get('content-type') || '';

    // If multipart was intercepted by a proxy or returned HTML, automatically retry using JSON base64
    if (!contentType.includes('application/json') && file.size <= 15 * 1024 * 1024) {
      const contentBase64 = await fileToBase64(file);
      const fallbackRes = await apiFetch('/api/parse-file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: file.name, contentBase64 }),
      });
      const fallbackData = await readJsonSafe<Record<string, unknown>>(fallbackRes);
      if (!fallbackRes.ok) {
        throw new Error(String(fallbackData.error || `Failed to extract ${file.name}`));
      }
      return fallbackData as unknown as {
        filename: string;
        title: string;
        sourceFormat: SimilarityReport['sourceFormat'];
        text: string;
        wordCount: number;
        pageCount?: number;
      };
    }

    const data = await readJsonSafe<Record<string, unknown>>(res);
    if (!res.ok) throw new Error(String(data.error || `Failed to extract ${file.name}`));
    return data as unknown as {
      filename: string;
      title: string;
      sourceFormat: SimilarityReport['sourceFormat'];
      text: string;
      wordCount: number;
      pageCount?: number;
    };
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setError(null);
    setParseNotice(null);

    if (files.length === 1) {
      setIsParsingFile(true);
      try {
        const data = await parseUploadedFile(files[0]);
        setTitle(data.title || files[0].name.replace(/\.[^.]+$/, ''));
        setText(data.text);
        setSourceFormat(data.sourceFormat || 'raw_text');
        setParseNotice(
          `Imported ${files[0].name} (${data.wordCount.toLocaleString()} words${
            data.pageCount ? `, ${data.pageCount} pages` : ''
          }).`,
        );
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Unable to parse uploaded file.');
      } finally {
        setIsParsingFile(false);
        e.target.value = '';
      }
      return;
    }

    // Multi-file bulk cross-comparison check!
    setIsSubmitting(true);
    try {
      let lastReport: SimilarityReport | null = null;
      const createdIds: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        setBatchProgress(`Extracting & checking ${i + 1} of ${files.length}: ${f.name}...`);
        const parsed = await parseUploadedFile(f);
        const res = await apiFetch('/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: parsed.title,
            author,
            text: parsed.text,
            sourceFormat: parsed.sourceFormat,
            indexInRepository: true,
            includeGrammarCheck,
            languageVariant,
            enableWebSearch,
            compareAgainstReportIds: [...compareIds, ...createdIds],
            tenantId: currentTenant?.id,
          }),
        });
        const repData = await readJsonSafe<Record<string, unknown>>(res);
        if (!res.ok) throw new Error(String(repData.error || `Analysis failed for ${f.name}`));
        lastReport = repData as unknown as SimilarityReport;
        createdIds.push(lastReport.id);
        onReportCreated(lastReport, i < files.length - 1);
      }
      setParseNotice(`Batch complete: checked ${files.length} papers against repository and each other.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Bulk batch check failed.');
    } finally {
      setBatchProgress(null);
      setIsSubmitting(false);
      e.target.value = '';
    }
  };

  const handleFetchUrl = async () => {
    if (!urlInput.trim()) return;
    setError(null);
    setParseNotice(null);
    setIsFetchingUrl(true);
    try {
      const res = await apiFetch('/api/fetch-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: urlInput.trim() }),
      });
      const data = await readJsonSafe<Record<string, unknown>>(res);
      if (!res.ok) throw new Error(String(data.error || 'Could not extract text from URL.'));
      setTitle(String(data.title || 'Web Article Submission'));
      setText(String(data.text || ''));
      setSourceFormat('url');
      setParseNotice(`Extracted ${Number(data.wordCount ?? 0).toLocaleString()} words from URL.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to fetch URL content.');
    } finally {
      setIsFetchingUrl(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (text.trim().length < 40) {
      setError('Please enter at least 40 characters before running analysis.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await apiFetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          author,
          text,
          sourceFormat,
          indexInRepository,
          includeGrammarCheck,
          languageVariant,
          enableWebSearch,
          compareAgainstReportIds: compareIds,
          tenantId: currentTenant?.id,
        }),
      });
      const data = await readJsonSafe<Record<string, unknown>>(res);
      if (!res.ok) throw new Error(String(data.error || `Server returned ${res.status}`));
      onReportCreated(data as unknown as SimilarityReport);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to analyze document.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const toggleCompareId = (id: string) => {
    setCompareIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Submit Document for Hybrid Analysis
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Checks .docx, .pdf, .rtf, .txt, or URLs using 4-gram shingles, sentence-level fuzzy overlap, Gemini semantic analysis, and live web search.
          </p>
        </div>

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="text-slate-500">Repository Mode:</span>
            <div className="flex rounded-md border border-slate-200 bg-white p-0.5">
              {(['admin', 'instructor', 'student'] as UserRole[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => onChangeRole(r)}
                  className={`whitespace-nowrap rounded px-2.5 py-1 capitalize transition-colors ${
                    role === r ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_350px]">
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="sub-title" className="block text-xs font-medium text-slate-700">
                Document Title
              </label>
              <input
                id="sub-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="sub-author" className="block text-xs font-medium text-slate-700">
                Author / Submitter
              </label>
              <input
                id="sub-author"
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                required
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor="sub-text" className="block text-xs font-medium text-slate-700">
                Document Content
              </label>
              <div className="flex items-center gap-3 text-xs text-slate-500">
                <span className="font-mono uppercase">{sourceFormat}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{wordCount.toLocaleString()} words</span>
              </div>
            </div>
            <textarea
              id="sub-text"
              rows={16}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                if (sourceFormat !== 'raw_text') setSourceFormat('raw_text');
              }}
              placeholder="Paste manuscript text here or import .docx / .pdf / .rtf / .txt files..."
              className="w-full rounded-lg border border-slate-200 bg-white p-4 font-serif text-[15px] leading-relaxed text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          {batchProgress && (
            <div className="flex items-center gap-2 rounded-md border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-900">
              <Loader2 className="h-4 w-4 animate-spin shrink-0" />
              <span>{batchProgress}</span>
            </div>
          )}

          {parseNotice && (
            <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
              {parseNotice}
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
              {error}
            </div>
          )}
        </div>

        <aside className="space-y-4">
          {/* File Importer (Single or Multi-File Batch) */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-center hover:border-slate-400 transition-colors">
              {isParsingFile ? (
                <Loader2 className="h-5 w-5 animate-spin text-slate-600" />
              ) : (
                <FileUp className="h-5 w-5 text-slate-600" />
              )}
              <span className="mt-2 text-xs font-semibold text-slate-900">
                {isParsingFile ? 'Extracting Text...' : 'Import .DOCX, .PDF, .RTF, or .TXT'}
              </span>
              <span className="mt-0.5 text-[11px] text-slate-500">
                {features.bulkUploadIncluded
                  ? 'Select 1 file to edit, or 2+ files to batch cross-check'
                  : 'Single-file upload enabled (Bulk upload locked)'}
              </span>
              <input
                type="file"
                multiple={features.bulkUploadIncluded}
                accept=".docx,.pdf,.txt,.md,.rtf"
                onChange={handleFileChange}
                disabled={isParsingFile || isSubmitting}
                className="hidden"
              />
            </label>

            {/* URL Text Import */}
            <div className="border-t border-slate-100 pt-3">
              <label htmlFor="url-import" className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                <Globe className="h-3.5 w-3.5 text-slate-500" />
                <span>Or Import Webpage URL</span>
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="url-import"
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://example.org/article"
                  className="min-w-0 flex-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleFetchUrl}
                  disabled={isFetchingUrl || !urlInput.trim()}
                  className="shrink-0 whitespace-nowrap rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  {isFetchingUrl ? 'Fetching...' : 'Fetch'}
                </button>
              </div>
            </div>
          </div>

          {/* Live Web Search & Direct Paper-to-Paper Compare */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <SearchCheck className="h-4 w-4 text-slate-600" />
              <span>Detection Scope &amp; Cross-Check</span>
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={enableWebSearch && features.webSearchIncluded}
                onChange={(e) => setEnableWebSearch(e.target.checked)}
                disabled={!features.webSearchIncluded}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900"
              />
              <span>
                Search live internet sources (Google Search grounding)
                {!features.webSearchIncluded && (
                  <span className="ml-1 text-[11px] text-red-700">(Revoked / Not in plan)</span>
                )}
              </span>
            </label>

            {!features.aiDetectionIncluded && (
              <div className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                AI Content Detection is currently disabled for your workspace.
              </div>
            )}

            {reports.length > 0 && (
              <div className="border-t border-slate-100 pt-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-700 mb-1.5">
                  <FileStack className="h-3.5 w-3.5 text-slate-500" />
                  <span>Direct Compare Against Specific Papers ({compareIds.length} pinned)</span>
                </div>
                <div className="max-h-28 overflow-y-auto space-y-1 rounded border border-slate-200 bg-slate-50 p-2">
                  {reports.slice(0, 12).map((r) => (
                    <label key={r.id} className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-700">
                      <input
                        type="checkbox"
                        checked={compareIds.includes(r.id)}
                        onChange={() => toggleCompareId(r.id)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900"
                      />
                      <span className="truncate">{r.title}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Optional Grammatical & Language Checking */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <SpellCheck className="h-4 w-4 text-slate-600" />
              <span>Grammar &amp; Language Check (Optional)</span>
            </div>
            <label className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={includeGrammarCheck && features.grammarCheckIncluded}
                onChange={(e) => setIncludeGrammarCheck(e.target.checked)}
                disabled={!features.grammarCheckIncluded}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
              <span>
                Run optional grammar, spelling, punctuation, citation, and readability check.
                {!features.grammarCheckIncluded && (
                  <span className="ml-1 text-[11px] text-red-700">(Revoked / Not in plan)</span>
                )}
              </span>
            </label>

            {includeGrammarCheck && (
              <div>
                <label htmlFor="lang-variant" className="block text-[11px] font-medium text-slate-600">
                  Language &amp; Style Standard
                </label>
                <select
                  id="lang-variant"
                  value={languageVariant}
                  onChange={(e) => setLanguageVariant(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900"
                >
                  <option value="en-US">English (US Academic)</option>
                  <option value="en-GB">English (UK Academic)</option>
                  <option value="academic-apa">Formal Academic / Scientific</option>
                  <option value="auto">Multilingual Auto-Detect</option>
                </select>
              </div>
            )}
          </div>

          {/* Subscription Quota Summary */}
          {currentTenant && (
            <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-2">
              {isAdmin && tenants.length > 0 ? (
                <>
                  <label htmlFor="tenant-select" className="block text-xs font-semibold text-slate-900">
                    Bill Quota to Subscriber Account
                  </label>
                  <select
                    id="tenant-select"
                    value={currentTenant.id}
                    onChange={(e) => onSelectTenant(e.target.value)}
                    className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900"
                  >
                    {tenants.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.organizationName} ({t.status})
                      </option>
                    ))}
                  </select>
                </>
              ) : (
                <div className="text-xs font-semibold text-slate-900">{currentTenant.organizationName}</div>
              )}
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 tabular-nums">
                <span>{daysRemaining}d left</span>
                <span aria-hidden="true">·</span>
                <span>{remainingPapers} papers left</span>
                <span aria-hidden="true">·</span>
                <span>{remainingWords.toLocaleString()} words left</span>
              </div>
            </div>
          )}

          {/* Repository Privacy */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <ShieldCheck className="h-4 w-4 text-slate-600" />
              <span>Repository Indexing</span>
            </div>
            <label className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={indexInRepository}
                onChange={(e) => setIndexInRepository(e.target.checked)}
                disabled={role === 'student'}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900"
              />
              <span>
                Index paper in private repository so future checks detect overlap against it (uncheck for ephemeral scan).
              </span>
            </label>
          </div>

          <button
            type="submit"
            disabled={isSubmitting || isParsingFile}
            className="flex w-full items-center justify-center gap-2 rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 transition-colors"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Analyzing Document...</span>
              </>
            ) : (
              <span>Run Hybrid Similarity Check</span>
            )}
          </button>
        </aside>
      </form>
    </div>
  );
};
