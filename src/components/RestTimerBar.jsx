import { btnBase, fmtTimer } from './ui';

export default function RestTimerBar({ leftSeconds, totalSeconds, onAdjust, onSkip }) {
  if (leftSeconds <= 0) return null;
  const pct = totalSeconds > 0 ? Math.min(100, Math.max(0, (leftSeconds / totalSeconds) * 100)) : 0;

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 bg-zinc-900/95 backdrop-blur-md text-white shadow-2xl border-t border-zinc-800 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
      {/* Progress bar */}
      <div className="h-1 w-full bg-zinc-800">
        <div className="h-full bg-blue-500 transition-all duration-300" style={{ width: `${pct}%` }} />
      </div>
      <div className="mx-auto max-w-md px-4 pt-3 flex items-center justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">Rest</p>
          <span className="text-3xl font-bold font-mono tabular-nums leading-none">{fmtTimer(leftSeconds)}</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onAdjust(-15)}
            className={`${btnBase} h-11 px-3.5 text-sm bg-zinc-800 text-zinc-200`}
          >
            -15s
          </button>
          <button
            type="button"
            onClick={() => onAdjust(30)}
            className={`${btnBase} h-11 px-3.5 text-sm bg-zinc-800 text-zinc-200`}
          >
            +30s
          </button>
          <button
            type="button"
            onClick={onSkip}
            className={`${btnBase} h-11 px-4 text-sm bg-blue-600 text-white`}
          >
            Skip
          </button>
        </div>
      </div>
    </div>
  );
}
