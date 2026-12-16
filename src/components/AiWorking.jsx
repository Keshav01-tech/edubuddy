import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';

/** The EduBuddy AI orb (the same one as in Ask EduBuddy); it pulses while it works. */
export function Orb({ size = 96, busy = false }) {
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      <span className="eb-orb-glow" />
      <span className={`eb-orb block h-full w-full ${busy ? 'is-busy' : ''}`} />
    </span>
  );
}

/**
 * The AI at work: the orb, a title, and the steps it is going through, ticked off in turn.
 * The steps are paced by time, not by real progress, so the last one keeps going until the work ends.
 */
export function AiWorking({ title, subtitle, steps = [], stepMs = 1400, size = 96, children }) {
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (steps.length < 2) return undefined;
    const t = setInterval(() => setAt((n) => Math.min(n + 1, steps.length - 1)), stepMs);
    return () => clearInterval(t);
  }, [steps.length, stepMs]);
  return (
    <div className="flex flex-col items-center text-center" role="status" aria-live="polite">
      <Orb size={size} busy />
      <h2 className="mt-5 text-lg font-semibold text-neutral-900">{title}</h2>
      {subtitle && <p className="mt-0.5 text-sm text-neutral-500">{subtitle}</p>}
      {steps.length > 0 && (
        <ol className="mt-6 w-full max-w-xs space-y-3 text-left">
          {steps.map((label, i) => (
            <li key={label} className={`flex items-center gap-3 text-[14.5px] transition ${i > at ? 'text-neutral-400' : 'text-neutral-800'}`}>
              <span className={`h-6 w-6 shrink-0 rounded-full grid place-items-center ${i < at ? 'bg-emerald-500 text-white' : i === at ? 'bg-[#eef4fb] text-[#005a9c]' : 'bg-neutral-100'}`}>
                {i < at ? <CheckCircle2 className="w-4 h-4" /> : i === at ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
              </span>
              {label}
            </li>
          ))}
        </ol>
      )}
      {children}
    </div>
  );
}
