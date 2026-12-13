import { GoogleGenAI } from '@google/genai';
import type { MatchedSource } from '../types/report.ts';

export interface RepositoryDoc {
  id: string;
  title: string;
  author: string;
  sourceType: 'internal_repository' | 'publication' | 'internet';
  url?: string;
  domain: string;
  text: string;
}

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'while', 'of', 'in', 'on', 'at', 'to',
  'for', 'from', 'by', 'with', 'about', 'against', 'between', 'into', 'through', 'during', 'before', 'after',
  'above', 'below', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does',
  'did', 'will', 'would', 'shall', 'should', 'can', 'could', 'may', 'might', 'must', 'that', 'this', 'these',
  'those', 'it', 'its', 'they', 'their', 'them', 'we', 'our', 'he', 'she', 'his', 'her', 'which', 'who', 'whom',
  'what', 'where', 'why', 'how', 'as', 'than', 'such', 'so', 'very', 'more', 'most', 'also', 'however', 'thus',
  'therefore', 'furthermore', 'moreover', 'not', 'no', 'nor', 'only', 'own', 'same', 'too',
]);

export function normalizeDocumentText(raw: string): string {
  return raw
    .replace(/\uFB01/g, 'fi')
    .replace(/\uFB02/g, 'fl')
    .replace(/\uFB00/g, 'ff')
    .replace(/\uFB03/g, 'ffi')
    .replace(/\uFB04/g, 'ffl')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    // Rejoin hyphenated PDF line wraps (e.g. "algo-\nrithm" -> "algorithm")
    .replace(/([a-zA-Z])-\n([a-zA-Z])/g, '$1$2')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function tokenizeWithOffsets(
  text: string,
): Array<{ word: string; norm: string; start: number; end: number }> {
  const tokens: Array<{ word: string; norm: string; start: number; end: number }> = [];
  const regex = /[\p{L}][\p{L}\p{N}'-]*|[\p{N}]+/gu;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const rawWord = match[0];
    const norm = rawWord.toLowerCase().replace(/'s$/u, '');
    tokens.push({
      word: rawWord,
      norm,
      start: match.index,
      end: match.index + rawWord.length,
    });
  }
  return tokens;
}

export function detectStructuralSpans(text: string): {
  quoteSpans: Array<{ start: number; end: number }>;
  bibStart: number | null;
} {
  const quoteSpans: Array<{ start: number; end: number }> = [];
  const quoteRegex = /(["\u201C])([^\u201D"]{16,})(["\u201D])/gu;
  let qm: RegExpExecArray | null;
  while ((qm = quoteRegex.exec(text)) !== null) {
    quoteSpans.push({ start: qm.index, end: qm.index + qm[0].length });
  }

  const bibMatch = /^(?:references|bibliography|works cited|literature cited)\b/im.exec(text);
  return {
    quoteSpans,
    bibStart: bibMatch ? bibMatch.index : null,
  };
}

function buildShingleMap(
  text: string,
  shingleSize = 4,
): Map<string, Array<{ start: number; end: number; excerpt: string }>> {
  const tokens = tokenizeWithOffsets(text);
  const map = new Map<string, Array<{ start: number; end: number; excerpt: string }>>();
  for (let i = 0; i <= tokens.length - shingleSize; i++) {
    const win = tokens.slice(i, i + shingleSize);
    const key = win.map((t) => t.norm).join(' ');
    const start = win[0].start;
    const end = win[win.length - 1].end;
    const list = map.get(key) ?? [];
    list.push({ start, end, excerpt: text.slice(start, end) });
    map.set(key, list);
  }
  return map;
}

interface SentenceSpan {
  text: string;
  start: number;
  end: number;
  contentTokens: Set<string>;
  bigrams: Set<string>;
  charTrigrams: Set<string>;
}

function extractSentences(text: string): SentenceSpan[] {
  const sentences: SentenceSpan[] = [];
  const regex = /[^.!?\n]+(?:[.!?]+|\n|$)/gu;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const raw = m[0];
    const trimmed = raw.trim();
    if (trimmed.length < 24) continue;
    const leadWs = raw.indexOf(trimmed);
    const start = m.index + leadWs;
    const end = start + trimmed.length;
    const tokens = tokenizeWithOffsets(trimmed).map((t) => t.norm);
    if (tokens.length < 5) continue;

    const contentTokens = new Set(tokens.filter((t) => t.length >= 3 && !STOPWORDS.has(t)));
    if (contentTokens.size < 3) continue;

    const bigrams = new Set<string>();
    for (let i = 0; i < tokens.length - 1; i++) {
      bigrams.add(`${tokens[i]} ${tokens[i + 1]}`);
    }

    const compact = tokens.join(' ');
    const charTrigrams = new Set<string>();
    for (let i = 0; i <= compact.length - 3; i++) {
      charTrigrams.add(compact.slice(i, i + 3));
    }

    sentences.push({
      text: trimmed,
      start,
      end,
      contentTokens,
      bigrams,
      charTrigrams,
    });
  }
  return sentences;
}

function jaccardSet(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const item of a) {
    if (b.has(item)) inter++;
  }
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

function diceSet(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const item of a) {
    if (b.has(item)) inter++;
  }
  return (2 * inter) / (a.size + b.size);
}

export function runMultiAlgorithmLocalMatch(
  submittedText: string,
  corpusDocs: RepositoryDoc[],
): MatchedSource[] {
  const submittedShingles = buildShingleMap(submittedText, 4);
  const { quoteSpans, bibStart } = detectStructuralSpans(submittedText);

  // Layer 1: 4-gram exact shingle matching
  const rawShingleHits: Array<{
    doc: RepositoryDoc;
    start: number;
    end: number;
    submittedExcerpt: string;
    matchedExcerpt: string;
  }> = [];

  for (const doc of corpusDocs) {
    if (!doc.text || doc.text.trim().length < 20) continue;
    const docShingles = buildShingleMap(doc.text, 4);
    for (const [shingleKey, spans] of submittedShingles.entries()) {
      const targetSpans = docShingles.get(shingleKey);
      if (!targetSpans) continue;
      for (const s of spans) {
        rawShingleHits.push({
          doc,
          start: s.start,
          end: s.end,
          submittedExcerpt: s.excerpt,
          matchedExcerpt: targetSpans[0].excerpt,
        });
      }
    }
  }

  rawShingleHits.sort((a, b) => a.doc.id.localeCompare(b.doc.id) || a.start - b.start);
  const mergedShingles: Array<(typeof rawShingleHits)[number]> = [];
  for (const item of rawShingleHits) {
    const prev = mergedShingles[mergedShingles.length - 1];
    if (prev && prev.doc.id === item.doc.id && item.start <= prev.end + 28) {
      prev.end = Math.max(prev.end, item.end);
      prev.submittedExcerpt = submittedText.slice(prev.start, prev.end);
    } else {
      mergedShingles.push({ ...item });
    }
  }

  const results: MatchedSource[] = mergedShingles.map((m, idx) => {
    const isQuoted = quoteSpans.some((q) => m.start >= q.start && m.end <= q.end);
    const isBib = bibStart !== null && m.start >= bibStart;
    return {
      id: `ngram-${m.doc.id}-${idx}`,
      sourceGroupHash: `src-${m.doc.id}`,
      sourceType: m.doc.sourceType,
      detectionMethod: 'exact_ngram',
      sourceTitle: m.doc.title,
      sourceUrl: m.doc.url ?? null,
      sourceDomain: m.doc.domain,
      sourceAuthor: m.doc.author,
      startCharOffset: m.start,
      endCharOffset: m.end,
      matchedWordCount: m.submittedExcerpt.trim().split(/\s+/).length,
      similarityScore: 100,
      submittedExcerpt: m.submittedExcerpt,
      matchedExcerpt: m.doc.text.slice(0, 700),
      aiExplanation: null,
      isQuoted,
      isBibliography: isBib,
    };
  });

  // Layer 2: Sentence-level fuzzy Jaccard + Word-Bigram + Char-Trigram Dice similarity
  const submittedSentences = extractSentences(submittedText);
  for (const doc of corpusDocs) {
    if (!doc.text || doc.text.trim().length < 24) continue;
    const docSentences = extractSentences(doc.text);
    if (docSentences.length === 0) continue;

    for (let sIdx = 0; sIdx < submittedSentences.length; sIdx++) {
      const subSent = submittedSentences[sIdx];
      // Skip if >=60% of this sentence is already covered by an exact 4-gram match from the same doc
      const alreadyCovered = results.some(
        (r) =>
          r.sourceGroupHash === `src-${doc.id}` &&
          Math.min(r.endCharOffset, subSent.end) - Math.max(r.startCharOffset, subSent.start) >
            (subSent.end - subSent.start) * 0.55,
      );
      if (alreadyCovered) continue;

      let bestScore = 0;
      let bestDocSentence: SentenceSpan | null = null;
      for (const ds of docSentences) {
        const contentJ = jaccardSet(subSent.contentTokens, ds.contentTokens);
        const bigramD = diceSet(subSent.bigrams, ds.bigrams);
        const trigramD = diceSet(subSent.charTrigrams, ds.charTrigrams);
        const score = 0.45 * contentJ + 0.30 * bigramD + 0.25 * trigramD;
        if (score > bestScore) {
          bestScore = score;
          bestDocSentence = ds;
        }
      }

      if (bestDocSentence && bestScore >= 0.42) {
        const isQuoted = quoteSpans.some((q) => subSent.start >= q.start && subSent.end <= q.end);
        const isBib = bibStart !== null && subSent.start >= bibStart;
        const pct = Math.min(98, Math.max(45, Math.round(bestScore * 100)));
        results.push({
          id: `fuzzy-${doc.id}-${sIdx}`,
          sourceGroupHash: `src-${doc.id}`,
          sourceType: doc.sourceType,
          detectionMethod: 'fulltext',
          sourceTitle: doc.title,
          sourceUrl: doc.url ?? null,
          sourceDomain: doc.domain,
          sourceAuthor: doc.author,
          startCharOffset: subSent.start,
          endCharOffset: subSent.end,
          matchedWordCount: subSent.text.trim().split(/\s+/).length,
          similarityScore: pct,
          submittedExcerpt: subSent.text,
          matchedExcerpt: bestDocSentence.text,
          aiExplanation: `[fuzzy_sentence_overlap] ${pct}% lexical/trigram overlap detected across edited or paraphrased phrasing.`,
          isQuoted,
          isBibliography: isBib,
        });
      }
    }
  }

  return results;
}

export function rankCandidateDocsForGemini(
  submittedText: string,
  corpusDocs: RepositoryDoc[],
  maxDocs = 8,
): RepositoryDoc[] {
  const subTokens = new Set(
    tokenizeWithOffsets(submittedText)
      .map((t) => t.norm)
      .filter((t) => t.length >= 4 && !STOPWORDS.has(t)),
  );

  const scored = corpusDocs.map((doc) => {
    const docTokens = new Set(
      tokenizeWithOffsets(doc.text)
        .map((t) => t.norm)
        .filter((t) => t.length >= 4 && !STOPWORDS.has(t)),
    );
    return { doc, score: jaccardSet(subTokens, docTokens) };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxDocs).map((s) => s.doc);
}

export function resolveSubstringOffsetFuzzy(
  haystack: string,
  needle: string,
): { start: number; end: number } | null {
  const clean = needle.trim();
  if (!clean) return null;

  // 1. Direct exact match
  const direct = haystack.indexOf(clean);
  if (direct !== -1) {
    return { start: direct, end: direct + clean.length };
  }

  // 2. Whitespace-tolerant exact match (case-insensitive)
  const tokens = clean.split(/\s+/).filter(Boolean);
  if (tokens.length >= 2) {
    const escaped = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
    const re = new RegExp(escaped, 'iu');
    const m = re.exec(haystack);
    if (m) {
      return { start: m.index, end: m.index + m[0].length };
    }
  }

  // 3. Sliding token-window fallback when minor punctuation/words differ
  const needleNorm = tokenizeWithOffsets(clean).map((t) => t.norm);
  if (needleNorm.length < 4) return null;
  const hayTokens = tokenizeWithOffsets(haystack);
  if (hayTokens.length < 4) return null;

  const needleSet = new Set(needleNorm);
  const winSize = Math.min(hayTokens.length, needleNorm.length);
  let bestScore = 0;
  let bestStartIdx = -1;
  let bestEndIdx = -1;

  for (let i = 0; i <= hayTokens.length - winSize; i++) {
    let hits = 0;
    for (let j = 0; j < winSize; j++) {
      if (needleSet.has(hayTokens[i + j].norm)) hits++;
    }
    const ratio = hits / needleSet.size;
    if (ratio > bestScore) {
      bestScore = ratio;
      bestStartIdx = i;
      bestEndIdx = i + winSize - 1;
    }
  }

  if (bestScore >= 0.72 && bestStartIdx >= 0) {
    return {
      start: hayTokens[bestStartIdx].start,
      end: hayTokens[bestEndIdx].end,
    };
  }

  return null;
}

export async function searchWebSourcesForDocument(
  ai: GoogleGenAI,
  submittedText: string,
): Promise<RepositoryDoc[]> {
  try {
    const sentences = extractSentences(submittedText);
    const probeSentences = sentences
      .slice(0, 12)
      .sort((a, b) => b.contentTokens.size - a.contentTokens.size)
      .slice(0, 4)
      .map((s) => s.text);

    if (probeSentences.length === 0) return [];

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents:
        'Search the web to find any published articles, Wikipedia pages, academic papers, or web sources that match or closely paraphrase the following excerpts. Quote the matching passages from those web sources accurately.\n\n' +
        probeSentences.map((s, i) => `Excerpt ${i + 1}: "${s}"`).join('\n\n'),
      config: {
        tools: [{ googleSearch: {} }],
      },
    });

    const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    const summaryText = (response.text ?? '').trim();

    const webDocs: RepositoryDoc[] = [];
    const seenUrls = new Set<string>();

    for (let i = 0; i < chunks.length; i++) {
      const web = (chunks[i] as { web?: { uri?: string; title?: string } })?.web;
      if (!web?.uri || seenUrls.has(web.uri)) continue;
      seenUrls.add(web.uri);

      let domain = 'web-source';
      try {
        domain = new URL(web.uri).hostname;
      } catch {
        // ignore invalid URL
      }

      webDocs.push({
        id: `web-${i}-${Date.now()}`,
        title: web.title?.trim() || domain,
        author: domain,
        sourceType: 'internet',
        url: web.uri,
        domain,
        text: summaryText || web.title || '',
      });
    }

    return webDocs.slice(0, 5);
  } catch {
    // Non-fatal if search grounding is temporarily unavailable
    return [];
  }
}
