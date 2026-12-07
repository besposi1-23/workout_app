import { ActivityIcon, DumbbellIcon, HistoryIcon, TrendIcon, TrophyIcon } from './Icons';

const TABS = [
  { id: 'home', label: 'Train', Icon: DumbbellIcon },
  { id: 'rehab', label: 'Rehab', Icon: ActivityIcon },
  { id: 'history', label: 'History', Icon: HistoryIcon },
  { id: 'progress', label: 'Progress', Icon: TrendIcon },
  { id: 'prs', label: 'PRs', Icon: TrophyIcon },
];

export default function TabBar({ active, onChange }) {
  return (
    <nav
      aria-label="Main navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200/80 dark:border-zinc-800/80 bg-white/85 dark:bg-zinc-950/85 backdrop-blur-lg pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto max-w-md grid grid-cols-5 h-16">
        {TABS.map(({ id, label, Icon }) => {
          const isActive = active === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onChange(id)}
              className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition ${
                isActive ? 'text-blue-600 dark:text-blue-400' : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
