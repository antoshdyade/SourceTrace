import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ExclusionFilters, SimilarityReport } from '../types/report';
import { Invoice, PlatformAccountingSettings, TenantSubscription } from '../types/billing';
import { CalculatedReportMetrics } from './similarityEngine';
import { BRAND_NAME, getCopyrightNotice, verifyAttributionIntegrity } from './branding';

const RGB_HIGHLIGHTS: Array<[number, number, number]> = [
  [254, 226, 226], // rose
  [219, 234, 254], // blue
  [254, 243, 199], // amber
  [209, 250, 229], // emerald
  [237, 233, 254], // violet
  [207, 250, 254], // cyan
];

function sanitizePdfText(str: string): string {
  // jsPDF built-in Helvetica handles Latin-1 cleanly; normalize smart quotes/dashes for reliable PDF rendering
  return str
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[^\x09\x0A\x0D\x20-\xFF]/g, ' ');
}

export function downloadDetailedReportPdf(
  report: SimilarityReport,
  metrics: CalculatedReportMetrics,
  filters: ExclusionFilters,
  brandName = 'SourceTrace',
): void {
  const verifiedCredit = verifyAttributionIntegrity();
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 42;
  const contentWidth = pageWidth - margin * 2;
  let y = margin;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 54) {
      doc.addPage();
      y = margin;
    }
  };

  // Top Brand Header Bar
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 68, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(sanitizePdfText(brandName), margin, 28);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text('Detailed Plagiarism, AI-Writing & Academic Integrity Report', margin, 45);
  doc.text(`Receipt: ${report.digitalReceiptId}`, pageWidth - margin, 28, { align: 'right' });
  doc.text(`Generated: ${new Date().toLocaleString()}`, pageWidth - margin, 45, { align: 'right' });

  y = 88;

  // Document Metadata Block
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  const titleLines = doc.splitTextToSize(sanitizePdfText(report.title), contentWidth);
  doc.text(titleLines, margin, y);
  y += titleLines.length * 17 + 4;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  const metaLine = sanitizePdfText(
    `Author: ${report.author}  |  Format: ${report.sourceFormat.toUpperCase()}  |  Words: ${report.wordCount.toLocaleString()}  |  Submitted: ${new Date(report.submittedAt).toLocaleDateString()}  |  Repository: ${report.indexInRepository ? 'Indexed' : 'Ephemeral'}`,
  );
  const metaLines = doc.splitTextToSize(metaLine, contentWidth);
  doc.text(metaLines, margin, y);
  y += metaLines.length * 12 + 4;

  const filterLine = sanitizePdfText(
    `Active Exclusion Filters: Quotes=${filters.excludeQuotes ? 'Excluded' : 'Included'} | Bibliography=${filters.excludeBibliography ? 'Excluded' : 'Included'} | Min Match=${filters.minWords} words | Grammar Check=${report.grammarCheckEnabled ? `Enabled (${report.languageVariant ?? 'en-US'})` : 'Off'}`,
  );
  const filterLines = doc.splitTextToSize(filterLine, contentWidth);
  doc.text(filterLines, margin, y);
  y += filterLines.length * 12 + 12;

  // Executive Scoreboard Grid (4 boxes)
  const boxGap = 10;
  const boxWidth = (contentWidth - boxGap * 3) / 4;
  const boxHeight = 56;
  const scoreCards = [
    {
      label: 'OVERALL SIMILARITY',
      value: `${metrics.overallPct}%`,
      sub: metrics.overallPct >= 40 ? 'High Overlap' : metrics.overallPct >= 15 ? 'Needs Review' : 'Low Overlap',
      color: metrics.overallPct >= 40 ? [220, 38, 38] : metrics.overallPct >= 15 ? [217, 119, 6] : [22, 163, 74],
    },
    {
      label: 'AI WRITING PROB.',
      value: `${report.aiWriting.probabilityPct}%`,
      sub: `${report.aiWriting.confidence.toUpperCase()} confidence`,
      color: [109, 40, 217],
    },
    {
      label: 'SOURCE BREAKDOWN',
      value: `${metrics.internetPct}% / ${metrics.publicationsPct}%`,
      sub: `Repo: ${metrics.repositoryPct}% | Para: ${metrics.paraphrasePct}%`,
      color: [15, 23, 42],
    },
    {
      label: 'GRAMMAR & LANGUAGE',
      value: report.grammarCheckEnabled && report.grammarScore !== null && report.grammarScore !== undefined
        ? `${report.grammarScore}/100`
        : 'Off',
      sub: report.grammarCheckEnabled
        ? `${report.annotations.length} issues flagged`
        : 'Optional check skipped',
      color: [15, 23, 42],
    },
  ];

  scoreCards.forEach((card, i) => {
    const x = margin + i * (boxWidth + boxGap);
    doc.setDrawColor(226, 232, 240);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(x, y, boxWidth, boxHeight, 4, 4, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(card.label, x + 8, y + 14);

    doc.setFontSize(14);
    doc.setTextColor(card.color[0], card.color[1], card.color[2]);
    doc.text(sanitizePdfText(card.value), x + 8, y + 34);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(sanitizePdfText(card.sub), x + 8, y + 48);
  });

  y += boxHeight + 22;

  // Section 1: AI Writing & Stylistic Analysis
  ensureSpace(90);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('1. AI-Writing & Stylistic Assessment', margin, y);
  y += 14;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  const aiNotes = sanitizePdfText(
    `Perplexity: ${report.aiWriting.perplexityAssessment || 'N/A'}\nBurstiness: ${report.aiWriting.burstinessAssessment || 'N/A'}`,
  );
  const aiNoteLines = doc.splitTextToSize(aiNotes, contentWidth);
  doc.text(aiNoteLines, margin, y);
  y += aiNoteLines.length * 12 + 12;

  if (report.aiWriting.markers.length > 0) {
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [['Flagged AI-Stylistic Passage', 'Detection Rationale']],
      body: report.aiWriting.markers.map((m) => [
        sanitizePdfText(m.text),
        sanitizePdfText(m.rationale),
      ]),
      styles: { fontSize: 8, cellPadding: 5, textColor: [30, 41, 59] },
      headStyles: { fillColor: [91, 33, 182], textColor: 255, fontSize: 8 },
      columnStyles: { 0: { cellWidth: contentWidth * 0.52 }, 1: { cellWidth: contentWidth * 0.48 } },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 18;
  }

  // Section 2: Matched Sources Summary Table
  ensureSpace(90);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`2. Matched Sources Breakdown (${metrics.groupedSources.length} sources)`, margin, y);
  y += 10;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['#', 'Source Title & Domain', 'Category / Method', 'Words', 'Coverage', 'Excerpt / Explanation']],
    body:
      metrics.groupedSources.length > 0
        ? metrics.groupedSources.map((grp) => [
            `[${grp.indexNumber}]`,
            sanitizePdfText(
              `${grp.representative.sourceTitle}${grp.representative.sourceUrl ? `\n${grp.representative.sourceUrl}` : ''}`,
            ),
            sanitizePdfText(
              `${grp.representative.sourceType.replace('_', ' ')}\n(${grp.representative.detectionMethod.replace('_', ' ')})`,
            ),
            String(grp.totalMatchedWords),
            `${grp.coveragePct}%`,
            sanitizePdfText(
              grp.representative.aiExplanation ??
                `"${grp.representative.submittedExcerpt.slice(0, 140)}${grp.representative.submittedExcerpt.length > 140 ? '...' : ''}"`,
            ),
          ])
        : [['-', 'No matched sources under active exclusion filters.', '-', '0', '0%', '-']],
    styles: { fontSize: 8, cellPadding: 5, textColor: [30, 41, 59], valign: 'top' },
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8 },
    columnStyles: {
      0: { cellWidth: 26, halign: 'center', fontStyle: 'bold' },
      1: { cellWidth: 145 },
      2: { cellWidth: 82 },
      3: { cellWidth: 38, halign: 'right' },
      4: { cellWidth: 48, halign: 'right', fontStyle: 'bold' },
      5: { cellWidth: contentWidth - 339 },
    },
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 20;

  // Section 3: Grammar, Citation & Language Audit (if enabled or annotations present)
  if (report.grammarCheckEnabled || report.annotations.length > 0) {
    ensureSpace(80);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(
      sanitizePdfText(
        `3. Grammar, Citation & Language Review${report.grammarScore !== null && report.grammarScore !== undefined ? ` (Score: ${report.grammarScore}/100 · ${report.readabilityGrade ?? ''})` : ''}`,
      ),
      margin,
      y,
    );
    y += 12;

    if (report.grammarSummary) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(71, 85, 105);
      const sumLines = doc.splitTextToSize(sanitizePdfText(report.grammarSummary), contentWidth);
      doc.text(sumLines, margin, y);
      y += sumLines.length * 12 + 8;
    }

    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [['Category', 'Severity', 'Flagged Text', 'Observation', 'Suggested Revision']],
      body:
        report.annotations.length > 0
          ? report.annotations.map((ann) => [
              sanitizePdfText(ann.category.replace('_', ' ')),
              ann.severity.toUpperCase(),
              sanitizePdfText(ann.flaggedText),
              sanitizePdfText(ann.message),
              sanitizePdfText(ann.suggestion || '-'),
            ])
          : [['None', 'INFO', '-', 'No grammar, spelling, or citation errors detected.', '-']],
      styles: { fontSize: 8, cellPadding: 5, textColor: [30, 41, 59], valign: 'top' },
      headStyles: { fillColor: [180, 83, 9], textColor: 255, fontSize: 8 },
      columnStyles: {
        0: { cellWidth: 68 },
        1: { cellWidth: 48 },
        2: { cellWidth: 115 },
        3: { cellWidth: 135 },
        4: { cellWidth: contentWidth - 366 },
      },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 20;
  }

  // Section 4: Full Annotated Submission Text with Inline Highlights
  ensureSpace(90);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(
    report.grammarCheckEnabled || report.annotations.length > 0
      ? '4. Annotated Document Text (Highlighted Similarity Spans)'
      : '3. Annotated Document Text (Highlighted Similarity Spans)',
    margin,
    y,
  );
  y += 16;

  const groupIndexMap = new Map<string, number>();
  for (const grp of metrics.groupedSources) {
    groupIndexMap.set(grp.sourceGroupHash, grp.indexNumber);
  }

  // Render paragraphs line-by-line with subtle match annotations
  const text = report.extractedText;
  const paragraphs = text.split('\n\n');
  let cursor = 0;

  doc.setFont('times', 'normal');
  doc.setFontSize(10);

  for (const para of paragraphs) {
    const paraStart = text.indexOf(para, cursor);
    const paraEnd = paraStart + para.length;
    cursor = paraEnd;

    const overlapping = metrics.activeMatches.filter(
      (m) => m.endCharOffset > paraStart && m.startCharOffset < paraEnd,
    );

    const lines = doc.splitTextToSize(sanitizePdfText(para), contentWidth - 12);
    const blockHeight = lines.length * 13.5 + (overlapping.length > 0 ? 18 : 8);
    ensureSpace(Math.min(blockHeight, 140));

    if (overlapping.length > 0) {
      const primary = overlapping[0];
      const grpIdx = groupIndexMap.get(primary.sourceGroupHash) ?? 1;
      const rgb = RGB_HIGHLIGHTS[(grpIdx - 1) % RGB_HIGHLIGHTS.length];
      doc.setFillColor(rgb[0], rgb[1], rgb[2]);
      doc.rect(margin, y - 9, contentWidth, lines.length * 13.5 + 4, 'F');
    }

    doc.setTextColor(30, 41, 59);
    for (const line of lines) {
      ensureSpace(16);
      doc.text(line, margin + 6, y);
      y += 13.5;
    }

    if (overlapping.length > 0) {
      ensureSpace(16);
      const tags = [...new Set(overlapping.map((m) => `[${groupIndexMap.get(m.sourceGroupHash) ?? 1}] ${m.sourceTitle}`))];
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(71, 85, 105);
      const tagLine = doc.splitTextToSize(sanitizePdfText(`Matched Sources: ${tags.join(' ; ')}`), contentWidth - 12);
      doc.text(tagLine, margin + 6, y);
      y += tagLine.length * 10 + 4;
      doc.setFont('times', 'normal');
      doc.setFontSize(10);
    }

    y += 8;
  }

  // Stamp page numbers, digital receipt & standard copyright footer on all pages
  const totalPages = doc.getNumberOfPages();
  const rawNotice = getCopyrightNotice(brandName);
  if (!rawNotice.includes(verifiedCredit)) {
    throw new Error('SYSTEM_INTEGRITY_HALT: PDF copyright attribution missing.');
  }
  const copyrightText = sanitizePdfText(rawNotice);
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 44, pageWidth - margin, pageHeight - 44);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      sanitizePdfText(`${brandName} · Digital Receipt ${report.digitalReceiptId}`),
      margin,
      pageHeight - 31,
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 31, { align: 'right' });
    doc.setFontSize(7);
    doc.text(copyrightText, margin, pageHeight - 18);
  }

  const safeSlug = report.digitalReceiptId.slice(0, 8);
  doc.save(`plagiarism-report-${safeSlug}.pdf`);
}

