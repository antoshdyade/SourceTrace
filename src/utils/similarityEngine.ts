import { ExclusionFilters, MatchedSource, SimilarityReport, SourceType } from '../types/report';
import { BRAND_NAME, getCopyrightNotice, verifyAttributionIntegrity } from './branding';

export interface SourcePaletteItem {
  bg: string;
  border: string;
  text: string;
  badgeBg: string;
}

export const SOURCE_PALETTE: SourcePaletteItem[] = [
  { bg: 'bg-rose-100/90', border: 'border-rose-500', text: 'text-rose-900', badgeBg: 'bg-rose-600' },
  { bg: 'bg-blue-100/90', border: 'border-blue-500', text: 'text-blue-900', badgeBg: 'bg-blue-600' },
  { bg: 'bg-amber-100/90', border: 'border-amber-500', text: 'text-amber-900', badgeBg: 'bg-amber-600' },
  { bg: 'bg-emerald-100/90', border: 'border-emerald-500', text: 'text-emerald-900', badgeBg: 'bg-emerald-600' },
  { bg: 'bg-violet-100/90', border: 'border-violet-500', text: 'text-violet-900', badgeBg: 'bg-violet-600' },
  { bg: 'bg-cyan-100/90', border: 'border-cyan-500', text: 'text-cyan-900', badgeBg: 'bg-cyan-600' },
];

export function mergeIntervals(intervals: Array<[number, number]>): Array<[number, number]> {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [[sorted[0][0], sorted[0][1]]];
  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    if (sorted[i][0] <= prev[1]) {
      prev[1] = Math.max(prev[1], sorted[i][1]);
    } else {
      merged.push([sorted[i][0], sorted[i][1]]);
    }
  }
  return merged;
}

export function computeCoveragePct(intervals: Array<[number, number]>, totalChars: number): number {
  if (totalChars <= 0 || intervals.length === 0) return 0;
  const union = mergeIntervals(intervals);
  const covered = union.reduce((sum, [s, e]) => sum + Math.max(0, e - s), 0);
  return Math.min(100, Math.round((covered / totalChars) * 1000) / 10);
}

export function filterMatches(matches: MatchedSource[], filters: ExclusionFilters): MatchedSource[] {
  const domainSet = new Set(filters.excludedDomains.map((d) => d.toLowerCase().trim()).filter(Boolean));
  const groupSet = new Set(filters.excludedSourceGroups);

  return matches.filter((m) => {
    if (filters.excludeQuotes && m.isQuoted) return false;
    if (filters.excludeBibliography && m.isBibliography) return false;
    if (m.matchedWordCount < filters.minWords) return false;
    if (m.sourceDomain && domainSet.has(m.sourceDomain.toLowerCase())) return false;
    if (groupSet.has(m.sourceGroupHash)) return false;
    return true;
  });
}

export interface GroupedSourceSummary {
  sourceGroupHash: string;
  indexNumber: number;
  palette: SourcePaletteItem;
  representative: MatchedSource;
  spans: MatchedSource[];
  coveragePct: number;
  totalMatchedWords: number;
}

export interface CalculatedReportMetrics {
  overallPct: number;
  internetPct: number;
  publicationsPct: number;
  repositoryPct: number;
  paraphrasePct: number;
  activeMatches: MatchedSource[];
  groupedSources: GroupedSourceSummary[];
}

