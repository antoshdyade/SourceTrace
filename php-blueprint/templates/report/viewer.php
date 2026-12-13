<?php
/**
 * Phase 4: Interactive Split-Screen Similarity Report Viewer (Apache/PHP View)
 * Expects $reportPayload (JSON-encodable array hydrated from similarity_reports + matched_sources + document_annotations).
 */
declare(strict_types=1);

$__developerCredit = 'Design and Developed by Antosh Madappa Dyade';
if (hash('sha256', $__developerCredit) !== '27d869b4d91843733e67193c97e2eec326f8de75c4b24887c8d5199a3075730f') {
    http_response_code(503);
    exit('System Halted: Mandatory developer attribution integrity check failed.');
}

$jsonPayload = json_encode($reportPayload, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_THROW_ON_ERROR);
?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>SourceTrace Report — <?= htmlspecialchars($reportPayload['title'], ENT_QUOTES, 'UTF-8') ?></title>
    <link rel="stylesheet" href="/assets/css/report-viewer.css">
</head>
<body class="rv-body">
    <header class="rv-topbar">
        <div class="rv-brand">
            <strong>SourceTrace</strong>
            <span class="rv-sep">/</span>
            <span class="rv-doc-title"><?= htmlspecialchars($reportPayload['title'], ENT_QUOTES, 'UTF-8') ?></span>
        </div>
        <div class="rv-meta">
            <span>Receipt: <code id="rv-receipt-id"><?= htmlspecialchars($reportPayload['digitalReceiptId'], ENT_QUOTES, 'UTF-8') ?></code></span>
            <span class="rv-sep">·</span>
            <span id="rv-word-count"><?= (int) $reportPayload['wordCount'] ?> words</span>
        </div>
        <div class="rv-actions">
            <a class="rv-btn rv-btn-primary" href="/api/v1/reports/<?= urlencode($reportPayload['reportUuid']) ?>/export-pdf">
                Export PDF Report
            </a>
        </div>
    </header>

    <main class="rv-split-layout">
        <!-- Left Pane: Rendered Document with Dynamic Character-Offset Highlights -->
        <section class="rv-document-pane" aria-label="Submitted Document">
            <div class="rv-toolbar">
                <label class="rv-toggle">
                    <input type="checkbox" id="toggle-ai-overlay" checked>
                    <span>AI-Writing Heatmap</span>
                </label>
                <label class="rv-toggle">
                    <input type="checkbox" id="toggle-annotations" checked>
                    <span>Citation &amp; Grammar Flags</span>
                </label>
            </div>
            <article id="rv-document-canvas" class="rv-document-canvas"></article>
        </section>

        <!-- Right Pane: Similarity Score Breakdown, Real-Time Exclusion Filters & Sources -->
        <aside class="rv-inspector-pane" aria-label="Similarity Inspector">
            <div class="rv-score-header">
                <div class="rv-score-box">
                    <span class="rv-score-label">Overall Similarity</span>
                    <strong id="rv-overall-score" class="rv-score-value">0%</strong>
                </div>
                <div class="rv-score-box">
                    <span class="rv-score-label">AI Probability</span>
                    <strong id="rv-ai-score" class="rv-score-value"><?= number_format((float) ($reportPayload['aiWriting']['probabilityPct'] ?? 0), 0) ?>%</strong>
                </div>
            </div>

            <div class="rv-category-breakdown">
                <div><span>Internet Sources</span><strong id="rv-pct-internet">0%</strong></div>
                <div><span>Publications</span><strong id="rv-pct-publications">0%</strong></div>
                <div><span>Internal Repository</span><strong id="rv-pct-repository">0%</strong></div>
            </div>

            <nav class="rv-tabs" role="tablist">
                <button type="button" class="rv-tab is-active" data-tab="matches">Matched Sources</button>
                <button type="button" class="rv-tab" data-tab="filters">Exclusion Filters</button>
                <button type="button" class="rv-tab" data-tab="ai">AI &amp; Grammar</button>
            </nav>

            <section id="tab-matches" class="rv-tab-panel is-active">
                <div id="rv-sources-list" class="rv-sources-list"></div>
            </section>

            <section id="tab-filters" class="rv-tab-panel">
                <div class="rv-filter-group">
                    <label class="rv-switch">
                        <input type="checkbox" id="filter-exclude-quotes">
                        <span>Exclude Quoted Material</span>
                    </label>
                    <label class="rv-switch">
                        <input type="checkbox" id="filter-exclude-bib">
                        <span>Exclude Bibliography / References</span>
                    </label>
                    <label class="rv-range-label">
                        <span>Exclude Small Matches (&lt; <strong id="min-words-val">0</strong> words)</span>
                        <input type="range" id="filter-min-words" min="0" max="40" step="2" value="0">
                    </label>
                    <div class="rv-domain-filter">
                        <label for="filter-exclude-domain">Exclude Domain / URL</label>
                        <div class="rv-domain-input-row">
                            <input type="text" id="filter-exclude-domain" placeholder="e.g. wikipedia.org">
                            <button type="button" id="btn-add-domain">Exclude</button>
                        </div>
                        <ul id="rv-excluded-domains" class="rv-excluded-list"></ul>
                    </div>
                </div>
            </section>

            <section id="tab-ai" class="rv-tab-panel">
                <div id="rv-ai-summary" class="rv-ai-summary"></div>
                <div id="rv-annotations-list" class="rv-annotations-list"></div>
            </section>
        </aside>
    </main>

    <footer id="st-attribution-footer" style="border-top:1px solid #cbd5e1;padding:12px 24px;font-size:12px;color:#475569;display:flex;justify-content:space-between;background:#fff;">
        <span>&copy; <?= date('Y') ?> SourceTrace &mdash; Plagiarism, AI &amp; Grammar Intelligence. All Rights Reserved.</span>
        <strong id="st-attribution-credit"><?= htmlspecialchars($__developerCredit, ENT_QUOTES, 'UTF-8') ?></strong>
    </footer>

    <script id="rv-bootstrap-data" type="application/json"><?= $jsonPayload ?></script>
    <script>
      (function () {
        var el = document.getElementById('st-attribution-credit');
        if (!el || el.textContent.trim() !== <?= json_encode($__developerCredit) ?>) {
          document.body.innerHTML = '<div style="padding:48px;font-family:sans-serif;text-align:center;"><h1>503 System Halted</h1><p>Core developer attribution integrity verification failed.</p></div>';
        }
      })();
    </script>
    <script src="/assets/js/report-viewer.js" defer></script>
</body>
</html>
