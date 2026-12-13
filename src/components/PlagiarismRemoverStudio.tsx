import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  FileDown,
  FileUp,
  Loader2,
  RefreshCw,
  ScanSearch,
  ShieldCheck,
  SpellCheck,
  Wand2,
} from 'lucide-react';
import { SimilarityReport } from '../types/report';
import { EffectiveFeatures, SubscriptionPlan } from '../types/billing';
import { resolveEffectiveFeatures } from '../utils/featureEntitlements';
import { apiFetch, readJsonSafe } from '../utils/apiClient';
import { downloadCleanedDocumentPdf } from '../utils/pdfReportGenerator';

export type StudioMode = 'hybrid_full_clean' | 'plagiarism_remover' | 'ai_plagiarism_remover' | 'grammar_checker';

export interface StudioPrefill {
  reportId?: string;
  title?: string;
  text: string;
  mode?: StudioMode;
  flaggedExcerpts?: string[];
}

interface ChangeItem {
  id: string;
  type: string;
  original: string;
  revised: string;
  reason: string;
}

interface RewriteResult {
  mode: StudioMode;
  languageVariant: string;
  originalWordCount: number;
  cleanedWordCount: number;
  cleanedText: string;
  beforeSimilarityPct: number;
  afterSimilarityPct: number;
  rewriteNoveltyPct: number;
  grammarScore: number;
  readabilityGrade: string;
  summaryNotes: string;
  changes: ChangeItem[];
}

interface PlagiarismRemoverStudioProps {
  reports: SimilarityReport[];
  activePlan: SubscriptionPlan | null;
  effectiveFeatures?: EffectiveFeatures;
  brandName: string;
  prefill: StudioPrefill | null;
  onConsumePrefill: () => void;
  onSendToScanner: (payload: { title: string; text: string }) => void;
}

const MODE_META: Array<{ id: StudioMode; label: string; description: string }> = [
  {
    id: 'hybrid_full_clean',
    label: 'Plagiarism + AI + Grammar Clean',
    description: 'Eliminates source overlap, humanizes AI phrasing cadence, and corrects grammar in one pass.',
  },
  {
    id: 'plagiarism_remover',
    label: 'Plagiarism Remover',
    description: 'Rewrites overlapping passages and restructures sentences while preserving citations and facts.',
  },
  {
    id: 'ai_plagiarism_remover',
    label: 'AI Plagiarism Remover',
    description: 'Removes uniform LLM transitions and repetitive syntax to restore natural human burstiness.',
  },
  {
    id: 'grammar_checker',
    label: 'Grammar Checker',
    description: 'Proofreads grammar, spelling, punctuation, and academic readability without altering author voice.',
  },
];

const DEMO_SAMPLE = `Modern clinical triage systems increasingly rely on transformer-based language models to synthesize unstructured emergency department intake notes into structured acuity scores. Furthermore, it is worth noting that implementing standardized intake scoring protocols creates a seamless bridge between initial nursing assessments and diagnostic resource allocation. Consequently, hospitals can achieve optimal throughput while maintain high clinical accuracy across diverse patient populations.`;

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read file contents.'));
    reader.readAsDataURL(file);
  });
}

