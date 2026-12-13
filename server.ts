import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import {
  appendAuditLog,
  hashPassword,
  loadDb,
  type PersistedDatabase,
  sanitizeUser,
  saveDb,
  type StoredUserRecord,
  verifyPassword,
} from './src/server/saasStore.ts';
import {
  detectStructuralSpans,
  normalizeDocumentText,
  rankCandidateDocsForGemini,
  type RepositoryDoc,
  resolveSubstringOffsetFuzzy,
  runMultiAlgorithmLocalMatch,
  searchWebSourcesForDocument,
} from './src/server/plagiarismMatcher.ts';
import type { SimilarityReport } from './src/types/report.ts';
import type { AccountRole, BillingCycle, TenantSubscription } from './src/types/billing.ts';
import {
  resolveEffectiveFeatures,
  sanitizeFeatureOverrides,
  summarizeFeatureOverrides,
} from './src/utils/featureEntitlements.ts';
import {
  ATTRIBUTION_SIG,
  getCopyrightNotice,
  verifyAttributionIntegrity,
} from './src/utils/branding.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const EXPECTED_ATTRIBUTION_SHA256 = '27d869b4d91843733e67193c97e2eec326f8de75c4b24887c8d5199a3075730f';
const EXPECTED_ATTRIBUTION_SIG = '3a9207a9-c0f0acfd-2c';

let cachedIntegrityResult: { checkedAt: number; ok: boolean; reason?: string } | null = null;

function evaluateSystemIntegrity(force = false): { ok: boolean; reason?: string } {
  const now = Date.now();
  if (!force && cachedIntegrityResult && now - cachedIntegrityResult.checkedAt < 1500) {
    return cachedIntegrityResult;
  }

  const fail = (reason: string) => {
    cachedIntegrityResult = { checkedAt: now, ok: false, reason };
    return cachedIntegrityResult;
  };

  try {
    // 1. Runtime signature & SHA-256 cryptographic verification
    if (ATTRIBUTION_SIG !== EXPECTED_ATTRIBUTION_SIG) {
      return fail('Runtime attribution signature constant was modified.');
    }
    const credit = verifyAttributionIntegrity();
    const sha256 = crypto.createHash('sha256').update(credit, 'utf8').digest('hex');
    if (sha256 !== EXPECTED_ATTRIBUTION_SHA256) {
      return fail('Runtime attribution SHA-256 digest verification failed.');
    }
    const notice = getCopyrightNotice('SourceTrace');
    if (!notice.includes(credit)) {
      return fail('Copyright notice generator omitted mandatory developer attribution.');
    }

    // 2. Source-level cross-file integrity verification (catches edits even without restart)
    const srcDir = path.resolve(__dirname, 'src');
    if (fs.existsSync(srcDir)) {
      const brandingSrc = fs.readFileSync(path.join(srcDir, 'utils', 'branding.ts'), 'utf-8');
      if (
        !brandingSrc.includes(EXPECTED_ATTRIBUTION_SIG) ||
        !brandingSrc.includes('verifyAttributionIntegrity') ||
        !brandingSrc.includes('verifyAttributionDomNode')
      ) {
        return fail('Core branding module attribution guard was altered or removed.');
      }

      // Decode disk bytes from branding.ts directly so live edits fail immediately
      const segMatches = [...brandingSrc.matchAll(/const ATTR_SEG_[1-4]\s*=\s*\[([^\]]+)\]/g)];
      if (segMatches.length !== 4) {
        return fail('Encoded attribution segments in branding module were modified.');
      }
      const diskBytes = segMatches.flatMap((m) =>
        m[1]
          .split(',')
          .map((n) => Number(n.trim()))
          .filter((n) => Number.isFinite(n)),
      );
      const diskCredit = diskBytes
        .map((b, idx) => String.fromCharCode(b ^ ((0x5a + idx * 7) & 0xff)))
        .join('');
      const diskSha256 = crypto.createHash('sha256').update(diskCredit, 'utf8').digest('hex');
      if (diskSha256 !== EXPECTED_ATTRIBUTION_SHA256) {
        return fail('On-disk developer attribution payload failed SHA-256 verification.');
      }

      const requiredChecks: Array<{ rel: string; tokens: string[] }> = [
        {
          rel: 'components/SiteFooter.tsx',
          tokens: ['verifyAttributionIntegrity', 'data-attribution-lock="verified"', 'MutationObserver'],
        },
        {
          rel: 'App.tsx',
          tokens: ['<SiteFooter', 'useAttributionWatchdog', 'IntegrityLockScreen'],
        },
        {
          rel: 'components/AuthPages.tsx',
          tokens: ['<SiteFooter', 'useAttributionWatchdog', 'IntegrityLockScreen'],
        },
        {
          rel: 'utils/pdfReportGenerator.ts',
          tokens: ['verifyAttributionIntegrity', 'getCopyrightNotice'],
        },
        {
          rel: 'utils/similarityEngine.ts',
          tokens: ['verifyAttributionIntegrity', 'getCopyrightNotice'],
        },
      ];

      for (const spec of requiredChecks) {
        const filePath = path.join(srcDir, spec.rel);
        if (!fs.existsSync(filePath)) {
          return fail(`Required attribution module missing: ${spec.rel}`);
        }
        const content = fs.readFileSync(filePath, 'utf-8');
        for (const token of spec.tokens) {
          if (!content.includes(token)) {
            return fail(`Attribution safeguard removed from ${spec.rel}.`);
          }
        }
      }
    }

    // 3. Production dist bundle verification
    if (process.env.NODE_ENV === 'production') {
      const assetsDir = path.resolve(__dirname, 'dist', 'assets');
      if (fs.existsSync(assetsDir)) {
        const jsFiles = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
        const bundleText = jsFiles
          .map((f) => fs.readFileSync(path.join(assetsDir, f), 'utf-8'))
          .join('\n');
        if (!bundleText.includes(EXPECTED_ATTRIBUTION_SIG) || !bundleText.includes('attribution-lock')) {
          return fail('Compiled production bundle failed attribution integrity check.');
        }
      }
    }

    // 4. PHP blueprint template verification
    const phpViewerPath = path.resolve(__dirname, 'php-blueprint', 'templates', 'report', 'viewer.php');
    if (fs.existsSync(phpViewerPath)) {
      const phpSrc = fs.readFileSync(phpViewerPath, 'utf-8');
      if (!phpSrc.includes(EXPECTED_ATTRIBUTION_SHA256) || !phpSrc.includes(credit)) {
        return fail('PHP report template attribution safeguard was altered or removed.');
      }
    }

    cachedIntegrityResult = { checkedAt: now, ok: true };
    return cachedIntegrityResult;
  } catch (err: unknown) {
    return fail(err instanceof Error ? err.message : 'Core attribution integrity check failed.');
  }
}

