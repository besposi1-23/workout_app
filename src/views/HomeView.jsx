import { useEffect, useState } from 'react';
import { sb } from '../lib/supabase';
import {
  discardSession,
  getActiveSession,
  getRecentBodyweight,
  getSuggestedDay,
  logBodyweight,
} from '../lib/workouts';
import {
  Badge,
  btnBase,
  cardClass,
  DAY_STYLES,
  fmtRelativeDays,
  fmtShortDate,
  inputClass,
} from '../components/ui';
import { ChevronRightIcon, HomeIcon, SettingsIcon, TrashIcon, WifiOffIcon } from '../components/Icons';

const DAYS = [
  { id: 'push', label: 'Push', desc: 'Chest, shoulders & triceps' },
  { id: 'pull', label: 'Pull', desc: 'Back, rear delts & biceps' },
  { id: 'legs', label: 'Legs', desc: 'Quads, hamstrings & calves' },
];

export default function HomeView({ onStartWorkout, onOpenSettings, offline, pendingSync }) {
  const [suggested, setSuggested] = useState(null);
  const [lastByDay, setLastByDay] = useState({});
  const [activeSession, setActiveSession] = useState(null);
  const [latestBw, setLatestBw] = useState(null);
  const [bw, setBw] = useState('');
  const [savingBw, setSavingBw] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [sug, active, bwRows, sessionsRes] = await Promise.all([
          getSuggestedDay(sb),
          getActiveSession(sb),
          getRecentBodyweight(sb, 1),
          sb.from('workout_sessions').select('day_type,finished_at').not('finished_at', 'is', null).order('finished_at', { ascending: false }).limit(30),
        ]);
        if (!mounted) return;
        setSuggested(sug);
        setActiveSession(active);
        setLatestBw(bwRows[0] ?? null);
        const byDay = {};
        for (const s of sessionsRes.data ?? []) {
          if (!byDay[s.day_type]) byDay[s.day_type] = s.finished_at;
        }
        setLastByDay(byDay);
      } catch (e) {
        if (mounted) setMsg(e.message || 'Could not load dashboard');
      }
    })();
    return () => { mounted = false; };
  }, []);

  async function saveBw(e) {
    e.preventDefault();
    const val = parseFloat(bw);
    if (savingBw || Number.isNaN(val) || val <= 0 || val > 1000) {
      setMsg('Enter a valid bodyweight');
      return;
    }
    setSavingBw(true);
    setMsg('');
    try {
      await logBodyweight(sb, val);
      setLatestBw({ weight: val, logged_on: new Date().toISOString().slice(0, 10) });
      setMsg('Bodyweight saved');
      setBw('');
    } catch (err) {
      setMsg(err.message || 'Failed to save bodyweight');
    } finally {
      setSavingBw(false);
    }
  }

  async function handleDiscardActive() {
    if (!activeSession || discarding) return;
    setDiscarding(true);
    try {
      await discardSession(sb, activeSession.id);
      setActiveSession(null);
    } catch (e) {
      setMsg(e.message || 'Could not discard workout');
    } finally {
      setDiscarding(false);
    }
  }

  return (
    <div className="space-y-4 pt-3 pb-24">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Lift Log</h1>
          <p className="text-xs text-zinc-500 mt-0.5">What are you training today?</p>
        </div>
        <div className="flex items-center gap-2">
          {(offline || pendingSync > 0) && (
            <Badge tone="amber">
              <WifiOffIcon className="w-3.5 h-3.5" />
              {pendingSync > 0 ? `${pendingSync} queued` : 'Offline'}
            </Badge>
          )}
          <button
            type="button"
            aria-label="Settings"
            onClick={onOpenSettings}
            className="h-11 w-11 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800 flex items-center justify-center text-zinc-700 dark:text-zinc-200 active:scale-95 transition"
          >
            <SettingsIcon className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Active unfinished workout recovery banner */}
      {activeSession && (
        <div className="rounded-3xl bg-blue-600/10 dark:bg-blue-500/15 border border-blue-500/30 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                Workout in progress
              </p>
              <p className="text-base font-bold capitalize mt-0.5">
                {activeSession.day_type === 'home' ? 'At-home workout' : `${activeSession.day_type} day`}
                <span className="font-normal text-sm text-zinc-600 dark:text-zinc-400">
                  {' '}· {(activeSession.set_logs ?? []).filter((s) => !s.skipped).length} sets logged
                </span>
              </p>
            </div>
            <button
              type="button"
              disabled={discarding}
              onClick={handleDiscardActive}
              aria-label="Discard workout"
              className="h-10 w-10 rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 flex items-center justify-center active:scale-95"
            >
              <TrashIcon />
            </button>
          </div>
          <button
            type="button"
            onClick={() => onStartWorkout(activeSession.day_type, activeSession)}
            className={`${btnBase} w-full h-12 bg-blue-600 text-white text-sm`}
          >
            Resume workout
          </button>
        </div>
      )}

      {/* Primary PPL day buttons */}
      <div className="space-y-2.5">
        {DAYS.map((d) => {
          const isSuggested = d.id === suggested;
          const last = lastByDay[d.id];
          return (
            <button
              key={d.id}
              type="button"
              onClick={() => onStartWorkout(d.id)}
              className={`${btnBase} w-full p-4 text-left flex items-center justify-between border ${
                isSuggested
                  ? 'bg-blue-600 text-white border-blue-500 shadow-md shadow-blue-600/20'
                  : 'bg-white dark:bg-zinc-900 border-zinc-200/70 dark:border-zinc-800/80 shadow-sm'
              }`}
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="text-xl font-bold">{d.label}</span>
                  {isSuggested && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-white/20 text-white">
                      Suggested
                    </span>
                  )}
                </div>
                <p className={`text-xs ${isSuggested ? 'text-blue-100' : 'text-zinc-500'}`}>
                  {d.desc} · Last {fmtRelativeDays(last)}
                </p>
              </div>
              <ChevronRightIcon className={`w-5 h-5 ${isSuggested ? 'text-white/80' : 'text-zinc-400'}`} />
            </button>
          );
        })}

        {/* At home workout */}
        <button
          type="button"
          onClick={() => onStartWorkout('home')}
          className={`${btnBase} w-full p-4 text-left flex items-center justify-between bg-white dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800/80 shadow-sm`}
        >
          <div className="flex items-center gap-3">
            <span className={`h-10 w-10 rounded-2xl flex items-center justify-center ${DAY_STYLES.home}`}>
              <HomeIcon className="w-5 h-5" />
            </span>
            <div>
              <p className="text-lg font-bold leading-tight">At home</p>
              <p className="text-xs text-zinc-500">
                Full body · Last {fmtRelativeDays(lastByDay.home)}
              </p>
            </div>
          </div>
          <ChevronRightIcon className="w-5 h-5 text-zinc-400" />
        </button>
      </div>

      {/* Bodyweight quick log */}
      <form onSubmit={saveBw} className={`${cardClass} space-y-2.5`}>
        <div className="flex items-baseline justify-between">
          <p className="font-semibold text-sm">Log bodyweight</p>
          {latestBw && (
            <span className="text-xs text-zinc-500 tabular-nums">
              Last: {latestBw.weight} lb ({fmtShortDate(latestBw.logged_on)})
            </span>
          )}
        </div>
        <div className="flex gap-2">
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder="lb"
            value={bw}
            onChange={(e) => setBw(e.target.value)}
          />
          <button
            type="submit"
            disabled={!bw.trim() || savingBw}
            className={`${btnBase} h-12 px-5 bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 text-sm shrink-0`}
          >
            {savingBw ? 'Saving…' : 'Save'}
          </button>
        </div>
        {msg && <p className="text-xs text-zinc-500">{msg}</p>}
      </form>
    </div>
  );
}
