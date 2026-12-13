import type { SimilarityReport } from '../types/report.ts';

function span(text: string, needle: string): { start: number; end: number; words: number } {
  const idx = text.indexOf(needle);
  if (idx === -1) {
    return { start: 0, end: Math.min(text.length, 20), words: 3 };
  }
  return {
    start: idx,
    end: idx + needle.length,
    words: needle.trim().split(/\s+/).length,
  };
}

const DOC_1_TEXT = `Clinical triage departments face unprecedented patient throughput variability, requiring decision-support tools capable of rapidly prioritizing high-acuity arrivals. Modern clinical triage systems increasingly rely on transformer-based language models to synthesize unstructured emergency department intake notes into structured acuity scores. However, deployment in high-stakes hospital environments requires rigorous calibration against demographic drift and transparent uncertainty quantification.

Across regional trauma centers, automated prioritization frameworks have demonstrated a 28% reduction in median wait times for sepsis-positive arrivals when integrated directly into electronic health record intake streams. Furthermore, it is worth noting that implementing standardized intake scoring protocols creates a seamless bridge between initial nursing assessments and diagnostic resource allocation.

As Patel et al. (2024) emphasize, "automated triage models must preserve clinician override authority and display calibrated confidence intervals beside every acuity recommendation" (p. 114). Recent multicenter evaluations also indicate that neural classifiers frequently miscalibrate when encountering rare comorbidity combinations not well represented in urban training cohorts.

To mitigate covariate shift, contemporary pipelines pair lightweight domain adaptation layers with continuous post-deployment monitoring. Rather than retraining monolithic foundation weights weekly, hospital informatics teams recalibrate temperature scaling parameters on rolling 14-day audit windows. This architectural separation preserves baseline linguistic competence while anchoring risk thresholds to local epidemiological prevalence.

References
Patel, R., Lindstrom, H., & Okafor, C. (2024). Calibrated Clinical Acuity Scoring in Emergency Medicine. Journal of Medical Informatics, 41(2), 108-122.
Vance, E. (2025). Adaptive Neural Architectures for Clinical Triage. Graduate Thesis Repository, Dept. of Biomedical Informatics.`;

const s1a = span(
  DOC_1_TEXT,
  'Modern clinical triage systems increasingly rely on transformer-based language models to synthesize unstructured emergency department intake notes into structured acuity scores. However, deployment in high-stakes hospital environments requires rigorous calibration against demographic drift and transparent uncertainty quantification.',
);
const s1b = span(
  DOC_1_TEXT,
  'neural classifiers frequently miscalibrate when encountering rare comorbidity combinations not well represented in urban training cohorts.',
);
const s1c = span(
  DOC_1_TEXT,
  '"automated triage models must preserve clinician override authority and display calibrated confidence intervals beside every acuity recommendation"',
);
const s1d = span(
  DOC_1_TEXT,
  'automated prioritization frameworks have demonstrated a 28% reduction in median wait times for sepsis-positive arrivals',
);
const s1e = span(
  DOC_1_TEXT,
  'Patel, R., Lindstrom, H., & Okafor, C. (2024). Calibrated Clinical Acuity Scoring in Emergency Medicine. Journal of Medical Informatics, 41(2), 108-122.',
);
const s1Ai1 = span(
  DOC_1_TEXT,
  'Furthermore, it is worth noting that implementing standardized intake scoring protocols creates a seamless bridge between initial nursing assessments and diagnostic resource allocation.',
);
const s1Ann1 = span(
  DOC_1_TEXT,
  'automated prioritization frameworks have demonstrated a 28% reduction in median wait times for sepsis-positive arrivals',
);
const s1Ann2 = span(
  DOC_1_TEXT,
  'Rather than retraining monolithic foundation weights weekly',
);

