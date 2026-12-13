<?php

declare(strict_types=1);

namespace App\Services\AI;

use GuzzleHttp\Client;
use GuzzleHttp\Exception\GuzzleException;
use JsonException;
use RuntimeException;

final class GeminiAnalyzer
{
    private const API_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent';
    private const MAX_RETRIES = 3;

    private Client $http;

    public function __construct(
        private readonly string $apiKey,
        private readonly string $model = 'gemini-4-neon',
        private readonly int $timeoutSeconds = 90,
    ) {
        if (trim($this->apiKey) === '') {
            throw new RuntimeException('GEMINI_API_KEY is missing from server environment.');
        }

        $this->http = new Client([
            'timeout'         => $this->timeoutSeconds,
            'connect_timeout' => 10,
            'http_errors'     => false,
        ]);
    }

    public function analyzeDocument(
        string $extractedText,
        array $candidateSources,
        bool $includeGrammarCheck = false,
        string $languageVariant = 'en-US',
    ): array {
        $sourceContext = $this->formatCandidateSources($candidateSources);
        $grammarRule = $includeGrammarCheck
            ? "ADDITIONALLY, run a full grammar, spelling, punctuation, citation, and readability check for '{$languageVariant}' and populate annotations."
            : 'DO NOT run grammar or spelling checks; return an empty annotations array [].';

        $systemInstruction = <<<PROMPT
You are an enterprise academic integrity and plagiarism detection engine.
Analyze SUBMITTED_DOCUMENT against CANDIDATE_SOURCES and return strictly valid JSON matching the schema.
{$grammarRule}
Every submitted_substring and flagged_substring MUST be verbatim from SUBMITTED_DOCUMENT.
PROMPT;

        $payload = [
            'systemInstruction' => ['parts' => [['text' => $systemInstruction]]],
            'contents' => [[
                'role'  => 'user',
                'parts' => [['text' => "=== CANDIDATE_SOURCES ===\n{$sourceContext}\n\n=== SUBMITTED_DOCUMENT ===\n{$extractedText}"]],
            ]],
            'generationConfig' => [
                'responseMimeType' => 'application/json',
                'responseSchema'   => $this->buildResponseSchema(),
                'thinkingConfig'   => ['thinkingLevel' => 'MEDIUM'],
            ],
        ];

        $rawJson = $this->requestWithRetry($payload);
        return json_decode($rawJson, true, 512, JSON_THROW_ON_ERROR);
    }

    private function buildResponseSchema(): array
    {
        return [
            'type'       => 'OBJECT',
            'required'   => ['semantic_matches', 'ai_writing', 'annotations'],
            'properties' => [
                'semantic_matches' => [
                    'type'  => 'ARRAY',
                    'items' => [
                        'type'       => 'OBJECT',
                        'required'   => ['source_id', 'submitted_substring', 'matched_source_excerpt', 'plagiarism_type', 'similarity_score', 'explanation', 'is_quoted', 'is_bibliography'],
                        'properties' => [
                            'source_id'              => ['type' => 'STRING'],
                            'submitted_substring'    => ['type' => 'STRING'],
                            'matched_source_excerpt' => ['type' => 'STRING'],
                            'plagiarism_type'        => ['type' => 'STRING', 'enum' => ['mosaic_paraphrase', 'heavy_paraphrase', 'structural_copy', 'translated_plagiarism']],
                            'similarity_score'       => ['type' => 'NUMBER'],
                            'explanation'            => ['type' => 'STRING'],
                            'is_quoted'              => ['type' => 'BOOLEAN'],
                            'is_bibliography'        => ['type' => 'BOOLEAN'],
                        ],
                    ],
                ],
                'ai_writing' => [
                    'type'       => 'OBJECT',
                    'required'   => ['ai_probability_pct', 'ai_confidence', 'perplexity_assessment', 'burstiness_assessment', 'stylistic_markers'],
                    'properties' => [
                        'ai_probability_pct'    => ['type' => 'NUMBER'],
                        'ai_confidence'         => ['type' => 'STRING', 'enum' => ['low', 'medium', 'high']],
                        'perplexity_assessment' => ['type' => 'STRING'],
                        'burstiness_assessment' => ['type' => 'STRING'],
                        'stylistic_markers'     => [
                            'type'  => 'ARRAY',
                            'items' => [
                                'type'       => 'OBJECT',
                                'required'   => ['submitted_substring', 'rationale'],
                                'properties' => [
                                    'submitted_substring' => ['type' => 'STRING'],
                                    'rationale'           => ['type' => 'STRING'],
                                ],
                            ],
                        ],
                    ],
                ],
                'annotations' => [
                    'type'  => 'ARRAY',
                    'items' => [
                        'type'       => 'OBJECT',
                        'required'   => ['category', 'severity', 'flagged_substring', 'message', 'suggestion'],
                        'properties' => [
                            'category'          => ['type' => 'STRING', 'enum' => ['uncited_claim', 'grammar', 'style_readability', 'citation_format']],
                            'severity'          => ['type' => 'STRING', 'enum' => ['info', 'warning', 'critical']],
                            'flagged_substring' => ['type' => 'STRING'],
                            'message'           => ['type' => 'STRING'],
                            'suggestion'        => ['type' => 'STRING'],
                        ],
                    ],
                ],
            ],
        ];
    }

    private function formatCandidateSources(array $candidateSources): string
    {
        if ($candidateSources === []) {
            return 'No external sources supplied.';
        }
        return implode("\n---\n", array_map(
            static fn(array $s): string => "[ID: {$s['source_id']}] {$s['title']} ({$s['url']})\n{$s['excerpt']}",
            $candidateSources
        ));
    }

    private function requestWithRetry(array $payload): string
    {
        $url = sprintf(self::API_ENDPOINT, urlencode($this->model));
        $lastError = 'Unknown Gemini API error';

        for ($attempt = 1; $attempt <= self::MAX_RETRIES; $attempt++) {
            try {
                $response = $this->http->post($url, [
                    'headers' => ['Content-Type' => 'application/json', 'x-goog-api-key' => $this->apiKey],
                    'json'    => $payload,
                ]);
                $status = $response->getStatusCode();
                $body = (string) $response->getBody();

                if ($status >= 200 && $status < 300) {
                    $parsed = json_decode($body, true, 512, JSON_THROW_ON_ERROR);
                    return (string) ($parsed['candidates'][0]['content']['parts'][0]['text'] ?? '');
                }

                $lastError = "HTTP {$status}: {$body}";
                if ($status === 429 || $status >= 500) {
                    usleep((int) ((2 ** $attempt) * 500_000 + random_int(50_000, 250_000)));
                    continue;
                }
                throw new RuntimeException("Gemini API rejected ({$lastError})");
            } catch (GuzzleException | JsonException $e) {
                $lastError = $e->getMessage();
                if ($attempt < self::MAX_RETRIES) {
                    usleep((int) ((2 ** $attempt) * 500_000));
                }
            }
        }
        throw new RuntimeException("Gemini API failed after retries: {$lastError}");
    }
}