export function downloadInvoicePdf(
  invoice: Invoice,
  tenant: TenantSubscription | undefined,
  settings: PlatformAccountingSettings,
): void {
  const verifiedCredit = verifyAttributionIntegrity();
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 48;

  // Header
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 82, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(sanitizePdfText(settings.brandName), margin, 36);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(sanitizePdfText(settings.legalEntityName), margin, 54);
  doc.text(`${settings.taxLabel} ID: ${settings.taxIdNumber}`, margin, 68);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('TAX INVOICE', pageWidth - margin, 36, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(invoice.invoiceNumber, pageWidth - margin, 54, { align: 'right' });
  doc.text(`Status: ${invoice.status.toUpperCase()}`, pageWidth - margin, 68, { align: 'right' });

  let y = 114;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('BILLED TO', margin, y);
  doc.text('INVOICE DETAILS', pageWidth - 220, y);

  y += 15;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(sanitizePdfText(invoice.organizationName), margin, y);
  doc.text(`Issued: ${new Date(invoice.issuedAt).toLocaleDateString()}`, pageWidth - 220, y);
  y += 14;
  if (tenant) {
    doc.text(sanitizePdfText(`${tenant.contactName} (${tenant.contactEmail})`), margin, y);
  }
  doc.text(`Due Date: ${new Date(invoice.dueAt).toLocaleDateString()}`, pageWidth - 220, y);
  y += 14;
  if (tenant?.taxId) {
    doc.text(sanitizePdfText(`Customer Tax ID: ${tenant.taxId}`), margin, y);
  }
  doc.text(`Method: ${invoice.paymentMethod.replace('_', ' ').toUpperCase()}`, pageWidth - 220, y);
  y += 14;
  doc.text(`Ref: ${invoice.transactionRef}`, pageWidth - 220, y);

  y += 28;
  const sym = settings.currencySymbol;
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['Description', 'Billing Cycle', 'Amount']],
    body: [
      [sanitizePdfText(invoice.planName), invoice.billingCycle.toUpperCase(), `${sym}${invoice.subtotal.toFixed(2)}`],
      ...(invoice.discountAmount > 0
        ? [['Promotional / Volume Discount', '-', `-${sym}${invoice.discountAmount.toFixed(2)}`]]
        : []),
      [`${settings.taxLabel} (${invoice.taxRatePct}%)`, '-', `${sym}${invoice.taxAmount.toFixed(2)}`],
    ],
    foot: [['Total Due / Paid', invoice.currency, `${sym}${invoice.total.toFixed(2)}`]],
    styles: { fontSize: 10, cellPadding: 8, textColor: [15, 23, 42] },
    headStyles: { fillColor: [15, 23, 42], textColor: 255 },
    footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    columnStyles: { 2: { halign: 'right' } },
  });

  const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 26;
  if (invoice.notes) {
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(sanitizePdfText(`Notes: ${invoice.notes}`), margin, finalY);
  }

  const pageHeight = doc.internal.pageSize.getHeight();
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, pageHeight - 44, pageWidth - margin, pageHeight - 44);
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(sanitizePdfText(settings.companyAddress), margin, pageHeight - 30);
  doc.setFontSize(7.5);
  const invoiceNotice = getCopyrightNotice(settings.brandName || BRAND_NAME);
  if (!invoiceNotice.includes(verifiedCredit)) {
    throw new Error('SYSTEM_INTEGRITY_HALT: Invoice copyright attribution missing.');
  }
  doc.text(sanitizePdfText(invoiceNotice), margin, pageHeight - 17);

  doc.save(`${invoice.invoiceNumber}.pdf`);
}

