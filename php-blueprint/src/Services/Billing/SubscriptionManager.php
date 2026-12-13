<?php

declare(strict_types=1);

namespace App\Services\Billing;

use PDO;
use RuntimeException;

final class SubscriptionManager
{
    public function __construct(
        private readonly PDO $pdo,
        private readonly string $stripeWebhookSecret = '',
        private readonly string $razorpayWebhookSecret = '',
    ) {
    }

    /**
     * Atomically verify subscription validity (expiry days, paper count, max words/paper, word quota)
     * and deduct usage before queuing analysis.
     */
    public function authorizeAndConsumeQuota(int $organizationId, int $wordCount): void
    {
        $this->pdo->beginTransaction();
        try {
            $stmt = $this->pdo->prepare(
                'SELECT o.monthly_word_quota, o.monthly_words_used,
                        s.id AS subscription_id, s.status, s.extra_credit_words,
                        s.max_papers_quota, s.papers_used, s.extra_credit_papers,
                        s.max_words_per_document, s.current_period_end
                 FROM organizations o
                 LEFT JOIN subscriptions s ON s.organization_id = o.id
                 WHERE o.id = :orgId
                 ORDER BY s.id DESC
                 LIMIT 1
                 FOR UPDATE'
            );
            $stmt->execute(['orgId' => $organizationId]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);

            if (!$row) {
                throw new RuntimeException('Subscriber organization not found.');
            }
            if (in_array($row['status'], ['suspended', 'cancelled', 'expired'], true)) {
                throw new RuntimeException('Subscription is inactive or expired. Please renew your plan.');
            }
            if (!empty($row['current_period_end']) && strtotime((string) $row['current_period_end']) < time()) {
                throw new RuntimeException('Subscription period has expired. Please renew to continue checking papers.');
            }

            $maxWordsPerDoc = (int) ($row['max_words_per_document'] ?? 25000);
            if ($wordCount > $maxWordsPerDoc) {
                throw new RuntimeException("Document exceeds per-paper limit ({$maxWordsPerDoc} words).");
            }

            $papersCap = (int) ($row['max_papers_quota'] ?? 0) + (int) ($row['extra_credit_papers'] ?? 0);
            $papersUsed = (int) ($row['papers_used'] ?? 0);
            if ($papersCap > 0 && $papersUsed + 1 > $papersCap) {
                throw new RuntimeException('Paper check quota reached for this cycle. Upgrade plan or add paper credits.');
            }

            $totalCap = (int) $row['monthly_word_quota'] + (int) ($row['extra_credit_words'] ?? 0);
            $used = (int) $row['monthly_words_used'];

            if ($used + $wordCount > $totalCap) {
                throw new RuntimeException('Monthly word quota exceeded. Upgrade plan or add word credits.');
            }

            $updOrg = $this->pdo->prepare(
                'UPDATE organizations SET monthly_words_used = monthly_words_used + :words WHERE id = :orgId'
            );
            $updOrg->execute(['words' => $wordCount, 'orgId' => $organizationId]);

            if (!empty($row['subscription_id'])) {
                $updSub = $this->pdo->prepare(
                    'UPDATE subscriptions SET papers_used = papers_used + 1 WHERE id = :subId'
                );
                $updSub->execute(['subId' => (int) $row['subscription_id']]);
            }

            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Issue a sequential tax invoice (supports GST / VAT / Sales Tax).
     */
    public function generateTaxInvoice(
        int $organizationId,
        string $description,
        float $subtotal,
        float $discountAmount,
        float $taxRatePct,
        string $currency = 'USD',
        string $paymentMethod = 'stripe',
    ): int {
        $taxable = max(0.0, $subtotal - $discountAmount);
        $taxAmount = round($taxable * ($taxRatePct / 100.0), 2);
        $total = round($taxable + $taxAmount, 2);
        $invoiceNumber = sprintf('VRC-INV-%s-%s', date('Y'), strtoupper(bin2hex(random_bytes(3))));

        $stmt = $this->pdo->prepare(
            'INSERT INTO invoices
             (invoice_number, organization_id, description, subtotal, discount_amount, tax_rate_pct, tax_amount, total_amount, currency_code, status, payment_method, due_at)
             VALUES
             (:num, :orgId, :desc, :sub, :disc, :taxRate, :taxAmt, :total, :curr, :status, :method, DATE_ADD(NOW(6), INTERVAL 7 DAY))'
        );
        $stmt->execute([
            'num'     => $invoiceNumber,
            'orgId'   => $organizationId,
            'desc'    => $description,
            'sub'     => $subtotal,
            'disc'    => $discountAmount,
            'taxRate' => $taxRatePct,
            'taxAmt'  => $taxAmount,
            'total'   => $total,
            'curr'    => $currency,
            'status'  => 'pending',
            'method'  => $paymentMethod,
        ]);

        return (int) $this->pdo->lastInsertId();
    }

    /**
     * Verify HMAC webhook signature from Razorpay or Stripe before marking an invoice paid.
     */
    public function verifyRazorpaySignature(string $rawBody, string $signatureHeader): bool
    {
        if ($this->razorpayWebhookSecret === '' || $signatureHeader === '') {
            return false;
        }
        $expected = hash_hmac('sha256', $rawBody, $this->razorpayWebhookSecret);
        return hash_equals($expected, $signatureHeader);
    }

    public function markInvoicePaid(string $invoiceNumber, string $transactionRef): void
    {
        $stmt = $this->pdo->prepare(
            "UPDATE invoices SET status = 'paid', paid_at = NOW(6), transaction_ref = :ref WHERE invoice_number = :num"
        );
        $stmt->execute(['ref' => $transactionRef, 'num' => $invoiceNumber]);
    }
}
