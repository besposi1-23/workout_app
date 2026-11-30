import { XIcon } from './Icons';

export const cardClass =
  'rounded-3xl bg-white dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800/80 p-4 shadow-sm';

export const btnBase =
  'rounded-2xl font-semibold active:scale-[0.98] transition disabled:opacity-50 disabled:active:scale-100';

export const inputClass =
  'h-12 w-full rounded-2xl bg-zinc-100 dark:bg-zinc-800/90 border border-transparent focus:border-blue-500 px-3 text-lg font-medium text-center tabular-nums outline-none transition';

export const DAY_STYLES = {
  push: 'bg-blue-500/15 text-blue-600 dark:text-blue-400',
  pull: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
  legs: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
  home: 'bg-purple-500/15 text-purple-600 dark:text-purple-400',
};

export function Badge({ children, tone = 'zinc', className = '' }) {
  const tones = {
    zinc: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300',
    blue: 'bg-blue-500/15 text-blue-600 dark:text-blue-400',
    green: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
    amber: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
    red: 'bg-red-500/15 text-red-600 dark:text-red-400',
    purple: 'bg-purple-500/15 text-purple-600 dark:text-purple-400',
  };
  return (
    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold ${tones[tone] ?? tones.zinc} ${className}`}>
      {children}
    </span>
  );
}

export function SkeletonCard({ lines = 3 }) {
  return (
    <div className={`${cardClass} animate-pulse space-y-3`}>
      <div className="h-5 w-1/2 rounded-lg bg-zinc-200 dark:bg-zinc-800" />
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="h-10 w-full rounded-xl bg-zinc-100 dark:bg-zinc-800/70" />
      ))}
    </div>
  );
}

export function BottomSheet({ open, onClose, title, subtitle, children }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-[2px]" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-t-3xl bg-white dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800 p-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] max-h-[82vh] overflow-y-auto shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-zinc-300 dark:bg-zinc-700" />
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <h2 className="text-lg font-bold">{title}</h2>
            {subtitle && <p className="text-xs text-zinc-500 mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="h-9 w-9 flex items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-500"
          >
            <XIcon className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function fmtTimer(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function fmtDurationMinutes(startIso, endIso) {
  if (!startIso || !endIso) return null;
  const mins = Math.max(1, Math.round((Date.parse(endIso) - Date.parse(startIso)) / 60000));
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m ? `${h}h ${m}m` : `${h}h`;
  }
  return `${mins}m`;
}

export function fmtShortDate(isoOrDate) {
  if (!isoOrDate) return '';
  const d = typeof isoOrDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)
    ? new Date(`${isoOrDate}T12:00:00`)
    : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function fmtRelativeDays(iso) {
  if (!iso) return 'Never';
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 14) return `${days}d ago`;
  return fmtShortDate(iso);
}

export function fmtVolume(vol) {
  if (!vol) return '0 lb';
  if (vol >= 10000) return `${(vol / 1000).toFixed(1)}k lb`;
  return `${Math.round(vol).toLocaleString()} lb`;
}
