import { useEffect, useMemo, useState } from 'react';
import { sb } from '../lib/supabase';
import { calcE1RM, getProgressData } from '../lib/workouts';
import { cardClass, fmtShortDate, SkeletonCard } from '../components/ui';
import LineChart from '../components/LineChart';
import { SettingsIcon } from '../components/Icons';

function getWeekKey(iso) {
  const d = new Date(iso);
  const day = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - day);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function calcWeeklyStreak(sessions) {
  if (!sessions.length) return 0;
  const weeks = new Set(sessions.map((s) => getWeekKey(s.finished_at)));
  let streak = 0;
  const cursor = new Date();
  // Start from current week; if no workout yet this week, check last week so streak doesn't falsely reset Monday morning
  if (!weeks.has(getWeekKey(cursor.toISOString()))) {
    cursor.setDate(cursor.getDate() - 7);
  }
  while (weeks.has(getWeekKey(cursor.toISOString()))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 7);
  }
  return streak;
}

export default function ProgressView({ onOpenSettings }) {
  const [data, setData] = useState(null);
  const [selectedExId, setSelectedExId] = useState('');
  const [metric, setMetric] = useState('e1rm'); // 'e1rm' | 'weight'
  const [err, setErr] = useState('');

  useEffect(() => {
    let mounted = true;
    getProgressData(sb)
      .then((res) => { if (mounted) setData(res); })
      .catch((e) => { if (mounted) setErr(e.message || 'Could not load progress'); });
    return () => { mounted = false; };
  }, []);

  // Exercises sorted by most logged sets first
  const trainedExercises = useMemo(() => {
    if (!data) return [];
    const counts = {};
    for (const l of data.setLogs) {
      if (l.actual_reps > 0) counts[l.exercise_id] = (counts[l.exercise_id] ?? 0) + 1;
    }
    return data.exercises
      .filter((e) => counts[e.id] > 0)
      .sort((a, b) => counts[b.id] - counts[a.id] || a.name.localeCompare(b.name));
  }, [data]);

  const activeExId = selectedExId || trainedExercises[0]?.id || '';

  // Consistency & 30-day muscle group set breakdown
  const stats = useMemo(() => {
    if (!data) return null;
    const now = Date.now();
    const d7 = now - 7 * 86400000;
    const d30 = now - 30 * 86400000;

    const workouts7 = data.sessions.filter((s) => Date.parse(s.finished_at) >= d7).length;
    const workouts30 = data.sessions.filter((s) => Date.parse(s.finished_at) >= d30).length;
    const streak = calcWeeklyStreak(data.sessions);

    const exMap = Object.fromEntries(data.exercises.map((e) => [e.id, e]));
    const groupSets = { push: 0, pull: 0, legs: 0 };
    for (const l of data.setLogs) {
      if (l.actual_reps > 0 && Date.parse(l.completed_at) >= d30) {
        const g = exMap[l.exercise_id]?.muscle_group;
        if (g && groupSets[g] !== undefined) groupSets[g] += 1;
      }
    }
    const maxGroup = Math.max(1, groupSets.push, groupSets.pull, groupSets.legs);
    return { workouts7, workouts30, streak, groupSets, maxGroup };
  }, [data]);

  // Bodyweight points + 7-entry moving average
  const bwChart = useMemo(() => {
    if (!data?.bwRows?.length) return { points: [], trend: [], latest: null, delta: null };
    const rows = data.bwRows.slice(-60);
    const points = rows.map((r) => ({
      label: fmtShortDate(r.logged_on),
      value: Number(r.weight),
    }));
    const trend = rows.map((_, i) => {
      const slice = rows.slice(Math.max(0, i - 6), i + 1);
      const avg = slice.reduce((a, b) => a + Number(b.weight), 0) / slice.length;
      return { value: Number(avg.toFixed(1)) };
    });
    const latest = Number(rows[rows.length - 1].weight);
    const first = Number(rows[0].weight);
    const delta = rows.length > 1 ? latest - first : null;
    return { points, trend, latest, delta };
  }, [data]);

  // Per-exercise chart grouped by session
  const exChart = useMemo(() => {
    if (!data || !activeExId) return { points: [], best: null };
    const logs = data.setLogs.filter((l) => l.exercise_id === activeExId && l.actual_reps > 0);
    const bySession = new Map();
    for (const l of logs) {
      const w = Number(l.actual_weight) || 0;
      const r = Number(l.actual_reps) || 0;
      const val = metric === 'e1rm' ? calcE1RM(w, r) : w;
      const prev = bySession.get(l.session_id);
      if (!prev || val > prev.value) {
        bySession.set(l.session_id, {
          value: Math.round(val * 10) / 10,
          label: fmtShortDate(l.completed_at),
          sublabel: `${w} × ${r}`,
          ts: Date.parse(l.completed_at),
        });
      }
    }
    const points = [...bySession.values()].sort((a, b) => a.ts - b.ts).slice(-30);
    const best = points.length ? Math.max(...points.map((p) => p.value)) : null;
    return { points, best };
  }, [data, activeExId, metric]);

  return (
    <div className="space-y-4 pt-3 pb-24">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Progress</h1>
          <p className="text-xs text-zinc-500 mt-0.5">Trends, strength &amp; consistency</p>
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

      {err && <p className="text-sm text-red-500">{err}</p>}

      {!data ? (
        <div className="space-y-3">
          <SkeletonCard lines={2} />
          <SkeletonCard lines={3} />
          <SkeletonCard lines={3} />
        </div>
      ) : (
        <>
          {/* Consistency summary */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className={`${cardClass} text-center py-3`}>
              <p className="text-xs text-zinc-500">This week</p>
              <p className="text-2xl font-bold tabular-nums mt-0.5">{stats.workouts7}</p>
            </div>
            <div className={`${cardClass} text-center py-3`}>
              <p className="text-xs text-zinc-500">Last 30d</p>
              <p className="text-2xl font-bold tabular-nums mt-0.5">{stats.workouts30}</p>
            </div>
            <div className={`${cardClass} text-center py-3`}>
              <p className="text-xs text-zinc-500">Wk streak</p>
              <p className="text-2xl font-bold tabular-nums mt-0.5">{stats.streak}w</p>
            </div>
          </div>

          {/* 30-day muscle group set volume */}
          <div className={`${cardClass} space-y-3`}>
            <div className="flex items-baseline justify-between">
              <h2 className="font-bold text-sm">30-day sets by split</h2>
              <span className="text-xs text-zinc-500 tabular-nums">
                {stats.groupSets.push + stats.groupSets.pull + stats.groupSets.legs} total
              </span>
            </div>
            <div className="space-y-2.5">
              {[
                { key: 'push', label: 'Push', bar: 'bg-blue-600' },
                { key: 'pull', label: 'Pull', bar: 'bg-emerald-600' },
                { key: 'legs', label: 'Legs', bar: 'bg-amber-500' },
              ].map((g) => {
                const count = stats.groupSets[g.key];
                const pct = Math.round((count / stats.maxGroup) * 100);
                return (
                  <div key={g.key} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold">{g.label}</span>
                      <span className="text-zinc-500 tabular-nums">{count} sets</span>
                    </div>
                    <div className="h-2 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                      <div className={`h-full rounded-full ${g.bar}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Exercise strength progression */}
          <div className={`${cardClass} space-y-3`}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-bold text-sm">Strength trend</h2>
              <div className="inline-flex rounded-xl bg-zinc-100 dark:bg-zinc-800 p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setMetric('e1rm')}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    metric === 'e1rm' ? 'bg-white dark:bg-zinc-700 shadow-sm' : 'text-zinc-500'
                  }`}
                >
                  e1RM
                </button>
                <button
                  type="button"
                  onClick={() => setMetric('weight')}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    metric === 'weight' ? 'bg-white dark:bg-zinc-700 shadow-sm' : 'text-zinc-500'
                  }`}
                >
                  Top lb
                </button>
              </div>
            </div>

            {trainedExercises.length > 0 && (
              <select
                value={activeExId}
                onChange={(e) => setSelectedExId(e.target.value)}
                className="w-full h-11 rounded-2xl bg-zinc-100 dark:bg-zinc-800 px-3 text-sm font-medium outline-none"
              >
                {trainedExercises.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            )}

            <LineChart
              points={exChart.points}
              unit="lb"
              color="#2563eb"
              emptyText="Complete workouts to chart your strength progression."
            />

            {exChart.best != null && (
              <p className="text-xs text-zinc-500 tabular-nums">
                Best {metric === 'e1rm' ? 'estimated 1RM' : 'weight'}: <b className="text-zinc-900 dark:text-zinc-100">{Math.round(exChart.best)} lb</b>
              </p>
            )}
          </div>

          {/* Bodyweight trend */}
          <div className={`${cardClass} space-y-3`}>
            <div className="flex items-baseline justify-between">
              <div>
                <h2 className="font-bold text-sm">Bodyweight</h2>
                <p className="text-[11px] text-zinc-500">Solid = daily · Dashed = 7-entry avg</p>
              </div>
              {bwChart.delta != null && (
                <span className="text-xs font-semibold tabular-nums text-zinc-600 dark:text-zinc-300">
                  {bwChart.delta > 0 ? '+' : ''}{bwChart.delta.toFixed(1)} lb
                </span>
              )}
            </div>

            <LineChart
              points={bwChart.points}
              trendPoints={bwChart.trend}
              unit="lb"
              color="#10b981"
              trendColor="#f59e0b"
              emptyText="Log your bodyweight on the Train tab to see your trend."
            />
          </div>
        </>
      )}
    </div>
  );
}
