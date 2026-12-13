import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import type {
  AccountRole,
  ApiCostLedgerEntry,
  AuditLogEntry,
  Invoice,
  PlatformAccountingSettings,
  SaasAdminState,
  SubscriptionPlan,
  TenantApiKey,
  TenantSubscription,
  UserAccount,
} from '../types/billing.ts';
import type { SimilarityReport } from '../types/report.ts';
import { SAMPLE_REPORTS } from '../data/sampleReports.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STORE_DIR = path.resolve(__dirname, '../../data');
const STORE_PATH = path.join(STORE_DIR, 'saas-store.json');

export interface StoredUserRecord extends UserAccount {
  passwordHash: string;
}

export interface SessionRecord {
  token: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
}

export interface PersistedDatabase extends SaasAdminState {
  reports: SimilarityReport[];
  users: StoredUserRecord[];
  sessions: SessionRecord[];
  invoiceSequence: number;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function sanitizeUser(u: StoredUserRecord): UserAccount {
  const { passwordHash: _omit, ...safe } = u;
  return safe;
}

function buildSeedPlans(): SubscriptionPlan[] {
  return [
    {
      id: 'plan-trial',
      name: '14-Day Free Trial',
      targetAudience: 'For evaluating plagiarism & AI detection',
      monthlyPrice: 0,
      annualPrice: 0,
      durationDays: 14,
      monthlyWordQuota: 25000,
      maxPapersQuota: 10,
      maxWordsPerDocument: 5000,
      maxFileSizeMb: 10,
      aiDetectionIncluded: true,
      grammarCheckIncluded: true,
      plagiarismRemoverIncluded: true,
      aiRemoverIncluded: true,
      webSearchIncluded: true,
      bulkUploadIncluded: false,
      pdfExportIncluded: true,
      apiAccessIncluded: false,
      whiteLabelPdfIncluded: false,
      seatsIncluded: 1,
      isActive: true,
    },
    {
      id: 'plan-starter',
      name: 'Starter Researcher',
      targetAudience: 'For independent authors & PhD candidates',
      monthlyPrice: 19,
      annualPrice: 180,
      durationDays: 30,
      monthlyWordQuota: 100000,
      maxPapersQuota: 35,
      maxWordsPerDocument: 15000,
      maxFileSizeMb: 15,
      aiDetectionIncluded: true,
      grammarCheckIncluded: true,
      plagiarismRemoverIncluded: true,
      aiRemoverIncluded: true,
      webSearchIncluded: true,
      bulkUploadIncluded: false,
      pdfExportIncluded: true,
      apiAccessIncluded: false,
      whiteLabelPdfIncluded: false,
      seatsIncluded: 1,
      isActive: true,
    },
    {
      id: 'plan-department',
      name: 'Academic Department',
      targetAudience: 'For faculty teams & editorial boards',
      monthlyPrice: 99,
      annualPrice: 950,
      durationDays: 30,
      monthlyWordQuota: 500000,
      maxPapersQuota: 150,
      maxWordsPerDocument: 35000,
      maxFileSizeMb: 25,
      aiDetectionIncluded: true,
      grammarCheckIncluded: true,
      plagiarismRemoverIncluded: true,
      aiRemoverIncluded: true,
      webSearchIncluded: true,
      bulkUploadIncluded: true,
      pdfExportIncluded: true,
      apiAccessIncluded: true,
      whiteLabelPdfIncluded: true,
      seatsIncluded: 15,
      isActive: true,
    },
    {
      id: 'plan-agency',
      name: 'Publishing Agency Pro',
      targetAudience: 'For multi-client editing & compliance agencies',
      monthlyPrice: 199,
      annualPrice: 1990,
      durationDays: 30,
      monthlyWordQuota: 1500000,
      maxPapersQuota: 500,
      maxWordsPerDocument: 60000,
      maxFileSizeMb: 35,
      aiDetectionIncluded: true,
      grammarCheckIncluded: true,
      plagiarismRemoverIncluded: true,
      aiRemoverIncluded: true,
      webSearchIncluded: true,
      bulkUploadIncluded: true,
      pdfExportIncluded: true,
      apiAccessIncluded: true,
      whiteLabelPdfIncluded: true,
      seatsIncluded: 40,
      isActive: true,
    },
    {
      id: 'plan-enterprise',
      name: 'University Enterprise',
      targetAudience: 'For institutions & high-volume publishing houses',
      monthlyPrice: 349,
      annualPrice: 3490,
      durationDays: 365,
      monthlyWordQuota: 5000000,
      maxPapersQuota: 2500,
      maxWordsPerDocument: 120000,
      maxFileSizeMb: 50,
      aiDetectionIncluded: true,
      grammarCheckIncluded: true,
      plagiarismRemoverIncluded: true,
      aiRemoverIncluded: true,
      webSearchIncluded: true,
      bulkUploadIncluded: true,
      pdfExportIncluded: true,
      apiAccessIncluded: true,
      whiteLabelPdfIncluded: true,
      seatsIncluded: 250,
      isActive: true,
    },
  ];
}

function buildSeedUsers(): StoredUserRecord[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'usr-admin',
      email: 'admin@sourcetrace.io',
      fullName: 'Platform Administrator',
      role: 'admin' as AccountRole,
      status: 'active',
      tenantId: 'ten-northbridge',
      passwordHash: hashPassword('Admin@1234'),
      createdAt: now,
      lastLoginAt: now,
    },
    {
      id: 'usr-admin-legacy',
      email: 'admin@vericite.io',
      fullName: 'Administrator (Legacy Alias)',
      role: 'admin' as AccountRole,
      status: 'active',
      tenantId: 'ten-northbridge',
      passwordHash: hashPassword('Admin@1234'),
      createdAt: now,
      lastLoginAt: now,
    },
    {
      id: 'usr-sarah',
      email: 'sarah@northbridge-bio.edu',
      fullName: 'Dr. Sarah Chen',
      role: 'subscriber' as AccountRole,
      status: 'active',
      tenantId: 'ten-northbridge',
      passwordHash: hashPassword('User@1234'),
      createdAt: now,
      lastLoginAt: now,
    },
  ];
}

