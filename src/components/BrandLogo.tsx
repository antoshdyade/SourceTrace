import React from 'react';

interface BrandLogoProps {
  compact?: boolean;
  showTagline?: boolean;
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  compact = false,
  showTagline = true,
  className = '',
}) => {
  return (
    <div className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg
        width={compact ? 28 : 36}
        height={compact ? 28 : 36}
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="36" height="36" rx="8" fill="#0F172A" />
        <path
          d="M10 12.5C10 10.8431 11.3431 9.5 13 9.5H20.5L26 15V23.5C26 25.1569 24.6569 26.5 23 26.5H13C11.3431 26.5 10 25.1569 10 23.5V12.5Z"
          stroke="#94A3B8"
          strokeWidth="1.6"
        />
        <path d="M20 9.5V15.5H26" stroke="#94A3B8" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        <path
          d="M13.5 19.5L16.5 22.5L22.5 15.5"
          stroke="#38BDF8"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="24" cy="11.5" r="2" fill="#38BDF8" />
      </svg>

      <div className="leading-tight">
        <div className={`font-bold tracking-tight text-slate-900 ${compact ? 'text-base' : 'text-xl'}`}>
          SourceTrace
        </div>
        {showTagline && (
          <div className={`text-slate-500 ${compact ? 'text-[10px]' : 'text-xs'}`}>
            Plagiarism, AI &amp; Grammar Intelligence
          </div>
        )}
      </div>
    </div>
  );
};
