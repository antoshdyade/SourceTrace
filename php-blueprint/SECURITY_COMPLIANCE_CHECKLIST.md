# Phase 5: Security, Scalability & Compliance Checklist

## 1. Gemini & External API Key Protection + Rate-Limit Handling
- **Server-Only Secrets**: Store `GEMINI_API_KEY` and external search API keys exclusively in `.env` outside `/public` (never expose via JS globals, HTML attributes, or client requests).
- **Rate-Limit & Quota Protection**:
  - Enforce per-organization `monthly_word_quota` and sliding-window per-user rate limits before enqueuing jobs.
  - Use exponential backoff with randomized jitter on `HTTP 429` / `503` responses in `GeminiAnalyzer`.
  - Chunk documents > 25,000 tokens into overlapping windows to stay within model context & TPM ceilings.

## 2. Upload Security & Malware Defense
- **Quarantine-First Pipeline**: Stage incoming files in `uploads/quarantine/` (outside webroot, protected by `uploads/.htaccess` with `Require all denied` and `php_flag engine off`).
- **True MIME Verification**: Validate via `finfo(FILEINFO_MIME_TYPE)`, never trust `$_FILES['type']`.
- **Zip-Slip & Zip-Bomb Guards**: When extracting bulk `.zip` batches, reject entries containing `..`, absolute paths, symlinks, compressed ratio > 100:1, or uncompressed total > 250 MB.
- **XXE Prevention**: Always parse DOCX/OOXML XML with `LIBXML_NONET` and never load external DTDs.

## 3. RBAC, Tenant Isolation & Repository Privacy
- **Strict Tenant Scoping**: Every SQL query includes `AND organization_id = :authenticatedOrgId`.
- **Role Enforcement**:
  - `student`: Can submit documents and view only their own reports (if permitted by org policy); cannot browse institutional repository or purge logs.
  - `instructor`: Can view cohort submissions, run bulk ZIP batches, adjust exclusion presets, and export PDFs within their organization.
  - `admin`: Can configure retention policies, `allow_no_repository_mode`, quotas, and inspect `audit_logs`.
- **iThenticate Privacy Guarantee**: When `documents.index_in_repository = 0`, set `document_chunks.is_indexed = 0` (or delete chunks immediately post-report) so confidential manuscripts are never matched by future checks.

## 4. GDPR & FERPA Data Retention Compliance
- **Automated Retention Purge (`worker/retention_purge.php`)**: Daily cron sweeps `documents WHERE retention_expires_at <= NOW()` and purges binary files on disk (`uploads/documents/...`), chunks, and PII while preserving anonymized statistical aggregates if required.
- **Right to Erasure / Soft-Delete**: Cascade deletion removes `document_chunks`, `similarity_reports`, `matched_sources`, and `document_annotations`, while logging the purge actor/timestamp in `audit_logs`.
- **Immutable Audit Trail**: Log all report views, PDF exports, repository opt-outs, and deletions with `INET6_ATON()` client IPs.

## 5. Apache, PHP-FPM & MySQL 8.0 Performance Tuning
- **Apache + PHP-FPM**:
  - Run PHP via `mod_proxy_fcgi` + `php8.2-fpm` (`pm = dynamic`, `pm.max_children` sized to RAM) rather than `mod_php` so Apache worker threads never block on PHP execution.
  - Set `Timeout 60`, enable `mod_deflate` / `mod_brotli`, and set `upload_max_filesize = 50M` / `post_max_size = 55M` in `php.ini`.
- **Background Workers**: Run 4–8 `worker/queue_worker.php` processes via `supervisor` using MySQL 8.0 `SELECT ... FROM job_queue WHERE status = 'pending' AND available_at <= NOW(6) ORDER BY priority ASC, id ASC LIMIT 1 FOR UPDATE SKIP LOCKED`.
- **MySQL 8.0 Tuning**:
  - Allocate 60–70% of DB server RAM to `innodb_buffer_pool_size` so `idx_chunks_shingle_lookup` (`BINARY(32)`) stays hot in memory.
  - Set `innodb_ft_min_token_size = 3` and `ft_min_word_len = 3` for technical acronym recall in `FULLTEXT` searches.
  - Partition `document_chunks` by `HASH(organization_id)` once institutional repositories exceed 50M rows.