function buildSeedDatabase(): PersistedDatabase {
  const now = new Date();
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86400000).toISOString();
  const daysAhead = (d: number) => new Date(now.getTime() + d * 86400000).toISOString();

  const plans = buildSeedPlans();

  const tenants: TenantSubscription[] = [
    {
      id: 'ten-northbridge',
      organizationName: 'Northbridge Biomedical Institute',
      contactName: 'Dr. Sarah Chen',
      contactEmail: 'sarah@northbridge-bio.edu',
      taxId: 'US-EIN-84-2910441',
      planId: 'plan-enterprise',
      billingCycle: 'annual',
      status: 'active',
      durationDays: 365,
      wordsUsedThisCycle: 412850,
      monthlyWordQuota: 5000000,
      extraCreditWords: 250000,
      papersUsedThisCycle: 42,
      maxPapersQuota: 2500,
      extraCreditPapers: 0,
      maxWordsPerDocument: 120000,
      currentPeriodStart: daysAgo(18),
      currentPeriodEnd: daysAhead(347),
      autoRenew: true,
      createdAt: daysAgo(140),
    },
    {
      id: 'ten-meridian-press',
      organizationName: 'Meridian Academic Press',
      contactName: 'Hannah Lindstrom',
      contactEmail: 'editorial@meridianpress.org',
      taxId: 'GB-VAT-409128831',
      planId: 'plan-department',
      billingCycle: 'monthly',
      status: 'active',
      durationDays: 30,
      wordsUsedThisCycle: 184200,
      monthlyWordQuota: 500000,
      extraCreditWords: 0,
      papersUsedThisCycle: 28,
      maxPapersQuota: 150,
      extraCreditPapers: 0,
      maxWordsPerDocument: 35000,
      currentPeriodStart: daysAgo(11),
      currentPeriodEnd: daysAhead(19),
      autoRenew: true,
      createdAt: daysAgo(92),
    },
    {
      id: 'ten-solaris-univ',
      organizationName: 'Solaris School of Economics',
      contactName: 'Prof. Daniel Lindholm',
      contactEmail: 'billing@solaris-econ.edu',
      taxId: 'DE-UST-294810552',
      planId: 'plan-agency',
      billingCycle: 'monthly',
      status: 'past_due',
      durationDays: 30,
      wordsUsedThisCycle: 1410500,
      monthlyWordQuota: 1500000,
      extraCreditWords: 0,
      papersUsedThisCycle: 312,
      maxPapersQuota: 500,
      extraCreditPapers: 0,
      maxWordsPerDocument: 60000,
      currentPeriodStart: daysAgo(33),
      currentPeriodEnd: daysAgo(3),
      autoRenew: true,
      createdAt: daysAgo(64),
    },
    {
      id: 'ten-kiran-research',
      organizationName: 'Kiran Doctoral Lab',
      contactName: 'Priya Nair',
      contactEmail: 'priya.nair@kiranlab.in',
      taxId: '27AADCK9182M1Z5',
      planId: 'plan-trial',
      billingCycle: 'trial',
      status: 'trial',
      durationDays: 14,
      wordsUsedThisCycle: 12400,
      monthlyWordQuota: 25000,
      extraCreditWords: 0,
      papersUsedThisCycle: 3,
      maxPapersQuota: 10,
      extraCreditPapers: 0,
      maxWordsPerDocument: 5000,
      currentPeriodStart: daysAgo(4),
      currentPeriodEnd: daysAhead(10),
      autoRenew: false,
      createdAt: daysAgo(4),
    },
  ];

  const invoices: Invoice[] = [
    {
      id: 'inv-1001',
      invoiceNumber: 'VRC-INV-2026-1001',
      tenantId: 'ten-northbridge',
      organizationName: 'Northbridge Biomedical Institute',
      planName: 'University Enterprise (Annual)',
      billingCycle: 'annual',
      issuedAt: daysAgo(18),
      dueAt: daysAgo(11),
      paidAt: daysAgo(17),
      subtotal: 3490,
      discountAmount: 0,
      taxRatePct: 18,
      taxAmount: 628.2,
      total: 4118.2,
      currency: 'USD',
      status: 'paid',
      paymentMethod: 'stripe',
      transactionRef: 'ch_3Q8xL92eZvKYlo2C0a',
      notes: 'Annual institutional license renewal with white-label PDF & API.',
    },
    {
      id: 'inv-1002',
      invoiceNumber: 'VRC-INV-2026-1002',
      tenantId: 'ten-meridian-press',
      organizationName: 'Meridian Academic Press',
      planName: 'Academic Department (Monthly)',
      billingCycle: 'monthly',
      issuedAt: daysAgo(11),
      dueAt: daysAgo(4),
      paidAt: daysAgo(10),
      subtotal: 99,
      discountAmount: 10,
      taxRatePct: 18,
      taxAmount: 16.02,
      total: 105.02,
      currency: 'USD',
      status: 'paid',
      paymentMethod: 'razorpay',
      transactionRef: 'pay_P9xK21mQ8L0aBv',
      notes: 'Monthly recurring cycle · Academic promo $10 applied.',
    },
    {
      id: 'inv-1003',
      invoiceNumber: 'VRC-INV-2026-1003',
      tenantId: 'ten-solaris-univ',
      organizationName: 'Solaris School of Economics',
      planName: 'Publishing Agency Pro (Monthly)',
      billingCycle: 'monthly',
      issuedAt: daysAgo(9),
      dueAt: daysAgo(2),
      paidAt: null,
      subtotal: 199,
      discountAmount: 0,
      taxRatePct: 18,
      taxAmount: 35.82,
      total: 234.82,
      currency: 'USD',
      status: 'overdue',
      paymentMethod: 'bank_transfer',
      transactionRef: 'WIRE-PENDING-882',
      notes: 'Awaiting wire settlement; automated reminder queued.',
    },
  ];

  const apiCostLedger: ApiCostLedgerEntry[] = [
    {
      id: 'cost-1',
      date: daysAgo(1),
      tenantId: 'ten-northbridge',
      organizationName: 'Northbridge Biomedical Institute',
      documentTitle: 'Calibrated Neural Triage Systems in Emergency Medicine',
      wordsAnalyzed: 312,
      estimatedApiCost: 0.04,
      grammarCheckUsed: true,
    },
    {
      id: 'cost-2',
      date: daysAgo(2),
      tenantId: 'ten-meridian-press',
      organizationName: 'Meridian Academic Press',
      documentTitle: 'Latency Bounds in Pipelined Byzantine Consensus',
      wordsAnalyzed: 128,
      estimatedApiCost: 0.02,
      grammarCheckUsed: true,
    },
  ];

  const apiKeys: TenantApiKey[] = [
    {
      id: 'key-1',
      tenantId: 'ten-northbridge',
      organizationName: 'Northbridge Biomedical Institute',
      label: 'LMS Canvas Webhook Key',
      keyPrefix: 'vc_live_nb89',
      maskedKey: 'vc_live_nb89••••••••••••••••4f91',
      requestsCount: 1482,
      lastUsedAt: daysAgo(0),
      isActive: true,
      createdAt: daysAgo(90),
    },
  ];

  const auditLogs: AuditLogEntry[] = [
    {
      id: 'aud-1',
      timestamp: daysAgo(0),
      actor: 'admin@vericite.io',
      action: 'INVOICE_ISSUED',
      target: 'VRC-INV-2026-1002',
      detail: 'Processed recurring monthly invoice for Meridian Academic Press.',
    },
    {
      id: 'aud-2',
      timestamp: daysAgo(2),
      actor: 'billing-cron',
      action: 'SUBSCRIPTION_PAST_DUE',
      target: 'Solaris School of Economics',
      detail: 'Marked VRC-INV-2026-1003 overdue after 7-day grace period.',
    },
  ];

  const settings: PlatformAccountingSettings = {
    brandName: 'SourceTrace',
    legalEntityName: 'SourceTrace Intelligence Inc.',
    companyAddress: '440 Terry Ave N, Suite 300, Seattle, WA 98109',
    taxLabel: 'Tax / GST',
    taxIdNumber: 'US-TAX-91-4820192',
    defaultTaxRatePct: 18,
    currencyCode: 'USD',
    currencySymbol: '$',
    invoicePrefix: 'STC-INV',
    paymentGatewayMode: 'stripe_razorpay_live',
    stripeWebhookEnabled: true,
    razorpayWebhookEnabled: true,
  };

  const reports: SimilarityReport[] = SAMPLE_REPORTS.map((r, idx) => ({
    ...r,
    tenantId: idx === 0 ? 'ten-northbridge' : idx === 1 ? 'ten-meridian-press' : 'ten-solaris-univ',
    ownerUserId: idx === 0 ? 'usr-sarah' : 'usr-admin',
    grammarCheckEnabled: r.annotations.length > 0,
    languageVariant: 'en-US',
    grammarScore: r.annotations.length > 0 ? (idx === 0 ? 88 : 92) : null,
    readabilityGrade: r.annotations.length > 0 ? 'Graduate / Academic' : null,
    grammarSummary:
      r.annotations.length > 0
        ? 'Checked for academic grammar, citation consistency, and formal clarity.'
        : null,
    webSearchUsed: false,
  }));

  return {
    plans,
    tenants,
    invoices,
    apiCostLedger,
    apiKeys,
    auditLogs,
    settings,
    reports,
    users: buildSeedUsers(),
    sessions: [],
    invoiceSequence: 1004,
  };
}