function renderSystemHaltedHtml(reason?: string): string {
  const safeReason = String(reason ?? 'Core attribution verification failed.')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>503 System Halted — SourceTrace</title>
</head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#020617;color:#f8fafc;font-family:system-ui,-apple-system,sans-serif;padding:24px;">
  <div style="max-width:520px;width:100%;border:1px solid #991b1b;background:#0f172a;border-radius:10px;padding:32px;">
    <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#f87171;">HTTP 503 · System Halted</div>
    <h1 style="margin:8px 0 12px;font-size:20px;color:#ffffff;">Application Offline — Core Integrity Violation</h1>
    <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#cbd5e1;">
      This system has automatically shut down because the hardcoded developer attribution notice was modified, bypassed, or removed.
    </p>
    <div style="background:#020617;border:1px solid #1e293b;border-radius:6px;padding:12px 14px;font-family:monospace;font-size:12px;color:#fca5a5;">
      ${safeReason}
    </div>
  </div>
</body>
</html>`;
}

const app = express();
app.set('trust proxy', 1);

// Fail-closed attribution gate across ALL API and UI routes
app.use((req, res, next) => {
  const integrity = evaluateSystemIntegrity();
  if (!integrity.ok) {
    if (req.path.startsWith('/api')) {
      return res.status(503).json({
        error: 'SYSTEM HALTED: Core developer attribution integrity verification failed.',
        detail: integrity.reason,
        code: 'ATTRIBUTION_INTEGRITY_FAILURE',
      });
    }
    return res
      .status(503)
      .setHeader('Content-Type', 'text/html; charset=utf-8')
      .send(renderSystemHaltedHtml(integrity.reason));
  }
  next();
});

app.use(express.json({ limit: '50mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

function setSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  if (isHttps) {
    res.setHeader(
      'Set-Cookie',
      `vericite_session=${encodeURIComponent(token)}; Path=/; Max-Age=${7 * 86400}; HttpOnly; Secure; SameSite=None; Partitioned`,
    );
  } else {
    res.cookie('vericite_session', token, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 7 * 86400000 });
  }
}

function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  if (isHttps) {
    res.setHeader(
      'Set-Cookie',
      'vericite_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned',
    );
  } else {
    res.clearCookie('vericite_session', { path: '/' });
  }
}

const REFERENCE_CORPUS: RepositoryDoc[] = [
  {
    id: '101',
    title: 'Adaptive Neural Architectures for Clinical Triage (Internal Thesis #2025-884)',
    author: 'Elena Vance, Dept. of Biomedical Informatics',
    sourceType: 'internal_repository',
    domain: 'internal-repository',
    text: 'Modern clinical triage systems increasingly rely on transformer-based language models to synthesize unstructured emergency department intake notes into structured acuity scores. However, deployment in high-stakes hospital environments requires rigorous calibration against demographic drift and transparent uncertainty quantification.',
  },
  {
    id: '102',
    title: 'Distributed Consensus Under Partial Synchrony — IEEE Transactions on Parallel Systems',
    author: 'M. K. Takahashi & R. Lindqvist',
    sourceType: 'publication',
    url: 'https://ieeexplore.example.edu/document/9948120',
    domain: 'ieeexplore.example.edu',
    text: 'Byzantine fault-tolerant state machine replication guarantees safety across asynchronous network partitions provided fewer than one-third of replicas exhibit arbitrary failures. Practical implementations separate leader election from log commitment to bound tail latency during view changes.',
  },
  {
    id: '103',
    title: 'Macroeconomic Transmission of Sovereign Yield Volatility',
    author: 'Global Monetary Policy Review',
    sourceType: 'internet',
    url: 'https://policyreview.example.org/research/sovereign-yield-transmission',
    domain: 'policyreview.example.org',
    text: 'Persistent fiscal deficits interact with monetary tightening cycles by steepening term premia across intermediate maturities. Empirical panel regressions across twenty-four OECD economies confirm that corporate capital expenditure contracts within three quarters of an unanticipated yield shock.',
  },
];

function stripBasicRtf(raw: string): string {
  return raw
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict)[^}]*\}/gi, '')
    .replace(/\\par\b|\\line\b/g, '\n\n')
    .replace(/\\[a-z]+-?\d*\s?/gi, '')
    .replace(/[{}]/g, '')
    .trim();
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractTokenFromReq(req: Request): string | null {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const cookieHeader = req.headers.cookie;
  if (cookieHeader) {
    for (const part of cookieHeader.split(';')) {
      const [k, ...rest] = part.trim().split('=');
      if (k === 'vericite_session') {
        return decodeURIComponent(rest.join('='));
      }
    }
  }
  return null;
}

function resolveAuthenticatedUser(
  req: Request,
  db: PersistedDatabase,
): { user: StoredUserRecord; tenant: TenantSubscription | undefined } | null {
  const token = extractTokenFromReq(req);
  if (!token) return null;
  const now = Date.now();
  const session = db.sessions.find((s) => s.token === token && new Date(s.expiresAt).getTime() > now);
  if (!session) return null;
  const user = db.users.find((u) => u.id === session.userId);
  if (!user || user.status === 'suspended') return null;
  const tenant = db.tenants.find((t) => t.id === user.tenantId);
  return { user, tenant };
}

function requireAuth(req: Request, res: Response, next: NextFunction) {
  const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
  const hasBearer = Boolean(req.headers.authorization?.startsWith('Bearer '));
  if (isMutation && !hasBearer && req.headers.cookie?.includes('vericite_session=')) {
    const requestedWith = req.headers['x-requested-with'];
    const origin = req.headers.origin;
    const host = req.headers.host;
    const sameOrigin = origin && host && (() => {
      try {
        return new URL(origin).host === host;
      } catch {
        return false;
      }
    })();
    if (requestedWith !== 'SourceTrace' && !sameOrigin) {
      return res.status(403).json({ error: 'Cross-site request blocked. Please use the application interface.' });
    }
  }
  const db = loadDb();
  const resolved = resolveAuthenticatedUser(req, db);
  if (!resolved) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  (req as Request & { authUser: StoredUserRecord; authTenant?: TenantSubscription }).authUser = resolved.user;
  (req as Request & { authUser: StoredUserRecord; authTenant?: TenantSubscription }).authTenant = resolved.tenant;
  next();
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  requireAuth(req, res, () => {
    const authUser = (req as Request & { authUser: StoredUserRecord }).authUser;
    if (authUser.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator privileges required.' });
    }
    next();
  });
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// Public plans endpoint for Sign Up / Pricing page
app.get('/api/plans', (_req, res) => {
  const db = loadDb();
  res.json({
    plans: db.plans.filter((p) => p.isActive),
    currencySymbol: db.settings.currencySymbol,
    currencyCode: db.settings.currencyCode,
    brandName: db.settings.brandName,
  });
});

// Auth: Register new SaaS account + organization + subscription
app.post('/api/auth/register', (req, res) => {
  const db = loadDb();
  const { fullName, email, password, organizationName, planId = 'plan-trial', billingCycle } = req.body ?? {};
  const cleanEmail = String(email ?? '').trim().toLowerCase();
  const cleanName = String(fullName ?? '').trim();
  const cleanOrg = String(organizationName ?? '').trim() || `${cleanName}'s Workspace`;

  if (!cleanName || !cleanEmail || !cleanEmail.includes('@')) {
    return res.status(400).json({ error: 'Please provide a valid full name and email address.' });
  }
  if (typeof password !== 'string' || password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }
  if (db.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const plan = db.plans.find((p) => p.id === planId) ?? db.plans[0];
  const cycle: BillingCycle =
    plan.monthlyPrice === 0 ? 'trial' : billingCycle === 'annual' ? 'annual' : 'monthly';
  const durationDays =
    cycle === 'annual' ? Math.max(365, plan.durationDays) : cycle === 'trial' ? plan.durationDays : 30;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + durationDays * 86400000);

  const tenant: TenantSubscription = {
    id: `ten-${crypto.randomBytes(4).toString('hex')}`,
    organizationName: cleanOrg,
    contactName: cleanName,
    contactEmail: cleanEmail,
    taxId: '',
    planId: plan.id,
    billingCycle: cycle,
    status: cycle === 'trial' ? 'trial' : 'active',
    durationDays,
    wordsUsedThisCycle: 0,
    monthlyWordQuota: plan.monthlyWordQuota,
    extraCreditWords: 0,
    papersUsedThisCycle: 0,
    maxPapersQuota: plan.maxPapersQuota,
    extraCreditPapers: 0,
    maxWordsPerDocument: plan.maxWordsPerDocument,
    currentPeriodStart: now.toISOString(),
    currentPeriodEnd: expiresAt.toISOString(),
    autoRenew: cycle !== 'trial',
    createdAt: now.toISOString(),
  };
  db.tenants.unshift(tenant);

  const user: StoredUserRecord = {
    id: `usr-${crypto.randomBytes(4).toString('hex')}`,
    email: cleanEmail,
    fullName: cleanName,
    role: 'subscriber',
    tenantId: tenant.id,
    passwordHash: hashPassword(password),
    createdAt: now.toISOString(),
    lastLoginAt: now.toISOString(),
  };
  db.users.push(user);

  if (plan.monthlyPrice > 0) {
    const subtotal = cycle === 'annual' ? plan.annualPrice : plan.monthlyPrice;
    const taxRatePct = db.settings.defaultTaxRatePct;
    const taxAmount = Math.round(subtotal * (taxRatePct / 100) * 100) / 100;
    const invNum = `${db.settings.invoicePrefix}-${now.getFullYear()}-${db.invoiceSequence++}`;
    db.invoices.unshift({
      id: `inv-${Date.now()}`,
      invoiceNumber: invNum,
      tenantId: tenant.id,
      organizationName: tenant.organizationName,
      planName: `${plan.name} (${cycle})`,
      billingCycle: cycle,
      issuedAt: now.toISOString(),
      dueAt: new Date(now.getTime() + 7 * 86400000).toISOString(),
      paidAt: now.toISOString(),
      subtotal,
      discountAmount: 0,
      taxRatePct,
      taxAmount,
      total: Math.round((subtotal + taxAmount) * 100) / 100,
      currency: db.settings.currencyCode,
      status: 'paid',
      paymentMethod: 'stripe',
      transactionRef: `SIGNUP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      notes: `New SaaS subscriber signup (${durationDays}-day cycle).`,
    });
  }

  const token = crypto.randomBytes(32).toString('hex');
  db.sessions.push({
    token,
    userId: user.id,
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 7 * 86400000).toISOString(),
  });

  appendAuditLog(
    db,
    cleanEmail,
    'ACCOUNT_REGISTERED',
    tenant.id,
    `Registered "${cleanOrg}" on ${plan.name} (${durationDays} days, ${plan.maxPapersQuota} papers).`,
  );
  saveDb(db);

  setSessionCookie(req, res, token);
  return res.json({
    token,
    user: sanitizeUser(user),
    tenant,
    plan,
    effectiveFeatures: resolveEffectiveFeatures(plan, tenant, user.role === 'admin'),
  });
});

// Auth: Sign In
app.post('/api/auth/login', (req, res) => {
  const db = loadDb();
  const { email, password } = req.body ?? {};
  const rawEmail = String(email ?? '').trim().toLowerCase();
  const cleanEmail = rawEmail === 'admin' ? 'admin@sourcetrace.io' : rawEmail;
  const user = db.users.find((u) => u.email.toLowerCase() === cleanEmail);

  if (!user || typeof password !== 'string' || !verifyPassword(password, user.passwordHash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  if (user.status === 'suspended') {
    return res.status(403).json({ error: 'This user account has been suspended by an administrator.' });
  }

  const now = new Date();
  user.lastLoginAt = now.toISOString();
  const token = crypto.randomBytes(32).toString('hex');
  db.sessions = db.sessions.filter((s) => new Date(s.expiresAt).getTime() > now.getTime());
  db.sessions.push({
    token,
    userId: user.id,
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 7 * 86400000).toISOString(),
  });

  const tenant = db.tenants.find((t) => t.id === user.tenantId);
  const plan = tenant ? db.plans.find((p) => p.id === tenant.planId) : undefined;
  appendAuditLog(db, user.email, 'USER_LOGIN', user.id, `Signed in as ${user.role}.`);
  saveDb(db);

  setSessionCookie(req, res, token);
  return res.json({
    token,
    user: sanitizeUser(user),
    tenant,
    plan,
    effectiveFeatures: resolveEffectiveFeatures(plan, tenant, user.role === 'admin'),
  });
});

// Auth: Sign Out
app.post('/api/auth/logout', (req, res) => {
  const db = loadDb();
  const token = extractTokenFromReq(req);
  if (token) {
    db.sessions = db.sessions.filter((s) => s.token !== token);
    saveDb(db);
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

// Auth: Current session
app.get('/api/auth/me', (req, res) => {
  const db = loadDb();
  const resolved = resolveAuthenticatedUser(req, db);
  if (!resolved) {
    return res.status(401).json({ error: 'Not signed in.' });
  }
  const plan = resolved.tenant ? db.plans.find((p) => p.id === resolved.tenant!.planId) : undefined;
  const myInvoices = db.invoices.filter((i) => i.tenantId === resolved.tenant?.id);
  return res.json({
    user: sanitizeUser(resolved.user),
    tenant: resolved.tenant,
    plan,
    effectiveFeatures: resolveEffectiveFeatures(plan, resolved.tenant, resolved.user.role === 'admin'),
    invoices: myInvoices,
    brandName: db.settings.brandName,
    currencySymbol: db.settings.currencySymbol,
  });
});

// Customer Self-Service: Upgrade, Renew, or Buy Extra Paper/Word Credits
app.post('/api/auth/subscribe', requireAuth, (req, res) => {
  const db = loadDb();
  const authReq = req as Request & { authUser: StoredUserRecord; authTenant?: TenantSubscription };
  const tenant = db.tenants.find((t) => t.id === authReq.authUser.tenantId);
  if (!tenant) return res.status(404).json({ error: 'Subscriber organization not found.' });

  const { action, planId, billingCycle, addPapers = 0, addWords = 0 } = req.body ?? {};
  const now = new Date();

  if (action === 'topup') {
    const extraP = Math.max(0, Number(addPapers));
    const extraW = Math.max(0, Number(addWords));
    tenant.extraCreditPapers += extraP;
    tenant.extraCreditWords += extraW;
    const subtotal = Math.round((extraP * 0.5 + (extraW / 10000) * 1.5) * 100) / 100 || 19;
    const taxRatePct = db.settings.defaultTaxRatePct;
    const taxAmount = Math.round(subtotal * (taxRatePct / 100) * 100) / 100;
    const invNum = `${db.settings.invoicePrefix}-${now.getFullYear()}-${db.invoiceSequence++}`;
    db.invoices.unshift({
      id: `inv-${Date.now()}`,
      invoiceNumber: invNum,
      tenantId: tenant.id,
      organizationName: tenant.organizationName,
      planName: `Credit Top-Up (+${extraP} papers / +${extraW.toLocaleString()} words)`,
      billingCycle: tenant.billingCycle,
      issuedAt: now.toISOString(),
      dueAt: now.toISOString(),
      paidAt: now.toISOString(),
      subtotal,
      discountAmount: 0,
      taxRatePct,
      taxAmount,
      total: Math.round((subtotal + taxAmount) * 100) / 100,
      currency: db.settings.currencyCode,
      status: 'paid',
      paymentMethod: 'stripe',
      transactionRef: `TOPUP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      notes: 'Self-service paper & word credit top-up.',
    });
    appendAuditLog(
      db,
      authReq.authUser.email,
      'CREDITS_PURCHASED',
      tenant.id,
      `Added +${extraP} papers and +${extraW.toLocaleString()} words.`,
    );
  } else {
    const plan = db.plans.find((p) => p.id === (planId ?? tenant.planId)) ?? db.plans[0];
    const cycle: BillingCycle =
      plan.monthlyPrice === 0 ? 'trial' : billingCycle === 'annual' ? 'annual' : 'monthly';
    const days = cycle === 'annual' ? Math.max(365, plan.durationDays) : cycle === 'trial' ? plan.durationDays : 30;
    const baseEnd = Math.max(now.getTime(), new Date(tenant.currentPeriodEnd).getTime());
    const newEnd = action === 'renew' ? new Date(baseEnd + days * 86400000) : new Date(now.getTime() + days * 86400000);

    tenant.planId = plan.id;
    tenant.billingCycle = cycle;
    tenant.status = cycle === 'trial' ? 'trial' : 'active';
    tenant.durationDays = days;
    tenant.monthlyWordQuota = plan.monthlyWordQuota;
    tenant.maxPapersQuota = plan.maxPapersQuota;
    tenant.maxWordsPerDocument = plan.maxWordsPerDocument;
    if (action !== 'renew') {
      tenant.wordsUsedThisCycle = 0;
      tenant.papersUsedThisCycle = 0;
      tenant.currentPeriodStart = now.toISOString();
    }
    tenant.currentPeriodEnd = newEnd.toISOString();

    const subtotal = cycle === 'annual' ? plan.annualPrice : plan.monthlyPrice;
    if (subtotal > 0) {
      const taxRatePct = db.settings.defaultTaxRatePct;
      const taxAmount = Math.round(subtotal * (taxRatePct / 100) * 100) / 100;
      const invNum = `${db.settings.invoicePrefix}-${now.getFullYear()}-${db.invoiceSequence++}`;
      db.invoices.unshift({
        id: `inv-${Date.now()}`,
        invoiceNumber: invNum,
        tenantId: tenant.id,
        organizationName: tenant.organizationName,
        planName: `${plan.name} (${cycle})`,
        billingCycle: cycle,
        issuedAt: now.toISOString(),
        dueAt: now.toISOString(),
        paidAt: now.toISOString(),
        subtotal,
        discountAmount: 0,
        taxRatePct,
        taxAmount,
        total: Math.round((subtotal + taxAmount) * 100) / 100,
        currency: db.settings.currencyCode,
        status: 'paid',
        paymentMethod: 'stripe',
        transactionRef: `SUB-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
        notes: `Self-service subscription ${action ?? 'upgrade'} (${days} days).`,
      });
    }
    appendAuditLog(
      db,
      authReq.authUser.email,
      'SUBSCRIPTION_CHANGED',
      tenant.id,
      `Switched/renewed to ${plan.name} (${cycle}, ${days} days).`,
    );
  }

  saveDb(db);
  const updatedPlan = db.plans.find((p) => p.id === tenant.planId);
  return res.json({
    tenant,
    plan: updatedPlan,
    effectiveFeatures: resolveEffectiveFeatures(updatedPlan, tenant, authReq.authUser.role === 'admin'),
  });
});

// Self-service user profile & password update
app.post('/api/auth/profile', requireAuth, (req, res) => {
  const db = loadDb();
  const authReq = req as Request & { authUser: StoredUserRecord };
  const user = db.users.find((u) => u.id === authReq.authUser.id);
  if (!user) return res.status(404).json({ error: 'User not found.' });

  const { fullName, organizationName, currentPassword, newPassword } = req.body ?? {};
  if (typeof fullName === 'string' && fullName.trim()) {
    user.fullName = fullName.trim();
  }
  const tenant = db.tenants.find((t) => t.id === user.tenantId);
  if (tenant && typeof organizationName === 'string' && organizationName.trim()) {
    tenant.organizationName = organizationName.trim();
  }

  if (typeof newPassword === 'string' && newPassword.length > 0) {
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters.' });
    }
    if (typeof currentPassword !== 'string' || !verifyPassword(currentPassword, user.passwordHash)) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }
    user.passwordHash = hashPassword(newPassword);
  }

  appendAuditLog(db, user.email, 'PROFILE_UPDATED', user.email, 'Updated account profile / password.');
  saveDb(db);
  return res.json({ user: sanitizeUser(user), tenant });
});

// Import & parse .docx, .pdf, .rtf, .txt, .md files (supports both multipart/form-data AND JSON base64)
async function extractUploadedDocumentBuffer(
  filename: string,
  buffer: Buffer,
  maxBytes: number,
  maxFileSizeMb: number,
) {
  if (buffer.length > maxBytes) {
    return { status: 413 as const, body: { error: `File exceeds your plan limit of ${maxFileSizeMb} MB.` } };
  }

  const ext = path.extname(filename).replace('.', '').toLowerCase();
  const baseTitle = path.basename(filename, path.extname(filename));
  let rawText = '';
  let pageCount: number | undefined;

  if (ext === 'docx') {
    const result = await mammoth.extractRawText({ buffer });
    rawText = result.value ?? '';
  } else if (ext === 'pdf') {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const extracted = await extractText(pdf, { mergePages: false });
    pageCount = extracted.totalPages;
    rawText = Array.isArray(extracted.text) ? extracted.text.join('\n\n') : String(extracted.text ?? '');
  } else if (ext === 'rtf') {
    rawText = stripBasicRtf(buffer.toString('utf-8'));
  } else if (ext === 'txt' || ext === 'md') {
    rawText = buffer.toString('utf-8');
  } else {
    return {
      status: 400 as const,
      body: { error: `Unsupported file format ".${ext}". Please upload .docx, .pdf, .rtf, .txt, or .md files.` },
    };
  }

  const text = normalizeDocumentText(rawText);
  if (text.length < 20) {
    return {
      status: 422 as const,
      body: { error: 'Could not extract readable text from this file (scanned image PDFs require OCR).' },
    };
  }

  const wordCount = text.split(/\s+/).filter(Boolean).length;
  return {
    status: 200 as const,
    body: {
      filename,
      title: baseTitle,
      sourceFormat: ext === 'md' ? 'txt' : ext,
      text,
      wordCount,
      charCount: text.length,
      pageCount,
    },
  };
}

app.post('/api/parse-file', requireAuth, (req, res) => {
  const authReq = req as Request & { authUser: StoredUserRecord; authTenant?: TenantSubscription };
  const db = loadDb();
  const plan = authReq.authTenant ? db.plans.find((p) => p.id === authReq.authTenant!.planId) : undefined;
  const maxFileSizeMb = plan?.maxFileSizeMb ?? 25;
  const maxBytes = maxFileSizeMb * 1024 * 1024;

  // Allow JSON base64 fallback if client sends application/json
  if (req.is('application/json')) {
    (async () => {
      try {
        const filename = String(req.body?.filename ?? '');
        const contentBase64 = String(req.body?.contentBase64 ?? '');
        if (!filename || !contentBase64) {
          return res.status(400).json({ error: 'Missing filename or base64 content.' });
        }
        const buffer = Buffer.from(contentBase64, 'base64');
        const out = await extractUploadedDocumentBuffer(filename, buffer, maxBytes, maxFileSizeMb);
        return res.status(out.status).json(out.body);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Failed to parse document.';
        return res.status(500).json({ error: `Document parsing failed: ${msg}` });
      }
    })();
    return;
  }

  upload.single('file')(req, res, async (uploadErr: unknown) => {
    if (uploadErr) {
      const msg = uploadErr instanceof Error ? uploadErr.message : 'File upload failed.';
      return res.status(400).json({ error: `Upload error: ${msg}` });
    }
    try {
      const file = req.file;
      if (!file) {
        return res.status(400).json({ error: 'No file uploaded.' });
      }
      const out = await extractUploadedDocumentBuffer(
        file.originalname,
        file.buffer,
        maxBytes,
        maxFileSizeMb,
      );
      return res.status(out.status).json(out.body);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to parse document.';
      return res.status(500).json({ error: `Document parsing failed: ${msg}` });
    }
  });
});

// URL webpage text importer
app.post('/api/fetch-url', requireAuth, async (req, res) => {
  try {
    const rawUrl = String(req.body?.url ?? '').trim();
    const parsed = new URL(rawUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return res.status(400).json({ error: 'Only http:// and https:// URLs are supported.' });
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host.endsWith('.local')
    ) {
      return res.status(403).json({ error: 'Private or local network URLs are blocked.' });
    }

    const response = await fetch(parsed.toString(), {
      headers: { 'User-Agent': 'VeriCite-Integrity-Fetcher/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      return res.status(400).json({ error: `URL returned HTTP ${response.status}` });
    }
    const html = await response.text();
    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
    const cleaned = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<\/(p|div|h1|h2|h3|h4|li|br)>/gi, '\n\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/[ \t]{2,}/g, ' ');
    const text = normalizeDocumentText(cleaned);
    if (text.length < 40) {
      return res.status(422).json({ error: 'Fetched page did not contain sufficient readable text.' });
    }
    return res.json({
      title: titleMatch ? titleMatch[1].trim() : parsed.hostname,
      text: text.slice(0, 60000),
      sourceFormat: 'url',
      wordCount: text.split(/\s+/).filter(Boolean).length,
    });
  } catch (err: unknown) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to fetch URL.' });
  }
});

// Core Multi-Algorithm Hybrid Plagiarism + Web Grounding + AI + Optional Grammar Check
app.post('/api/analyze', requireAuth, async (req, res) => {
  try {
    const authReq = req as Request & { authUser: StoredUserRecord; authTenant?: TenantSubscription };
    const {
      title,
      author,
      text,
      sourceFormat = 'raw_text',
      indexInRepository = true,
      includeGrammarCheck = false,
      languageVariant = 'en-US',
      enableWebSearch = true,
      compareAgainstReportIds = [],
      tenantId,
    } = req.body ?? {};

    if (typeof text !== 'string' || text.trim().length < 40) {
      return res.status(400).json({ error: 'Please provide at least 40 characters of text to analyze.' });
    }

    const db = loadDb();
    const normalizedText = normalizeDocumentText(text);
    const wordCount = normalizedText.split(/\s+/).filter(Boolean).length;

    const targetTenantId =
      authReq.authUser.role === 'admin' && typeof tenantId === 'string' && tenantId
        ? tenantId
        : authReq.authUser.tenantId;
    const tenant = db.tenants.find((t) => t.id === targetTenantId);
    const plan = tenant ? db.plans.find((p) => p.id === tenant.planId) : undefined;

    const effectiveFeatures = resolveEffectiveFeatures(
      plan,
      tenant,
      authReq.authUser.role === 'admin',
    );

    if (tenant) {
      const isExpired = new Date().getTime() > new Date(tenant.currentPeriodEnd).getTime();
      if (isExpired && tenant.status !== 'expired') {
        tenant.status = 'expired';
        saveDb(db);
      }
      if (['suspended', 'cancelled', 'expired'].includes(tenant.status)) {
        return res.status(403).json({
          error: `Subscription for "${tenant.organizationName}" is ${tenant.status}. Please renew or upgrade in Account & Plan.`,
        });
      }
      if (wordCount > tenant.maxWordsPerDocument) {
        return res.status(413).json({
          error: `Document (${wordCount.toLocaleString()} words) exceeds single-document limit (${tenant.maxWordsPerDocument.toLocaleString()} words).`,
        });
      }
      const paperCap = tenant.maxPapersQuota + tenant.extraCreditPapers;
      if (tenant.papersUsedThisCycle + 1 > paperCap) {
        return res.status(402).json({
          error: `Paper check limit reached (${tenant.papersUsedThisCycle}/${paperCap} papers used). Upgrade or buy top-up credits.`,
        });
      }
      const totalWordCap = tenant.monthlyWordQuota + tenant.extraCreditWords;
      if (tenant.wordsUsedThisCycle + wordCount > totalWordCap) {
        return res.status(402).json({
          error: `Monthly word quota exceeded (${tenant.wordsUsedThisCycle.toLocaleString()}/${totalWordCap.toLocaleString()} words).`,
        });
      }
      if (includeGrammarCheck && !effectiveFeatures.grammarCheckIncluded) {
        return res.status(403).json({
          error: 'Grammar Checker is disabled on your current plan or revoked by administrator.',
        });
      }
    }

    const explicitIds = new Set<string>(
      Array.isArray(compareAgainstReportIds) ? compareAgainstReportIds.map(String) : [],
    );

    // Collect all indexed repository docs + any explicitly chosen comparison papers
    const repoDocs: RepositoryDoc[] = db.reports
      .filter((r) => {
        const isExplicit = explicitIds.has(r.id);
        const sameTenantOrPublic =
          authReq.authUser.role === 'admin' || r.tenantId === authReq.authUser.tenantId;
        return (r.indexInRepository && sameTenantOrPublic) || isExplicit;
      })
      .map((r) => ({
        id: r.id,
        title: `${r.title} (Receipt ${r.digitalReceiptId.slice(0, 8)})`,
        author: r.author,
        sourceType: 'internal_repository',
        domain: 'internal-repository',
        text: normalizeDocumentText(r.extractedText),
      }));

    const ai = getGeminiClient();

    // Optional Live Internet Search Grounding (discovers real web articles matching this paper)
    const canWebSearch = Boolean(enableWebSearch) && effectiveFeatures.webSearchIncluded;
    const webDocs = canWebSearch ? await searchWebSourcesForDocument(ai, normalizedText) : [];

    const combinedCorpus: RepositoryDoc[] = [...REFERENCE_CORPUS, ...repoDocs, ...webDocs];

    // Layer 1 (4-gram exact shingles) + Layer 2 (Sentence-level fuzzy Jaccard/Bigram/Char-Trigram)
    const localAndFuzzyMatches = runMultiAlgorithmLocalMatch(normalizedText, combinedCorpus);
    const { quoteSpans, bibStart } = detectStructuralSpans(normalizedText);

    // Layer 3: Send top-ranked candidate docs (up to 6,000 chars each, never dropping matches after 1,200 chars!)
    const rankedDocs = rankCandidateDocsForGemini(normalizedText, combinedCorpus, 8);
    const candidateContext = rankedDocs
      .map(
        (c) =>
          `[ID: ${c.id}] Type: ${c.sourceType} | Title: ${c.title} | URL: ${c.url ?? 'N/A'}\nText:\n${c.text.slice(0, 6000)}`,
      )
      .join('\n---\n');

    const canAiDetect = effectiveFeatures.aiDetectionIncluded;
    const aiInstruction = canAiDetect
      ? 'Also evaluate AI-writing probability (perplexity & burstiness) and flag quotes and bibliography spans.'
      : 'Skip AI-writing detection (set ai_writing.ai_probability_pct to 0, ai_confidence to "low", assessment strings to "AI detection disabled", and stylistic_markers to []). Flag quotes and bibliography spans.';

    const grammarInstruction = includeGrammarCheck
      ? `ADDITIONALLY, run a thorough Grammar, Spelling, Punctuation, Citation, and Academic Language check calibrated for "${languageVariant}". Populate grammar_summary (score_pct 0-100, readability_level, summary_notes) and populate annotations with concrete issues using verbatim flagged_substring values.`
      : `DO NOT perform grammar or spelling checks; set grammar_summary.score_pct to 0, readability_level to "Disabled", summary_notes to "Optional grammar check not enabled", and return an empty annotations array [].`;

    const analysisPrompt = `=== CANDIDATE_SOURCES ===\n${candidateContext}\n\n=== SUBMITTED_DOCUMENT ===\n${normalizedText}`;
    const analysisConfig = {
      systemInstruction:
        'You are an enterprise plagiarism, paraphrase, and AI-writing detection engine. ' +
        'Compare SUBMITTED_DOCUMENT carefully against every source in CANDIDATE_SOURCES. ' +
        'Detect BOTH direct copying AND paraphrased/mosaic/reworded ideas where sentences or arguments overlap with any candidate source, even when wording or sentence order was changed. ' +
        aiInstruction +
        ' ' +
        grammarInstruction +
        ' Every submitted_substring and flagged_substring MUST be copied verbatim from SUBMITTED_DOCUMENT.',
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        required: ['semantic_matches', 'ai_writing', 'grammar_summary', 'annotations'],
        properties: {
          semantic_matches: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              required: [
                'source_id',
                'submitted_substring',
                'matched_source_excerpt',
                'plagiarism_type',
                'similarity_score',
                'explanation',
                'is_quoted',
                'is_bibliography',
              ],
              properties: {
                source_id: { type: Type.STRING },
                submitted_substring: { type: Type.STRING },
                matched_source_excerpt: { type: Type.STRING },
                plagiarism_type: { type: Type.STRING },
                similarity_score: { type: Type.NUMBER },
                explanation: { type: Type.STRING },
                is_quoted: { type: Type.BOOLEAN },
                is_bibliography: { type: Type.BOOLEAN },
              },
            },
          },
          ai_writing: {
            type: Type.OBJECT,
            required: [
              'ai_probability_pct',
              'ai_confidence',
              'perplexity_assessment',
              'burstiness_assessment',
              'stylistic_markers',
            ],
            properties: {
              ai_probability_pct: { type: Type.NUMBER },
              ai_confidence: { type: Type.STRING },
              perplexity_assessment: { type: Type.STRING },
              burstiness_assessment: { type: Type.STRING },
              stylistic_markers: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ['submitted_substring', 'rationale'],
                  properties: {
                    submitted_substring: { type: Type.STRING },
                    rationale: { type: Type.STRING },
                  },
                },
              },
            },
          },
          grammar_summary: {
            type: Type.OBJECT,
            required: ['score_pct', 'readability_level', 'summary_notes'],
            properties: {
              score_pct: { type: Type.NUMBER },
              readability_level: { type: Type.STRING },
              summary_notes: { type: Type.STRING },
            },
          },
          annotations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              required: ['category', 'severity', 'flagged_substring', 'message', 'suggestion'],
              properties: {
                category: { type: Type.STRING },
                severity: { type: Type.STRING },
                flagged_substring: { type: Type.STRING },
                message: { type: Type.STRING },
                suggestion: { type: Type.STRING },
              },
            },
          },
        },
      },
    };

    let parsed: Record<string, any> = {};
    let geminiUnavailable = false;
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: analysisPrompt,
        config: analysisConfig,
      });
      parsed = JSON.parse((response.text ?? '{}').trim());
    } catch {
      try {
        const fallbackResponse = await ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: analysisPrompt,
          config: analysisConfig,
        });
        parsed = JSON.parse((fallbackResponse.text ?? '{}').trim());
      } catch {
        geminiUnavailable = true;
      }
    }

    const semanticMatches = (parsed.semantic_matches ?? [])
      .map((m: Record<string, unknown>, idx: number) => {
        const sub = String(m.submitted_substring ?? '');
        const offsets = resolveSubstringOffsetFuzzy(normalizedText, sub);
        if (!offsets) return null;
        const refDoc = combinedCorpus.find((c) => String(c.id) === String(m.source_id));
        const matchedSlice = normalizedText.slice(offsets.start, offsets.end);
        const isQuoted =
          Boolean(m.is_quoted) || quoteSpans.some((q) => offsets.start >= q.start && offsets.end <= q.end);
        const isBib = Boolean(m.is_bibliography) || (bibStart !== null && offsets.start >= bibStart);

        return {
          id: `gemini-${idx}-${offsets.start}`,
          sourceGroupHash: refDoc ? `src-${refDoc.id}` : `semantic-${idx}`,
          sourceType: refDoc?.sourceType ?? 'ai_paraphrase',
          detectionMethod: 'gemini_semantic' as const,
          sourceTitle: refDoc?.title ?? 'Semantic / Mosaic Paraphrase Detection',
          sourceUrl: refDoc?.url ?? null,
          sourceDomain: refDoc?.domain ?? 'semantic-analysis',
          sourceAuthor: refDoc?.author ?? 'Gemini Semantic Engine',
          startCharOffset: offsets.start,
          endCharOffset: offsets.end,
          matchedWordCount: matchedSlice.trim().split(/\s+/).length,
          similarityScore: (() => {
            const raw = Number(m.similarity_score ?? 75);
            const pct = raw > 0 && raw <= 1 ? raw * 100 : raw;
            return Math.max(0, Math.min(100, Math.round(pct)));
          })(),
          submittedExcerpt: matchedSlice,
          matchedExcerpt: String(m.matched_source_excerpt ?? refDoc?.text.slice(0, 600) ?? ''),
          aiExplanation: `[${String(m.plagiarism_type ?? 'paraphrase')}] ${String(m.explanation ?? '')}`,
          isQuoted,
          isBibliography: isBib,
        };
      })
      .filter(Boolean);

    const aiMarkers = (parsed.ai_writing?.stylistic_markers ?? [])
      .map((marker: Record<string, unknown>, idx: number) => {
        const sub = String(marker.submitted_substring ?? '');
        const offsets = resolveSubstringOffsetFuzzy(normalizedText, sub);
        if (!offsets) return null;
        return {
          id: `ai-marker-${idx}`,
          startCharOffset: offsets.start,
          endCharOffset: offsets.end,
          text: normalizedText.slice(offsets.start, offsets.end),
          rationale: String(marker.rationale ?? ''),
        };
      })
      .filter(Boolean);

    const annotations = includeGrammarCheck
      ? (parsed.annotations ?? [])
          .map((ann: Record<string, unknown>, idx: number) => {
            const sub = String(ann.flagged_substring ?? '');
            const offsets = resolveSubstringOffsetFuzzy(normalizedText, sub);
            if (!offsets) return null;
            return {
              id: `ann-${idx}`,
              category: String(ann.category ?? 'grammar'),
              severity: String(ann.severity ?? 'warning'),
              startCharOffset: offsets.start,
              endCharOffset: offsets.end,
              flaggedText: normalizedText.slice(offsets.start, offsets.end),
              message: String(ann.message ?? ''),
              suggestion: String(ann.suggestion ?? ''),
            };
          })
          .filter(Boolean)
      : [];

    const validFormat = ['pdf', 'docx', 'txt', 'rtf', 'raw_text', 'url'].includes(String(sourceFormat))
      ? (sourceFormat as SimilarityReport['sourceFormat'])
      : 'raw_text';

    const newReport: SimilarityReport = {
      id: `doc-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      digitalReceiptId: crypto.randomUUID(),
      title: typeof title === 'string' && title.trim() ? title.trim() : 'Untitled Submission',
      author: typeof author === 'string' && author.trim() ? author.trim() : authReq.authUser.fullName,
      submittedAt: new Date().toISOString(),
      sourceFormat: validFormat,
      indexInRepository: Boolean(indexInRepository),
      tenantId: tenant?.id,
      ownerUserId: authReq.authUser.id,
      grammarCheckEnabled: Boolean(includeGrammarCheck),
      languageVariant: String(languageVariant),
      grammarScore: includeGrammarCheck
        ? Math.max(0, Math.min(100, Math.round(Number(parsed.grammar_summary?.score_pct ?? 85))))
        : null,
      readabilityGrade: includeGrammarCheck
        ? String(parsed.grammar_summary?.readability_level ?? 'Academic Standard')
        : null,
      grammarSummary: includeGrammarCheck
        ? String(
            parsed.grammar_summary?.summary_notes ??
              (geminiUnavailable
                ? 'Local matching completed; AI grammar service temporarily busy—retry on-demand check in viewer.'
                : ''),
          )
        : null,
      webSearchUsed: canWebSearch,
      comparedReportIds: [...explicitIds],
      wordCount,
      charCount: normalizedText.length,
      extractedText: normalizedText,
      aiWriting: canAiDetect
        ? {
            probabilityPct: Math.max(0, Math.min(100, Number(parsed.ai_writing?.ai_probability_pct ?? 0))),
            confidence: (['low', 'medium', 'high'].includes(String(parsed.ai_writing?.ai_confidence))
              ? String(parsed.ai_writing?.ai_confidence)
              : 'low') as 'low' | 'medium' | 'high',
            perplexityAssessment: String(
              parsed.ai_writing?.perplexity_assessment ??
                (geminiUnavailable ? 'AI stylometry temporarily unavailable during provider peak load.' : ''),
            ),
            burstinessAssessment: String(
              parsed.ai_writing?.burstiness_assessment ??
                (geminiUnavailable ? '4-gram exact and fuzzy sentence similarity algorithms ran normally.' : ''),
            ),
            markers: aiMarkers,
          }
        : {
            probabilityPct: 0,
            confidence: 'low' as const,
            perplexityAssessment: 'AI content detection is disabled on this workspace plan or revoked by administrator.',
            burstinessAssessment: '4-gram exact and fuzzy sentence similarity algorithms ran normally.',
            markers: [],
          },
      matches: [...localAndFuzzyMatches, ...semanticMatches],
      annotations,
    };

    db.reports.unshift(newReport);
    if (tenant) {
      tenant.wordsUsedThisCycle += wordCount;
      tenant.papersUsedThisCycle += 1;
      const estimatedCost =
        Math.round((wordCount / 1000) * (includeGrammarCheck ? 0.018 : 0.012) * 100) / 100 || 0.01;
      db.apiCostLedger.unshift({
        id: `cost-${Date.now()}`,
        date: new Date().toISOString(),
        tenantId: tenant.id,
        organizationName: tenant.organizationName,
        documentTitle: newReport.title,
        wordsAnalyzed: wordCount,
        estimatedApiCost: estimatedCost,
        grammarCheckUsed: Boolean(includeGrammarCheck),
      });
      appendAuditLog(
        db,
        authReq.authUser.email,
        'DOCUMENT_ANALYZED',
        newReport.digitalReceiptId,
        `Analyzed "${newReport.title}" (${wordCount} words, ${newReport.matches.length} matched spans) for ${tenant.organizationName}.`,
      );
    }
    saveDb(db);

    return res.json(newReport);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unexpected analysis error';
    return res.status(500).json({ error: message });
  }
});

// On-demand optional Grammar & Language Check
app.post('/api/grammar-check', requireAuth, async (req, res) => {
  try {
    const authReq = req as Request & { authUser: StoredUserRecord };
    const { reportId, languageVariant = 'en-US' } = req.body ?? {};
    const db = loadDb();
    const report = db.reports.find((r) => r.id === reportId);
    if (!report) {
      return res.status(404).json({ error: 'Report not found.' });
    }
    if (authReq.authUser.role !== 'admin' && report.tenantId !== authReq.authUser.tenantId) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    const tenant = db.tenants.find((t) => t.id === authReq.authUser.tenantId);
    const plan = tenant ? db.plans.find((p) => p.id === tenant.planId) : undefined;
    const effective = resolveEffectiveFeatures(plan, tenant, authReq.authUser.role === 'admin');
    if (authReq.authUser.role !== 'admin' && !effective.grammarCheckIncluded) {
      return res.status(403).json({
        error: 'Grammar Checker is disabled on your current plan or revoked by administrator.',
      });
    }

    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Language Standard: ${languageVariant}\n\n=== DOCUMENT_TEXT ===\n${report.extractedText}`,
      config: {
        systemInstruction:
          'You are an academic proofreading, grammar, spelling, punctuation, and style editor. ' +
          'Inspect DOCUMENT_TEXT for grammar errors, spelling mistakes, punctuation issues, awkward syntax, and citation formatting issues. ' +
          'Every flagged_substring MUST be copied verbatim from DOCUMENT_TEXT.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          required: ['score_pct', 'readability_level', 'summary_notes', 'annotations'],
          properties: {
            score_pct: { type: Type.NUMBER },
            readability_level: { type: Type.STRING },
            summary_notes: { type: Type.STRING },
            annotations: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                required: ['category', 'severity', 'flagged_substring', 'message', 'suggestion'],
                properties: {
                  category: { type: Type.STRING },
                  severity: { type: Type.STRING },
                  flagged_substring: { type: Type.STRING },
                  message: { type: Type.STRING },
                  suggestion: { type: Type.STRING },
                },
              },
            },
          },
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    const annotations = (parsed.annotations ?? [])
      .map((ann: Record<string, unknown>, idx: number) => {
        const sub = String(ann.flagged_substring ?? '');
        const offsets = resolveSubstringOffsetFuzzy(report.extractedText, sub);
        if (!offsets) return null;
        return {
          id: `gram-${Date.now()}-${idx}`,
          category: String(ann.category ?? 'grammar'),
          severity: String(ann.severity ?? 'warning'),
          startCharOffset: offsets.start,
          endCharOffset: offsets.end,
          flaggedText: report.extractedText.slice(offsets.start, offsets.end),
          message: String(ann.message ?? ''),
          suggestion: String(ann.suggestion ?? ''),
        };
      })
      .filter(Boolean);

    report.grammarCheckEnabled = true;
    report.languageVariant = String(languageVariant);
    report.grammarScore = Math.max(0, Math.min(100, Math.round(Number(parsed.score_pct ?? 85))));
    report.readabilityGrade = String(parsed.readability_level ?? 'Academic Standard');
    report.grammarSummary = String(parsed.summary_notes ?? '');
    report.annotations = annotations;

    appendAuditLog(
      db,
      authReq.authUser.email,
      'GRAMMAR_CHECK_RUN',
      report.digitalReceiptId,
      `Ran optional ${languageVariant} grammar & language check on "${report.title}". Score: ${report.grammarScore}/100.`,
    );
    saveDb(db);

    return res.json(report);
  } catch (err: unknown) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Grammar check failed.' });
  }
});

// Plagiarism Remover, AI-Plagiarism Remover (Humanizer), Hybrid Cleaner & Dedicated Grammar Checker
app.post('/api/rewrite-and-check', requireAuth, async (req, res) => {
  try {
    const authReq = req as Request & { authUser: StoredUserRecord; authTenant?: TenantSubscription };
    const {
      text,
      mode = 'hybrid_full_clean',
      languageVariant = 'en-US',
      strength = 'balanced',
      preserveCitations = true,
      sourceReportId,
      flaggedExcerpts = [],
      title = 'Manuscript Clean Draft',
    } = req.body ?? {};

    if (typeof text !== 'string' || text.trim().length < 25) {
      return res.status(400).json({ error: 'Please provide at least 25 characters of text to process.' });
    }

    const validMode = ['plagiarism_remover', 'ai_plagiarism_remover', 'hybrid_full_clean', 'grammar_checker'].includes(
      String(mode),
    )
      ? String(mode)
      : 'hybrid_full_clean';

    const db = loadDb();
    const tenant = db.tenants.find((t) => t.id === authReq.authUser.tenantId);
    const plan = tenant ? db.plans.find((p) => p.id === tenant.planId) : undefined;
    const effectiveFeatures = resolveEffectiveFeatures(
      plan,
      tenant,
      authReq.authUser.role === 'admin',
    );

    if (tenant && authReq.authUser.role !== 'admin') {
      if (['suspended', 'cancelled', 'expired'].includes(tenant.status)) {
        return res.status(403).json({
          error: `Subscription for "${tenant.organizationName}" is ${tenant.status}. Please renew or upgrade.`,
        });
      }
      if (validMode === 'plagiarism_remover' && !effectiveFeatures.plagiarismRemoverIncluded) {
        return res.status(403).json({
          error: 'Plagiarism Remover is not included in your plan or has been revoked by administrator.',
        });
      }
      if (validMode === 'ai_plagiarism_remover' && !effectiveFeatures.aiRemoverIncluded) {
        return res.status(403).json({
          error: 'AI Plagiarism Remover is not included in your plan or has been revoked by administrator.',
        });
      }
      if (
        validMode === 'hybrid_full_clean' &&
        (!effectiveFeatures.plagiarismRemoverIncluded ||
          !effectiveFeatures.aiRemoverIncluded ||
          !effectiveFeatures.grammarCheckIncluded)
      ) {
        return res.status(403).json({
          error:
            'Hybrid Full Clean requires Plagiarism Remover, AI Plagiarism Remover, and Grammar Checker permissions.',
        });
      }
      if (validMode === 'grammar_checker' && !effectiveFeatures.grammarCheckIncluded) {
        return res.status(403).json({
          error: 'Grammar Checker is not included in your plan or has been revoked by administrator.',
        });
      }
    }

    const normalizedInput = normalizeDocumentText(text).slice(0, 45000);
    const wordCount = normalizedInput.split(/\s+/).filter(Boolean).length;
    if (tenant && authReq.authUser.role !== 'admin' && wordCount > tenant.maxWordsPerDocument) {
      return res.status(413).json({
        error: `Input (${wordCount.toLocaleString()} words) exceeds single-document limit (${tenant.maxWordsPerDocument.toLocaleString()} words).`,
      });
    }

    const strengthInstruction =
      strength === 'light'
        ? 'Keep original sentence boundaries and voice while replacing overlapping phrasing or fixing errors.'
        : strength === 'deep'
          ? 'Perform deep clause restructuring, active/passive voice variation, and thorough lexical reformulation while preserving core factual claims.'
          : 'Restructure sentences naturally with balanced academic clarity while preserving factual meaning and citations.';

    const modeDirective: Record<string, string> = {
      plagiarism_remover:
        'Rewrite the manuscript to eliminate verbatim overlap, n-gram copying, and close paraphrasing against source materials. ' +
        'Restructure clauses, synthesize ideas in fresh wording, and preserve factual accuracy.',
      ai_plagiarism_remover:
        'Humanize and de-AI the text so it reads like authentic human academic or professional prose. ' +
        'Remove robotic transition phrases ("Furthermore, it is worth noting", "In conclusion", "It is imperative to"), vary sentence length and rhythm (increase natural burstiness), and replace predictable LLM phrasing with natural, varied human expression.',
      hybrid_full_clean:
        'Perform a complete 3-stage refinement: (1) eliminate copied phrasing and n-gram plagiarism overlap, (2) humanize uniform AI-generated cadence and templated phrasing into natural human prose, and (3) fix all grammar, spelling, punctuation, and academic style errors.',
      grammar_checker:
        'Proofread and correct grammar, spelling, punctuation, subject-verb agreement, articles, prepositions, and sentence clarity according to the requested language standard. Keep the author’s original vocabulary and meaning intact while fixing language errors.',
    };

    const excerptsBlock =
      Array.isArray(flaggedExcerpts) && flaggedExcerpts.length > 0
        ? `\n\n=== FLAGGED PASSAGES TO PRIORITIZE ===\n${flaggedExcerpts
            .slice(0, 12)
            .map((e, i) => `${i + 1}. "${String(e).slice(0, 350)}"`)
            .join('\n')}`
        : '';

    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents:
        `Mode: ${validMode}\nLanguage Standard: ${languageVariant}\nRewrite Intensity: ${strength}\n` +
        `Preserve Citations & Numbers: ${preserveCitations ? 'Yes (keep parenthetical citations, references section, quotes, and statistics accurate)' : 'No'}` +
        excerptsBlock +
        `\n\n=== ORIGINAL_TEXT ===\n${normalizedInput}`,
      config: {
        systemInstruction:
          `You are SourceTrace's academic editing, anti-plagiarism rewriting, AI-humanization, and grammar engine. ` +
          `${modeDirective[validMode]} ${strengthInstruction} ` +
          `Return the complete processed document in cleaned_text (never summarize or truncate the manuscript), a realistic grammar quality score (0-100), readability level, concise summary notes, and up to 18 itemized changes showing exact before -> after spans and reasons.`,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          required: ['cleaned_text', 'grammar_score', 'readability_grade', 'summary_notes', 'changes'],
          properties: {
            cleaned_text: { type: Type.STRING },
            grammar_score: { type: Type.NUMBER },
            readability_grade: { type: Type.STRING },
            summary_notes: { type: Type.STRING },
            changes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                required: ['type', 'original', 'revised', 'reason'],
                properties: {
                  type: { type: Type.STRING },
                  original: { type: Type.STRING },
                  revised: { type: Type.STRING },
                  reason: { type: Type.STRING },
                },
              },
            },
          },
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      cleaned_text?: string;
      grammar_score?: number;
      readability_grade?: string;
      summary_notes?: string;
      changes?: Array<{ type?: string; original?: string; revised?: string; reason?: string }>;
    };

    const cleanedText = normalizeDocumentText(String(parsed.cleaned_text ?? ''));
    if (!cleanedText || cleanedText.length < 15) {
      return res.status(502).json({ error: 'Writing engine returned an empty response. Please try again.' });
    }

    // Deterministic corpus similarity verification: before vs. after against REFERENCE_CORPUS + indexed repository reports
    const repoCorpus: RepositoryDoc[] = [
      ...REFERENCE_CORPUS,
      ...db.reports
        .filter((r) => r.indexInRepository && r.id !== sourceReportId)
        .map((r) => ({
          id: r.id,
          title: r.title,
          author: r.author,
          sourceType: 'internal_repository' as const,
          domain: 'internal-repository',
          text: r.extractedText,
        })),
    ];

    const computeCorpusSimilarityPct = (sample: string, matches: ReturnType<typeof runMultiAlgorithmLocalMatch>) => {
      const words = sample.trim().split(/\s+/).filter(Boolean).length;
      if (words === 0 || matches.length === 0) return 0;
      const intervals = matches
        .map((m) => [m.startCharOffset, m.endCharOffset] as [number, number])
        .sort((a, b) => a[0] - b[0]);
      const merged: Array<[number, number]> = [];
      for (const iv of intervals) {
        if (merged.length === 0 || iv[0] > merged[merged.length - 1][1]) {
          merged.push([...iv]);
        } else {
          merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], iv[1]);
        }
      }
      const matchedChars = merged.reduce((s, [a, b]) => s + Math.max(0, b - a), 0);
      return Math.min(100, Math.round((matchedChars / Math.max(1, sample.length)) * 100));
    };

    const beforeMatches = runMultiAlgorithmLocalMatch(normalizedInput, repoCorpus);
    const afterMatches = runMultiAlgorithmLocalMatch(cleanedText, repoCorpus);
    const beforeSimilarityPct = computeCorpusSimilarityPct(normalizedInput, beforeMatches);
    const afterSimilarityPct = computeCorpusSimilarityPct(cleanedText, afterMatches);

    // Measure lexical rewrite novelty comparing cleanedText vs original input itself
    const selfOverlapMatches = runMultiAlgorithmLocalMatch(cleanedText, [
      {
        id: 'orig-input',
        title: 'Original Draft',
        author: authReq.authUser.fullName,
        sourceType: 'internal_repository',
        domain: 'draft',
        text: normalizedInput,
      },
    ]);
    const retainedPhrasingPct = computeCorpusSimilarityPct(cleanedText, selfOverlapMatches);
    const rewriteNoveltyPct =
      validMode === 'grammar_checker'
        ? Math.max(0, 100 - retainedPhrasingPct)
        : Math.max(10, Math.min(99, 100 - retainedPhrasingPct));

    const changes = (parsed.changes ?? []).slice(0, 20).map((c, idx) => ({
      id: `chg-${Date.now()}-${idx}`,
      type: String(c.type ?? validMode),
      original: String(c.original ?? ''),
      revised: String(c.revised ?? ''),
      reason: String(c.reason ?? ''),
    }));

    if (tenant) {
      db.apiCostLedger.unshift({
        id: `cost-${Date.now()}`,
        date: new Date().toISOString(),
        tenantId: tenant.id,
        organizationName: tenant.organizationName,
        documentTitle: `${title} (${validMode})`,
        wordsAnalyzed: wordCount,
        estimatedApiCost: Math.round((wordCount / 1000) * 0.015 * 100) / 100 || 0.01,
        grammarCheckUsed: validMode === 'grammar_checker' || validMode === 'hybrid_full_clean',
      });
    }
    appendAuditLog(
      db,
      authReq.authUser.email,
      `TOOL_${validMode.toUpperCase()}`,
      String(title).slice(0, 60),
      `Processed ${wordCount} words via ${validMode} (corpus similarity ${beforeSimilarityPct}% -> ${afterSimilarityPct}%).`,
    );
    saveDb(db);

    return res.json({
      mode: validMode,
      languageVariant,
      originalWordCount: wordCount,
      cleanedWordCount: cleanedText.split(/\s+/).filter(Boolean).length,
      cleanedText,
      beforeSimilarityPct,
      afterSimilarityPct,
      rewriteNoveltyPct,
      grammarScore: Math.max(0, Math.min(100, Math.round(Number(parsed.grammar_score ?? 90)))),
      readabilityGrade: String(parsed.readability_grade ?? 'Academic Standard'),
      summaryNotes: String(parsed.summary_notes ?? ''),
      changes,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unable to process text.';
    return res.status(500).json({ error: message });
  }
});

