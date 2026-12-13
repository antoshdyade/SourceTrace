import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  ChevronRight,
  ExternalLink,
  EyeOff,
  FileDown,
  FileText,
  Filter,
  Loader2,
  RotateCcw,
  Sparkles,
  SpellCheck,
  Wand2,
  X,
} from 'lucide-react';
import {
  DocumentAnnotation,
  ExclusionFilters,
  MatchedSource,
  SimilarityReport,
} from '../types/report';
import {
  CalculatedReportMetrics,
  GroupedSourceSummary,
  computeReportMetrics,
} from '../utils/similarityEngine';
import { EffectiveFeatures } from '../types/billing';
import { apiFetch, readJsonSafe } from '../utils/apiClient';

interface SplitReportViewerProps {
  reports: SimilarityReport[];
  activeReportId: string;
  onSelectReport: (id: string) => void;
  filters: ExclusionFilters;
  onChangeFilters: (next: ExclusionFilters) => void;
  effectiveFeatures?: EffectiveFeatures;
  onExportPdf: (report: SimilarityReport, metrics: CalculatedReportMetrics) => void;
  onReportUpdated: (updated: SimilarityReport) => void;
  onOpenInRemover?: (report: SimilarityReport) => void;
}

type InspectorTab = 'matches' | 'filters' | 'ai' | 'grammar';