const DOC_2_TEXT = `Byzantine fault-tolerant state machine replication guarantees safety across asynchronous network partitions provided fewer than one-third of replicas exhibit arbitrary failures. Practical implementations separate leader election from log commitment to bound tail latency during view changes.

In geo-distributed storage clusters, cross-continental round-trip delays dominate commit latency. By pipelining pre-prepare proposals alongside threshold signature aggregation, consensus engines amortize cryptographic verification costs across batches of client transactions without sacrificing deterministic finality.

Additionally, adaptive timeout estimation prevents premature leader rotation during transient network congestion spikes. When pacemakers synchronize view-change timers using exponentially weighted moving averages of recent quorum round-trips, recovery overhead drops substantially under bursty workloads.`;

const s2a = span(
  DOC_2_TEXT,
  'Byzantine fault-tolerant state machine replication guarantees safety across asynchronous network partitions provided fewer than one-third of replicas exhibit arbitrary failures. Practical implementations separate leader election from log commitment to bound tail latency during view changes.',
);
const s2b = span(
  DOC_2_TEXT,
  'pipelining pre-prepare proposals alongside threshold signature aggregation',
);
const s2Ai1 = span(
  DOC_2_TEXT,
  'When pacemakers synchronize view-change timers using exponentially weighted moving averages of recent quorum round-trips, recovery overhead drops substantially under bursty workloads.',
);

const DOC_3_TEXT = `Persistent fiscal deficits interact with monetary tightening cycles by steepening term premia across intermediate maturities. Empirical panel regressions across twenty-four OECD economies confirm that corporate capital expenditure contracts within three quarters of an unanticipated yield shock.

In summary, policymakers must carefully balance sovereign debt issuance schedules against central bank quantitative tightening trajectories. Maintaining transparent forward guidance ensures that institutional bond markets absorb duration supply without destabilizing regional credit intermediation.`;

const s3a = span(
  DOC_3_TEXT,
  'Persistent fiscal deficits interact with monetary tightening cycles by steepening term premia across intermediate maturities. Empirical panel regressions across twenty-four OECD economies confirm that corporate capital expenditure contracts within three quarters of an unanticipated yield shock.',
);
const s3Ai1 = span(
  DOC_3_TEXT,
  'In summary, policymakers must carefully balance sovereign debt issuance schedules against central bank quantitative tightening trajectories. Maintaining transparent forward guidance ensures that institutional bond markets absorb duration supply without destabilizing regional credit intermediation.',
);

