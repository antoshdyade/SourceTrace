import React, { useEffect, useState } from 'react';
import { Check, Copy, FileCode2, Server, Shield } from 'lucide-react';
import { BlueprintFile } from '../types/report';

interface ChecklistGroup {
  title: string;
  items: Array<{ label: string; detail: string }>;
}

const PHASE_5_CHECKLIST: ChecklistGroup[] = [
  {
    title: 'API Key Protection & Rate Limiting',
    items: [
      {
        label: 'Server-Only Gemini & Gateway Credentials',
        detail: 'Store GEMINI_API_KEY, STRIPE_WEBHOOK_SECRET, and RAZORPAY_WEBHOOK_SECRET exclusively in .env outside /public.',
      },
      {
        label: 'Exponential Backoff & Token Chunking',
        detail: 'GeminiAnalyzer retries HTTP 429/503 with randomized jitter and supports optional grammar checks to control token cost.',
      },
      {
        label: 'Per-Tenant Word Quotas & Sliding Rate Limits',
        detail: 'SubscriptionManager::authorizeAndConsumeQuota uses InnoDB row locks (FOR UPDATE) to prevent quota race conditions.',
      },
    ],
  },
  {
    title: 'Upload Hardening & Malware Defense',
    items: [
      {
        label: 'Quarantine-First MIME Magic Inspection',
        detail: 'DocumentParser validates DOCX/PDF/RTF/TXT via finfo(FILEINFO_MIME_TYPE) and stores originals under UUID filenames.',
      },
      {
        label: 'Apache Execution Lockdown (uploads/.htaccess)',
        detail: 'Enforces Require all denied, php_flag engine off, and RemoveHandler so uploaded documents never execute as scripts.',
      },
      {
        label: 'XXE & Zip-Bomb Protections',
        detail: 'OOXML DOCX parsing passes LIBXML_NONET; ZIP batch extraction guards against path traversal (..) and >100:1 ratios.',
      },
    ],
  },
  {
    title: 'RBAC, Privacy & GDPR / FERPA Compliance',
    items: [
      {
        label: 'Strict Organization Tenant Scoping',
        detail: 'All PDO queries bind :organizationId from authenticated session state; cross-tenant repository lookups are blocked.',
      },
      {
        label: 'iThenticate-Standard No-Repository Mode',
        detail: 'Setting index_in_repository = 0 marks document_chunks.is_indexed = 0 so private drafts are excluded from future checks.',
      },
      {
        label: 'Automated Retention Purge & Audit Trail',
        detail: 'Daily cron sweeps expired retention_expires_at records and logs deletions, invoices, and PDF exports to audit_logs.',
      },
    ],
  },
  {
    title: 'Apache, PHP 8.2+ & MySQL 8.0+ Scalability',
    items: [
      {
        label: 'Apache Event MPM + PHP-FPM + Supervisor Workers',
        detail: 'Offload document parsing & Gemini API calls to job_queue polled via SELECT ... FOR UPDATE SKIP LOCKED.',
      },
      {
        label: 'InnoDB Buffer Pool & Shingle Index Sizing',
        detail: 'Allocate 60-70% RAM to innodb_buffer_pool_size so BINARY(32) shingle hashes and FULLTEXT indexes stay memory-resident.',
      },
    ],
  },
];

type DeployTarget = 'cpanel' | 'webmin' | 'nodejs';