// Reports & Repository endpoints (tenant-scoped for subscribers, global for admin)
app.get('/api/reports', requireAuth, (req, res) => {
  const authReq = req as Request & { authUser: StoredUserRecord };
  const db = loadDb();
  const visible =
    authReq.authUser.role === 'admin'
      ? db.reports
      : db.reports.filter((r) => r.tenantId === authReq.authUser.tenantId || r.ownerUserId === authReq.authUser.id);
  res.json({ reports: visible });
});

app.post('/api/reports/:id/toggle-index', requireAuth, (req, res) => {
  const authReq = req as Request & { authUser: StoredUserRecord };
  const db = loadDb();
  const report = db.reports.find((r) => r.id === req.params.id);
  if (!report) return res.status(404).json({ error: 'Report not found.' });
  if (authReq.authUser.role !== 'admin' && report.tenantId !== authReq.authUser.tenantId) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  report.indexInRepository = !report.indexInRepository;
  appendAuditLog(
    db,
    authReq.authUser.email,
    'REPOSITORY_INDEX_TOGGLED',
    report.digitalReceiptId,
    `Set indexInRepository=${report.indexInRepository} for "${report.title}".`,
  );
  saveDb(db);
  res.json(report);
});

app.delete('/api/reports/:id', requireAuth, (req, res) => {
  const authReq = req as Request & { authUser: StoredUserRecord };
  const db = loadDb();
  const target = db.reports.find((r) => r.id === req.params.id);
  if (!target) return res.status(404).json({ error: 'Report not found.' });
  if (authReq.authUser.role !== 'admin' && target.tenantId !== authReq.authUser.tenantId) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  db.reports = db.reports.filter((r) => r.id !== req.params.id);
  appendAuditLog(
    db,
    authReq.authUser.email,
    'REPORT_DELETED',
    target.digitalReceiptId,
    `Deleted "${target.title}" from repository.`,
  );
  saveDb(db);
  res.json({ ok: true });
});

