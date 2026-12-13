export type SourceType = 'internet' | 'publication' | 'internal_repository' | 'ai_paraphrase';
export type DetectionMethod = 'exact_ngram' | 'fulltext' | 'web_search' | 'gemini_semantic';
export type UserRole = 'admin' | 'instructor' | 'student';

export interface MatchedSource {
  id: string;
  sourceGroupHash: string;
  sourceType: SourceType;
  detectionMethod: DetectionMethod;
  sourceTitle: string;
  sourceUrl: string | null;
  sourceDomain: string | null;
  sourceAuthor: string | null;
  startCharOffset: number;
  endCharOffset: number;
  matchedWordCount: number;
  similarityScore: number;
  submittedExcerpt: string;
  matchedExcerpt: string;
  aiExplanation: string | null;
  isQuoted: boolean;
  isBibliography: boolean;
}

export interface AiStylisticMarker {
  id: string;
  startCharOffset: number;
  endCharOffset: number;
  text: string;
  rationale: string;
}

export interface AiWritingAnalysis {
  probabilityPct: number;
  confidence: 'low' | 'medium' | 'high';
  perplexityAssessment: string;
  burstinessAssessment: string;
  markers: AiStylisticMarker[];
}

export type AnnotationCategory =
  | 'uncited_claim'
  | 'grammar'
  | 'spelling'
  | 'punctuation'
  | 'style_readability'
  | 'citation_format';

export interface DocumentAnnotation {
  id: string;
  category: AnnotationCategory;
  severity: 'info' | 'warning' | 'critical';
  startCharOffset: number;
  endCharOffset: number;
  flaggedText: string;
  message: string;
  suggestion: string;
}

export interface SimilarityReport {
  id: string;
  digitalReceiptId: string;
  title: string;
  author: string;
  submittedAt: string;
  sourceFormat: 'pdf' | 'docx' | 'txt' | 'rtf' | 'raw_text' | 'url';
  indexInRepository: boolean;
  tenantId?: string;
  ownerUserId?: string;
  grammarCheckEnabled?: boolean;
  languageVariant?: string;
  grammarScore?: number | null;
  readabilityGrade?: string | null;
  grammarSummary?: string | null;
  webSearchUsed?: boolean;
  comparedReportIds?: string[];
  wordCount: number;
  charCount: number;
  extractedText: string;
  aiWriting: AiWritingAnalysis;
  matches: MatchedSource[];
  annotations: DocumentAnnotation[];
}

export interface ExclusionFilters {
  excludeQuotes: boolean;
  excludeBibliography: boolean;
  minWords: number;
  excludedDomains: string[];
  excludedSourceGroups: string[];
}

export interface BlueprintFile {
  path: string;
  language: string;
  content: string;
}