export const SAMPLE_REPORTS: SimilarityReport[] = [
  {
    id: 'rep-clinical-triage',
    digitalReceiptId: '8f3c91a4-7b12-4d90-9e42-11a7c84d209e',
    title: 'Calibrated Neural Triage Systems in Emergency Medicine',
    author: 'Marcus Sterling',
    submittedAt: '2026-12-12T14:22:00Z',
    sourceFormat: 'docx',
    indexInRepository: true,
    wordCount: DOC_1_TEXT.trim().split(/\s+/).length,
    charCount: DOC_1_TEXT.length,
    extractedText: DOC_1_TEXT,
    aiWriting: {
      probabilityPct: 24,
      confidence: 'medium',
      perplexityAssessment: 'Moderate-to-high lexical variance in technical sections; localized low-perplexity transitional phrasing in paragraph 2.',
      burstinessAssessment: 'Mixed sentence cadence (14–31 words); paragraph 2 exhibits uniform synthetic symmetry.',
      markers: [
        {
          id: 'ai-1',
          startCharOffset: s1Ai1.start,
          endCharOffset: s1Ai1.end,
          text: DOC_1_TEXT.slice(s1Ai1.start, s1Ai1.end),
          rationale: 'Formulaic LLM discourse marker ("Furthermore, it is worth noting that...") paired with low-entropy symmetric noun phrases.',
        },
      ],
    },
    matches: [
      {
        id: 'm1-repo',
        sourceGroupHash: 'grp-vance-2025',
        sourceType: 'internal_repository',
        detectionMethod: 'exact_ngram',
        sourceTitle: 'Adaptive Neural Architectures for Clinical Triage (Thesis #2025-884)',
        sourceUrl: null,
        sourceDomain: 'internal-repository',
        sourceAuthor: 'Elena Vance · Dept. of Biomedical Informatics',
        startCharOffset: s1a.start,
        endCharOffset: s1a.end,
        matchedWordCount: s1a.words,
        similarityScore: 100,
        submittedExcerpt: DOC_1_TEXT.slice(s1a.start, s1a.end),
        matchedExcerpt:
          'Modern clinical triage systems increasingly rely on transformer-based language models to synthesize unstructured emergency department intake notes into structured acuity scores. However, deployment in high-stakes hospital environments requires rigorous calibration against demographic drift and transparent uncertainty quantification.',
        aiExplanation: null,
        isQuoted: false,
        isBibliography: false,
      },
      {
        id: 'm1-sem',
        sourceGroupHash: 'grp-jmi-2024',
        sourceType: 'publication',
        detectionMethod: 'gemini_semantic',
        sourceTitle: 'Journal of Medical Informatics — Calibration Under Cohort Shift',
        sourceUrl: 'https://jmi.academic-press.example.org/articles/41-2-108',
        sourceDomain: 'jmi.academic-press.example.org',
        sourceAuthor: 'R. Patel, H. Lindstrom, C. Okafor',
        startCharOffset: s1b.start,
        endCharOffset: s1b.end,
        matchedWordCount: s1b.words,
        similarityScore: 84,
        submittedExcerpt: DOC_1_TEXT.slice(s1b.start, s1b.end),
        matchedExcerpt:
          'Deep neural risk models exhibit severe probability miscalibration when evaluated on rare multi-morbidity subgroups absent from metropolitan training datasets.',
        aiExplanation:
          '[mosaic_paraphrase] Preserves identical causal claim and structure via synonym substitution ("rare comorbidity combinations" vs "rare multi-morbidity subgroups", "urban" vs "metropolitan").',
        isQuoted: false,
        isBibliography: false,
      },
      {
        id: 'm1-quote',
        sourceGroupHash: 'grp-jmi-2024',
        sourceType: 'publication',
        detectionMethod: 'web_search',
        sourceTitle: 'Journal of Medical Informatics — Calibration Under Cohort Shift',
        sourceUrl: 'https://jmi.academic-press.example.org/articles/41-2-108',
        sourceDomain: 'jmi.academic-press.example.org',
        sourceAuthor: 'R. Patel, H. Lindstrom, C. Okafor',
        startCharOffset: s1c.start,
        endCharOffset: s1c.end,
        matchedWordCount: s1c.words,
        similarityScore: 100,
        submittedExcerpt: DOC_1_TEXT.slice(s1c.start, s1c.end),
        matchedExcerpt:
          'automated triage models must preserve clinician override authority and display calibrated confidence intervals beside every acuity recommendation',
        aiExplanation: null,
        isQuoted: true,
        isBibliography: false,
      },
      {
        id: 'm1-web',
        sourceGroupHash: 'grp-healthit-brief',
        sourceType: 'internet',
        detectionMethod: 'web_search',
        sourceTitle: 'Emergency Informatics Benchmarks 2025',
        sourceUrl: 'https://clinicalbenchmarks.example.org/sepsis-triage',
        sourceDomain: 'clinicalbenchmarks.example.org',
        sourceAuthor: 'Clinical Benchmarks Portal',
        startCharOffset: s1d.start,
        endCharOffset: s1d.end,
        matchedWordCount: s1d.words,
        similarityScore: 92,
        submittedExcerpt: DOC_1_TEXT.slice(s1d.start, s1d.end),
        matchedExcerpt:
          'automated prioritization frameworks have demonstrated a 28% reduction in median wait times for sepsis-positive arrivals',
        aiExplanation: null,
        isQuoted: false,
        isBibliography: false,
      },
      {
        id: 'm1-bib',
        sourceGroupHash: 'grp-jmi-2024',
        sourceType: 'publication',
        detectionMethod: 'exact_ngram',
        sourceTitle: 'Journal of Medical Informatics — Calibration Under Cohort Shift',
        sourceUrl: 'https://jmi.academic-press.example.org/articles/41-2-108',
        sourceDomain: 'jmi.academic-press.example.org',
        sourceAuthor: 'R. Patel, H. Lindstrom, C. Okafor',
        startCharOffset: s1e.start,
        endCharOffset: s1e.end,
        matchedWordCount: s1e.words,
        similarityScore: 100,
        submittedExcerpt: DOC_1_TEXT.slice(s1e.start, s1e.end),
        matchedExcerpt:
          'Patel, R., Lindstrom, H., & Okafor, C. (2024). Calibrated Clinical Acuity Scoring in Emergency Medicine. Journal of Medical Informatics, 41(2), 108-122.',
        aiExplanation: null,
        isQuoted: false,
        isBibliography: true,
      },
    ],
    annotations: [
      {
        id: 'ann-1',
        category: 'uncited_claim',
        severity: 'critical',
        startCharOffset: s1Ann1.start,
        endCharOffset: s1Ann1.end,
        flaggedText: DOC_1_TEXT.slice(s1Ann1.start, s1Ann1.end),
        message: 'Quantitative benchmark ("28% reduction in median wait times") lacks an inline citation.',
        suggestion: 'Add an inline citation referencing the multicenter trauma study or benchmark dataset.',
      },
      {
        id: 'ann-2',
        category: 'style_readability',
        severity: 'info',
        startCharOffset: s1Ann2.start,
        endCharOffset: s1Ann2.end,
        flaggedText: DOC_1_TEXT.slice(s1Ann2.start, s1Ann2.end),
        message: 'Dense technical phrasing ("monolithic foundation weights").',
        suggestion: 'Consider specifying "full backbone model parameters" for clinical engineering clarity.',
      },
    ],
  },
  {
    id: 'rep-bft-consensus',
    digitalReceiptId: '4c21e80b-1a45-4f22-8c19-74d2e5f19b03',
    title: 'Latency Bounds in Pipelined Byzantine Consensus',
    author: 'Priya Nair',
    submittedAt: '2026-12-11T09:15:00Z',
    sourceFormat: 'pdf',
    indexInRepository: false,
    wordCount: DOC_2_TEXT.trim().split(/\s+/).length,
    charCount: DOC_2_TEXT.length,
    extractedText: DOC_2_TEXT,
    aiWriting: {
      probabilityPct: 18,
      confidence: 'low',
      perplexityAssessment: 'High domain specificity and authentic technical terminology across paragraphs 1–2.',
      burstinessAssessment: 'Natural variation in clause structure; paragraph 3 shows minor uniform cadence.',
      markers: [
        {
          id: 'ai-2-1',
          startCharOffset: s2Ai1.start,
          endCharOffset: s2Ai1.end,
          text: DOC_2_TEXT.slice(s2Ai1.start, s2Ai1.end),
          rationale: 'Predictable textbook-style causal summary construction.',
        },
      ],
    },
    matches: [
      {
        id: 'm2-ieee',
        sourceGroupHash: 'grp-ieee-9948',
        sourceType: 'publication',
        detectionMethod: 'exact_ngram',
        sourceTitle: 'Distributed Consensus Under Partial Synchrony — IEEE TPS',
        sourceUrl: 'https://ieeexplore.example.edu/document/9948120',
        sourceDomain: 'ieeexplore.example.edu',
        sourceAuthor: 'M. K. Takahashi & R. Lindqvist',
        startCharOffset: s2a.start,
        endCharOffset: s2a.end,
        matchedWordCount: s2a.words,
        similarityScore: 100,
        submittedExcerpt: DOC_2_TEXT.slice(s2a.start, s2a.end),
        matchedExcerpt:
          'Byzantine fault-tolerant state machine replication guarantees safety across asynchronous network partitions provided fewer than one-third of replicas exhibit arbitrary failures. Practical implementations separate leader election from log commitment to bound tail latency during view changes.',
        aiExplanation: null,
        isQuoted: false,
        isBibliography: false,
      },
      {
        id: 'm2-small',
        sourceGroupHash: 'grp-hotstuff-notes',
        sourceType: 'internet',
        detectionMethod: 'web_search',
        sourceTitle: 'Threshold Cryptography in Consensus Protocols',
        sourceUrl: 'https://systems-notes.example.io/hotstuff-pipelining',
        sourceDomain: 'systems-notes.example.io',
        sourceAuthor: 'Systems Reading Group',
        startCharOffset: s2b.start,
        endCharOffset: s2b.end,
        matchedWordCount: s2b.words,
        similarityScore: 88,
        submittedExcerpt: DOC_2_TEXT.slice(s2b.start, s2b.end),
        matchedExcerpt: 'pipelining pre-prepare proposals alongside threshold signature aggregation',
        aiExplanation: null,
        isQuoted: false,
        isBibliography: false,
      },
    ],
    annotations: [
      {
        id: 'ann-2-1',
        category: 'citation_format',
        severity: 'warning',
        startCharOffset: s2b.start,
        endCharOffset: s2b.end,
        flaggedText: DOC_2_TEXT.slice(s2b.start, s2b.end),
        message: 'Protocol design pattern described without citing HotStuff / PBFT foundational work.',
        suggestion: 'Cite Yin et al. (2019) for chained threshold-signature pipelining.',
      },
    ],
  },
  {
    id: 'rep-sovereign-yields',
    digitalReceiptId: 'd910a77c-52e8-401f-b7a1-33c09f82e641',
    title: 'Fiscal Deficits and Term Premia Across OECD Bond Markets',
    author: 'Daniel Lindholm',
    submittedAt: '2026-12-10T18:40:00Z',
    sourceFormat: 'rtf',
    indexInRepository: true,
    wordCount: DOC_3_TEXT.trim().split(/\s+/).length,
    charCount: DOC_3_TEXT.length,
    extractedText: DOC_3_TEXT,
    aiWriting: {
      probabilityPct: 68,
      confidence: 'high',
      perplexityAssessment: 'Low perplexity in concluding paragraph with hallmark synthetic summary cadence.',
      burstinessAssessment: 'Very low sentence-length variance across paragraph 2.',
      markers: [
        {
          id: 'ai-3-1',
          startCharOffset: s3Ai1.start,
          endCharOffset: s3Ai1.end,
          text: DOC_3_TEXT.slice(s3Ai1.start, s3Ai1.end),
          rationale: 'Classic LLM concluding structure ("In summary, policymakers must carefully balance...") with uniform rhythmic phrasing.',
        },
      ],
    },
    matches: [
      {
        id: 'm3-web',
        sourceGroupHash: 'grp-policy-review',
        sourceType: 'internet',
        detectionMethod: 'exact_ngram',
        sourceTitle: 'Macroeconomic Transmission of Sovereign Yield Volatility',
        sourceUrl: 'https://policyreview.example.org/research/sovereign-yield-transmission',
        sourceDomain: 'policyreview.example.org',
        sourceAuthor: 'Global Monetary Policy Review',
        startCharOffset: s3a.start,
        endCharOffset: s3a.end,
        matchedWordCount: s3a.words,
        similarityScore: 100,
        submittedExcerpt: DOC_3_TEXT.slice(s3a.start, s3a.end),
        matchedExcerpt:
          'Persistent fiscal deficits interact with monetary tightening cycles by steepening term premia across intermediate maturities. Empirical panel regressions across twenty-four OECD economies confirm that corporate capital expenditure contracts within three quarters of an unanticipated yield shock.',
        aiExplanation: null,
        isQuoted: false,
        isBibliography: false,
      },
    ],
    annotations: [],
  },
];