// User / Admin option to delete or unindex their entire repository
app.delete('/api/repository', requireAuth, (req, res) => {
  const authReq = req as Request & { authUser: StoredUserRecord };
  const mode = req.query.mode === 'unindex' ? 'unindex' : 'purge';
  const db = loadDb();
  const isOwned = (r: SimilarityReport) =>
    authReq.authUser.role === 'admin' ||
    r.tenantId === authReq.authUser.tenantId ||
    r.ownerUserId === authReq.authUser.id;

  let affectedCount = 0;
  if (mode === 'unindex') {
    db.reports = db.reports.map((r) => {
      if (isOwned(r) && r.indexInRepository) {
        affectedCount++;
        return { ...r, indexInRepository: false };
      }
      return r;
    });
  } else {
    const before = db.reports.length;
    db.reports = db.reports.filter((r) => !isOwned(r));
    affectedCount = before - db.reports.length;
  }

  appendAuditLog(
    db,
    authReq.authUser.email,
    mode === 'unindex' ? 'REPOSITORY_UNINDEXED_ALL' : 'REPOSITORY_PURGED_ALL',
    authReq.authUser.tenantId,
    `${mode === 'unindex' ? 'Unindexed' : 'Permanently deleted'} ${affectedCount} repository documents.`,
  );
  saveDb(db);
  res.json({ ok: true, affectedCount, mode });
});

