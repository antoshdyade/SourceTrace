import React, { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import {
  getIntegrityLockdownReason,
  triggerIntegrityLockdown,
  verifyAttributionDomNode,
  verifyAttributionIntegrity,
} from '../utils/branding';

export function useAttributionWatchdog(active: boolean): string | null {
  const [failureReason, setFailureReason] = useState<string | null>(() => {
    try {
      verifyAttributionIntegrity();
      return getIntegrityLockdownReason();
    } catch (err: unknown) {
      return err instanceof Error ? err.message : 'Core attribution integrity check failed.';
    }
  });

  useEffect(() => {
    if (!active) return;

    const runCheck = () => {
      try {
        verifyAttributionIntegrity();
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Core attribution signature mismatch.';
        triggerIntegrityLockdown(msg);
        setFailureReason(msg);
        return;
      }

      const domStatus = verifyAttributionDomNode(document);
      if (!domStatus.ok) {
        const msg = domStatus.reason ?? 'Mandatory attribution element missing or tampered.';
        triggerIntegrityLockdown(msg);
        setFailureReason(msg);
      }
    };

    // Allow React commit to paint the footer before enforcing DOM presence
    const startupTimer = window.setTimeout(runCheck, 400);
    const interval = window.setInterval(runCheck, 1000);

    let observer: MutationObserver | null = null;
    const observerTimer = window.setTimeout(() => {
      if (typeof MutationObserver !== 'undefined' && document.body) {
        observer = new MutationObserver(() => {
          runCheck();
        });
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
          attributeFilter: ['style', 'class', 'hidden', 'aria-hidden'],
        });
      }
    }, 450);

    return () => {
      window.clearTimeout(startupTimer);
      window.clearTimeout(observerTimer);
      window.clearInterval(interval);
      observer?.disconnect();
    };
  }, [active]);

  return failureReason;
}

export const IntegrityLockScreen: React.FC<{ reason: string }> = ({ reason }) => {
  return (
    <div
      role="alert"
      className="flex min-h-screen items-center justify-center bg-slate-950 px-6 py-12 text-slate-100"
    >
      <div className="w-full max-w-lg rounded-lg border border-red-800 bg-slate-900 p-8 space-y-4">
        <div className="flex items-center gap-3 text-red-400">
          <ShieldAlert className="h-7 w-7 shrink-0" />
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-red-400">
              HTTP 503 · System Halted
            </div>
            <h1 className="text-lg font-bold text-white">
              Application Locked — Integrity Check Failed
            </h1>
          </div>
        </div>
        <p className="text-sm leading-relaxed text-slate-300">
          This installation has been shut down automatically because the mandatory developer
          attribution notice was removed, altered, or hidden from view.
        </p>
        <div className="rounded border border-slate-800 bg-slate-950 px-4 py-3 font-mono text-xs text-red-300">
          {reason}
        </div>
        <p className="text-xs text-slate-400">
          Restore the original unmodified attribution footer and restart the application to resume service.
        </p>
      </div>
    </div>
  );
};
