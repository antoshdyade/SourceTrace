-- ============================================================================
-- VeriCite SaaS Subscription, Accounting & Billing Schema Extension
-- Target RDBMS: MySQL 8.0+ (InnoDB, utf8mb4_unicode_ci)
-- Run AFTER database/schema.sql
-- ============================================================================

SET NAMES utf8mb4;

ALTER TABLE `similarity_reports`
    ADD COLUMN IF NOT EXISTS `grammar_check_enabled` TINYINT(1) NOT NULL DEFAULT 0 AFTER `ai_stylistic_metrics`,
    ADD COLUMN IF NOT EXISTS `language_variant` VARCHAR(20) NOT NULL DEFAULT 'en-US' AFTER `grammar_check_enabled`,
    ADD COLUMN IF NOT EXISTS `grammar_score` TINYINT UNSIGNED NULL AFTER `language_variant`;

CREATE TABLE IF NOT EXISTS `subscription_plans` (
    `id`                        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `code`                      VARCHAR(64)     NOT NULL,
    `name`                      VARCHAR(120)    NOT NULL,
    `target_audience`           VARCHAR(255)    NULL,
    `monthly_price`             DECIMAL(10,2)   NOT NULL DEFAULT 0.00,
    `annual_price`              DECIMAL(10,2)   NOT NULL DEFAULT 0.00,
    `duration_days`             SMALLINT UNSIGNED NOT NULL DEFAULT 30,
    `monthly_word_quota`        INT UNSIGNED    NOT NULL DEFAULT 50000,
    `max_papers_quota`          INT UNSIGNED    NOT NULL DEFAULT 25,
    `max_words_per_document`    INT UNSIGNED    NOT NULL DEFAULT 15000,
    `max_file_size_mb`          SMALLINT UNSIGNED NOT NULL DEFAULT 25,
    `ai_detection_included`     TINYINT(1)      NOT NULL DEFAULT 1,
    `grammar_check_included`    TINYINT(1)      NOT NULL DEFAULT 1,
    `web_search_included`       TINYINT(1)      NOT NULL DEFAULT 1,
    `bulk_upload_included`      TINYINT(1)      NOT NULL DEFAULT 1,
    `api_access_included`       TINYINT(1)      NOT NULL DEFAULT 0,
    `white_label_pdf_included`  TINYINT(1)      NOT NULL DEFAULT 0,
    `seats_included`            SMALLINT UNSIGNED NOT NULL DEFAULT 1,
    `is_active`                 TINYINT(1)      NOT NULL DEFAULT 1,
    `created_at`                DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_plan_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `subscriptions` (
    `id`                    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `organization_id`       BIGINT UNSIGNED NOT NULL,
    `plan_id`               BIGINT UNSIGNED NOT NULL,
    `billing_cycle`         ENUM('monthly', 'annual', 'trial') NOT NULL DEFAULT 'monthly',
    `status`                ENUM('active', 'trial', 'past_due', 'suspended', 'cancelled', 'expired') NOT NULL DEFAULT 'trial',
    `extra_credit_words`    INT UNSIGNED    NOT NULL DEFAULT 0,
    `max_papers_quota`      INT UNSIGNED    NOT NULL DEFAULT 25,
    `papers_used`           INT UNSIGNED    NOT NULL DEFAULT 0,
    `extra_credit_papers`   INT UNSIGNED    NOT NULL DEFAULT 0,
    `max_words_per_document` INT UNSIGNED   NOT NULL DEFAULT 15000,
    `current_period_start`  DATETIME(6)     NOT NULL,
    `current_period_end`    DATETIME(6)     NOT NULL,
    `auto_renew`            TINYINT(1)      NOT NULL DEFAULT 1,
    `gateway_customer_id`   VARCHAR(191)    NULL,
    `gateway_sub_id`        VARCHAR(191)    NULL,
    `created_at`            DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    `updated_at`            DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (`id`),
    KEY `idx_sub_org_status` (`organization_id`, `status`),
    CONSTRAINT `fk_sub_org` FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_sub_plan` FOREIGN KEY (`plan_id`) REFERENCES `subscription_plans` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `invoices` (
    `id`                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `invoice_number`    VARCHAR(64)     NOT NULL,
    `organization_id`   BIGINT UNSIGNED NOT NULL,
    `subscription_id`   BIGINT UNSIGNED NULL,
    `description`       VARCHAR(255)    NOT NULL,
    `subtotal`          DECIMAL(10,2)   NOT NULL,
    `discount_amount`   DECIMAL(10,2)   NOT NULL DEFAULT 0.00,
    `tax_rate_pct`      DECIMAL(5,2)    NOT NULL DEFAULT 0.00,
    `tax_amount`        DECIMAL(10,2)   NOT NULL DEFAULT 0.00,
    `total_amount`      DECIMAL(10,2)   NOT NULL,
    `currency_code`     CHAR(3)         NOT NULL DEFAULT 'USD',
    `status`            ENUM('paid', 'pending', 'overdue', 'refunded', 'void') NOT NULL DEFAULT 'pending',
    `payment_method`    ENUM('stripe', 'razorpay', 'paypal', 'bank_transfer', 'manual') NOT NULL DEFAULT 'stripe',
    `transaction_ref`   VARCHAR(191)    NULL,
    `issued_at`         DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    `due_at`            DATETIME(6)     NOT NULL,
    `paid_at`           DATETIME(6)     NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_invoice_number` (`invoice_number`),
    KEY `idx_inv_org_status` (`organization_id`, `status`),
    CONSTRAINT `fk_inv_org` FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `api_cost_ledger` (
    `id`                    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `organization_id`       BIGINT UNSIGNED NOT NULL,
    `document_id`           BIGINT UNSIGNED NULL,
    `words_analyzed`        INT UNSIGNED    NOT NULL,
    `grammar_check_used`    TINYINT(1)      NOT NULL DEFAULT 0,
    `estimated_api_cost`    DECIMAL(10,4)   NOT NULL DEFAULT 0.0000,
    `created_at`            DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (`id`),
    KEY `idx_cost_org_time` (`organization_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `tenant_api_keys` (
    `id`                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `organization_id`   BIGINT UNSIGNED NOT NULL,
    `label`             VARCHAR(120)    NOT NULL,
    `key_prefix`        VARCHAR(16)     NOT NULL,
    `key_hash`          CHAR(64)        NOT NULL,
    `requests_count`    BIGINT UNSIGNED NOT NULL DEFAULT 0,
    `last_used_at`      DATETIME(6)     NULL,
    `is_active`         TINYINT(1)      NOT NULL DEFAULT 1,
    `created_at`        DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_key_hash` (`key_hash`),
    KEY `idx_key_org` (`organization_id`, `is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `platform_settings` (
    `setting_key`   VARCHAR(100) NOT NULL,
    `setting_value` TEXT         NOT NULL,
    `updated_at`    DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (`setting_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
