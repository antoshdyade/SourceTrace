<?php

declare(strict_types=1);

namespace App\Services\Parser;

use Normalizer;
use RuntimeException;
use Smalot\PdfParser\Parser as PdfParser;
use ZipArchive;

final class DocumentParser
{
    private const MAX_FILE_BYTES = 25 * 1024 * 1024;
    private const ALLOWED_MIME_MAP = [
        'pdf'  => ['application/pdf'],
        'docx' => ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/zip'],
        'txt'  => ['text/plain', 'text/x-plain', 'application/octet-stream'],
        'rtf'  => ['application/rtf', 'text/rtf', 'text/plain'],
    ];

    public function __construct(
        private readonly string $quarantineDir,
        private readonly string $documentsDir,
    ) {
    }

    public function processUploadedFile(array $uploadedFile, string $receiptUuid): array
    {
        $tmpPath = $uploadedFile['tmp_name'] ?? '';
        if ($tmpPath === '' || !is_uploaded_file($tmpPath)) {
            throw new RuntimeException('Invalid upload source.');
        }

        $fileSize = (int) ($uploadedFile['size'] ?? 0);
        if ($fileSize <= 0 || $fileSize > self::MAX_FILE_BYTES) {
            throw new RuntimeException('File size must be between 1 byte and 25 MB.');
        }

        $ext = strtolower(pathinfo((string) ($uploadedFile['name'] ?? ''), PATHINFO_EXTENSION));
        if (!array_key_exists($ext, self::ALLOWED_MIME_MAP)) {
            throw new RuntimeException('Unsupported extension.');
        }

        $mime = (string) (new \finfo(FILEINFO_MIME_TYPE))->file($tmpPath);
        if (!in_array($mime, self::ALLOWED_MIME_MAP[$ext], true)) {
            throw new RuntimeException("MIME mismatch: {$mime}");
        }

        $safeId = preg_replace('/[^a-f0-9\-]/i', '', $receiptUuid);
        $quarantinePath = rtrim($this->quarantineDir, '/') . "/{$safeId}.{$ext}";
        if (!move_uploaded_file($tmpPath, $quarantinePath)) {
            throw new RuntimeException('Quarantine move failed.');
        }

        $rawText = match ($ext) {
            'pdf'  => $this->extractFromPdf($quarantinePath),
            'docx' => $this->extractFromDocx($quarantinePath),
            'rtf'  => $this->extractFromRtf($quarantinePath),
            'txt'  => (string) file_get_contents($quarantinePath),
        };

        $normalized = preg_replace("/\n{3,}/", "\n\n", str_replace(["\r\n", "\r"], "\n", trim($rawText))) ?? '';
        if (class_exists(Normalizer::class)) {
            $normalized = Normalizer::normalize($normalized, Normalizer::FORM_C) ?: $normalized;
        }

        $finalRel = date('Y/m') . "/{$safeId}.{$ext}";
        $finalAbs = rtrim($this->documentsDir, '/') . '/' . $finalRel;
        if (!is_dir(dirname($finalAbs))) {
            mkdir(dirname($finalAbs), 0750, true);
        }
        rename($quarantinePath, $finalAbs);
        chmod($finalAbs, 0640);

        return [
            'source_format'   => $ext,
            'mime_type'       => $mime,
            'file_size_bytes' => $fileSize,
            'storage_path'    => $finalRel,
            'content_sha256'  => hash('sha256', mb_strtolower($normalized, 'UTF-8')),
            'extracted_text'  => $normalized,
            'word_count'      => str_word_count($normalized),
            'char_count'      => mb_strlen($normalized, 'UTF-8'),
        ];
    }

    private function extractFromPdf(string $path): string
    {
        $pdf = (new PdfParser())->parseFile($path);
        return implode("\n\n", array_map(static fn($p): string => $p->getText(), $pdf->getPages()));
    }

    private function extractFromDocx(string $path): string
    {
        $zip = new ZipArchive();
        if ($zip->open($path) !== true) {
            throw new RuntimeException('Cannot open DOCX.');
        }
        $xml = $zip->getFromName('word/document.xml');
        $zip->close();
        if ($xml === false) {
            throw new RuntimeException('Missing word/document.xml.');
        }
        $dom = new \DOMDocument();
        $dom->loadXML($xml, LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
        $xpath = new \DOMXPath($dom);
        $xpath->registerNamespace('w', 'http://schemas.openxmlformats.org/wordprocessingml/2006/main');
        $paras = [];
        foreach ($xpath->query('//w:body//w:p') ?: [] as $p) {
            $paras[] = trim($p->textContent);
        }
        return implode("\n\n", array_filter($paras));
    }

    private function extractFromRtf(string $path): string
    {
        $raw = (string) file_get_contents($path);
        $clean = preg_replace('/\{\\\\(?:fonttbl|colortbl|stylesheet|info|pict)[^}]*\}/is', '', $raw) ?? $raw;
        $clean = str_replace(['\\par', '\\line'], "\n\n", $clean);
        $clean = preg_replace('/\\\\[a-z]+-?\d*\s?/i', '', $clean) ?? $clean;
        return str_replace(['{', '}'], '', $clean);
    }
}
