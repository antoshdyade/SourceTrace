import type {
  EffectiveFeatures,
  FeatureKey,
  FeatureOverrides,
  SubscriptionPlan,
  TenantSubscription,
} from '../types/billing.ts';

export interface FeatureCatalogEntry {
  key: FeatureKey;
  label: string;
  shortLabel: string;
  description: string;
  defaultEnabled: boolean;
}

export const FEATURE_CATALOG: FeatureCatalogEntry[] = [
  {
    key: 'plagiarismRemoverIncluded',
    label: 'Plagiarism Remover',
    shortLabel: 'Plag. Remover',
    description: 'Rewrites overlapping passages to reduce verbatim and paraphrase similarity.',
    defaultEnabled: true,
  },
  {
    key: 'aiRemoverIncluded',
    label: 'AI Plagiarism Remover',
    shortLabel: 'AI Remover',
    description: 'Humanizes synthetic LLM phrasing and increases natural prose burstiness.',
    defaultEnabled: true,
  },
  {
    key: 'grammarCheckIncluded',
    label: 'Grammar Checker',
    shortLabel: 'Grammar',
    description: 'Runs optional proofreading, spelling, punctuation, and style audits.',
    defaultEnabled: true,
  },
  {
    key: 'aiDetectionIncluded',
    label: 'AI Content Detection',
    shortLabel: 'AI Detect',
    description: 'Scores perplexity, burstiness, and flags likely AI-generated segments.',
    defaultEnabled: true,
  },
  {
    key: 'webSearchIncluded',
    label: 'Live Web Search',
    shortLabel: 'Web Search',
    description: 'Grounds plagiarism checks against live public internet pages.',
    defaultEnabled: true,
  },
  {
    key: 'bulkUploadIncluded',
    label: 'Bulk Multi-Paper Upload',
    shortLabel: 'Bulk Upload',
    description: 'Allows multi-file batch imports and cross-paper comparison in one pass.',
    defaultEnabled: true,
  },
  {
    key: 'pdfExportIncluded',
    label: 'PDF Report Export',
    shortLabel: 'PDF Export',
    description: 'Enables downloading detailed PDF similarity reports and cleaned certificates.',
    defaultEnabled: true,
  },
  {
    key: 'apiAccessIncluded',
    label: 'REST API Access',
    shortLabel: 'API Access',
    description: 'Enables programmatic API keys and LMS webhook integrations.',
    defaultEnabled: false,
  },
  {
    key: 'whiteLabelPdfIncluded',
    label: 'White-Label PDF',
    shortLabel: 'White-Label',
    description: 'Applies custom organization branding on generated PDF deliverables.',
    defaultEnabled: false,
  },
];

export function resolvePlanFeatureDefaults(plan?: SubscriptionPlan | null): EffectiveFeatures {
  return {
    plagiarismRemoverIncluded: plan ? plan.plagiarismRemoverIncluded !== false : true,
    aiRemoverIncluded: plan ? plan.aiRemoverIncluded !== false : true,
    grammarCheckIncluded: plan ? Boolean(plan.grammarCheckIncluded) : true,
    aiDetectionIncluded: plan ? Boolean(plan.aiDetectionIncluded) : true,
    webSearchIncluded: plan ? Boolean(plan.webSearchIncluded) : true,
    bulkUploadIncluded: plan ? Boolean(plan.bulkUploadIncluded) : true,
    pdfExportIncluded: plan ? Boolean(plan.pdfExportIncluded) : true,
    apiAccessIncluded: plan ? Boolean(plan.apiAccessIncluded) : false,
    whiteLabelPdfIncluded: plan ? Boolean(plan.whiteLabelPdfIncluded) : false,
  };
}

export function resolveEffectiveFeatures(
  plan?: SubscriptionPlan | null,
  tenant?: TenantSubscription | null,
  isAdmin = false,
): EffectiveFeatures {
  if (isAdmin) {
    return {
      plagiarismRemoverIncluded: true,
      aiRemoverIncluded: true,
      grammarCheckIncluded: true,
      aiDetectionIncluded: true,
      webSearchIncluded: true,
      bulkUploadIncluded: true,
      pdfExportIncluded: true,
      apiAccessIncluded: true,
      whiteLabelPdfIncluded: true,
    };
  }

  const base = resolvePlanFeatureDefaults(plan);
  const overrides = tenant?.featureOverrides ?? {};
  const resolved = { ...base };
  for (const item of FEATURE_CATALOG) {
    const ov = overrides[item.key];
    if (typeof ov === 'boolean') {
      resolved[item.key] = ov;
    }
  }
  return resolved;
}

export function sanitizeFeatureOverrides(input: unknown): FeatureOverrides {
  const out: FeatureOverrides = {};
  if (!input || typeof input !== 'object') return out;
  const record = input as Record<string, unknown>;
  for (const item of FEATURE_CATALOG) {
    const val = record[item.key];
    if (typeof val === 'boolean') {
      out[item.key] = val;
    }
  }
  return out;
}

export function summarizeFeatureOverrides(overrides?: FeatureOverrides): {
  granted: string[];
  revoked: string[];
} {
  const granted: string[] = [];
  const revoked: string[] = [];
  if (!overrides) return { granted, revoked };
  for (const item of FEATURE_CATALOG) {
    const val = overrides[item.key];
    if (val === true) granted.push(item.shortLabel);
    if (val === false) revoked.push(item.shortLabel);
  }
  return { granted, revoked };
}