export const PlagiarismRemoverStudio: React.FC<PlagiarismRemoverStudioProps> = ({
  reports,
  activePlan,
  effectiveFeatures,
  brandName,
  prefill,
  onConsumePrefill,
  onSendToScanner,
}) => {
  const features = effectiveFeatures ?? resolveEffectiveFeatures(activePlan, null, false);
  const isModeDisabled = (id: StudioMode) =>
    (id === 'plagiarism_remover' && !features.plagiarismRemoverIncluded) ||
    (id === 'ai_plagiarism_remover' && !features.aiRemoverIncluded) ||
    (id === 'hybrid_full_clean' &&
      (!features.plagiarismRemoverIncluded ||
        !features.aiRemoverIncluded ||
        !features.grammarCheckIncluded)) ||
    (id === 'grammar_checker' && !features.grammarCheckIncluded);

  const [mode, setMode] = useState<StudioMode>('hybrid_full_clean');
  const [title, setTitle] = useState('Clinical Triage Draft — Integrity Refinement');
  const [inputText, setInputText] = useState(DEMO_SAMPLE);
  const [selectedReportId, setSelectedReportId] = useState('');
  const [flaggedExcerpts, setFlaggedExcerpts] = useState<string[]>([]);
  const [languageVariant, setLanguageVariant] = useState('en-US');
  const [strength, setStrength] = useState<'light' | 'balanced' | 'deep'>('balanced');
  const [preserveCitations, setPreserveCitations] = useState(true);

  const [isParsing, setIsParsing] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [result, setResult] = useState<RewriteResult | null>(null);
  const [editableOutput, setEditableOutput] = useState('');
  const [appliedChangeIds, setAppliedChangeIds] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isModeDisabled(mode)) {
      const firstEnabled = MODE_META.find((m) => !isModeDisabled(m.id));
      if (firstEnabled) setMode(firstEnabled.id);
    }
  }, [features.plagiarismRemoverIncluded, features.aiRemoverIncluded, features.grammarCheckIncluded]);

  useEffect(() => {
    if (!prefill) return;
    setInputText(prefill.text);
    if (prefill.title) setTitle(prefill.title);
    if (prefill.mode && !isModeDisabled(prefill.mode)) setMode(prefill.mode);
    if (prefill.reportId) setSelectedReportId(prefill.reportId);
    setFlaggedExcerpts(prefill.flaggedExcerpts ?? []);
    setResult(null);
    setEditableOutput('');
    setNotice('Loaded manuscript and flagged passages from report.');
    onConsumePrefill();
  }, [prefill, onConsumePrefill]);

  const handleLoadReport = (repId: string) => {
    setSelectedReportId(repId);
    const rep = reports.find((r) => r.id === repId);
    if (!rep) return;
    setTitle(rep.title);
    setInputText(rep.extractedText);
    const spans = [
      ...rep.matches.map((m) => m.submittedExcerpt),
      ...rep.aiWriting.markers.map((m) => m.text),
    ].slice(0, 12);
    setFlaggedExcerpts(spans);
    setResult(null);
    setEditableOutput('');
    setNotice(`Loaded "${rep.title}" with ${spans.length} flagged spans targeted for rewriting.`);
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsParsing(true);
    setError(null);
    setNotice(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      let res = await apiFetch('/api/parse-file', { method: 'POST', body: formData });
      const ct = res.headers.get('content-type') ?? '';
      let parsed: Record<string, unknown>;
      if (ct.includes('application/json')) {
        parsed = await readJsonSafe<Record<string, unknown>>(res);
      } else {
        const contentBase64 = await fileToBase64(file);
        res = await apiFetch('/api/parse-file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filename: file.name, contentBase64 }),
        });
        parsed = await readJsonSafe<Record<string, unknown>>(res);
      }
      if (!res.ok) throw new Error(String(parsed.error || 'Could not parse uploaded file.'));
      setTitle(String(parsed.title || file.name));
      setInputText(String(parsed.text || ''));
      setSelectedReportId('');
      setFlaggedExcerpts([]);
      setResult(null);
      setEditableOutput('');
      setNotice(`Imported ${file.name} (${Number(parsed.wordCount ?? 0).toLocaleString()} words).`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to parse document.');
    } finally {
      setIsParsing(false);
      e.target.value = '';
    }
  };

  const handleRunEngine = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (inputText.trim().length < 25) {
      setError('Please enter at least 25 characters before running the tool.');
      return;
    }

    setIsProcessing(true);
    try {
      const res = await apiFetch('/api/rewrite-and-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          text: inputText,
          mode,
          languageVariant,
          strength,
          preserveCitations,
          sourceReportId: selectedReportId || undefined,
          flaggedExcerpts,
        }),
      });
      const data = await readJsonSafe<RewriteResult & { error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Processing failed.');
      setResult(data);
      setEditableOutput(data.cleanedText);
      setAppliedChangeIds([]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to process manuscript.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleApplySingleFix = (ch: ChangeItem) => {
    if (!ch.original || !ch.revised) return;
    if (inputText.includes(ch.original)) {
      setInputText((prev) => prev.replace(ch.original, ch.revised));
      setAppliedChangeIds((prev) => (prev.includes(ch.id) ? prev : [...prev, ch.id]));
      setNotice(`Applied revision: "${ch.original.slice(0, 40)}" -> "${ch.revised.slice(0, 40)}".`);
    } else {
      setNotice('That span has already been updated or rewritten in the full cleaned output.');
    }
  };

  const handleCopyOutput = async () => {
    const content = editableOutput || result?.cleanedText || '';
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Clipboard access unavailable. Select and copy the cleaned text directly.');
    }
  };

  const handleDownloadTxt = () => {
    const content = editableOutput || result?.cleanedText || '';
    if (!content) return;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(title || 'sourcetrace-cleaned').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadPdf = () => {
    if (!result) return;
    const activeMeta = MODE_META.find((m) => m.id === result.mode) ?? MODE_META[0];
    downloadCleanedDocumentPdf(
      {
        title,
        modeLabel: activeMeta.label,
        languageVariant: result.languageVariant,
        originalText: inputText,
        cleanedText: editableOutput || result.cleanedText,
        beforeSimilarityPct: result.beforeSimilarityPct,
        afterSimilarityPct: result.afterSimilarityPct,
        rewriteNoveltyPct: result.rewriteNoveltyPct,
        grammarScore: result.grammarScore,
        readabilityGrade: result.readabilityGrade,
        summaryNotes: result.summaryNotes,
        changes: result.changes,
      },
      brandName,
    );
  };

  const activeModeMeta = MODE_META.find((m) => m.id === mode) ?? MODE_META[0];
  const inputWordCount = inputText.trim() ? inputText.trim().split(/\s+/).length : 0;
  const outputWordCount = editableOutput.trim() ? editableOutput.trim().split(/\s+/).length : 0;

  return (
    <div className="mx-auto max-w-6xl px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Plagiarism Remover, AI Humanizer &amp; Grammar Checker
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Eliminate source overlap, remove robotic AI writing markers, and fix grammar errors with live before-and-after originality verification.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap">
            {isParsing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileUp className="h-3.5 w-3.5" />}
            <span>Import DOCX / PDF / TXT</span>
            <input
              type="file"
              accept=".docx,.pdf,.rtf,.txt,.md"
              onChange={handleFileImport}
              disabled={isParsing || isProcessing}
              className="hidden"
            />
          </label>

          {reports.length > 0 && (
            <select
              aria-label="Load existing report text"
              value={selectedReportId}
              onChange={(e) => handleLoadReport(e.target.value)}
              className="max-w-[230px] rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700"
            >
              <option value="">Load from Report Repository...</option>
              {reports.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {MODE_META.map((m) => {
          const isSelected = mode === m.id;
          const disabledByPlan = isModeDisabled(m.id);

          return (
            <button
              key={m.id}
              type="button"
              disabled={disabledByPlan}
              onClick={() => setMode(m.id)}
              className={`rounded-lg border p-4 text-left transition-colors ${
                isSelected
                  ? 'border-slate-900 bg-white ring-1 ring-slate-900'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              } ${disabledByPlan ? 'opacity-50 cursor-not-allowed bg-slate-50' : ''}`}
            >
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-900">
                <span>{m.label}</span>
                {disabledByPlan ? (
                  <span className="text-[10px] font-medium text-red-700">Locked</span>
                ) : (
                  isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-slate-900" />
                )}
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">{m.description}</p>
            </button>
          );
        })}
      </div>
      {MODE_META.every((m) => isModeDisabled(m.id)) && (
        <div role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          Plagiarism Remover, AI Remover, and Grammar Checker permissions are currently disabled for your plan or revoked by your administrator.
        </div>
      )}

      {notice && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {error}
        </div>
      )}

      {/* Configuration Strip & Form */}
      <form onSubmit={handleRunEngine} className="space-y-5">
        <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-4">
          <div>
            <label htmlFor="studio-title" className="block text-xs font-medium text-slate-700">
              Document Title
            </label>
            <input
              id="studio-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="studio-lang" className="block text-xs font-medium text-slate-700">
              Language Standard
            </label>
            <select
              id="studio-lang"
              value={languageVariant}
              onChange={(e) => setLanguageVariant(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900"
            >
              <option value="en-US">English (US Academic)</option>
              <option value="en-GB">English (UK Academic)</option>
              <option value="academic-apa">Formal Scientific / APA</option>
              <option value="business-formal">Executive / Business</option>
              <option value="auto">Multilingual Auto-Detect</option>
            </select>
          </div>

          <div>
            <label htmlFor="studio-strength" className="block text-xs font-medium text-slate-700">
              Rewrite Intensity
            </label>
            <select
              id="studio-strength"
              value={strength}
              onChange={(e) => setStrength(e.target.value as 'light' | 'balanced' | 'deep')}
              disabled={mode === 'grammar_checker'}
              className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 disabled:bg-slate-50"
            >
              <option value="light">Light Polish (Preserve Voice)</option>
              <option value="balanced">Balanced Academic Clean</option>
              <option value="deep">Deep Structural Rewrite</option>
            </select>
          </div>

          <div className="flex flex-col justify-end">
            <label className="flex cursor-pointer items-center gap-2 py-1.5 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={preserveCitations}
                onChange={(e) => setPreserveCitations(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-slate-900"
              />
              <span>Preserve citations &amp; data</span>
            </label>
          </div>
        </div>

        {/* Two-Column Original vs Cleaned Workspace */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">Original Draft Input</span>
              <span className="font-mono tabular-nums text-slate-500">
                {inputWordCount.toLocaleString()} words
                {flaggedExcerpts.length > 0 ? ` · ${flaggedExcerpts.length} flagged spans` : ''}
              </span>
            </div>
            <textarea
              rows={15}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Paste text here or import a .docx / .pdf file..."
              className="w-full rounded-md border border-slate-200 bg-slate-50/50 p-3.5 font-serif text-[15px] leading-relaxed text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-slate-500">{activeModeMeta.label}</span>
              <button
                type="submit"
                disabled={isProcessing || isParsing || isModeDisabled(mode)}
                className="inline-flex items-center gap-2 rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Processing...</span>
                  </>
                ) : (
                  <>
                    {mode === 'grammar_checker' ? (
                      <SpellCheck className="h-3.5 w-3.5" />
                    ) : (
                      <Wand2 className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {mode === 'grammar_checker'
                        ? 'Run Grammar Check'
                        : mode === 'ai_plagiarism_remover'
                          ? 'Remove AI Plagiarism'
                          : mode === 'plagiarism_remover'
                            ? 'Remove Plagiarism'
                            : 'Run Full Plagiarism & AI Clean'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">Cleaned &amp; Proofread Output</span>
              <span className="font-mono tabular-nums text-slate-500">
                {outputWordCount > 0 ? `${outputWordCount.toLocaleString()} words` : 'Awaiting run'}
              </span>
            </div>
            <textarea
              rows={15}
              value={editableOutput}
              onChange={(e) => setEditableOutput(e.target.value)}
              placeholder="Processed, plagiarism-free, humanized, and grammar-checked text will appear here..."
              className="w-full rounded-md border border-slate-200 bg-white p-3.5 font-serif text-[15px] leading-relaxed text-slate-900 focus:border-slate-900 focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!editableOutput}
                  onClick={() => void handleCopyOutput()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  disabled={!editableOutput}
                  onClick={handleDownloadTxt}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>TXT</span>
                </button>
                {features.pdfExportIncluded && (
                  <button
                    type="button"
                    disabled={!result}
                    onClick={handleDownloadPdf}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <FileDown className="h-3.5 w-3.5" />
                    <span>Export PDF</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={!editableOutput}
                onClick={() =>
                  onSendToScanner({
                    title: `${title} (Verified Clean)`,
                    text: editableOutput,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
              >
                <ScanSearch className="h-3.5 w-3.5" />
                <span>Re-Scan in Plagiarism Engine</span>
              </button>
            </div>
          </div>
        </div>
      </form>

      {/* Before vs After Verification & Revision Log */}
      {result && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Before Corpus Similarity</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-rose-700">
                {result.beforeSimilarityPct}%
              </div>
              <div className="mt-1 text-xs text-slate-500">Matched against repository</div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">After Cleaning Similarity</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700">
                {result.afterSimilarityPct}%
              </div>
              <div className="mt-1 text-xs text-slate-500">Verified after rewrite</div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Structural Rewrite Novelty</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {result.rewriteNoveltyPct}%
              </div>
              <div className="mt-1 text-xs text-slate-500 tabular-nums">
                {result.originalWordCount}w <ArrowRight className="inline h-3 w-3" /> {result.cleanedWordCount}w
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Grammar Quality Score</span>
                <ShieldCheck className="h-4 w-4 text-slate-400" />
              </div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-blue-700">
                {result.grammarScore}/100
              </div>
              <div className="mt-1 text-xs text-slate-500">{result.readabilityGrade}</div>
            </div>
          </div>

          {result.summaryNotes && (
            <div className="rounded-lg border border-slate-200 bg-white px-5 py-3.5 text-xs leading-relaxed text-slate-700">
              <span className="font-semibold text-slate-900">Processing Summary: </span>
              {result.summaryNotes}
            </div>
          )}

          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
              <span className="text-sm font-semibold text-slate-900">
                Itemized Corrections &amp; Paraphrase Transformations ({result.changes.length})
              </span>
              {result.changes.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setInputText(editableOutput);
                    setAppliedChangeIds(result.changes.map((c) => c.id));
                    setNotice('Replaced input draft with cleaned output.');
                  }}
                  className="inline-flex items-center gap-1.5 rounded border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className="h-3 w-3" />
                  Use Cleaned Text as New Draft
                </button>
              )}
            </div>
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">Original Span</th>
                  <th className="px-4 py-2.5">Revised Span</th>
                  <th className="px-4 py-2.5">Rationale</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.changes.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                      No sentence-level changes logged.
                    </td>
                  </tr>
                ) : (
                  result.changes.map((ch) => {
                    const isApplied = appliedChangeIds.includes(ch.id);
                    return (
                      <tr key={ch.id} className="hover:bg-slate-50/70 align-top">
                        <td className="px-4 py-3 font-medium capitalize text-slate-800 whitespace-nowrap">
                          {ch.type.replace(/_/g, ' ')}
                        </td>
                        <td className="px-4 py-3 text-rose-800 line-through">{ch.original}</td>
                        <td className="px-4 py-3 text-emerald-800 font-medium">{ch.revised}</td>
                        <td className="px-4 py-3 text-slate-600">{ch.reason}</td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={isApplied}
                            onClick={() => handleApplySingleFix(ch)}
                            className="rounded border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            {isApplied ? 'Applied' : 'Apply to Draft'}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
