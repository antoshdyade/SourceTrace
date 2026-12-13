<?php

declare(strict_types=1);

namespace App\Services\Detection;

use PDO;

final class LocalMatcher
{
    private const SHINGLE_SIZE = 5;
    private const LOOKUP_BATCH_SIZE = 250;

    public function __construct(private readonly PDO $pdo)
    {
    }

    public function indexAndCompare(
        int $documentId,
        int $organizationId,
        string $extractedText,
        array $structuralMap,
        bool $indexInRepository,
    ): array {
        $shingles = $this->buildShingles($extractedText, $structuralMap);
        if ($shingles === []) {
            return [];
        }

        $exactMatches = $this->findExactShingleMatches($documentId, $organizationId, $shingles);
        $this->storeDocumentChunks($documentId, $organizationId, $shingles, $indexInRepository);
        return $exactMatches;
    }

    private function buildShingles(string $text, array $structuralMap): array
    {
        $paragraphs = $structuralMap['paragraphs'] ?? [['index' => 0, 'start' => 0, 'end' => mb_strlen($text, 'UTF-8')]];
        $shingles = [];
        $chunkIndex = 0;

        foreach ($paragraphs as $para) {
            $paraText = mb_substr($text, $para['start'], $para['end'] - $para['start'], 'UTF-8');
            if (!preg_match_all('/\p{L}[\p{L}\p{N}\'\-]*|\p{N}+/u', $paraText, $tokens, PREG_OFFSET_CAPTURE)) {
                continue;
            }
            $words = [];
            foreach ($tokens[0] as [$word, $byteOffset]) {
                $charStart = $para['start'] + mb_strlen(substr($paraText, 0, $byteOffset), 'UTF-8');
                $words[] = [
                    'norm'  => mb_strtolower($word, 'UTF-8'),
                    'start' => $charStart,
                    'end'   => $charStart + mb_strlen($word, 'UTF-8'),
                ];
            }
            for ($i = 0; $i <= count($words) - self::SHINGLE_SIZE; $i++) {
                $win = array_slice($words, $i, self::SHINGLE_SIZE);
                $phrase = implode(' ', array_column($win, 'norm'));
                $shingles[] = [
                    'chunk_index'     => $chunkIndex++,
                    'paragraph_index' => (int) $para['index'],
                    'start_char'      => $win[0]['start'],
                    'end_char'        => $win[self::SHINGLE_SIZE - 1]['end'],
                    'word_count'      => self::SHINGLE_SIZE,
                    'chunk_text'      => mb_substr($text, $win[0]['start'], $win[self::SHINGLE_SIZE - 1]['end'] - $win[0]['start'], 'UTF-8'),
                    'shingle_hash'    => hash('sha256', $phrase, true),
                ];
            }
        }
        return $shingles;
    }

    private function findExactShingleMatches(int $documentId, int $organizationId, array $shingles): array
    {
        $byHash = [];
        foreach ($shingles as $s) {
            $byHash[$s['shingle_hash']][] = $s;
        }
        $hits = [];
        foreach (array_chunk(array_keys($byHash), self::LOOKUP_BATCH_SIZE) as $batch) {
            $placeholders = implode(',', array_fill(0, count($batch), '?'));
            $stmt = $this->pdo->prepare("
                SELECT c.shingle_hash, c.document_id, c.chunk_text, d.title
                FROM document_chunks c
                INNER JOIN documents d ON d.id = c.document_id
                WHERE c.shingle_hash IN ({$placeholders})
                  AND c.is_indexed = 1 AND c.organization_id = ? AND c.document_id <> ? AND d.deleted_at IS NULL
            ");
            $stmt->execute([...$batch, $organizationId, $documentId]);
            while ($row = $stmt->fetch(PDO::FETCH_ASSOC)) {
                foreach ($byHash[$row['shingle_hash']] ?? [] as $local) {
                    $hits[] = [
                        'matched_internal_document_id' => (int) $row['document_id'],
                        'source_title'                 => $row['title'],
                        'start_char_offset'            => $local['start_char'],
                        'end_char_offset'              => $local['end_char'],
                        'matched_excerpt'              => $row['chunk_text'],
                    ];
                }
            }
        }
        return $hits;
    }

    private function storeDocumentChunks(int $documentId, int $organizationId, array $shingles, bool $isIndexed): void
    {
        $this->pdo->beginTransaction();
        $stmt = $this->pdo->prepare('
            INSERT INTO document_chunks
                (document_id, organization_id, chunk_index, paragraph_index, start_char_offset, end_char_offset, word_count, chunk_text, shingle_hash, is_indexed)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ');
        foreach ($shingles as $s) {
            $stmt->execute([
                $documentId, $organizationId, $s['chunk_index'], $s['paragraph_index'],
                $s['start_char'], $s['end_char'], $s['word_count'], $s['chunk_text'],
                $s['shingle_hash'], $isIndexed ? 1 : 0,
            ]);
        }
        $this->pdo->commit();
    }
}