function migrateDb(db: PersistedDatabase): PersistedDatabase {
  const seedPlans = buildSeedPlans();
  const seedUsers = buildSeedUsers();
  if (!Array.isArray(db.users) || db.users.length === 0) {
    db.users = seedUsers;
  } else {
    for (const su of seedUsers) {
      if (su.role === 'admin' && !db.users.some((u) => u.email.toLowerCase() === su.email.toLowerCase())) {
        const idCollision = db.users.some((u) => u.id === su.id);
        db.users.unshift(
          idCollision ? { ...su, id: `${su.id}-${crypto.randomBytes(3).toString('hex')}` } : su,
        );
      }
    }
    const seenUserIds = new Set<string>();
    db.users = db.users.map((u, idx) => {
      let resolvedId = u.id;
      if (u.email.toLowerCase() === 'admin@vericite.io' && u.id === 'usr-admin' && seenUserIds.has('usr-admin')) {
        resolvedId = 'usr-admin-legacy';
      }
      while (!resolvedId || seenUserIds.has(resolvedId)) {
        resolvedId = `${u.id || 'usr'}-${idx}-${crypto.randomBytes(2).toString('hex')}`;
      }
      seenUserIds.add(resolvedId);
      return {
        ...u,
        id: resolvedId,
        status: u.status ?? 'active',
      };
    });
  }
  if (!Array.isArray(db.sessions)) {
    db.sessions = [];
  }
  if (db.settings && (!db.settings.brandName || db.settings.brandName === 'VeriCite Integrity')) {
    db.settings.brandName = 'SourceTrace';
  }
  db.plans = (db.plans ?? seedPlans).map((p) => {
    const def = seedPlans.find((s) => s.id === p.id) ?? seedPlans[1];
    return {
      ...def,
      ...p,
      durationDays: p.durationDays ?? def.durationDays,
      maxPapersQuota: p.maxPapersQuota ?? def.maxPapersQuota,
      maxWordsPerDocument: p.maxWordsPerDocument ?? def.maxWordsPerDocument,
      plagiarismRemoverIncluded: p.plagiarismRemoverIncluded ?? true,
      aiRemoverIncluded: p.aiRemoverIncluded ?? true,
      webSearchIncluded: p.webSearchIncluded ?? true,
      bulkUploadIncluded: p.bulkUploadIncluded ?? true,
      pdfExportIncluded: p.pdfExportIncluded ?? true,
    };
  });
  if (!db.plans.some((p) => p.id === 'plan-trial')) {
    db.plans.unshift(seedPlans[0]);
  }
  db.tenants = (db.tenants ?? []).map((t) => {
    const plan = db.plans.find((p) => p.id === t.planId);
    return {
      ...t,
      durationDays: t.durationDays ?? plan?.durationDays ?? 30,
      papersUsedThisCycle: t.papersUsedThisCycle ?? 5,
      maxPapersQuota: t.maxPapersQuota ?? plan?.maxPapersQuota ?? 100,
      extraCreditPapers: t.extraCreditPapers ?? 0,
      maxWordsPerDocument: t.maxWordsPerDocument ?? plan?.maxWordsPerDocument ?? 25000,
      featureOverrides: t.featureOverrides ?? {},
    };
  });
  return db;
}

