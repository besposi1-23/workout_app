import { useEffect, useMemo, useState } from 'react';
import { sb } from '../lib/supabase';
import { Badge, cardClass, DAY_STYLES, inputClass, SkeletonCard } from '../components/ui';
import { SettingsIcon, TrophyIcon } from '../components/Icons';

const GROUPS = ['all', 'push', 'pull', 'legs'];

export default function PRsView({ onOpenSettings }) {
  const [rows, setRows] = useState(null);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('all');
  const [err, setErr] = useState('');

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [{ data: prs, error: e1 }, { data: ex, error: e2 }] = await Promise.all([
          sb.from('exercise_prs').select('*'),
          sb.from('exercises').select('id,name,muscle_group,is_bodyweight'),
        ]);
        if (e1) throw e1;
        if (e2) throw e2;
        const exMap = Object.fromEntries((ex ?? []).map((e) => [e.id, e]));
        const merged = (prs ?? [])
          .map((r) => ({
            ...r,
            name: exMap[r.exercise_id]?.name ?? 'Unknown exercise',
            muscle_group: exMap[r.exercise_id]?.muscle_group ?? 'push',
            is_bodyweight: exMap[r.exercise_id]?.is_bodyweight ?? false,
          }))
          .sort((a, b) => a.name.localeCompare(b.name));
        if (mounted) setRows(merged);
      } catch (e) {
        if (mounted) setErr(e.message || 'Could not load PRs');
      }
    })();
    return () => { mounted = false; };
  }, []);

  const filtered = useMemo(() => {
    if (!rows) return [];
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (group !== 'all' && r.muscle_group !== group) return false;
      if (q && !r.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [rows, query, group]);

  return (
    <div className="space-y-4 pt-3 pb-24">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Personal Records</h1>
          <p className="text-xs text-zinc-500 mt-0.5">Heaviest weight &amp; estimated 1RM</p>
        </div>
        <button
          type="button"
          aria-label="Settings"
          onClick={onOpenSettings}
          className="h-11 w-11 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800 flex items-center justify-center"
        >
          <SettingsIcon className="w-5 h-5" />
        </button>
      </div>

      {/* Filter bar */}
      <div className="space-y-2.5">
        <input
          className={`${inputClass} h-11 text-left px-4 text-sm`}
          placeholder="Search exercises…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="flex gap-2">
          {GROUPS.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setGroup(g)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold capitalize transition ${
                group === g
                  ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border border-zinc-200/70 dark:border-zinc-800'
              }`}
            >
              {g}
            </button>
          ))}
        </div>
      </div>

      {err && <p className="text-sm text-red-500">{err}</p>}

      {rows === null ? (
        <div className="space-y-3">
          <SkeletonCard lines={1} />
          <SkeletonCard lines={1} />
          <SkeletonCard lines={1} />
        </div>
      ) : filtered.length === 0 ? (
        <div className={`${cardClass} text-center py-8 space-y-2`}>
          <TrophyIcon className="w-8 h-8 mx-auto text-zinc-400" />
          <p className="text-sm text-zinc-500">
            {rows.length === 0 ? 'Log a workout to see your personal records here.' : 'No matching exercises.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((r) => (
            <div key={r.exercise_id} className={`${cardClass} flex items-center justify-between gap-3`}>
              <div className="min-w-0">
                <p className="font-semibold text-sm truncate">{r.name}</p>
                <div className="mt-1">
                  <Badge className={DAY_STYLES[r.muscle_group] ?? ''}>{r.muscle_group}</Badge>
                </div>
              </div>
              <div className="text-right shrink-0 tabular-nums">
                <p className="font-bold text-base">
                  {r.is_bodyweight ? `+${r.best_weight}` : r.best_weight} lb
                </p>
                <p className="text-xs text-zinc-500">e1RM {Math.round(r.best_e1rm)} lb</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