export function computeReportMetrics(
  report: SimilarityReport,
  filters: ExclusionFilters,
): CalculatedReportMetrics {
  const totalChars = report.extractedText.length;
  const activeMatches = filterMatches(report.matches, filters);

  const byType = (type: SourceType): Array<[number, number]> =>
    activeMatches.filter((m) => m.sourceType === type).map((m) => [m.startCharOffset, m.endCharOffset]);

  // Build deterministic group numbering based on all matches in the report
  const stableOrder = new Map<string, number>();
  let nextIdx = 1;
  for (const m of report.matches) {
    if (!stableOrder.has(m.sourceGroupHash)) {
      stableOrder.set(m.sourceGroupHash, nextIdx++);
    }
  }

  const groupedMap = new Map<string, MatchedSource[]>();
  for (const m of activeMatches) {
    const arr = groupedMap.get(m.sourceGroupHash) ?? [];
    arr.push(m);
    groupedMap.set(m.sourceGroupHash, arr);
  }

  const groupedSources: GroupedSourceSummary[] = [];
  for (const [groupHash, spans] of groupedMap.entries()) {
    const idxNum = stableOrder.get(groupHash) ?? 1;
    const intervals = spans.map((s): [number, number] => [s.startCharOffset, s.endCharOffset]);
    groupedSources.push({
      sourceGroupHash: groupHash,
      indexNumber: idxNum,
      palette: SOURCE_PALETTE[(idxNum - 1) % SOURCE_PALETTE.length],
      representative: spans[0],
      spans,
      coveragePct: computeCoveragePct(intervals, totalChars),
      totalMatchedWords: spans.reduce((acc, s) => acc + s.matchedWordCount, 0),
    });
  }

  groupedSources.sort((a, b) => b.coveragePct - a.coveragePct || a.indexNumber - b.indexNumber);

  return {
    overallPct: computeCoveragePct(
      activeMatches.map((m) => [m.startCharOffset, m.endCharOffset]),
      totalChars,
    ),
    internetPct: computeCoveragePct(byType('internet'), totalChars),
    publicationsPct: computeCoveragePct(byType('publication'), totalChars),
    repositoryPct: computeCoveragePct(byType('internal_repository'), totalChars),
    paraphrasePct: computeCoveragePct(byType('ai_paraphrase'), totalChars),
    activeMatches,
    groupedSources,
  };
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function downloadStandaloneReportHtml(
  report: SimilarityReport,
  metrics: CalculatedReportMetrics,
  filters: ExclusionFilters,
): void {
  const verifiedCredit = verifyAttributionIntegrity();
  const copyrightNotice = getCopyrightNotice(BRAND_NAME);
  if (!copyrightNotice.includes(verifiedCredit)) {
    throw new Error('SYSTEM_INTEGRITY_HALT: Report HTML attribution missing.');
  }
  const text = report.extractedText;
  const boundaries = new Set<number>([0, text.length]);
  for (const m of metrics.activeMatches) {
    boundaries.add(Math.max(0, m.startCharOffset));
    boundaries.add(Math.min(text.length, m.endCharOffset));
  }
  const points = [...boundaries].sort((a, b) => a - b);

  const hexColors = ['#FEE2E2', '#DBEAFE', '#FEF3C7', '#D1FAE5', '#EDE9FE', '#CFFAFE'];
  let bodyHtml = '';
  for (let i = 0; i < points.length - 1; i++) {
    const s = points[i];
    const e = points[i + 1];
    if (s >= e) continue;
    const slice = escapeHtml(text.slice(s, e)).replace(/\n\n/g, '</p><p>');
    const match = metrics.activeMatches.find((m) => m.startCharOffset <= s && m.endCharOffset >= e);
    if (!match) {
      bodyHtml += slice;
    } else {
      const grp = metrics.groupedSources.find((g) => g.sourceGroupHash === match.sourceGroupHash);
      const bg = hexColors[((grp?.indexNumber ?? 1) - 1) % hexColors.length];
      bodyHtml += `<mark style="background:${bg};padding:1px 2px;border-radius:2px;">${slice}<sup style="font-size:10px;font-weight:700;">[${grp?.indexNumber ?? 1}]</sup></mark>`;
    }
  }

  const sourcesHtml = metrics.groupedSources
    .map(
      (g) => `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;">[${g.indexNumber}] ${escapeHtml(g.representative.sourceTitle)}</td>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;">${escapeHtml(g.representative.sourceType)}</td>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:right;">${g.coveragePct}%</td>
      </tr>`,
    )
    .join('');

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Similarity Report — ${escapeHtml(report.title)}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; max-width: 860px; margin: 40px auto; padding: 0 24px; line-height: 1.65; }
  .header { border-bottom: 2px solid #0f172a; padding-bottom: 16px; margin-bottom: 24px; }
  .metrics { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 24px; }
  .metric { border: 1px solid #e2e8f0; padding: 12px; border-radius: 6px; }
  .metric strong { display: block; font-size: 22px; }
  .prose { font-family: Georgia, serif; font-size: 15px; line-height: 1.75; border: 1px solid #e2e8f0; padding: 24px; border-radius: 6px; }
  table { width: 100%; border-collapse: collapse; margin-top: 24px; font-size: 13px; }
  th { text-align: left; border-bottom: 2px solid #cbd5e1; padding: 8px; }
</style>
</head>
<body>
  <div class="header">
    <h1 style="margin:0 0 6px 0;font-size:22px;">${escapeHtml(BRAND_NAME)} — Plagiarism, AI &amp; Grammar Intelligence Report</h1>
    <div style="font-size:13px;color:#475569;">
      <strong>Document:</strong> ${escapeHtml(report.title)} ·
      <strong>Author:</strong> ${escapeHtml(report.author)} ·
      <strong>Digital Receipt:</strong> <code>${escapeHtml(report.digitalReceiptId)}</code> ·
      <strong>Generated:</strong> ${new Date().toISOString()}
    </div>
    <div style="font-size:12px;color:#64748b;margin-top:4px;">
      Active Exclusions: Quotes=${filters.excludeQuotes ? 'Excluded' : 'Included'} · Bibliography=${filters.excludeBibliography ? 'Excluded' : 'Included'} · Min Words=${filters.minWords}
    </div>
  </div>
  <div class="metrics">
    <div class="metric"><span>Overall Similarity</span><strong>${metrics.overallPct}%</strong></div>
    <div class="metric"><span>AI Probability</span><strong>${report.aiWriting.probabilityPct}%</strong></div>
    <div class="metric"><span>Internet / Publications</span><strong>${metrics.internetPct}% / ${metrics.publicationsPct}%</strong></div>
    <div class="metric"><span>Internal Repository</span><strong>${metrics.repositoryPct}%</strong></div>
  </div>
  <div class="prose"><p>${bodyHtml}</p></div>
  <h2 style="margin-top:28px;font-size:16px;">Matched Sources Summary</h2>
  <table>
    <thead><tr><th>Source</th><th>Category</th><th style="text-align:right;">Similarity</th></tr></thead>
    <tbody>${sourcesHtml || '<tr><td colspan="3" style="padding:8px;">No matched sources under active filters.</td></tr>'}</tbody>
  </table>
  <footer style="margin-top:36px;padding-top:14px;border-top:1px solid #cbd5e1;font-size:12px;color:#64748b;">
    ${escapeHtml(copyrightNotice)}
  </footer>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `similarity-report-${report.digitalReceiptId.slice(0, 8)}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