export const ComplianceAndCode: React.FC = () => {
  const [files, setFiles] = useState<BlueprintFile[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});
  const [deployTarget, setDeployTarget] = useState<DeployTarget>('cpanel');

  useEffect(() => {
    fetch('/api/blueprint')
      .then((r) => r.json())
      .then((data) => {
        const list: BlueprintFile[] = data.files ?? [];
        setFiles(list);
        if (list.length > 0) {
          setSelectedPath(list[0].path);
        }
      })
      .catch(() => {
        setFiles([]);
      });
  }, []);

  const activeFile = files.find((f) => f.path === selectedPath) ?? files[0];

  const handleCopy = async (textToCopy: string) => {
    await navigator.clipboard.writeText(textToCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="mx-auto max-w-7xl px-6 py-8 space-y-10">
      {/* Webmin & cPanel Interactive Deployment Procedure */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <div className="flex items-center gap-2 text-slate-900">
              <Server className="h-5 w-5" />
              <h1 className="text-2xl font-semibold tracking-tight">
                Webmin &amp; cPanel Deployment Procedure
              </h1>
            </div>
            <p className="mt-1 text-sm text-slate-600">
              Step-by-step setup for Apache + PHP 8.2 + MySQL 8.0 or Node.js Express Reverse Proxy on cPanel &amp; Webmin/Virtualmin.
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => setDeployTarget('cpanel')}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 transition-colors ${
                deployTarget === 'cpanel' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              cPanel (PHP + MySQL)
            </button>
            <button
              type="button"
              onClick={() => setDeployTarget('webmin')}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 transition-colors ${
                deployTarget === 'webmin' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Webmin / Virtualmin
            </button>
            <button
              type="button"
              onClick={() => setDeployTarget('nodejs')}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 transition-colors ${
                deployTarget === 'nodejs' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Node.js + Reverse Proxy
            </button>
          </div>
        </div>

        {deployTarget === 'cpanel' && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-2 text-xs leading-relaxed text-slate-600">
              <h2 className="text-sm font-semibold text-slate-900">1. MultiPHP, Extensions &amp; MySQL Wizard</h2>
              <p>In <strong>cPanel &rarr; MultiPHP Manager</strong>, select PHP <strong>8.2+</strong>. Enable extensions: <code className="font-mono text-slate-800">pdo_mysql, fileinfo, zip, xml, dom, mbstring, intl, curl</code>.</p>
              <p>In <strong>MultiPHP INI Editor</strong>, set <code className="font-mono text-slate-800">upload_max_filesize = 50M</code>, <code className="font-mono text-slate-800">post_max_size = 55M</code>, <code className="font-mono text-slate-800">memory_limit = 512M</code>.</p>
              <p>Create DB <code className="font-mono text-slate-800">sourcetrace_prod</code> in <strong>MySQL Database Wizard</strong>, then import <code className="font-mono text-slate-800">database/schema.sql</code> followed by <code className="font-mono text-slate-800">database/schema_saas_billing.sql</code> in phpMyAdmin.</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-2 text-xs leading-relaxed text-slate-600">
              <h2 className="text-sm font-semibold text-slate-900">2. Document Root, Composer, .env &amp; Cron Jobs</h2>
              <p>Place <code className="font-mono text-slate-800">php-blueprint/</code> at <code className="font-mono text-slate-800">/home/user/sourcetrace-app/</code> and point Domain Document Root to <code className="font-mono text-slate-800">.../public</code> so <code className="font-mono text-slate-800">.env</code> &amp; <code className="font-mono text-slate-800">uploads/</code> stay private.</p>
              <pre className="overflow-x-auto rounded bg-slate-950 p-3 font-mono text-[11px] text-slate-100">
{`cd ~/sourcetrace-app
composer require smalot/pdfparser guzzlehttp/guzzle dompdf/dompdf vlucas/phpdotenv
# Cron (Every Minute) in cPanel -> Cron Jobs:
* * * * * /usr/local/bin/php ~/sourcetrace-app/worker/queue_worker.php --once`}
              </pre>
            </div>
          </div>
        )}

        {deployTarget === 'webmin' && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-2 text-xs leading-relaxed text-slate-600">
              <h2 className="text-sm font-semibold text-slate-900">1. Virtualmin Virtual Server &amp; PHP-FPM</h2>
              <p>In Virtualmin, create a Virtual Server for your domain with <strong>Apache website</strong>, <strong>MySQL</strong>, and <strong>SSL</strong> enabled. Switch PHP mode to <strong>FPM 8.2+</strong> under Server Configuration &rarr; PHP Options.</p>
              <p>Enable Apache modules and import schemas via SSH or Webmin MySQL module:</p>
              <pre className="overflow-x-auto rounded bg-slate-950 p-3 font-mono text-[11px] text-slate-100">
{`a2enmod rewrite headers ssl proxy proxy_http
mysql -u root -p sourcetrace_prod < database/schema.sql
mysql -u root -p sourcetrace_prod < database/schema_saas_billing.sql`}
              </pre>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-2 text-xs leading-relaxed text-slate-600">
              <h2 className="text-sm font-semibold text-slate-900">2. Apache VirtualHost &amp; Systemd Worker in Webmin</h2>
              <p>In <strong>Webmin &rarr; Servers &rarr; Apache Webserver</strong>, set DocumentRoot to <code className="font-mono text-slate-800">/home/domain/sourcetrace-app/public</code>, deny <code className="font-mono text-slate-800">uploads/</code>, and add a systemd service in <strong>System &rarr; Bootup and Shutdown</strong>:</p>
              <pre className="overflow-x-auto rounded bg-slate-950 p-3 font-mono text-[11px] text-slate-100">
{`# /etc/systemd/system/sourcetrace-worker.service
ExecStart=/usr/bin/php /home/domain/sourcetrace-app/worker/queue_worker.php
Restart=always
# Request Let's Encrypt cert in Virtualmin -> SSL Certificate`}
              </pre>
            </div>
          </div>
        )}

        {deployTarget === 'nodejs' && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-2 text-xs leading-relaxed text-slate-600">
              <h2 className="text-sm font-semibold text-slate-900">1. Build &amp; Run Node.js Express App (PM2 / cPanel App Manager)</h2>
              <p>To deploy this exact TypeScript/React SaaS bundle with DOCX/PDF extraction, PDF reports, and live Gemini API on a VPS:</p>
              <pre className="overflow-x-auto rounded bg-slate-950 p-3 font-mono text-[11px] text-slate-100">
{`npm install && npm run build
NODE_ENV=production GEMINI_API_KEY=your_key \\
  pm2 start "npx tsx server.ts" --name sourcetrace-saas
pm2 save && pm2 startup`}
              </pre>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-2 text-xs leading-relaxed text-slate-600">
              <h2 className="text-sm font-semibold text-slate-900">2. Webmin Apache SSL Reverse Proxy</h2>
              <p>In <strong>Webmin &rarr; Apache Webserver &rarr; Port 443 VirtualHost</strong>, proxy traffic to port <code className="font-mono text-slate-800">3000</code> (or register in <strong>cPanel Application Manager</strong>):</p>
              <pre className="overflow-x-auto rounded bg-slate-950 p-3 font-mono text-[11px] text-slate-100">
{`ProxyPreserveHost On
ProxyPass / http://127.0.0.1:3000/
ProxyPassReverse / http://127.0.0.1:3000/
RequestHeader set X-Forwarded-Proto "https"`}
              </pre>
            </div>
          </div>
        )}
      </section>

      {/* Security, Scalability & Compliance Checklist */}
      <section>
        <div className="mb-5 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-2 text-slate-900">
            <Shield className="h-5 w-5" />
            <h2 className="text-xl font-semibold tracking-tight">
              Security, Scalability &amp; Compliance Checklist
            </h2>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Production readiness audit for Apache 2.4+, PHP 8.2+, MySQL 8.0+, and Google Gemini API deployments.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {PHASE_5_CHECKLIST.map((group) => (
            <div key={group.title} className="rounded-lg border border-slate-200 bg-white p-5">
              <h3 className="text-sm font-semibold text-slate-900">{group.title}</h3>
              <div className="mt-4 space-y-3">
                {group.items.map((item) => {
                  const key = `${group.title}:${item.label}`;
                  const isChecked = Boolean(checkedItems[key]);
                  return (
                    <label
                      key={key}
                      className="flex cursor-pointer items-start gap-3 border-t border-slate-100 pt-3 first:border-t-0 first:pt-0"
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={(e) =>
                          setCheckedItems((prev) => ({ ...prev, [key]: e.target.checked }))
                        }
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                      />
                      <div className="text-xs leading-relaxed">
                        <div className={`font-medium ${isChecked ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                          {item.label}
                        </div>
                        <p className="mt-0.5 text-slate-500">{item.detail}</p>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Apache / PHP 8.2 / MySQL 8.0 Blueprint Code Explorer */}
      <section>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <FileCode2 className="h-5 w-5 text-slate-700" />
            <h2 className="text-lg font-semibold text-slate-900">
              Production Source Blueprint (<code className="font-mono text-sm">php-blueprint/</code>)
            </h2>
          </div>
          {activeFile && (
            <button
              type="button"
              onClick={() => handleCopy(activeFile.content)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copied' : 'Copy File'}</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 overflow-hidden rounded-lg border border-slate-200 bg-white lg:grid-cols-[300px_minmax(0,1fr)]">
          <nav aria-label="Blueprint files" className="border-b border-slate-200 bg-slate-50 p-2 lg:border-b-0 lg:border-r">
            <div className="space-y-1">
              {files.map((f) => (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => setSelectedPath(f.path)}
                  className={`block w-full truncate rounded px-2.5 py-2 text-left font-mono text-xs transition-colors ${
                    activeFile?.path === f.path
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-slate-200/60'
                  }`}
                  title={f.path}
                >
                  {f.path}
                </button>
              ))}
            </div>
          </nav>

          <div className="max-h-[540px] overflow-auto bg-slate-950 p-5">
            <pre className="font-mono text-xs leading-relaxed text-slate-100">
              <code>{activeFile?.content ?? 'Loading blueprint files...'}</code>
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
};
