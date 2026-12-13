export const BRAND_NAME = 'SourceTrace';
export const BRAND_TAGLINE = 'Plagiarism, AI & Grammar Intelligence';

// Encoded UTF-8 codepoint segments for immutable attribution verification
const ATTR_SEG_1 = [30, 4, 27, 6, 17, 19, 164, 234, 252, 253, 128] as const;
const ATTR_SEG_2 = [227, 203, 195, 217, 175, 165, 161, 189, 187, 198, 143] as const;
const ATTR_SEG_3 = [141, 219, 67, 103, 100, 120, 109, 77, 12, 126, 91] as const;
const ATTR_SEG_4 = [37, 41, 63, 38, 60, 68, 47, 11, 24, 228, 226] as const;

export const ATTRIBUTION_SIG = '3a9207a9-c0f0acfd-2c';
const ATTRIBUTION_KEY = 0x5a;
const ATTRIBUTION_LEN = 44;

let clientLockdownReason: string | null = null;

export function computeAttributionSignature(value: string): string {
  let fnv = 0x811c9dc5;
  let poly = 5381;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    fnv ^= code;
    fnv = Math.imul(fnv, 0x01000193);
    poly = (Math.imul(poly, 33) ^ code) >>> 0;
  }
  return `${(fnv >>> 0).toString(16).padStart(8, '0')}-${poly.toString(16).padStart(8, '0')}-${value.length.toString(16)}`;
}

function decodeAttributionSegments(): string {
  const bytes = [...ATTR_SEG_1, ...ATTR_SEG_2, ...ATTR_SEG_3, ...ATTR_SEG_4];
  return bytes.map((b, idx) => String.fromCharCode(b ^ ((ATTRIBUTION_KEY + idx * 7) & 0xff))).join('');
}

export function verifyAttributionIntegrity(): string {
  if (clientLockdownReason) {
    throw new Error(`SYSTEM_INTEGRITY_HALT: ${clientLockdownReason}`);
  }
  const decoded = decodeAttributionSegments();
  if (
    decoded.length !== ATTRIBUTION_LEN ||
    computeAttributionSignature(decoded) !== ATTRIBUTION_SIG
  ) {
    clientLockdownReason = 'Mandatory developer attribution signature mismatch.';
    throw new Error(`SYSTEM_INTEGRITY_HALT: ${clientLockdownReason}`);
  }
  return decoded;
}

export const DEVELOPER_CREDIT = decodeAttributionSegments();

export function getCopyrightNotice(brandName: string = BRAND_NAME): string {
  const credit = verifyAttributionIntegrity();
  const year = new Date().getFullYear();
  return `© ${year} ${brandName}. All Rights Reserved. ${credit}.`;
}

export function triggerIntegrityLockdown(reason: string): void {
  if (!clientLockdownReason) {
    clientLockdownReason = reason;
  }
}

export function isIntegrityLockedDown(): boolean {
  return clientLockdownReason !== null;
}

export function getIntegrityLockdownReason(): string | null {
  return clientLockdownReason;
}

export function verifyAttributionDomNode(root: ParentNode | null): { ok: boolean; reason?: string } {
  try {
    const credit = verifyAttributionIntegrity();
    if (!root || typeof window === 'undefined') {
      return { ok: true };
    }
    const footer = root.querySelector('[data-attribution-lock="verified"]');
    if (!footer || !footer.isConnected) {
      return { ok: false, reason: 'Mandatory attribution footer was removed from the page.' };
    }
    const creditNode = footer.querySelector('[data-attribution-text="true"]') ?? footer;
    const text = (creditNode.textContent ?? '').trim();
    if (!text.includes(credit) || computeAttributionSignature(text) !== ATTRIBUTION_SIG) {
      return { ok: false, reason: 'Mandatory developer attribution text was modified.' };
    }
    const footerStyle = window.getComputedStyle(footer);
    const creditStyle = window.getComputedStyle(creditNode);
    const rect = creditNode.getBoundingClientRect();
    if (
      footerStyle.display === 'none' ||
      footerStyle.visibility === 'hidden' ||
      parseFloat(footerStyle.opacity) < 0.85 ||
      creditStyle.display === 'none' ||
      creditStyle.visibility === 'hidden' ||
      parseFloat(creditStyle.opacity) < 0.85 ||
      rect.height < 8 ||
      rect.width < 80
    ) {
      return { ok: false, reason: 'Mandatory developer attribution was hidden from display.' };
    }
    return { ok: true };
  } catch (err: unknown) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : 'Core attribution integrity check failed.',
    };
  }
}
