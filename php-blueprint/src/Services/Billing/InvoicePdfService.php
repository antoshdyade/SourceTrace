<?php

declare(strict_types=1);

namespace App\Services\Billing;

use Dompdf\Dompdf;
use Dompdf\Options;

/**
 * Generates downloadable PDF Plagiarism Reports and Tax Invoices using dompdf/dompdf.
 * Install via: composer require dompdf/dompdf
 */
final class InvoicePdfService
{
    public function streamTaxInvoicePdf(array $invoice, array $org, array $platformSettings): void
    {
        $html = $this->renderInvoiceHtml($invoice, $org, $platformSettings);
        $this->renderAndStreamPdf($html, $invoice['invoice_number'] . '.pdf');
    }

    public function streamPlagiarismReportPdf(array $report, string $brandName = 'VeriCite Integrity'): void
    {
        $title = htmlspecialchars((string) ($report['title'] ?? 'Similarity Report'), ENT_QUOTES, 'UTF-8');
        $author = htmlspecialchars((string) ($report['author'] ?? 'Author'), ENT_QUOTES, 'UTF-8');
        $receipt = htmlspecialchars((string) ($report['digitalReceiptId'] ?? ''), ENT_QUOTES, 'UTF-8');
        $overall = number_format((float) ($report['overallSimilarityPct'] ?? 0), 1);
        $aiProb = number_format((float) ($report['aiWriting']['probabilityPct'] ?? 0), 0);
        $bodyText = nl2br(htmlspecialchars((string) ($report['extractedText'] ?? ''), ENT_QUOTES, 'UTF-8'));

        $html = <<<HTML
<!doctype html>
<html>
<head><meta charset="utf-8"><style>
body { font-family: DejaVu Sans, sans-serif; font-size: 11px; color: #0f172a; margin: 28px; }
.hdr { background: #0f172a; color: #fff; padding: 16px; margin-bottom: 18px; }
.grid { width: 100%; border-collapse: collapse; margin-bottom: 18px; }
.grid td { border: 1px solid #cbd5e1; padding: 10px; width: 33%; }
.prose { font-family: DejaVu Serif, serif; line-height: 1.65; border: 1px solid #e2e8f0; padding: 16px; }
</style></head>
<body>
  <div class="hdr">
    <strong style="font-size:15px;">{$brandName}</strong><br>
    <span>Detailed Plagiarism &amp; AI Originality Report · Receipt: {$receipt}</span>
  </div>
  <h2 style="margin:0 0 6px 0;">{$title}</h2>
  <p style="color:#475569;margin:0 0 14px 0;">Author: {$author}</p>
  <table class="grid"><tr>
    <td><strong>Overall Similarity</strong><br><span style="font-size:18px;">{$overall}%</span></td>
    <td><strong>AI Writing Probability</strong><br><span style="font-size:18px;">{$aiProb}%</span></td>
    <td><strong>Words Analyzed</strong><br><span style="font-size:18px;">{$report['wordCount']}</span></td>
  </tr></table>
  <div class="prose">{$bodyText}</div>
</body>
</html>
HTML;

        $this->renderAndStreamPdf($html, 'plagiarism-report-' . substr($receipt, 0, 8) . '.pdf');
    }

    private function renderInvoiceHtml(array $inv, array $org, array $settings): string
    {
        $brand = htmlspecialchars((string) ($settings['brand_name'] ?? 'VeriCite Integrity'), ENT_QUOTES, 'UTF-8');
        $num = htmlspecialchars((string) $inv['invoice_number'], ENT_QUOTES, 'UTF-8');
        $orgName = htmlspecialchars((string) $org['name'], ENT_QUOTES, 'UTF-8');
        $total = number_format((float) $inv['total_amount'], 2);
        $tax = number_format((float) $inv['tax_amount'], 2);

        return "<html><body style='font-family:DejaVu Sans,sans-serif;font-size:12px;'>
            <h2>{$brand} — Tax Invoice {$num}</h2>
            <p><strong>Billed To:</strong> {$orgName}</p>
            <p><strong>Description:</strong> " . htmlspecialchars((string) $inv['description'], ENT_QUOTES, 'UTF-8') . "</p>
            <p><strong>Tax:</strong> {$tax} {$inv['currency_code']} · <strong>Total:</strong> {$total} {$inv['currency_code']}</p>
        </body></html>";
    }

    private function renderAndStreamPdf(string $html, string $filename): void
    {
        $options = new Options();
        $options->set('isRemoteEnabled', false);
        $dompdf = new Dompdf($options);
        $dompdf->loadHtml($html);
        $dompdf->setPaper('A4', 'portrait');
        $dompdf->render();
        $dompdf->stream($filename, ['Attachment' => true]);
    }
}
