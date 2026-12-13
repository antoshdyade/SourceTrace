export type BillingCycle = 'monthly' | 'annual' | 'trial';
export type SubscriptionStatus = 'active' | 'trial' | 'past_due' | 'expired' | 'suspended' | 'cancelled';
export type InvoiceStatus = 'paid' | 'pending' | 'overdue' | 'refunded' | 'void';
export type AccountRole = 'admin' | 'subscriber' | 'instructor' | 'student';

export type FeatureKey =
  | 'plagiarismRemoverIncluded'
  | 'aiRemoverIncluded'
  | 'grammarCheckIncluded'
  | 'aiDetectionIncluded'
  | 'webSearchIncluded'
  | 'bulkUploadIncluded'
  | 'pdfExportIncluded'
  | 'apiAccessIncluded'
  | 'whiteLabelPdfIncluded';

export type FeatureOverrides = Partial<Record<FeatureKey, boolean>>;
export type EffectiveFeatures = Record<FeatureKey, boolean>;

export interface UserAccount {
  id: string;
  email: string;
  fullName: string;
  role: AccountRole;
  status?: 'active' | 'suspended';
  tenantId: string;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface SubscriptionPlan {
  id: string;
  name: string;
  targetAudience: string;
  monthlyPrice: number;
  annualPrice: number;
  durationDays: number;
  monthlyWordQuota: number;
  maxPapersQuota: number;
  maxWordsPerDocument: number;
  maxFileSizeMb: number;
  aiDetectionIncluded: boolean;
  grammarCheckIncluded: boolean;
  plagiarismRemoverIncluded?: boolean;
  aiRemoverIncluded?: boolean;
  webSearchIncluded: boolean;
  bulkUploadIncluded: boolean;
  pdfExportIncluded: boolean;
  apiAccessIncluded: boolean;
  whiteLabelPdfIncluded: boolean;
  seatsIncluded: number;
  isActive: boolean;
}

export interface TenantSubscription {
  id: string;
  organizationName: string;
  contactName: string;
  contactEmail: string;
  taxId: string;
  planId: string;
  billingCycle: BillingCycle;
  status: SubscriptionStatus;
  durationDays: number;
  wordsUsedThisCycle: number;
  monthlyWordQuota: number;
  extraCreditWords: number;
  papersUsedThisCycle: number;
  maxPapersQuota: number;
  extraCreditPapers: number;
  maxWordsPerDocument: number;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  autoRenew: boolean;
  featureOverrides?: FeatureOverrides;
  createdAt: string;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  tenantId: string;
  organizationName: string;
  planName: string;
  billingCycle: BillingCycle;
  issuedAt: string;
  dueAt: string;
  paidAt: string | null;
  subtotal: number;
  discountAmount: number;
  taxRatePct: number;
  taxAmount: number;
  total: number;
  currency: string;
  status: InvoiceStatus;
  paymentMethod: 'stripe' | 'razorpay' | 'bank_transfer' | 'paypal' | 'manual';
  transactionRef: string;
  notes: string;
}

export interface ApiCostLedgerEntry {
  id: string;
  date: string;
  tenantId: string;
  organizationName: string;
  documentTitle: string;
  wordsAnalyzed: number;
  estimatedApiCost: number;
  grammarCheckUsed: boolean;
}

export interface TenantApiKey {
  id: string;
  tenantId: string;
  organizationName: string;
  label: string;
  keyPrefix: string;
  maskedKey: string;
  requestsCount: number;
  lastUsedAt: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  target: string;
  detail: string;
}

export interface PlatformAccountingSettings {
  brandName: string;
  legalEntityName: string;
  companyAddress: string;
  taxLabel: string;
  taxIdNumber: string;
  defaultTaxRatePct: number;
  currencyCode: 'USD' | 'INR' | 'EUR' | 'GBP';
  currencySymbol: '$' | '₹' | '€' | '£';
  invoicePrefix: string;
  paymentGatewayMode: 'stripe_razorpay_live' | 'manual_invoicing';
  stripeWebhookEnabled: boolean;
  razorpayWebhookEnabled: boolean;
}

export interface SaasAdminState {
  plans: SubscriptionPlan[];
  tenants: TenantSubscription[];
  users?: UserAccount[];
  invoices: Invoice[];
  apiCostLedger: ApiCostLedgerEntry[];
  apiKeys: TenantApiKey[];
  auditLogs: AuditLogEntry[];
  settings: PlatformAccountingSettings;
}
