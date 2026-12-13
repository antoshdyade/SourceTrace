-- ============================================================================
-- Enterprise Plagiarism & AI-Content Detection Platform
-- Target RDBMS: MySQL 8.0+ (InnoDB, utf8mb4_unicode_ci)
-- ============================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

CREATE TABLE IF NOT EXISTS `organizations` (
    `id`                        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `uuid`                      CHAR(36)        NOT NULL,
    `name`                      VARCHAR(191)    NOT NULL,
    `slug`                      VARCHAR(100)    NOT NULL,
    `domain`                    VARCHAR(191)    NULL,
    `plan_tier`                 ENUM('academic', 'enterprise', 'trial') NOT NULL DEFAULT 'academic',
    `default_index_repository`  TINYINT(1)      NOT NULL DEFAULT 1,
    `allow_no_repository_mode`  TINYINT(1)      NOT NULL DEFAULT 1,
    `ai_detection_enabled`      TINYINT(1)      NOT NULL DEFAULT 1,
    `web_search_enabled`        TINYINT(1)      NOT NULL DEFAULT 1,
    `data_retention_days`       SMALLINT UNSIGNED NOT NULL DEFAULT 1825,
    `monthly_word_quota`        INT UNSIGNED    NOT NULL DEFAULT 5000000,
    `monthly_words_used`        INT UNSIGNED    NOT NULL DEFAULT 0,
    `is_active`                 TINYINT(1)      NOT NULL DEFAULT 1,
    `created_at`                DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    `updated_at`                DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_org_uuid` (`uuid`),
    UNIQUE KEY `uq_org_slug` (`slug`),
    KEY `idx_org_domain` (`domain`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `users` (
    `id`                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `uuid`              CHAR(36)        NOT NULL,
    `organization_id`   BIGINT UNSIGNED NOT NULL,
    `email`             VARCHAR(191)    NOT NULL,
    `password_hash`     VARCHAR(255)    NOT NULL,
    `full_name`         VARCHAR(150)    NOT NULL,
    `role`              ENUM('admin', 'instructor', 'student') NOT NULL DEFAULT 'student',
    `department`        VARCHAR(120)    NULL,
    `is_active`         TINYINT(1)      NOT NULL DEFAULT 1,
    `last_login_at`     DATETIME(6)     NULL,
    `deleted_at`        DATETIME(6)     NULL,
    `created_at`        DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    `updated_at`        DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_users_uuid` (`uuid`),
    UNIQUE KEY `uq_users_email` (`email`),
    KEY `idx_users_org_role` (`organization_id`, `role`, `is_active`),
    CONSTRAINT `fk_users_organization`
        FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`)
        ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `documents` (
    `id`                    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `digital_receipt_id`    CHAR(36)        NOT NULL,
    `organization_id`       BIGINT UNSIGNED NOT NULL,
    `user_id`               BIGINT UNSIGNED NOT NULL,
    `batch_uuid`            CHAR(36)        NULL,
    `title`                 VARCHAR(255)    NOT NULL,
    `author_name`           VARCHAR(150)    NULL,
    `original_filename`     VARCHAR(255)    NULL,
    `source_format`         ENUM('pdf', 'docx', 'txt', 'rtf', 'raw_text') NOT NULL,
    `mime_type`             VARCHAR(120)    NULL,
    `file_size_bytes`       BIGINT UNSIGNED NOT NULL DEFAULT 0,
    `content_sha256`        CHAR(64)        NOT NULL,
    `storage_path`          VARCHAR(255)    NULL,
    `extracted_text`        LONGTEXT        NULL,
    `structural_map`        JSON            NULL,
    `word_count`            INT UNSIGNED    NOT NULL DEFAULT 0,
    `char_count`            INT UNSIGNED    NOT NULL DEFAULT 0,
    `paragraph_count`       INT UNSIGNED    NOT NULL DEFAULT 0,
    `language_code`         CHAR(10)        NOT NULL DEFAULT 'en',
    `index_in_repository`   TINYINT(1)      NOT NULL DEFAULT 1,
    `status`                ENUM('queued', 'extracting', 'analyzing', 'completed', 'failed') NOT NULL DEFAULT 'queued',
    `error_message`         VARCHAR(500)    NULL,
    `retention_expires_at`  DATETIME(6)     NULL,
    `deleted_at`            DATETIME(6)     NULL,
    `created_at`            DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    `updated_at`            DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_documents_receipt` (`digital_receipt_id`),
    KEY `idx_docs_org_status` (`organization_id`, `status`, `created_at`),
    KEY `idx_docs_user_created` (`user_id`, `created_at`),
    KEY `idx_docs_batch` (`batch_uuid`),
    KEY `idx_docs_sha256_repo` (`organization_id`, `content_sha256`, `index_in_repository`),
    KEY `idx_docs_retention` (`retention_expires_at`, `deleted_at`),
    CONSTRAINT `fk_docs_organization`
        FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `fk_docs_user`
        FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
        ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `document_chunks` (
    `id`                    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `document_id`           BIGINT UNSIGNED NOT NULL,
    `organization_id`       BIGINT UNSIGNED NOT NULL,
    `chunk_index`           INT UNSIGNED    NOT NULL,
    `paragraph_index`       INT UNSIGNED    NOT NULL DEFAULT 0,
    `start_char_offset`     INT UNSIGNED    NOT NULL,
    `end_char_offset`       INT UNSIGNED    NOT NULL,
    `word_count`            SMALLINT UNSIGNED NOT NULL,
    `chunk_text`            TEXT            NOT NULL,
    `shingle_hash`          BINARY(32)      NOT NULL,
    `simhash`               BIGINT UNSIGNED NOT NULL DEFAULT 0,
    `is_indexed`            TINYINT(1)      NOT NULL DEFAULT 1,
    `created_at`            DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (`id`),
    KEY `idx_chunks_doc_order` (`document_id`, `chunk_index`),
    KEY `idx_chunks_shingle_lookup` (`shingle_hash`, `is_indexed`, `organization_id`),
    KEY `idx_chunks_org_simhash` (`organization_id`, `is_indexed`, `simhash`),
    FULLTEXT KEY `ft_chunks_text` (`chunk_text`),
    CONSTRAINT `fk_chunks_document`
        FOREIGN KEY (`document_id`) REFERENCES `documents` (`id`)
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_chunks_organization`
        FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `similarity_reports` (
    `id`                            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `report_uuid`                   CHAR(36)        NOT NULL,
    `document_id`                   BIGINT UNSIGNED NOT NULL,
    `organization_id`               BIGINT UNSIGNED NOT NULL,
    `overall_similarity_pct`        DECIMAL(5,2)    NOT NULL DEFAULT 0.00,
    `internet_similarity_pct`       DECIMAL(5,2)    NOT NULL DEFAULT 0.00,
    `publications_similarity_pct`   DECIMAL(5,2)    NOT NULL DEFAULT 0.00,
    `repository_similarity_pct`     DECIMAL(5,2)    NOT NULL DEFAULT 0.00,
    `ai_probability_pct`            DECIMAL(5,2)    NULL,
    `ai_confidence`                 ENUM('low', 'medium', 'high') NULL,
    `ai_stylistic_metrics`          JSON            NULL,
    `grammar_readability_summary`   JSON            NULL,
    `total_words_analyzed`          INT UNSIGNED    NOT NULL DEFAULT 0,
    `matched_words_raw`             INT UNSIGNED    NOT NULL DEFAULT 0,
    `default_filter_settings`       JSON            NULL,
    `pdf_report_path`               VARCHAR(255)    NULL,
    `engine_version`                VARCHAR(32)     NOT NULL DEFAULT '1.0.0',
    `processing_duration_ms`        INT UNSIGNED    NULL,
    `generated_at`                  DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_reports_uuid` (`report_uuid`),
    UNIQUE KEY `uq_reports_document` (`document_id`),
    KEY `idx_reports_org_scores` (`organization_id`, `overall_similarity_pct`, `ai_probability_pct`),
    CONSTRAINT `fk_reports_document`
        FOREIGN KEY (`document_id`) REFERENCES `documents` (`id`)
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_reports_organization`
        FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`)
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `chk_similarity_bounds`
        CHECK (`overall_similarity_pct` BETWEEN 0.00 AND 100.00)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `matched_sources` (
    `id`                            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `report_id`                     BIGINT UNSIGNED NOT NULL,
    `document_id`                   BIGINT UNSIGNED NOT NULL,
    `matched_internal_document_id`  BIGINT UNSIGNED NULL,
    `source_group_hash`             CHAR(40)        NOT NULL,
    `source_type`                   ENUM('internet', 'publication', 'internal_repository', 'ai_paraphrase') NOT NULL,
    `detection_method`              ENUM('exact_ngram', 'fulltext', 'web_search', 'gemini_semantic') NOT NULL,
    `source_title`                  VARCHAR(255)    NOT NULL,
    `source_url`                    VARCHAR(2048)   NULL,
    `source_domain`                 VARCHAR(191)    NULL,
    `source_author_or_publisher`    VARCHAR(191)    NULL,
    `start_char_offset`             INT UNSIGNED    NOT NULL,
    `end_char_offset`               INT UNSIGNED    NOT NULL,
    `matched_word_count`            INT UNSIGNED    NOT NULL,
    `similarity_score`              DECIMAL(5,2)    NOT NULL,
    `submitted_excerpt`             TEXT            NOT NULL,
    `matched_excerpt`               TEXT            NULL,
    `ai_explanation`                TEXT            NULL,
    `is_quoted`                     TINYINT(1)      NOT NULL DEFAULT 0,
    `is_bibliography`               TINYINT(1)      NOT NULL DEFAULT 0,
    `is_ai_generated_flag`          TINYINT(1)      NOT NULL DEFAULT 0,
    `is_excluded_by_user`           TINYINT(1)      NOT NULL DEFAULT 0,
    `created_at`                    DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (`id`),
    KEY `idx_ms_report_offsets` (`report_id`, `start_char_offset`, `end_char_offset`),
    KEY `idx_ms_report_group` (`report_id`, `source_group_hash`),
    KEY `idx_ms_report_filters` (`report_id`, `source_type`, `is_quoted`, `is_bibliography`, `matched_word_count`),
    KEY `idx_ms_domain` (`report_id`, `source_domain`),
    KEY `idx_ms_internal_doc` (`matched_internal_document_id`),
    CONSTRAINT `fk_ms_report`
        FOREIGN KEY (`report_id`) REFERENCES `similarity_reports` (`id`)
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_ms_document`
        FOREIGN KEY (`document_id`) REFERENCES `documents` (`id`)
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_ms_internal_doc`
        FOREIGN KEY (`matched_internal_document_id`) REFERENCES `documents` (`id`)
        ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT `chk_ms_offsets`
        CHECK (`end_char_offset` > `start_char_offset`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `job_queue` (
    `id`                    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `organization_id`       BIGINT UNSIGNED NOT NULL,
    `document_id`           BIGINT UNSIGNED NULL,
    `submitted_by_user_id`  BIGINT UNSIGNED NOT NULL,
    `batch_uuid`            CHAR(36)        NULL,
    `job_type`              ENUM('parse_and_analyze', 'zip_extract', 'pdf_export', 'repo_reindex') NOT NULL,
    `payload`               JSON            NOT NULL,
    `status`                ENUM('pending', 'processing', 'completed', 'failed', 'dead_letter') NOT NULL DEFAULT 'pending',
    `priority`              TINYINT UNSIGNED NOT NULL DEFAULT 5,
    `attempts`              TINYINT UNSIGNED NOT NULL DEFAULT 0,
    `max_attempts`          TINYINT UNSIGNED NOT NULL DEFAULT 3,
    `locked_by`             VARCHAR(100)    NULL,
    `locked_at`             DATETIME(6)     NULL,
    `available_at`          DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    `completed_at`          DATETIME(6)     NULL,
    `last_error`            TEXT            NULL,
    `created_at`            DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    `updated_at`            DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (`id`),
    KEY `idx_jq_poll` (`status`, `available_at`, `priority`, `id`),
    KEY `idx_jq_stale_locks` (`status`, `locked_at`),
    KEY `idx_jq_document` (`document_id`),
    KEY `idx_jq_batch` (`batch_uuid`, `status`),
    CONSTRAINT `fk_jq_organization`
        FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`)
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_jq_document`
        FOREIGN KEY (`document_id`) REFERENCES `documents` (`id`)
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_jq_user`
        FOREIGN KEY (`submitted_by_user_id`) REFERENCES `users` (`id`)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `document_annotations` (
    `id`                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `report_id`         BIGINT UNSIGNED NOT NULL,
    `category`          ENUM('uncited_claim', 'grammar', 'style_readability', 'citation_format') NOT NULL,
    `severity`          ENUM('info', 'warning', 'critical') NOT NULL DEFAULT 'warning',
    `start_char_offset` INT UNSIGNED    NOT NULL,
    `end_char_offset`   INT UNSIGNED    NOT NULL,
    `flagged_text`      VARCHAR(500)    NOT NULL,
    `message`           VARCHAR(500)    NOT NULL,
    `suggestion`        VARCHAR(500)    NULL,
    `created_at`        DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (`id`),
    KEY `idx_ann_report_cat` (`report_id`, `category`, `start_char_offset`),
    CONSTRAINT `fk_ann_report`
        FOREIGN KEY (`report_id`) REFERENCES `similarity_reports` (`id`)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `audit_logs` (
    `id`                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `organization_id`   BIGINT UNSIGNED NOT NULL,
    `actor_user_id`     BIGINT UNSIGNED NULL,
    `action`            VARCHAR(100)    NOT NULL,
    `entity_type`       VARCHAR(50)     NOT NULL,
    `entity_id`         VARCHAR(64)     NOT NULL,
    `ip_address`        VARBINARY(16)   NULL,
    `metadata`          JSON            NULL,
    `created_at`        DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (`id`),
    KEY `idx_audit_org_time` (`organization_id`, `created_at`),
    KEY `idx_audit_actor` (`actor_user_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
