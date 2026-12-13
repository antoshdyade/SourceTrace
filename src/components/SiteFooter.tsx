import React, { useEffect, useRef } from 'react';
import {
  BRAND_NAME,
  BRAND_TAGLINE,
  triggerIntegrityLockdown,
  verifyAttributionDomNode,
  verifyAttributionIntegrity,
} from '../utils/branding';

interface SiteFooterProps {
  brandName?: string;
  onIntegrityViolation?: (reason: string) => void;
}

export const SiteFooter: React.FC<SiteFooterProps> = ({
  brandName = BRAND_NAME,
  onIntegrityViolation,
}) => {
  const footerRef = useRef<HTMLElement | null>(null);
  const credit = verifyAttributionIntegrity();
  const year = new Date().getFullYear();

  useEffect(() => {
    const node = footerRef.current;
    if (!node || typeof MutationObserver === 'undefined') return;

    const verifyNode = () => {
      const check = verifyAttributionDomNode(document);
      if (!check.ok) {
        const msg = check.reason ?? 'Mandatory attribution footer modified.';
        triggerIntegrityLockdown(msg);
        onIntegrityViolation?.(msg);
      }
    };

    const observer = new MutationObserver(() => {
      verifyNode();
    });
    observer.observe(node, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'hidden', 'aria-hidden', 'data-attribution-lock'],
    });

    return () => observer.disconnect();
  }, [onIntegrityViolation]);

  return (
    <footer
      ref={footerRef}
      data-attribution-lock="verified"
      className="border-t border-slate-200 bg-white"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4 text-xs text-slate-600">
        <div>
          &copy; {year} <span className="font-semibold text-slate-900">{brandName}</span> &mdash;{' '}
          {BRAND_TAGLINE}. All Rights Reserved.
        </div>
        <span data-attribution-text="true" className="font-medium text-slate-700">
          {credit}
        </span>
      </div>
    </footer>
  );
};