export const SplitReportViewer: React.FC<SplitReportViewerProps> = ({
  reports,
  activeReportId,
  onSelectReport,
  filters,
  onChangeFilters,
  effectiveFeatures,
  onExportPdf,
  onReportUpdated,
  onOpenInRemover,
}) => {
  const report = reports.find((r) => r.id === activeReportId) ?? reports[0];
  const canUseRemover =
    !effectiveFeatures ||
    effectiveFeatures.plagiarismRemoverIncluded ||
    effectiveFeatures.aiRemoverIncluded ||
    effectiveFeatures.grammarCheckIncluded;
  const canExportPdf = !effectiveFeatures || effectiveFeatures.pdfExportIncluded;
  const canUseGrammar = !effectiveFeatures || effectiveFeatures.grammarCheckIncluded;

  const [activeTab, setActiveTab] = useState<InspectorTab>('matches');
  const [focusedGroupHash, setFocusedGroupHash] = useState<string | null>(null);
  const [focusedSpanId, setFocusedSpanId] = useState<string | null>(null);
  const [focusedAnnotation, setFocusedAnnotation] = useState<DocumentAnnotation | null>(null);
  const [showAiHeatmap, setShowAiHeatmap] = useState(true);
  const [showAnnotations, setShowAnnotations] = useState(true);
  const [domainInput, setDomainInput] = useState('');
  const [grammarLang, setGrammarLang] = useState(report?.languageVariant || 'en-US');
  const [isRunningGrammar, setIsRunningGrammar] = useState(false);
  const [grammarError, setGrammarError] = useState<string | null>(null);

  const spanRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  const annRefs = useRef<Record<string, HTMLSpanElement | null>>({});

  const metrics = useMemo(
    () => (report ? computeReportMetrics(report, filters) : null),
    [report, filters],
  );

  if (!report || !metrics) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-20 text-center">
        <p className="text-base font-medium text-slate-900">No similarity report selected.</p>
        <p className="mt-1 text-sm text-slate-500">Submit a document or pick an existing check from the repository.</p>
      </div>
    );
  }

  const groupMap = new Map<string, GroupedSourceSummary>();
  for (const grp of metrics.groupedSources) {
    groupMap.set(grp.sourceGroupHash, grp);
  }

  const selectedMatch: MatchedSource | null =
    metrics.activeMatches.find((m) => m.id === focusedSpanId) ??
    (focusedGroupHash ? metrics.activeMatches.find((m) => m.sourceGroupHash === focusedGroupHash) ?? null : null);

  const jumpToOffset = (groupHash: string, spanId: string) => {
    setFocusedGroupHash(groupHash);
    setFocusedSpanId(spanId);
    setFocusedAnnotation(null);
    const el = spanRefs.current[spanId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const jumpToAnnotation = (ann: DocumentAnnotation) => {
    setFocusedAnnotation(ann);
    setFocusedGroupHash(null);
    setFocusedSpanId(null);
    const el = annRefs.current[ann.id];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleRunOptionalGrammar = async () => {
    setGrammarError(null);
    setIsRunningGrammar(true);
    try {
      const res = await apiFetch('/api/grammar-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reportId: report.id,
          languageVariant: grammarLang,
        }),
      });
      const data = await readJsonSafe<Record<string, unknown>>(res);
      if (!res.ok) {
        throw new Error(String(data.error || 'Failed to run grammar & language check.'));
      }
      onReportUpdated(data as unknown as SimilarityReport);
      setShowAnnotations(true);
    } catch (err: unknown) {
      setGrammarError(err instanceof Error ? err.message : 'Unable to run grammar check.');
    } finally {
      setIsRunningGrammar(false);
    }
  };

  const handleAddExcludedDomain = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = domainInput.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
    if (!cleaned || filters.excludedDomains.includes(cleaned)) return;
    onChangeFilters({
      ...filters,
      excludedDomains: [...filters.excludedDomains, cleaned],
    });
    setDomainInput('');
  };

  const resetFilters = () => {
    onChangeFilters({
      excludeQuotes: false,
      excludeBibliography: false,
      minWords: 0,
      excludedDomains: [],
      excludedSourceGroups: [],
    });
  };

  const activeFilterCount =
    (filters.excludeQuotes ? 1 : 0) +
    (filters.excludeBibliography ? 1 : 0) +
    (filters.minWords > 0 ? 1 : 0) +
    filters.excludedDomains.length +
    filters.excludedSourceGroups.length;

  const renderDocumentParagraphs = () => {
    const text = report.extractedText;
    const paragraphs = text.split('\n\n');
    let runningOffset = 0;

    return paragraphs.map((para, pIdx) => {
      const paraStart = text.indexOf(para, runningOffset);
      const paraEnd = paraStart + para.length;
      runningOffset = paraEnd;

      const points = new Set<number>([paraStart, paraEnd]);
      for (const m of metrics.activeMatches) {
        if (m.endCharOffset > paraStart && m.startCharOffset < paraEnd) {
          points.add(Math.max(paraStart, m.startCharOffset));
          points.add(Math.min(paraEnd, m.endCharOffset));
        }
      }
      if (showAiHeatmap) {
        for (const ai of report.aiWriting.markers) {
          if (ai.endCharOffset > paraStart && ai.startCharOffset < paraEnd) {
            points.add(Math.max(paraStart, ai.startCharOffset));
            points.add(Math.min(paraEnd, ai.endCharOffset));
          }
        }
      }
      if (showAnnotations) {
        for (const ann of report.annotations) {
          if (ann.endCharOffset > paraStart && ann.startCharOffset < paraEnd) {
            points.add(Math.max(paraStart, ann.startCharOffset));
            points.add(Math.min(paraEnd, ann.endCharOffset));
          }
        }
      }

      const sorted = [...points].sort((a, b) => a - b);
      const isHeading = para.trim().length < 40 && /^(references|bibliography|works cited)$/i.test(para.trim());

      return (
        <p
          key={`${report.id}-p-${pIdx}`}
          className={isHeading ? 'mt-8 mb-3 font-sans text-base font-semibold tracking-tight text-slate-900' : 'mb-5'}
        >
          {sorted.slice(0, -1).map((segStart, sIdx) => {
            const segEnd = sorted[sIdx + 1];
            if (segStart >= segEnd) return null;
            const slice = text.slice(segStart, segEnd);

            const match = metrics.activeMatches.find(
              (m) => m.startCharOffset <= segStart && m.endCharOffset >= segEnd,
            );
            const aiHit =
              showAiHeatmap &&
              report.aiWriting.markers.some((a) => a.startCharOffset <= segStart && a.endCharOffset >= segEnd);
            const annHit =
              showAnnotations
                ? report.annotations.find((a) => a.startCharOffset <= segStart && a.endCharOffset >= segEnd)
                : undefined;

            if (!match && !aiHit && !annHit) {
              return <React.Fragment key={segStart}>{slice}</React.Fragment>;
            }

            const grp = match ? groupMap.get(match.sourceGroupHash) : undefined;
            const isMatchStart = match ? segStart === Math.max(paraStart, match.startCharOffset) : false;
            const isAnnStart = annHit ? segStart === Math.max(paraStart, annHit.startCharOffset) : false;
            const isFocused =
              (match && (focusedSpanId === match.id || focusedGroupHash === match.sourceGroupHash)) ||
              (annHit && focusedAnnotation?.id === annHit.id);

            const classes = [
              'transition-colors rounded-[2px]',
              match
                ? `${grp?.palette.bg ?? 'bg-rose-100'} ${grp?.palette.text ?? 'text-rose-900'} border-b-2 ${
                    grp?.palette.border ?? 'border-rose-500'
                  } cursor-pointer px-0.5`
                : '',
              aiHit ? 'underline decoration-violet-600 decoration-wavy decoration-1 underline-offset-4' : '',
              annHit ? 'underline decoration-amber-600 decoration-dashed decoration-2 underline-offset-4 cursor-pointer' : '',
              isFocused ? 'ring-2 ring-slate-900 ring-offset-1' : '',
            ]
              .filter(Boolean)
              .join(' ');

            return (
              <span
                key={`${segStart}-${segEnd}`}
                ref={(el) => {
                  if (match && isMatchStart && el) {
                    spanRefs.current[match.id] = el;
                  }
                  if (annHit && isAnnStart && el) {
                    annRefs.current[annHit.id] = el;
                  }
                }}
                onClick={() => {
                  if (match) {
                    setFocusedGroupHash(match.sourceGroupHash);
                    setFocusedSpanId(match.id);
                    setFocusedAnnotation(null);
                    setActiveTab('matches');
                  } else if (annHit) {
                    setFocusedAnnotation(annHit);
                    setFocusedGroupHash(null);
                    setFocusedSpanId(null);
                    setActiveTab('grammar');
                  }
                }}
                className={classes}
                title={
                  match
                    ? `[${grp?.indexNumber}] ${match.sourceTitle}`
                    : annHit
                      ? annHit.message
                      : 'AI-writing stylistic signal'
                }
              >
                {slice}
                {match && isMatchStart && grp && (
                  <sup className="ml-0.5 font-sans text-[10px] font-bold text-slate-900 select-none">
                    [{grp.indexNumber}]
                  </sup>
                )}
              </span>
            );
          })}
        </p>
      );
    });
  };

  return (
    <div className="flex flex-col lg:h-[calc(100vh-57px)]">
      {/* Sub-toolbar: Document Switcher & Unboxed Metadata */}
      <div className="no-print flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-2.5">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <label htmlFor="report-selector" className="sr-only">
            Active submission
          </label>
          <select
            id="report-selector"
            value={report.id}
            onChange={(e) => {
              setFocusedGroupHash(null);
              setFocusedSpanId(null);
              setFocusedAnnotation(null);
              onSelectReport(e.target.value);
            }}
            className="max-w-md truncate rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-medium text-slate-900 focus:border-slate-900 focus:outline-none"
          >
            {reports.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>

          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>{report.author}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">Receipt {report.digitalReceiptId.slice(0, 8)}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{report.wordCount} words</span>
            <span aria-hidden="true">·</span>
            <span>{report.indexInRepository ? 'Indexed' : 'Ephemeral'}</span>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 select-none">
            <input
              type="checkbox"
              checked={showAiHeatmap}
              onChange={(e) => setShowAiHeatmap(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-violet-600 focus:ring-violet-500"
            />
            <span className="whitespace-nowrap">AI Heatmap</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 select-none">
            <input
              type="checkbox"
              checked={showAnnotations}
              onChange={(e) => setShowAnnotations(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
            />
            <span className="whitespace-nowrap">Grammar &amp; Citations</span>
          </label>
          {onOpenInRemover && canUseRemover && (
            <button
              type="button"
              onClick={() => onOpenInRemover(report)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 transition-colors"
            >
              <Wand2 className="h-3.5 w-3.5" />
              <span>Remove Plagiarism &amp; AI</span>
            </button>
          )}
          {canExportPdf && (
            <button
              type="button"
              onClick={() => onExportPdf(report, metrics)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <FileDown className="h-3.5 w-3.5" />
              <span>Download PDF Report</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Split-Screen Workspace */}
      <div className="grid flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_420px] lg:overflow-hidden">
        {/* Left Pane: Document Viewer */}
        <section
          aria-label="Submitted Document Text"
          className="flex flex-col overflow-y-auto bg-slate-50 px-4 py-6 sm:px-8 lg:px-12"
        >
          {selectedMatch && (
            <div className="no-print mx-auto mb-6 w-full max-w-[74ch] rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-3">
                <div>
                  <div className="text-xs font-medium text-slate-500">
                    Side-by-Side Comparison · {selectedMatch.detectionMethod.replace('_', ' ')}
                  </div>
                  <h3 className="mt-0.5 text-sm font-semibold text-slate-900">
                    {selectedMatch.sourceTitle}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFocusedSpanId(null);
                    setFocusedGroupHash(null);
                  }}
                  aria-label="Close comparison"
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <div className="mb-1 text-xs font-medium text-slate-500">Submitted Passage</div>
                  <p className="rounded bg-slate-50 p-2.5 font-serif text-xs leading-relaxed text-slate-800">
                    {selectedMatch.submittedExcerpt}
                  </p>
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between text-xs font-medium text-slate-500">
                    <span>Matched Source Excerpt</span>
                    <span className="font-mono tabular-nums text-slate-700">{selectedMatch.similarityScore}% match</span>
                  </div>
                  <p className="rounded bg-slate-50 p-2.5 font-serif text-xs leading-relaxed text-slate-800">
                    {selectedMatch.matchedExcerpt || 'Exact repository overlap matched via 5-gram shingle hash.'}
                  </p>
                </div>
              </div>

              {selectedMatch.aiExplanation && (
                <div className="mt-3 border-t border-slate-100 pt-2.5 text-xs text-slate-600">
                  <span className="font-semibold text-slate-800">Semantic Rationale: </span>
                  {selectedMatch.aiExplanation}
                </div>
              )}
            </div>
          )}

          {/* Paper Surface */}
          <article className="mx-auto w-full max-w-[74ch] rounded-lg border border-slate-200 bg-white px-6 py-8 sm:px-10 sm:py-10">
            <header className="mb-8 border-b border-slate-100 pb-5">
              <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl text-balance">
                {report.title}
              </h1>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>{report.author}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{new Date(report.submittedAt).toLocaleDateString()}</span>
                <span aria-hidden="true">·</span>
                <span className="uppercase font-mono">{report.sourceFormat}</span>
              </div>
            </header>

            <div className="font-serif text-[16px] leading-[1.78] text-slate-800">
              {renderDocumentParagraphs()}
            </div>
          </article>
        </section>

        {/* Right Pane: Similarity Inspector Sidebar */}
        <aside
          aria-label="Similarity Report Inspector"
          className="no-print flex flex-col border-t border-slate-200 bg-white lg:border-t-0 lg:border-l lg:overflow-hidden"
        >
          {/* Scoreboard Summary */}
          <div className="border-b border-slate-200 p-5">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="text-xs font-medium text-slate-500">Overall Similarity</div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span
                    className={`text-3xl font-bold tracking-tight tabular-nums ${
                      metrics.overallPct >= 40
                        ? 'text-red-600'
                        : metrics.overallPct >= 15
                          ? 'text-amber-600'
                          : 'text-emerald-600'
                    }`}
                  >
                    {metrics.overallPct}%
                  </span>
                  <span className="text-xs text-slate-500">
                    {metrics.overallPct >= 40 ? 'High overlap' : metrics.overallPct >= 15 ? 'Review' : 'Low'}
                  </span>
                </div>
              </div>

              <div>
                <div className="text-xs font-medium text-slate-500">AI Writing Probability</div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-3xl font-bold tracking-tight tabular-nums text-violet-700">
                    {report.aiWriting.probabilityPct}%
                  </span>
                  <span className="text-xs capitalize text-slate-500">
                    {report.aiWriting.confidence} conf.
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-xs">
              <div>
                <div className="text-slate-500">Internet</div>
                <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900">
                  {metrics.internetPct}%
                </div>
              </div>
              <div>
                <div className="text-slate-500">Publications</div>
                <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900">
                  {metrics.publicationsPct}%
                </div>
              </div>
              <div>
                <div className="text-slate-500">Repository</div>
                <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900">
                  {metrics.repositoryPct}%
                </div>
              </div>
            </div>
          </div>

          {/* Segmented Inspector Tabs */}
          <div className="grid grid-cols-4 border-b border-slate-200 bg-slate-50 p-1 text-xs font-medium" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'matches'}
              onClick={() => setActiveTab('matches')}
              className={`rounded py-2 px-1 text-center whitespace-nowrap transition-colors ${
                activeTab === 'matches' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Matches ({metrics.groupedSources.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'filters'}
              onClick={() => setActiveTab('filters')}
              className={`rounded py-2 px-1 text-center whitespace-nowrap transition-colors ${
                activeTab === 'filters' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'ai'}
              onClick={() => setActiveTab('ai')}
              className={`rounded py-2 px-1 text-center whitespace-nowrap transition-colors ${
                activeTab === 'ai' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              AI ({report.aiWriting.markers.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'grammar'}
              onClick={() => setActiveTab('grammar')}
              className={`rounded py-2 px-1 text-center whitespace-nowrap transition-colors ${
                activeTab === 'grammar' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Grammar ({report.annotations.length})
            </button>
          </div>

          {/* Tab Panels */}
          <div className="flex-1 overflow-y-auto p-4">
            {activeTab === 'matches' && (
              <div className="space-y-3">
                {metrics.groupedSources.length === 0 ? (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-5 text-center">
                    <Check className="mx-auto h-5 w-5 text-emerald-600" />
                    <p className="mt-2 text-sm font-medium text-slate-900">No active matches</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {activeFilterCount > 0
                        ? 'All matched spans are currently excluded by your active filter rules.'
                        : 'No lexical or semantic overlap detected.'}
                    </p>
                    {activeFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Reset Exclusions
                      </button>
                    )}
                  </div>
                ) : (
                  metrics.groupedSources.map((grp) => {
                    const isFocused = focusedGroupHash === grp.sourceGroupHash;
                    return (
                      <div
                        key={grp.sourceGroupHash}
                        onClick={() => jumpToOffset(grp.sourceGroupHash, grp.spans[0].id)}
                        className={`cursor-pointer rounded-lg border p-3.5 transition-colors ${
                          isFocused
                            ? 'border-slate-900 bg-slate-50'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <span
                              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded text-[11px] font-bold text-white tabular-nums ${grp.palette.badgeBg}`}
                            >
                              {grp.indexNumber}
                            </span>
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-slate-900 leading-snug">
                                {grp.representative.sourceTitle}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                                <span className="capitalize">{grp.representative.sourceType.replace('_', ' ')}</span>
                                <span aria-hidden="true">·</span>
                                <span className="truncate max-w-[170px]">
                                  {grp.representative.sourceDomain ?? 'internal'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">{grp.totalMatchedWords} words</span>
                              </div>
                            </div>
                          </div>
                          <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-slate-900">
                            {grp.coveragePct}%
                          </span>
                        </div>

                        {grp.representative.aiExplanation && (
                          <p className="mt-2.5 border-t border-slate-100 pt-2 text-xs leading-relaxed text-slate-600">
                            {grp.representative.aiExplanation}
                          </p>
                        )}

                        <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs">
                          <div className="flex items-center gap-3">
                            {grp.representative.sourceUrl ? (
                              <a
                                href={grp.representative.sourceUrl}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                              >
                                Source <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : (
                              <span className="text-slate-400">Private Repository</span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onChangeFilters({
                                ...filters,
                                excludedSourceGroups: [...filters.excludedSourceGroups, grp.sourceGroupHash],
                              });
                            }}
                            className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-900"
                          >
                            <EyeOff className="h-3.5 w-3.5" />
                            Exclude source
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {activeTab === 'filters' && (
              <div className="space-y-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Filter className="h-4 w-4 text-slate-500" />
                    <span>Real-Time Exclusion Filters</span>
                  </div>
                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="text-xs font-medium text-blue-600 hover:underline"
                    >
                      Reset all
                    </button>
                  )}
                </div>

                <div className="space-y-3 border-t border-slate-100 pt-4">
                  <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
                    <div>
                      <div className="text-sm font-medium text-slate-900">Exclude Quoted Material</div>
                      <div className="text-xs text-slate-500">
                        Ignore matches inside quotation marks or block quotes.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={filters.excludeQuotes}
                      onChange={(e) => onChangeFilters({ ...filters, excludeQuotes: e.target.checked })}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                    />
                  </label>

                  <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
                    <div>
                      <div className="text-sm font-medium text-slate-900">Exclude Bibliography &amp; References</div>
                      <div className="text-xs text-slate-500">
                        Suppress matches detected inside References / Works Cited.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={filters.excludeBibliography}
                      onChange={(e) => onChangeFilters({ ...filters, excludeBibliography: e.target.checked })}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                    />
                  </label>

                  <div className="rounded-lg border border-slate-200 p-3">
                    <div className="flex items-center justify-between">
                      <label htmlFor="min-words-slider" className="text-sm font-medium text-slate-900">
                        Exclude Small Matches
                      </label>
                      <span className="font-mono text-xs font-semibold tabular-nums text-slate-900">
                        &lt; {filters.minWords} words
                      </span>
                    </div>
                    <input
                      id="min-words-slider"
                      type="range"
                      min={0}
                      max={40}
                      step={2}
                      value={filters.minWords}
                      onChange={(e) => onChangeFilters({ ...filters, minWords: Number(e.target.value) })}
                      className="mt-3 w-full accent-slate-900"
                    />
                    <div className="mt-1 flex justify-between text-[11px] text-slate-400 tabular-nums">
                      <span>0 words</span>
                      <span>20 words</span>
                      <span>40 words</span>
                    </div>
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-4">
                  <form onSubmit={handleAddExcludedDomain} className="space-y-2">
                    <label htmlFor="exclude-domain-input" className="block text-sm font-medium text-slate-900">
                      Exclude Specific Domain or URL
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="exclude-domain-input"
                        type="text"
                        value={domainInput}
                        onChange={(e) => setDomainInput(e.target.value)}
                        placeholder="e.g. clinicalbenchmarks.example.org"
                        className="flex-1 rounded-md border border-slate-200 px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
                      >
                        Exclude
                      </button>
                    </div>
                  </form>

                  {(filters.excludedDomains.length > 0 || filters.excludedSourceGroups.length > 0) && (
                    <div className="mt-3 space-y-1.5">
                      <div className="text-xs font-medium text-slate-500">Active Exclusions</div>
                      {filters.excludedDomains.map((d) => (
                        <div
                          key={d}
                          className="flex items-center justify-between rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
                        >
                          <span className="font-mono text-slate-700">{d}</span>
                          <button
                            type="button"
                            onClick={() =>
                              onChangeFilters({
                                ...filters,
                                excludedDomains: filters.excludedDomains.filter((item) => item !== d),
                              })
                            }
                            className="text-slate-500 hover:text-slate-900"
                          >
                            Restore
                          </button>
                        </div>
                      ))}
                      {filters.excludedSourceGroups.map((g) => (
                        <div
                          key={g}
                          className="flex items-center justify-between rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
                        >
                          <span className="truncate text-slate-700">
                            {report.matches.find((m) => m.sourceGroupHash === g)?.sourceTitle ?? g}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onChangeFilters({
                                ...filters,
                                excludedSourceGroups: filters.excludedSourceGroups.filter((item) => item !== g),
                              })
                            }
                            className="ml-2 shrink-0 text-slate-500 hover:text-slate-900"
                          >
                            Restore
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'ai' && (
              <div className="space-y-4">
                <div className="rounded-lg border border-slate-200 p-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Sparkles className="h-4 w-4 text-violet-600" />
                    <span>Stylistic &amp; Entropy Signals</span>
                  </div>
                  <div className="mt-3 space-y-3 text-xs leading-relaxed text-slate-600">
                    <div>
                      <span className="font-semibold text-slate-800">Perplexity Assessment: </span>
                      {report.aiWriting.perplexityAssessment || 'Evaluated via Gemini token predictability analysis.'}
                    </div>
                    <div>
                      <span className="font-semibold text-slate-800">Burstiness Assessment: </span>
                      {report.aiWriting.burstinessAssessment || 'Evaluated via sentence-length variance across paragraphs.'}
                    </div>
                  </div>
                </div>

                <div>
                  <h4 className="mb-2 text-xs font-semibold text-slate-700">
                    Flagged Synthetic Passages ({report.aiWriting.markers.length})
                  </h4>
                  {report.aiWriting.markers.length === 0 ? (
                    <p className="text-xs text-slate-500">No strong synthetic writing markers detected.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {report.aiWriting.markers.map((marker) => (
                        <div key={marker.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                          <p className="font-serif italic text-slate-800">&ldquo;{marker.text}&rdquo;</p>
                          <p className="mt-2 text-slate-600">{marker.rationale}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'grammar' && (
              <div className="space-y-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <SpellCheck className="h-4 w-4 text-amber-600" />
                      <span>Optional Grammar &amp; Language Check</span>
                    </div>
                    {report.grammarCheckEnabled && report.grammarScore !== null && report.grammarScore !== undefined && (
                      <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                        {report.grammarScore}/100
                      </span>
                    )}
                  </div>

                  {report.grammarCheckEnabled ? (
                    <div className="space-y-1.5 text-xs text-slate-600">
                      <div className="flex items-center gap-2">
                        <span>Standard: {report.languageVariant ?? 'en-US'}</span>
                        <span aria-hidden="true">·</span>
                        <span>Readability: {report.readabilityGrade ?? 'Academic'}</span>
                      </div>
                      {report.grammarSummary && <p>{report.grammarSummary}</p>}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-600">
                      Grammar &amp; language checking was skipped on submission. Run it optionally on-demand below.
                    </p>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <select
                      aria-label="Language standard"
                      value={grammarLang}
                      onChange={(e) => setGrammarLang(e.target.value)}
                      className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                    >
                      <option value="en-US">English (US)</option>
                      <option value="en-GB">English (UK)</option>
                      <option value="academic-apa">Academic Formal</option>
                      <option value="auto">Multilingual Auto</option>
                    </select>
                    <button
                      type="button"
                      onClick={handleRunOptionalGrammar}
                      disabled={isRunningGrammar || !canUseGrammar}
                      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                    >
                      {isRunningGrammar ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>Checking...</span>
                        </>
                      ) : !canUseGrammar ? (
                        <span>Grammar Locked</span>
                      ) : (
                        <span>{report.grammarCheckEnabled ? 'Re-run Check' : 'Run Grammar Check'}</span>
                      )}
                    </button>
                  </div>

                  {grammarError && (
                    <div className="rounded border border-red-200 bg-red-50 px-2.5 py-2 text-xs text-red-700">
                      {grammarError}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <BookOpen className="h-3.5 w-3.5 text-amber-600" />
                  <span>Language &amp; Citation Annotations ({report.annotations.length})</span>
                </div>

                {report.annotations.length === 0 ? (
                  <div className="rounded-lg border border-slate-200 bg-white p-4 text-center text-xs text-slate-500">
                    {report.grammarCheckEnabled
                      ? 'No grammar, spelling, or citation issues flagged for this submission.'
                      : 'Enable and run the optional check above to inspect grammar, spelling, and citation feedback.'}
                  </div>
                ) : (
                  report.annotations.map((ann) => (
                    <div
                      key={ann.id}
                      onClick={() => jumpToAnnotation(ann)}
                      className={`cursor-pointer rounded-lg border p-3 text-xs transition-colors ${
                        focusedAnnotation?.id === ann.id
                          ? 'border-slate-900 bg-slate-50'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-semibold capitalize text-slate-900">
                          {ann.severity === 'critical' ? (
                            <AlertCircle className="h-3.5 w-3.5 text-red-600" />
                          ) : (
                            <FileText className="h-3.5 w-3.5 text-amber-600" />
                          )}
                          {ann.category.replace('_', ' ')}
                        </span>
                        <span className="capitalize text-slate-500">{ann.severity}</span>
                      </div>
                      <p className="mt-1.5 font-serif text-slate-700">&ldquo;{ann.flaggedText}&rdquo;</p>
                      <p className="mt-1.5 text-slate-600">{ann.message}</p>
                      {ann.suggestion && (
                        <div className="mt-2 flex items-start gap-1 rounded bg-slate-50 p-2 text-slate-700">
                          <ChevronRight className="mt-0.5 h-3 w-3 shrink-0 text-slate-400" />
                          <span>{ann.suggestion}</span>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