let cachedDb: PersistedDatabase | null = null;

export function loadDb(): PersistedDatabase {
  if (cachedDb) return cachedDb;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as PersistedDatabase;
      if (parsed && Array.isArray(parsed.plans) && Array.isArray(parsed.reports)) {
        cachedDb = migrateDb(parsed);
        return cachedDb;
      }
    }
  } catch {
    // Fall back to fresh seed if store is corrupted
  }
  cachedDb = buildSeedDatabase();
  saveDb(cachedDb);
  return cachedDb;
}

export function saveDb(db: PersistedDatabase): void {
  cachedDb = db;
  if (!fs.existsSync(STORE_DIR)) {
    fs.mkdirSync(STORE_DIR, { recursive: true });
  }
  fs.writeFileSync(STORE_PATH, JSON.stringify(db, null, 2), 'utf-8');
}

export function appendAuditLog(
  db: PersistedDatabase,
  actor: string,
  action: string,
  target: string,
  detail: string,
): void {
  db.auditLogs.unshift({
    id: `aud-${crypto.randomBytes(4).toString('hex')}`,
    timestamp: new Date().toISOString(),
    actor,
    action,
    target,
    detail,
  });
  if (db.auditLogs.length > 120) {
    db.auditLogs = db.auditLogs.slice(0, 120);
  }
}