// SaaS Accounting & Subscription Admin Module API (Admin only)
app.get('/api/admin/state', requireAdmin, (_req, res) => {
  const db = loadDb();
  res.json({
    plans: db.plans,
    tenants: db.tenants,
    users: db.users.map(sanitizeUser),
    invoices: db.invoices,
    apiCostLedger: db.apiCostLedger,
    apiKeys: db.apiKeys,
    auditLogs: db.auditLogs,
    settings: db.settings,
  });
});

// Registered Users Management (Admin only)
app.get('/api/admin/users', requireAdmin, (_req, res) => {
  const db = loadDb();
  res.json({ users: db.users.map(sanitizeUser) });
});

app.post('/api/admin/users', requireAdmin, (req, res) => {
  const db = loadDb();
  const authReq = req as Request & { authUser: StoredUserRecord };
  const {
    fullName,
    email,
    password,
    role = 'subscriber',
    tenantId,
    organizationName,
    planId = 'plan-trial',
    billingCycle,
    durationDays,
    status = 'active',
    generateInvoice = false,
    featureOverrides,
  } = req.body ?? {};
  const cleanEmail = String(email ?? '').trim().toLowerCase();
  const cleanName = String(fullName ?? '').trim();

  if (!cleanName || !cleanEmail || !cleanEmail.includes('@')) {
    return res.status(400).json({ error: 'Valid full name and email address are required.' });
  }
  if (typeof password !== 'string' || password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }
  if (db.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
    return res.status(409).json({ error: 'A user with this email already exists.' });
  }

  let resolvedTenantId = typeof tenantId === 'string' && db.tenants.some((t) => t.id === tenantId) ? tenantId : '';
  const sanitizedOverrides = sanitizeFeatureOverrides(featureOverrides);
  if (!resolvedTenantId) {
    const selectedPlan = db.plans.find((p) => p.id === planId) ?? db.plans.find((p) => p.id === 'plan-trial') ?? db.plans[0];
    const resolvedCycle: BillingCycle =
      selectedPlan.monthlyPrice === 0 ? 'trial' : billingCycle === 'annual' ? 'annual' : 'monthly';
    const resolvedDays = Math.max(
      1,
      Number(
        durationDays ??
          (resolvedCycle === 'annual' ? Math.max(365, selectedPlan.durationDays) : selectedPlan.durationDays),
      ),
    );
    const now = new Date();
    const newTenant: TenantSubscription = {
      id: `ten-${crypto.randomBytes(4).toString('hex')}`,
      organizationName: String(organizationName ?? '').trim() || `${cleanName}'s Workspace`,
      contactName: cleanName,
      contactEmail: cleanEmail,
      taxId: '',
      planId: selectedPlan.id,
      billingCycle: resolvedCycle,
      status: resolvedCycle === 'trial' ? 'trial' : 'active',
      durationDays: resolvedDays,
      wordsUsedThisCycle: 0,
      monthlyWordQuota: selectedPlan.monthlyWordQuota,
      extraCreditWords: 0,
      papersUsedThisCycle: 0,
      maxPapersQuota: selectedPlan.maxPapersQuota,
      extraCreditPapers: 0,
      maxWordsPerDocument: selectedPlan.maxWordsPerDocument,
      currentPeriodStart: now.toISOString(),
      currentPeriodEnd: new Date(now.getTime() + resolvedDays * 86400000).toISOString(),
      autoRenew: resolvedCycle !== 'trial',
      featureOverrides: sanitizedOverrides,
      createdAt: now.toISOString(),
    };
    db.tenants.unshift(newTenant);
    resolvedTenantId = newTenant.id;

    if (generateInvoice && selectedPlan.monthlyPrice > 0) {
      const subtotal = resolvedCycle === 'annual' ? selectedPlan.annualPrice : selectedPlan.monthlyPrice;
      const taxRatePct = db.settings.defaultTaxRatePct;
      const taxAmount = Math.round(subtotal * (taxRatePct / 100) * 100) / 100;
      const invNum = `${db.settings.invoicePrefix}-${now.getFullYear()}-${db.invoiceSequence++}`;
      db.invoices.unshift({
        id: `inv-${Date.now()}`,
        invoiceNumber: invNum,
        tenantId: newTenant.id,
        organizationName: newTenant.organizationName,
        planName: `${selectedPlan.name} (${resolvedCycle})`,
        billingCycle: resolvedCycle,
        issuedAt: now.toISOString(),
        dueAt: new Date(now.getTime() + 7 * 86400000).toISOString(),
        paidAt: now.toISOString(),
        subtotal,
        discountAmount: 0,
        taxRatePct,
        taxAmount,
        total: Math.round((subtotal + taxAmount) * 100) / 100,
        currency: db.settings.currencyCode,
        status: 'paid',
        paymentMethod: 'manual',
        transactionRef: `ADM-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
        notes: `Admin-provisioned user account (${resolvedDays}-day cycle).`,
      });
    }
  }

  const userRole: AccountRole =
    role === 'admin' || role === 'instructor' || role === 'student' || role === 'subscriber'
      ? role
      : 'subscriber';
  const userRecord: StoredUserRecord = {
    id: `usr-${crypto.randomBytes(4).toString('hex')}`,
    email: cleanEmail,
    fullName: cleanName,
    role: userRole,
    status: status === 'suspended' ? 'suspended' : 'active',
    tenantId: resolvedTenantId,
    passwordHash: hashPassword(password),
    createdAt: new Date().toISOString(),
    lastLoginAt: null,
  };
  db.users.unshift(userRecord);
  appendAuditLog(
    db,
    authReq.authUser.email,
    'USER_CREATED',
    userRecord.email,
    `Admin registered ${userRole} user "${cleanName}" (${cleanEmail}).`,
  );
  saveDb(db);
  res.json(sanitizeUser(userRecord));
});

app.patch('/api/admin/users/:id', requireAdmin, (req, res) => {
  const db = loadDb();
  const authReq = req as Request & { authUser: StoredUserRecord };
  const user = db.users.find((u) => u.id === req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found.' });

  const {
    fullName,
    email,
    role,
    tenantId,
    status,
    newPassword,
    organizationName,
    planId,
    billingCycle,
    subscriptionStatus,
    extendDays,
    maxPapersQuota,
    monthlyWordQuota,
    extraCreditPapers,
    extraCreditWords,
    resetUsage,
    featureOverrides,
    resetFeatureOverrides,
  } = req.body ?? {};

  if (typeof fullName === 'string' && fullName.trim()) {
    user.fullName = fullName.trim();
  }
  if (typeof email === 'string' && email.trim()) {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail.includes('@')) {
      return res.status(400).json({ error: 'Invalid email address.' });
    }
    if (db.users.some((u) => u.id !== user.id && u.email.toLowerCase() === cleanEmail)) {
      return res.status(409).json({ error: 'Another user already uses that email.' });
    }
    user.email = cleanEmail;
  }
  if (role === 'admin' || role === 'subscriber' || role === 'instructor' || role === 'student') {
    if (user.id === authReq.authUser.id && role !== 'admin') {
      return res.status(400).json({ error: 'You cannot remove admin privileges from your own active account.' });
    }
    user.role = role;
  }
  if (typeof tenantId === 'string' && db.tenants.some((t) => t.id === tenantId)) {
    user.tenantId = tenantId;
  }
  if (status === 'active' || status === 'suspended') {
    if (user.id === authReq.authUser.id && status === 'suspended') {
      return res.status(400).json({ error: 'You cannot suspend your own currently signed-in admin account.' });
    }
    user.status = status;
    if (status === 'suspended') {
      db.sessions = db.sessions.filter((s) => s.userId !== user.id);
    }
  }
  if (typeof newPassword === 'string' && newPassword.length > 0) {
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters.' });
    }
    user.passwordHash = hashPassword(newPassword);
  }

  // Unified plan, organization, quota & feature override management on the user's workspace
  const tenant = db.tenants.find((t) => t.id === user.tenantId);
  if (tenant) {
    if (typeof organizationName === 'string' && organizationName.trim()) {
      tenant.organizationName = organizationName.trim();
    }
    if (typeof planId === 'string' && planId !== tenant.planId) {
      const nextPlan = db.plans.find((p) => p.id === planId);
      if (nextPlan) {
        tenant.planId = nextPlan.id;
        tenant.monthlyWordQuota = nextPlan.monthlyWordQuota;
        tenant.maxPapersQuota = nextPlan.maxPapersQuota;
        tenant.maxWordsPerDocument = nextPlan.maxWordsPerDocument;
        tenant.durationDays = nextPlan.durationDays;
      }
    }
    if (billingCycle === 'monthly' || billingCycle === 'annual' || billingCycle === 'trial') {
      tenant.billingCycle = billingCycle;
    }
    if (
      subscriptionStatus === 'active' ||
      subscriptionStatus === 'trial' ||
      subscriptionStatus === 'past_due' ||
      subscriptionStatus === 'expired' ||
      subscriptionStatus === 'suspended' ||
      subscriptionStatus === 'cancelled'
    ) {
      tenant.status = subscriptionStatus;
    }
    if (typeof maxPapersQuota === 'number' && Number.isFinite(maxPapersQuota) && maxPapersQuota >= 1) {
      tenant.maxPapersQuota = Math.round(maxPapersQuota);
    }
    if (typeof monthlyWordQuota === 'number' && Number.isFinite(monthlyWordQuota) && monthlyWordQuota >= 1000) {
      tenant.monthlyWordQuota = Math.round(monthlyWordQuota);
    }
    if (typeof extraCreditPapers === 'number' && Number.isFinite(extraCreditPapers) && extraCreditPapers >= 0) {
      tenant.extraCreditPapers = Math.round(extraCreditPapers);
    }
    if (typeof extraCreditWords === 'number' && Number.isFinite(extraCreditWords) && extraCreditWords >= 0) {
      tenant.extraCreditWords = Math.round(extraCreditWords);
    }
    if (typeof extendDays === 'number' && Number.isFinite(extendDays) && extendDays > 0) {
      const base = Math.max(Date.now(), new Date(tenant.currentPeriodEnd).getTime());
      tenant.currentPeriodEnd = new Date(base + extendDays * 86400000).toISOString();
      tenant.durationDays += Math.round(extendDays);
      if (tenant.status === 'expired') tenant.status = 'active';
    }
    if (resetUsage === true) {
      tenant.wordsUsedThisCycle = 0;
      tenant.papersUsedThisCycle = 0;
    }
    if (resetFeatureOverrides === true) {
      tenant.featureOverrides = {};
    } else if (featureOverrides && typeof featureOverrides === 'object') {
      tenant.featureOverrides = sanitizeFeatureOverrides(featureOverrides);
    }
  }

  const ovSummary = summarizeFeatureOverrides(tenant?.featureOverrides);
  const ovNote =
    ovSummary.granted.length || ovSummary.revoked.length
      ? ` | Feature overrides: +[${ovSummary.granted.join(', ')}] -[${ovSummary.revoked.join(', ')}]`
      : '';
  appendAuditLog(
    db,
    authReq.authUser.email,
    'USER_UPDATED',
    user.email,
    `Updated user "${user.fullName}" (type: ${user.role}, status: ${user.status ?? 'active'}, plan: ${tenant?.planId ?? 'none'}${ovNote}).`,
  );
  saveDb(db);
  res.json(sanitizeUser(user));
});

app.delete('/api/admin/users/:id', requireAdmin, (req, res) => {
  const db = loadDb();
  const authReq = req as Request & { authUser: StoredUserRecord };
  const target = db.users.find((u) => u.id === req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.id === authReq.authUser.id) {
    return res.status(400).json({ error: 'Cannot delete the currently logged-in admin account.' });
  }
  db.users = db.users.filter((u) => u.id !== target.id);
  db.sessions = db.sessions.filter((s) => s.userId !== target.id);
  appendAuditLog(db, authReq.authUser.email, 'USER_DELETED', target.email, `Deleted user account "${target.email}".`);
  saveDb(db);
  res.json({ ok: true });
});

app.post('/api/admin/plans', requireAdmin, (req, res) => {
  const db = loadDb();
  const body = req.body ?? {};
  const plan = {
    id: `plan-${crypto.randomBytes(3).toString('hex')}`,
    name: String(body.name ?? 'Custom Plan'),
    targetAudience: String(body.targetAudience ?? 'For organizations'),
    monthlyPrice: Math.max(0, Number(body.monthlyPrice ?? 49)),
    annualPrice: Math.max(0, Number(body.annualPrice ?? 490)),
    durationDays: Math.max(1, Number(body.durationDays ?? 30)),
    monthlyWordQuota: Math.max(1000, Number(body.monthlyWordQuota ?? 100000)),
    maxPapersQuota: Math.max(1, Number(body.maxPapersQuota ?? 50)),
    maxWordsPerDocument: Math.max(500, Number(body.maxWordsPerDocument ?? 25000)),
    maxFileSizeMb: Math.max(1, Number(body.maxFileSizeMb ?? 25)),
    aiDetectionIncluded: Boolean(body.aiDetectionIncluded ?? true),
    grammarCheckIncluded: Boolean(body.grammarCheckIncluded ?? true),
    plagiarismRemoverIncluded: Boolean(body.plagiarismRemoverIncluded ?? true),
    aiRemoverIncluded: Boolean(body.aiRemoverIncluded ?? true),
    webSearchIncluded: Boolean(body.webSearchIncluded ?? true),
    bulkUploadIncluded: Boolean(body.bulkUploadIncluded ?? true),
    pdfExportIncluded: Boolean(body.pdfExportIncluded ?? true),
    apiAccessIncluded: Boolean(body.apiAccessIncluded ?? false),
    whiteLabelPdfIncluded: Boolean(body.whiteLabelPdfIncluded ?? false),
    seatsIncluded: Math.max(1, Number(body.seatsIncluded ?? 5)),
    isActive: Boolean(body.isActive ?? true),
  };
  db.plans.push(plan);
  appendAuditLog(db, 'admin', 'PLAN_CREATED', plan.id, `Created subscription plan "${plan.name}".`);
  saveDb(db);
  res.json(plan);
});

app.put('/api/admin/plans/:id', requireAdmin, (req, res) => {
  const db = loadDb();
  const idx = db.plans.findIndex((p) => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Plan not found.' });
  const existing = db.plans[idx];
  const body = req.body ?? {};
  const updated = {
    ...existing,
    name: body.name !== undefined ? String(body.name).trim() || existing.name : existing.name,
    targetAudience:
      body.targetAudience !== undefined ? String(body.targetAudience).trim() : existing.targetAudience,
    monthlyPrice: body.monthlyPrice !== undefined ? Math.max(0, Number(body.monthlyPrice)) : existing.monthlyPrice,
    annualPrice: body.annualPrice !== undefined ? Math.max(0, Number(body.annualPrice)) : existing.annualPrice,
    durationDays: body.durationDays !== undefined ? Math.max(1, Number(body.durationDays)) : existing.durationDays,
    monthlyWordQuota:
      body.monthlyWordQuota !== undefined
        ? Math.max(1000, Number(body.monthlyWordQuota))
        : existing.monthlyWordQuota,
    maxPapersQuota:
      body.maxPapersQuota !== undefined ? Math.max(1, Number(body.maxPapersQuota)) : existing.maxPapersQuota,
    maxWordsPerDocument:
      body.maxWordsPerDocument !== undefined
        ? Math.max(500, Number(body.maxWordsPerDocument))
        : existing.maxWordsPerDocument,
    maxFileSizeMb:
      body.maxFileSizeMb !== undefined ? Math.max(1, Number(body.maxFileSizeMb)) : existing.maxFileSizeMb,
    seatsIncluded:
      body.seatsIncluded !== undefined ? Math.max(1, Number(body.seatsIncluded)) : existing.seatsIncluded,
    aiDetectionIncluded:
      body.aiDetectionIncluded !== undefined ? Boolean(body.aiDetectionIncluded) : existing.aiDetectionIncluded,
    grammarCheckIncluded:
      body.grammarCheckIncluded !== undefined ? Boolean(body.grammarCheckIncluded) : existing.grammarCheckIncluded,
    plagiarismRemoverIncluded:
      body.plagiarismRemoverIncluded !== undefined
        ? Boolean(body.plagiarismRemoverIncluded)
        : (existing.plagiarismRemoverIncluded ?? true),
    aiRemoverIncluded:
      body.aiRemoverIncluded !== undefined
        ? Boolean(body.aiRemoverIncluded)
        : (existing.aiRemoverIncluded ?? true),
    webSearchIncluded:
      body.webSearchIncluded !== undefined ? Boolean(body.webSearchIncluded) : existing.webSearchIncluded,
    bulkUploadIncluded:
      body.bulkUploadIncluded !== undefined ? Boolean(body.bulkUploadIncluded) : existing.bulkUploadIncluded,
    pdfExportIncluded:
      body.pdfExportIncluded !== undefined ? Boolean(body.pdfExportIncluded) : existing.pdfExportIncluded,
    apiAccessIncluded:
      body.apiAccessIncluded !== undefined ? Boolean(body.apiAccessIncluded) : existing.apiAccessIncluded,
    whiteLabelPdfIncluded:
      body.whiteLabelPdfIncluded !== undefined
        ? Boolean(body.whiteLabelPdfIncluded)
        : existing.whiteLabelPdfIncluded,
    isActive: body.isActive !== undefined ? Boolean(body.isActive) : existing.isActive,
  };
  db.plans[idx] = updated;

  if (body.syncExistingSubscribers === true) {
    db.tenants = db.tenants.map((t) =>
      t.planId === updated.id
        ? {
            ...t,
            monthlyWordQuota: updated.monthlyWordQuota,
            maxPapersQuota: updated.maxPapersQuota,
            maxWordsPerDocument: updated.maxWordsPerDocument,
          }
        : t,
    );
  }

  appendAuditLog(
    db,
    'admin',
    'PLAN_UPDATED',
    updated.id,
    `Edited subscription plan "${updated.name}" (${updated.maxPapersQuota} papers, ${updated.monthlyWordQuota.toLocaleString()} words, ${updated.durationDays}d).`,
  );
  saveDb(db);
  res.json(updated);
});

app.delete('/api/admin/plans/:id', requireAdmin, (req, res) => {
  const db = loadDb();
  const plan = db.plans.find((p) => p.id === req.params.id);
  if (!plan) return res.status(404).json({ error: 'Plan not found.' });
  const assignedCount = db.tenants.filter((t) => t.planId === plan.id).length;
  if (assignedCount > 0) {
    return res.status(409).json({
      error: `Cannot delete "${plan.name}" because ${assignedCount} subscriber organization(s) are currently assigned to it.`,
    });
  }
  db.plans = db.plans.filter((p) => p.id !== plan.id);
  appendAuditLog(db, 'admin', 'PLAN_DELETED', plan.id, `Deleted subscription plan "${plan.name}".`);
  saveDb(db);
  res.json({ ok: true });
});

app.post('/api/admin/tenants', requireAdmin, (req, res) => {
  const db = loadDb();
  const body = req.body ?? {};
  const plan = db.plans.find((p) => p.id === body.planId) ?? db.plans[0];
  const billingCycle: BillingCycle =
    plan.monthlyPrice === 0 ? 'trial' : body.billingCycle === 'annual' ? 'annual' : 'monthly';
  const durationDays = Math.max(
    1,
    Number(body.durationDays ?? (billingCycle === 'annual' ? Math.max(365, plan.durationDays) : plan.durationDays)),
  );
  const now = new Date();
  const tenant: TenantSubscription = {
    id: `ten-${crypto.randomBytes(3).toString('hex')}`,
    organizationName: String(body.organizationName ?? 'New Subscriber Org').trim(),
    contactName: String(body.contactName ?? 'Account Owner').trim(),
    contactEmail: String(body.contactEmail ?? 'billing@example.org').trim(),
    taxId: String(body.taxId ?? '').trim(),
    planId: plan.id,
    billingCycle,
    status: (body.status ?? (billingCycle === 'trial' ? 'trial' : 'active')) as TenantSubscription['status'],
    durationDays,
    wordsUsedThisCycle: 0,
    monthlyWordQuota: plan.monthlyWordQuota,
    extraCreditWords: Number(body.extraCreditWords ?? 0),
    papersUsedThisCycle: 0,
    maxPapersQuota: plan.maxPapersQuota,
    extraCreditPapers: Number(body.extraCreditPapers ?? 0),
    maxWordsPerDocument: plan.maxWordsPerDocument,
    currentPeriodStart: now.toISOString(),
    currentPeriodEnd: new Date(now.getTime() + durationDays * 86400000).toISOString(),
    autoRenew: true,
    featureOverrides: sanitizeFeatureOverrides(body.featureOverrides),
    createdAt: now.toISOString(),
  };
  db.tenants.unshift(tenant);

  if (tenant.status === 'active' && plan.monthlyPrice > 0) {
    const subtotal = billingCycle === 'annual' ? plan.annualPrice : plan.monthlyPrice;
    const taxRatePct = db.settings.defaultTaxRatePct;
    const taxAmount = Math.round(subtotal * (taxRatePct / 100) * 100) / 100;
    const invNum = `${db.settings.invoicePrefix}-${now.getFullYear()}-${db.invoiceSequence++}`;
    db.invoices.unshift({
      id: `inv-${Date.now()}`,
      invoiceNumber: invNum,
      tenantId: tenant.id,
      organizationName: tenant.organizationName,
      planName: `${plan.name} (${billingCycle})`,
      billingCycle,
      issuedAt: now.toISOString(),
      dueAt: new Date(now.getTime() + 7 * 86400000).toISOString(),
      paidAt: null,
      subtotal,
      discountAmount: 0,
      taxRatePct,
      taxAmount,
      total: Math.round((subtotal + taxAmount) * 100) / 100,
      currency: db.settings.currencyCode,
      status: 'pending',
      paymentMethod: 'stripe',
      transactionRef: `PEND-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      notes: `Initial onboarding invoice (${durationDays} days).`,
    });
  }

  appendAuditLog(db, 'admin', 'TENANT_CREATED', tenant.id, `Onboarded "${tenant.organizationName}" on ${plan.name}.`);
  saveDb(db);
  res.json(tenant);
});

app.patch('/api/admin/tenants/:id', requireAdmin, (req, res) => {
  const db = loadDb();
  const tenant = db.tenants.find((t) => t.id === req.params.id);
  if (!tenant) return res.status(404).json({ error: 'Tenant not found.' });

  const body = req.body ?? {};
  if (typeof body.planId === 'string' && body.planId !== tenant.planId) {
    const newPlan = db.plans.find((p) => p.id === body.planId);
    if (newPlan) {
      tenant.planId = newPlan.id;
      tenant.monthlyWordQuota = newPlan.monthlyWordQuota;
      tenant.maxPapersQuota = newPlan.maxPapersQuota;
      tenant.maxWordsPerDocument = newPlan.maxWordsPerDocument;
    }
  }
  if (typeof body.status === 'string') tenant.status = body.status;
  if (typeof body.billingCycle === 'string') tenant.billingCycle = body.billingCycle;
  if (typeof body.addCreditWords === 'number') {
    tenant.extraCreditWords = Math.max(0, tenant.extraCreditWords + body.addCreditWords);
  }
  if (typeof body.addCreditPapers === 'number') {
    tenant.extraCreditPapers = Math.max(0, tenant.extraCreditPapers + body.addCreditPapers);
  }
  if (typeof body.extendDays === 'number' && body.extendDays > 0) {
    const base = Math.max(Date.now(), new Date(tenant.currentPeriodEnd).getTime());
    tenant.currentPeriodEnd = new Date(base + body.extendDays * 86400000).toISOString();
    tenant.durationDays += body.extendDays;
    if (tenant.status === 'expired') tenant.status = 'active';
  }
  if (body.resetUsage === true) {
    tenant.wordsUsedThisCycle = 0;
    tenant.papersUsedThisCycle = 0;
  }
  if (typeof body.autoRenew === 'boolean') tenant.autoRenew = body.autoRenew;
  if (body.resetFeatureOverrides === true) {
    tenant.featureOverrides = {};
  } else if (body.featureOverrides && typeof body.featureOverrides === 'object') {
    tenant.featureOverrides = sanitizeFeatureOverrides(body.featureOverrides);
  }

  appendAuditLog(
    db,
    'admin',
    'TENANT_UPDATED',
    tenant.id,
    `Updated subscription for "${tenant.organizationName}" (Status: ${tenant.status}).`,
  );
  saveDb(db);
  res.json(tenant);
});

app.post('/api/admin/invoices', requireAdmin, (req, res) => {
  const db = loadDb();
  const body = req.body ?? {};
  const tenant = db.tenants.find((t) => t.id === body.tenantId);
  if (!tenant) return res.status(404).json({ error: 'Tenant not found.' });
  const plan = db.plans.find((p) => p.id === tenant.planId);

  const subtotal = Math.max(0, Number(body.subtotal ?? plan?.monthlyPrice ?? 99));
  const discountAmount = Math.max(0, Math.min(subtotal, Number(body.discountAmount ?? 0)));
  const taxRatePct = Number(body.taxRatePct ?? db.settings.defaultTaxRatePct);
  const taxable = subtotal - discountAmount;
  const taxAmount = Math.round(taxable * (taxRatePct / 100) * 100) / 100;
  const total = Math.round((taxable + taxAmount) * 100) / 100;
  const now = new Date();
  const invNum = `${db.settings.invoicePrefix}-${now.getFullYear()}-${db.invoiceSequence++}`;

  const invoice = {
    id: `inv-${Date.now()}`,
    invoiceNumber: invNum,
    tenantId: tenant.id,
    organizationName: tenant.organizationName,
    planName: String(body.planName ?? `${plan?.name ?? 'Custom'} (${tenant.billingCycle})`),
    billingCycle: tenant.billingCycle,
    issuedAt: now.toISOString(),
    dueAt: new Date(now.getTime() + 7 * 86400000).toISOString(),
    paidAt: body.status === 'paid' ? now.toISOString() : null,
    subtotal,
    discountAmount,
    taxRatePct,
    taxAmount,
    total,
    currency: db.settings.currencyCode,
    status: (body.status ?? 'pending') as 'paid' | 'pending' | 'overdue',
    paymentMethod: (body.paymentMethod ?? 'stripe') as 'stripe' | 'razorpay' | 'bank_transfer' | 'paypal' | 'manual',
    transactionRef: String(body.transactionRef || `TXN-${crypto.randomBytes(3).toString('hex').toUpperCase()}`),
    notes: String(body.notes ?? ''),
  };

  db.invoices.unshift(invoice);
  appendAuditLog(
    db,
    'admin',
    'INVOICE_CREATED',
    invoice.invoiceNumber,
    `Created invoice ${invoice.invoiceNumber} (${db.settings.currencySymbol}${invoice.total}) for ${tenant.organizationName}.`,
  );
  saveDb(db);
  res.json(invoice);
});

app.patch('/api/admin/invoices/:id', requireAdmin, (req, res) => {
  const db = loadDb();
  const inv = db.invoices.find((i) => i.id === req.params.id);
  if (!inv) return res.status(404).json({ error: 'Invoice not found.' });
  const nextStatus = req.body?.status;
  if (nextStatus) {
    inv.status = nextStatus;
    if (nextStatus === 'paid' && !inv.paidAt) {
      inv.paidAt = new Date().toISOString();
      const tenant = db.tenants.find((t) => t.id === inv.tenantId);
      if (tenant && (tenant.status === 'past_due' || tenant.status === 'expired')) {
        tenant.status = 'active';
      }
    }
  }
  if (req.body?.paymentMethod) inv.paymentMethod = req.body.paymentMethod;
  if (req.body?.transactionRef) inv.transactionRef = req.body.transactionRef;

  appendAuditLog(db, 'admin', 'INVOICE_STATUS_UPDATED', inv.invoiceNumber, `Set status=${inv.status} on ${inv.invoiceNumber}.`);
  saveDb(db);
  res.json(inv);
});

app.post('/api/admin/api-keys', requireAdmin, (req, res) => {
  const db = loadDb();
  const tenant = db.tenants.find((t) => t.id === req.body?.tenantId);
  if (!tenant) return res.status(404).json({ error: 'Tenant not found.' });
  const rawSecret = `vc_live_${crypto.randomBytes(14).toString('hex')}`;
  const prefix = rawSecret.slice(0, 12);
  const keyObj = {
    id: `key-${Date.now()}`,
    tenantId: tenant.id,
    organizationName: tenant.organizationName,
    label: String(req.body?.label ?? 'Production API Key').trim(),
    keyPrefix: prefix,
    maskedKey: `${prefix}••••••••••••${rawSecret.slice(-4)}`,
    requestsCount: 0,
    lastUsedAt: null,
    isActive: true,
    createdAt: new Date().toISOString(),
  };
  db.apiKeys.unshift(keyObj);
  appendAuditLog(db, 'admin', 'API_KEY_ISSUED', keyObj.keyPrefix, `Issued API key "${keyObj.label}" for ${tenant.organizationName}.`);
  saveDb(db);
  res.json({ ...keyObj, plainKeyOnce: rawSecret });
});

app.delete('/api/admin/api-keys/:id', requireAdmin, (req, res) => {
  const db = loadDb();
  const target = db.apiKeys.find((k) => k.id === req.params.id);
  if (!target) return res.status(404).json({ error: 'API key not found.' });
  db.apiKeys = db.apiKeys.filter((k) => k.id !== req.params.id);
  appendAuditLog(db, 'admin', 'API_KEY_REVOKED', target.keyPrefix, `Revoked API key "${target.label}".`);
  saveDb(db);
  res.json({ ok: true });
});

app.put('/api/admin/settings', requireAdmin, (req, res) => {
  const db = loadDb();
  db.settings = { ...db.settings, ...req.body };
  appendAuditLog(db, 'admin', 'ACCOUNTING_SETTINGS_UPDATED', 'platform', `Updated billing entity / tax / branding settings.`);
  saveDb(db);
  res.json(db.settings);
});

app.post('/api/admin/audit', requireAuth, (req, res) => {
  const authReq = req as Request & { authUser: StoredUserRecord };
  const db = loadDb();
  appendAuditLog(
    db,
    authReq.authUser.email,
    String(req.body?.action ?? 'EVENT'),
    String(req.body?.target ?? 'report'),
    String(req.body?.detail ?? ''),
  );
  saveDb(db);
  res.json({ ok: true });
});

// Expose PHP/MySQL/Apache blueprint files for the Code Explorer view
app.get('/api/blueprint', (_req, res) => {
  const blueprintRoot = path.resolve(__dirname, 'php-blueprint');
  if (!fs.existsSync(blueprintRoot)) {
    return res.json({ files: [] });
  }

  const files: Array<{ path: string; language: string; content: string }> = [];
  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else {
        const rel = path.relative(blueprintRoot, fullPath).replace(/\\/g, '/');
        const ext = path.extname(entry.name).toLowerCase();
        const language =
          ext === '.php'
            ? 'php'
            : ext === '.sql'
              ? 'sql'
              : ext === '.js'
                ? 'javascript'
                : ext === '.css'
                  ? 'css'
                  : ext === '.md'
                    ? 'markdown'
                    : 'apache';
        files.push({
          path: rel,
          language,
          content: fs.readFileSync(fullPath, 'utf-8'),
        });
      }
    }
  }
  walk(blueprintRoot);
  files.sort((a, b) => a.path.localeCompare(b.path));
  res.json({ files });
});

// Ensure /api/* routes always respond with JSON (never fall through to SPA HTML)
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API route not found.' });
});

app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (req.path.startsWith('/api') || res.headersSent) {
    if (res.headersSent) return next(err);
    const msg = err instanceof Error ? err.message : 'Internal server error.';
    return res.status(500).json({ error: msg });
  }
  return next(err);
});

async function startServer() {
  const PORT = 3000;
  const bootIntegrity = evaluateSystemIntegrity(true);
  if (!bootIntegrity.ok) {
    console.error(`[FATAL] Attribution integrity check failed at boot: ${bootIntegrity.reason}`);
  }

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