export interface CleanRewritePdfPayload {
  title: string;
  modeLabel: string;
  languageVariant: string;
  originalText: string;
  cleanedText: string;
  beforeSimilarityPct: number;
  afterSimilarityPct: number;
  rewriteNoveltyPct: number;
  grammarScore: number;
  readabilityGrade: string;
  summaryNotes: string;
  changes: Array<{ type: string; original: string; revised: string; reason: string }>;
}

export function downloadCleanedDocumentPdf(
  payload: CleanRewritePdfPayload,
  brandName = BRAND_NAME,
): void {
  const verifiedCredit = verifyAttributionIntegrity();
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 42;
  const contentWidth = pageWidth - margin * 2;
  let y = margin;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 58) {
      doc.addPage();
      y = margin;
    }
  };

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 68, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(sanitizePdfText(brandName), margin, 28);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(sanitizePdfText(`${payload.modeLabel} & Grammar Integrity Report`), margin, 45);
  doc.text(`Generated: ${new Date().toLocaleString()}`, pageWidth - margin, 36, { align: 'right' });

  y = 90;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  const titleLines = doc.splitTextToSize(sanitizePdfText(payload.title || 'Cleaned Manuscript'), contentWidth);
  doc.text(titleLines, margin, y);
  y += titleLines.length * 16 + 10;

  const boxGap = 10;
  const boxWidth = (contentWidth - boxGap * 3) / 4;
  const boxHeight = 52;
  const cards = [
    { label: 'BEFORE SIMILARITY', value: `${payload.beforeSimilarityPct}%`, color: [220, 38, 38] },
    { label: 'AFTER SIMILARITY', value: `${payload.afterSimilarityPct}%`, color: [22, 163, 74] },
    { label: 'REWRITE NOVELTY', value: `${payload.rewriteNoveltyPct}%`, color: [15, 23, 42] },
    { label: 'GRAMMAR SCORE', value: `${payload.grammarScore}/100`, color: [37, 99, 235] },
  ];
  cards.forEach((c, i) => {
    const x = margin + i * (boxWidth + boxGap);
    doc.setDrawColor(226, 232, 240);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(x, y, boxWidth, boxHeight, 4, 4, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(c.label, x + 8, y + 14);
    doc.setFontSize(14);
    doc.setTextColor(c.color[0], c.color[1], c.color[2]);
    doc.text(c.value, x + 8, y + 36);
  });
  y += boxHeight + 18;

  if (payload.summaryNotes) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    const notes = doc.splitTextToSize(
      sanitizePdfText(`Summary (${payload.languageVariant}, ${payload.readabilityGrade}): ${payload.summaryNotes}`),
      contentWidth,
    );
    doc.text(notes, margin, y);
    y += notes.length * 12 + 12;
  }

  if (payload.changes.length > 0) {
    ensureSpace(80);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(`1. Revision & Correction Log (${payload.changes.length})`, margin, y);
    y += 10;

    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [['Type', 'Original Span', 'Revised Span', 'Rationale']],
      body: payload.changes.map((ch) => [
        sanitizePdfText(ch.type),
        sanitizePdfText(ch.original),
        sanitizePdfText(ch.revised),
        sanitizePdfText(ch.reason),
      ]),
      styles: { fontSize: 8, cellPadding: 5, textColor: [30, 41, 59], valign: 'top' },
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8 },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 18;
  }

  ensureSpace(60);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('2. Cleaned & Verified Manuscript Text', margin, y);
  y += 16;

  doc.setFont('times', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(30, 41, 59);
  for (const para of payload.cleanedText.split('\n\n')) {
    const lines = doc.splitTextToSize(sanitizePdfText(para), contentWidth);
    for (const line of lines) {
      ensureSpace(16);
      doc.text(line, margin, y);
      y += 13.5;
    }
    y += 6;
  }

  const totalPages = doc.getNumberOfPages();
  const cleanNotice = getCopyrightNotice(brandName);
  if (!cleanNotice.includes(verifiedCredit)) {
    throw new Error('SYSTEM_INTEGRITY_HALT: Cleaned report copyright attribution missing.');
  }
  const copyrightText = sanitizePdfText(cleanNotice);
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 44, pageWidth - margin, pageHeight - 44);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(sanitizePdfText(`${brandName} · ${payload.modeLabel}`), margin, pageHeight - 31);
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 31, { align: 'right' });
    doc.setFontSize(7);
    doc.text(copyrightText, margin, pageHeight - 18);
  }

  doc.save(`sourcetrace-cleaned-${Date.now()}.pdf`);
}
