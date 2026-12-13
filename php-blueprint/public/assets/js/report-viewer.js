/**
 * Phase 4: Real-Time Split-Screen Similarity Engine (Vanilla ES2022 JS)
 * Handles interval-union recalculation when exclusion filters change without server round-trips.
 */
(() => {
  'use strict';

  const SOURCE_PALETTE = [
    { bg: '#FEE2E2', border: '#EF4444', text: '#991B1B' },
    { bg: '#DBEAFE', border: '#3B82F6', text: '#1E40AF' },
    { bg: '#FEF3C7', border: '#F59E0B', text: '#92400E' },
    { bg: '#D1FAE5', border: '#10B981', text: '#065F46' },
    { bg: '#EDE9FE', border: '#8B5CF6', text: '#5B21B6' },
    { bg: '#FCE7F3', border: '#EC4899', text: '#9D174D' },
  ];

  const dataNode = document.getElementById('rv-bootstrap-data');
  if (!dataNode) return;
  const report = JSON.parse(dataNode.textContent || '{}');

  const state = {
    excludeQuotes: false,
    excludeBibliography: false,
    minWords: 0,
    excludedDomains: new Set(),
    excludedSourceGroups: new Set(),
    showAiOverlay: true,
    showAnnotations: true,
    activeSourceGroup: null,
  };

  // Assign deterministic color index per sourceGroupHash
  const groupColorMap = new Map();
  let colorCursor = 0;
  for (const m of report.matches || []) {
    if (!groupColorMap.has(m.sourceGroupHash)) {
      groupColorMap.set(m.sourceGroupHash, colorCursor % SOURCE_PALETTE.length);
      colorCursor++;
    }
  }

  function mergeIntervals(intervals) {
    if (intervals.length === 0) return [];
    const sorted = [...intervals].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged = [sorted[0].slice()];
    for (let i = 1; i < sorted.length; i++) {
      const prev = merged[merged.length - 1];
      if (sorted[i][0] <= prev[1]) {
        prev[1] = Math.max(prev[1], sorted[i][1]);
      } else {
        merged.push(sorted[i].slice());
      }
    }
    return merged;
  }

  function computeCoveragePct(intervals, totalChars) {
    if (!totalChars) return 0;
    const union = mergeIntervals(intervals);
    const covered = union.reduce((sum, [s, e]) => sum + Math.max(0, e - s), 0);
    return Math.min(100, Math.round((covered / totalChars) * 1000) / 10);
  }

  function getActiveMatches() {
    return (report.matches || []).filter((m) => {
      if (state.excludeQuotes && m.isQuoted) return false;
      if (state.excludeBibliography && m.isBibliography) return false;
      if (m.matchedWordCount < state.minWords) return false;
      if (m.sourceDomain && state.excludedDomains.has(m.sourceDomain.toLowerCase())) return false;
      if (state.excludedSourceGroups.has(m.sourceGroupHash)) return false;
      return true;
    });
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderDocument(activeMatches) {
    const canvas = document.getElementById('rv-document-canvas');
    const text = report.extractedText || '';
    const boundaries = new Set([0, text.length]);

    for (const m of activeMatches) {
      boundaries.add(Math.max(0, m.startCharOffset));
      boundaries.add(Math.min(text.length, m.endCharOffset));
    }
    if (state.showAiOverlay) {
      for (const ai of report.aiWriting?.markers || []) {
        boundaries.add(Math.max(0, ai.startCharOffset));
        boundaries.add(Math.min(text.length, ai.endCharOffset));
      }
    }
    if (state.showAnnotations) {
      for (const ann of report.annotations || []) {
        boundaries.add(Math.max(0, ann.startCharOffset));
        boundaries.add(Math.min(text.length, ann.endCharOffset));
      }
    }

    const sortedPoints = [...boundaries].sort((a, b) => a - b);
    let html = '';

    for (let i = 0; i < sortedPoints.length - 1; i++) {
      const start = sortedPoints[i];
      const end = sortedPoints[i + 1];
      if (start >= end) continue;

      const slice = text.slice(start, end);
      const match = activeMatches.find((m) => m.startCharOffset <= start && m.endCharOffset >= end);
      const aiHit = state.showAiOverlay && (report.aiWriting?.markers || []).some((a) => a.startCharOffset <= start && a.endCharOffset >= end);
      const annHit = state.showAnnotations && (report.annotations || []).find((a) => a.startCharOffset <= start && a.endCharOffset >= end);

      const formattedSlice = escapeHtml(slice).replace(/\n\n/g, '</p><p>');
      if (!match && !aiHit && !annHit) {
        html += formattedSlice;
        continue;
      }

      const styles = [];
      const classes = ['rv-span'];
      if (match) {
        const palette = SOURCE_PALETTE[groupColorMap.get(match.sourceGroupHash) || 0];
        styles.push(`background-color:${palette.bg}`, `border-bottom:2px solid ${palette.border}`);
        classes.push('rv-match');
        if (state.activeSourceGroup === match.sourceGroupHash) classes.push('is-focused');
      }
      if (aiHit) classes.push('rv-ai-span');
      if (annHit) classes.push('rv-ann-span');

      const attrs = match ? `data-group="${escapeHtml(match.sourceGroupHash)}"` : '';
      html += `<span class="${classes.join(' ')}" style="${styles.join(';')}" ${attrs}>${formattedSlice}</span>`;
    }

    canvas.innerHTML = `<p>${html}</p>`;

    canvas.querySelectorAll('.rv-match').forEach((el) => {
      el.addEventListener('click', () => {
        state.activeSourceGroup = el.getAttribute('data-group');
        render();
      });
    });
  }

  function renderSidebar(activeMatches) {
    const totalChars = (report.extractedText || '').length;
    const allIntervals = activeMatches.map((m) => [m.startCharOffset, m.endCharOffset]);
    const internetIntervals = activeMatches.filter((m) => m.sourceType === 'internet').map((m) => [m.startCharOffset, m.endCharOffset]);
    const pubIntervals = activeMatches.filter((m) => m.sourceType === 'publication').map((m) => [m.startCharOffset, m.endCharOffset]);
    const repoIntervals = activeMatches.filter((m) => m.sourceType === 'internal_repository').map((m) => [m.startCharOffset, m.endCharOffset]);

    document.getElementById('rv-overall-score').textContent = `${computeCoveragePct(allIntervals, totalChars)}%`;
    document.getElementById('rv-pct-internet').textContent = `${computeCoveragePct(internetIntervals, totalChars)}%`;
    document.getElementById('rv-pct-publications').textContent = `${computeCoveragePct(pubIntervals, totalChars)}%`;
    document.getElementById('rv-pct-repository').textContent = `${computeCoveragePct(repoIntervals, totalChars)}%`;

    const grouped = new Map();
    for (const m of activeMatches) {
      if (!grouped.has(m.sourceGroupHash)) {
        grouped.set(m.sourceGroupHash, { meta: m, intervals: [] });
      }
      grouped.get(m.sourceGroupHash).intervals.push([m.startCharOffset, m.endCharOffset]);
    }

    const listEl = document.getElementById('rv-sources-list');
    listEl.innerHTML = '';

    if (grouped.size === 0) {
      listEl.innerHTML = '<p class="rv-empty">No matched sources remain under the active exclusion filters.</p>';
      return;
    }

    for (const [groupHash, entry] of grouped.entries()) {
      const pct = computeCoveragePct(entry.intervals, totalChars);
      const palette = SOURCE_PALETTE[groupColorMap.get(groupHash) || 0];
      const card = document.createElement('div');
      card.className = `rv-source-card ${state.activeSourceGroup === groupHash ? 'is-focused' : ''}`;
      card.innerHTML = `
        <div class="rv-source-head">
          <span class="rv-swatch" style="background:${palette.border}"></span>
          <strong class="rv-source-title">${escapeHtml(entry.meta.sourceTitle)}</strong>
          <span class="rv-source-pct">${pct}%</span>
        </div>
        <div class="rv-source-meta">${escapeHtml(entry.meta.sourceType)} · ${escapeHtml(entry.meta.sourceDomain || 'internal')}</div>
        ${entry.meta.aiExplanation ? `<p class="rv-source-note">${escapeHtml(entry.meta.aiExplanation)}</p>` : ''}
        <button type="button" class="rv-exclude-src-btn">Exclude source</button>
      `;
      card.querySelector('.rv-exclude-src-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        state.excludedSourceGroups.add(groupHash);
        render();
      });
      card.addEventListener('click', () => {
        state.activeSourceGroup = groupHash;
        render();
      });
      listEl.appendChild(card);
    }
  }

  function render() {
    const activeMatches = getActiveMatches();
    renderDocument(activeMatches);
    renderSidebar(activeMatches);
  }

  // Wire exclusion filter & tab controls
  document.getElementById('filter-exclude-quotes')?.addEventListener('change', (e) => {
    state.excludeQuotes = e.target.checked;
    render();
  });
  document.getElementById('filter-exclude-bib')?.addEventListener('change', (e) => {
    state.excludeBibliography = e.target.checked;
    render();
  });
  document.getElementById('filter-min-words')?.addEventListener('input', (e) => {
    state.minWords = Number(e.target.value);
    document.getElementById('min-words-val').textContent = String(state.minWords);
    render();
  });
  document.getElementById('btn-add-domain')?.addEventListener('click', () => {
    const input = document.getElementById('filter-exclude-domain');
    const domain = (input.value || '').trim().toLowerCase();
    if (!domain) return;
    state.excludedDomains.add(domain);
    input.value = '';
    const ul = document.getElementById('rv-excluded-domains');
    const li = document.createElement('li');
    li.textContent = domain;
    ul.appendChild(li);
    render();
  });
  document.getElementById('toggle-ai-overlay')?.addEventListener('change', (e) => {
    state.showAiOverlay = e.target.checked;
    render();
  });
  document.getElementById('toggle-annotations')?.addEventListener('change', (e) => {
    state.showAnnotations = e.target.checked;
    render();
  });

  document.querySelectorAll('.rv-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.rv-tab, .rv-tab-panel').forEach((el) => el.classList.remove('is-active'));
      btn.classList.add('is-active');
      document.getElementById(`tab-${btn.dataset.tab}`)?.classList.add('is-active');
    });
  });

  render();
})();
