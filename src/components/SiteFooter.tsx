import React from 'react';
import { BRAND_NAME, BRAND_TAGLINE, DEVELOPER_CREDIT } from '../utils/branding';

interface SiteFooterProps {
  brandName?: string;
}

export const SiteFooter: React.FC<SiteFooterProps> = ({ brandName = BRAND_NAME }) => {
  const year = new Date().getFullYear();
  return (
    <footer className="no-print border-t border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4 text-xs text-slate-600">
        <div>
          &copy; {year} <span className="font-semibold text-slate-900">{brandName}</span> &mdash; {BRAND_TAGLINE}. All Rights Reserved.
        </div>
        <div className="font-medium text-slate-700">
          {DEVELOPER_CREDIT}
        </div>
      </div>
    </footer>
  );
};
