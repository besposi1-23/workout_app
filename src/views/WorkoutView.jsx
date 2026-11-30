import { useEffect, useMemo, useRef, useState } from 'react';
import { sb } from '../lib/supabase';
import {
  calcE1RM,
  discardSession,
  finishSession,
  getActiveSession,
  getLastSetsBatch,
  getTodayPrescription,
  logSetSafe,
  startSession,
  undoSetSafe,
} from '../lib/workouts';
import { playRestChime, unlockAudio } from '../lib/sound';
import {
  Badge,
  BottomSheet,
  btnBase,
  cardClass,
  fmtRelativeDays,
  fmtShortDate,
  fmtTimer,
  fmtVolume,
  SkeletonCard,
} from '../components/ui';
import RestTimerBar from '../components/RestTimerBar';
import {
  CheckIcon,
  ChevronLeftIcon,
  ClockIcon,
  MinusIcon,
  NoteIcon,
  PlusIcon,
  SwapIcon,
  TrashIcon,
  TrophyIcon,
  WifiOffIcon,
} from '../components/Icons';

const OUT = {
  weight_up: { label: 'Weight up next time', tone: 'green', emoji: '⬆️' },
  progressed: { label: 'Progressed (+1 rep)', tone: 'green', emoji: '✅' },
  held: { label: 'Repeat & beat it', tone: 'amber', emoji: '🔁' },
  deload: { label: 'Deload 10% next time', tone: 'amber', emoji: '⬇️' },
  rotate: { label: 'Rotating exercise', tone: 'purple', emoji: '🔄' },
  calibrated: { label: 'Working weight set', tone: 'blue', emoji: '📏' },
};

const setKey = (p, i) => `${p.slot_id}:${p.exercise.id}:${i}`;

function formatLastSets(entry, isBodyweight) {
  if (!entry?.sets?.length) return null;
  const weights = [...new Set(entry.sets.map((s) => s.actual_weight))];
  const repsStr = entry.sets.map((s) => s.actual_reps).join(', ');
  const prefix = isBodyweight ? '+' : '';
  const datePart = entry.completedAt ? ` (${fmtShortDate(entry.completedAt)})` : '';
  if (weights.length === 1) {
    return `Last${datePart}: ${prefix}${weights[0]} lb × ${repsStr}`;
  }
  return `Last${datePart}: ${entry.sets.map((s) => `${prefix}${s.actual_weight}×${s.actual_reps}`).join(', ')}`;
}

export default function WorkoutView({
  day,
  resumeSession = null,
  settings,
  onExit,
  offline,
  pendingSync,
  onQueueChange,
}) {
  const [sid, setSid] = useState(resumeSession?.id ?? null);
  const [startedAt, setStartedAt] = useState(() =>
    resumeSession?.started_at ? Date.parse(resumeSession.started_at) : Date.now()
  );
  const [rx, setRx] = useState(null);
  const [vals, setVals] = useState({});
  const [skipped, setSkipped] = useState({});
  const [openNotes, setOpenNotes] = useState({});
  const [lastSetsMap, setLastSetsMap] = useState({});
  const [prs, setPrs] = useState({});
  const [swapIdx, setSwapIdx] = useState(null);

  const [rest, setRest] = useState(null); // { end: number, total: number }
  const [now, setNow] = useState(Date.now());
  const [busyKeys, setBusyKeys] = useState({});
  const [finishing, setFinishing] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [prToast, setPrToast] = useState('');
  const [summary, setSummary] = useState(null);
  const [err, setErr] = useState('');

  const sidPromiseRef = useRef(null);
  const editTimersRef = useRef({});
  const chimedRef = useRef(false);

  // Load prescription, recover active session if present, load PRs and "last time" sets
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [prescription, existingActive, prRes] = await Promise.all([
          getTodayPrescription(sb, day),
          resumeSession ? Promise.resolve(resumeSession) : getActiveSession(sb, day),
          sb.from('exercise_prs').select('*'),
        ]);
        if (!mounted) return;

        let workingRx = prescription;
        const hydratedVals = {};
        const hydratedNotes = {};

        if (existingActive) {
          setSid(existingActive.id);
          if (existingActive.started_at) setStartedAt(Date.parse(existingActive.started_at));
          const logged = (existingActive.set_logs ?? []).filter((s) => !s.skipped);

          // If user swapped an exercise in this active session, restore that swap in the UI
          workingRx = prescription.map((slotRx) => {
            const matchLog = logged.find((l) => l.slot_id === slotRx.slot_id && l.exercise_id !== slotRx.exercise.id);
            if (!matchLog) return slotRx;
            const alt = slotRx.alternatives.find((a) => a.exercise.id === matchLog.exercise_id);
            if (!alt) return slotRx;
            const { alternatives, ...old } = slotRx;
            return {
              ...alt.prescription,
              alternatives: [
                ...alternatives.filter((a) => a.exercise.id !== matchLog.exercise_id),
                { exercise: slotRx.exercise, prescription: old },
              ],
            };
          });

          const prMap = Object.fromEntries((prRes.data ?? []).map((r) => [r.exercise_id, r.best_e1rm]));
          for (const l of logged) {
            const k = `${l.slot_id}:${l.exercise_id}:${l.set_number - 1}`;
            hydratedVals[k] = {
              w: l.actual_weight,
              r: l.actual_reps,
              notes: l.notes ?? '',
              done: true,
              pr: prMap[l.exercise_id] != null && calcE1RM(l.actual_weight, l.actual_reps) > prMap[l.exercise_id],
            };
            if (l.notes) hydratedNotes[k] = true;
          }
        }

        setRx(workingRx);
        setVals(hydratedVals);
        setOpenNotes(hydratedNotes);
        setPrs(Object.fromEntries((prRes.data ?? []).map((r) => [r.exercise_id, r.best_e1rm])));

        // Batch-fetch "last time" sets for all exercises & alternatives
        const allIds = workingRx.flatMap((p) => [p.exercise.id, ...p.alternatives.map((a) => a.exercise.id)]);
        const lastMap = await getLastSetsBatch(sb, allIds, existingActive?.id ?? null);
        if (mounted) setLastSetsMap(lastMap);
      } catch (e) {
        if (mounted) setErr(e.message || 'Could not load workout');
      }
    })();
    return () => {
      mounted = false;
      Object.values(editTimersRef.current).forEach(clearTimeout);
    };
  }, [day, resumeSession]);

  // Keep screen awake during workout
  useEffect(() => {
    let lock;
    navigator.wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => {});
    return () => { lock?.release?.(); };
  }, []);

  // 1-second clock for elapsed workout timer + rest timer
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), rest ? 250 : 1000);
    return () => clearInterval(t);
  }, [rest]);

  const restLeft = rest ? Math.max(0, Math.ceil((rest.end - now) / 1000)) : 0;

  // Fire chime once when rest timer hits 0
  useEffect(() => {
    if (rest && restLeft === 0 && !chimedRef.current) {
      chimedRef.current = true;
      playRestChime(settings.sound);
      setRest(null);
    }
  }, [rest, restLeft, settings.sound]);

  // Ensure a workout_sessions row exists before writing the first set (prevents empty orphan sessions)
  async function ensureSession() {
    if (sid) return sid;
    if (!sidPromiseRef.current) {
      sidPromiseRef.current = startSession(sb, day)
        .then((id) => {
          setSid(id);
          return id;
        })
        .finally(() => {
          sidPromiseRef.current = null;
        });
    }
    return sidPromiseRef.current;
  }

  function scheduleCompletedEditSave(p, i, nextVal) {
    const k = setKey(p, i);
    if (!nextVal.done || !sid) return;
    const w = parseFloat(nextVal.w ?? p.target_weight ?? (p.exercise.is_bodyweight ? 0 : NaN));
    const r = parseInt(nextVal.r ?? p.target_reps[i], 10);
    if (Number.isNaN(w) || !r || r <= 0) return;

    clearTimeout(editTimersRef.current[k]);
    editTimersRef.current[k] = setTimeout(async () => {
      try {
        await logSetSafe(sb, sid, p, i + 1, { weight: w, reps: r, notes: nextVal.notes?.trim() || null });
        onQueueChange?.();
      } catch (e) {
        setErr(e.message || 'Could not update set');
      }
    }, 450);
  }

  function updateField(p, i, patch, immediate = false) {
    const k = setKey(p, i);
    setVals((prev) => {
      const curr = prev[k] ?? {};
      const next = { ...curr, ...patch };
      if (next.done) {
        if (immediate) {
          clearTimeout(editTimersRef.current[k]);
          const w = parseFloat(next.w ?? p.target_weight ?? (p.exercise.is_bodyweight ? 0 : NaN));
          const r = parseInt(next.r ?? p.target_reps[i], 10);
          if (!Number.isNaN(w) && r > 0 && sid) {
            logSetSafe(sb, sid, p, i + 1, { weight: w, reps: r, notes: next.notes?.trim() || null })
              .then(() => onQueueChange?.())
              .catch((e) => setErr(e.message || 'Could not update set'));
          }
        } else {
          scheduleCompletedEditSave(p, i, next);
        }
      }
      return { ...prev, [k]: next };
    });
  }

  function stepWeight(p, i, delta) {
    const k = setKey(p, i);
    const curr = vals[k] ?? {};
    const base = parseFloat(curr.w ?? p.target_weight ?? (p.exercise.is_bodyweight ? 0 : 0));
    const safeBase = Number.isNaN(base) ? 0 : base;
    const nextW = Math.max(0, Math.round((safeBase + delta) * 100) / 100);
    updateField(p, i, { w: nextW }, true);
  }

  function stepReps(p, i, delta) {
    const k = setKey(p, i);
    const curr = vals[k] ?? {};
    const base = parseInt(curr.r ?? p.target_reps[i] ?? 0, 10);
    const safeBase = Number.isNaN(base) ? 0 : base;
    const nextR = Math.max(1, safeBase + delta);
    updateField(p, i, { r: nextR }, true);
  }

  async function toggleSet(p, i) {
    const k = setKey(p, i);
    if (busyKeys[k]) return;
    unlockAudio();

    const v = vals[k] ?? {};
    const w = parseFloat(v.w ?? p.target_weight ?? (p.exercise.is_bodyweight ? 0 : NaN));
    const r = parseInt(v.r ?? p.target_reps[i], 10);

    setBusyKeys((b) => ({ ...b, [k]: true }));
    try {
      if (v.done) {
        if (sid) {
          await undoSetSafe(sb, sid, p, i + 1);
          onQueueChange?.();
        }
        setVals((x) => ({ ...x, [k]: { ...v, done: false, pr: false } }));
        return;
      }

      if (Number.isNaN(w) || !r || r <= 0) {
        setErr('Enter weight and reps first');
        return;
      }
      setErr('');
      const sessionId = await ensureSession();
      await logSetSafe(sb, sessionId, p, i + 1, {
        weight: w,
        reps: r,
        notes: v.notes?.trim() || null,
      });
      onQueueChange?.();

      const isPR = prs[p.exercise.id] != null && calcE1RM(w, r) > prs[p.exercise.id];
      setVals((x) => ({ ...x, [k]: { ...v, w, r, done: true, pr: isPR } }));

      if (isPR) {
        setPrToast(`New PR on ${p.exercise.name}!`);
        setTimeout(() => setPrToast(''), 3200);
      }

      const dur = p.rep_max <= 10 ? settings.compoundRest : settings.isolationRest;
      chimedRef.current = false;
      setNow(Date.now());
      setRest({ end: Date.now() + dur * 1000, total: dur });
    } catch (e) {
      setErr(e.message || 'Could not save set');
    } finally {
      setBusyKeys((b) => ({ ...b, [k]: false }));
    }
  }

  function swapExercise(idx, altId) {
    setRx((list) =>
      list.map((p, j) => {
        if (j !== idx) return p;
        const alt = p.alternatives.find((a) => a.exercise.id === altId);
        if (!alt) return p;
        const { alternatives, ...old } = p;
        return {
          ...alt.prescription,
          alternatives: [
            ...alternatives.filter((a) => a.exercise.id !== altId),
            { exercise: p.exercise, prescription: old },
          ],
        };
      })
    );
    setSwapIdx(null);
  }

  async function handleFinish() {
    if (finishing) return;
    setFinishing(true);
    setErr('');
    try {
      if (!sid) {
        setSummary({ outcomes: [], durationSec: Math.floor((Date.now() - startedAt) / 1000), setsDone: 0, volume: 0 });
        return;
      }
      const outcomes = await finishSession(sb, sid);
      onQueueChange?.();
      setRest(null);
      setSummary({
        outcomes,
        durationSec: Math.floor((Date.now() - startedAt) / 1000),
        setsDone: progressStats.done,
        volume: progressStats.volume,
      });
    } catch (e) {
      setErr(e.message || 'Could not finish workout');
    } finally {
      setFinishing(false);
    }
  }

  async function handleDiscard() {
    try {
      if (sid) {
        await discardSession(sb, sid);
        onQueueChange?.();
      }
      onExit();
    } catch (e) {
      setErr(e.message || 'Could not discard workout');
      setConfirmDiscard(false);
    }
  }

  const progressStats = useMemo(() => {
    if (!rx) return { done: 0, total: 0, volume: 0 };
    let done = 0;
    let total = 0;
    let volume = 0;
    for (const p of rx) {
      if (skipped[p.slot_id]) continue;
      if (!p.optional) total += p.sets;
      for (let i = 0; i < p.sets; i++) {
        const v = vals[setKey(p, i)];
        if (v?.done) {
          done += 1;
          if (p.optional) total += 1;
          volume += (Number(v.w) || 0) * (Number(v.r) || 0);
        }
      }
    }
    return { done, total, volume };
  }, [rx, vals, skipped]);

  // Post-workout summary screen
  if (summary) {
    return (
      <div className="pt-8 pb-12 space-y-4">
        <div className="text-center space-y-1">
          <p className="text-4xl">💪</p>
          <h1 className="text-3xl font-bold tracking-tight">Workout saved</h1>
          <p className="text-sm text-zinc-500 capitalize">
            {day === 'home' ? 'At-home workout' : `${day} day`}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div className={`${cardClass} text-center py-3`}>
            <p className="text-xs text-zinc-500">Duration</p>
            <p className="text-lg font-bold tabular-nums mt-0.5">{fmtTimer(summary.durationSec)}</p>
          </div>
          <div className={`${cardClass} text-center py-3`}>
            <p className="text-xs text-zinc-500">Sets</p>
            <p className="text-lg font-bold tabular-nums mt-0.5">{summary.setsDone}</p>
          </div>
          <div className={`${cardClass} text-center py-3`}>
            <p className="text-xs text-zinc-500">Volume</p>
            <p className="text-lg font-bold tabular-nums mt-0.5">{fmtVolume(summary.volume)}</p>
          </div>
        </div>

        {summary.outcomes.length === 0 ? (
          <div className={`${cardClass} text-center text-sm text-zinc-500 py-6`}>
            No sets were logged in this session.
          </div>
        ) : (
          <div className="space-y-2.5">
            {summary.outcomes.map((s) => {
              const meta = OUT[s.outcome] ?? { label: s.outcome, tone: 'zinc', emoji: '•' };
              return (
                <div key={s.exercise} className={`${cardClass} flex items-center justify-between gap-3`}>
                  <div>
                    <p className="font-bold text-sm">{s.exercise}</p>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      {meta.emoji} {meta.label}
                      {s.rotatedTo ? ` → ${s.rotatedTo}` : ''}
                    </p>
                  </div>
                  <Badge tone={meta.tone}>{s.outcome.replace('_', ' ')}</Badge>
                </div>
              );
            })}
          </div>
        )}

        <button
          type="button"
          onClick={onExit}
          className={`${btnBase} w-full h-14 bg-blue-600 text-white text-base`}
        >
          Done
        </button>
      </div>
    );
  }

  if (!rx) {
    return (
      <div className="space-y-4 pt-4">
        <div className="flex items-center justify-between">
          <button type="button" className="h-11 px-2 text-blue-600 flex items-center gap-1 font-medium" onClick={onExit}>
            <ChevronLeftIcon /> Back
          </button>
          <span className="font-bold capitalize">{day === 'home' ? 'At-home workout' : `${day} day`}</span>
          <span className="w-14" />
        </div>
        {err ? <p className="text-red-500 text-sm text-center py-8">{err}</p> : (
          <div className="space-y-3">
            <SkeletonCard lines={3} />
            <SkeletonCard lines={3} />
          </div>
        )}
      </div>
    );
  }

  const pct = progressStats.total > 0 ? Math.min(100, Math.round((progressStats.done / progressStats.total) * 100)) : 0;
  const elapsedSec = Math.max(0, Math.floor((now - startedAt) / 1000));
  const swapTarget = swapIdx != null ? rx[swapIdx] : null;

  return (
    <div className="space-y-4 pb-36">
      {/* Sticky workout header */}
      <div className="sticky top-0 z-20 -mx-4 px-4 pt-2 pb-3 bg-zinc-50/90 dark:bg-zinc-950/90 backdrop-blur-md border-b border-zinc-200/70 dark:border-zinc-800/80 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onExit}
            className="h-10 px-2 -ml-2 text-blue-600 dark:text-blue-400 flex items-center gap-0.5 font-semibold text-sm"
          >
            <ChevronLeftIcon className="w-5 h-5" /> Back
          </button>

          <div className="text-center">
            <h1 className="text-base font-bold capitalize leading-tight">
              {day === 'home' ? 'At-home workout' : `${day} day`}
            </h1>
            <p className="text-xs text-zinc-500 flex items-center justify-center gap-1 tabular-nums">
              <ClockIcon className="w-3.5 h-3.5" />
              {fmtTimer(elapsedSec)} · {progressStats.done}/{progressStats.total} sets
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            {(offline || pendingSync > 0) && (
              <Badge tone="amber" className="px-2">
                <WifiOffIcon className="w-3 h-3" />
                {pendingSync || ''}
              </Badge>
            )}
            {sid && (
              <button
                type="button"
                aria-label="Discard workout"
                onClick={() => setConfirmDiscard(true)}
                className="h-9 w-9 rounded-xl bg-zinc-200/70 dark:bg-zinc-800 text-zinc-500 flex items-center justify-center"
              >
                <TrashIcon className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Completion progress bar */}
        <div className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
          <div className="h-full bg-blue-600 rounded-full transition-all duration-300" style={{ width: `${pct}%` }} />
        </div>
      </div>

      {/* Floating PR Toast */}
      {prToast && (
        <div className="fixed top-20 inset-x-4 z-50 mx-auto max-w-md pointer-events-none">
          <div className="rounded-2xl bg-amber-500 text-zinc-950 font-bold text-sm px-4 py-3 shadow-xl flex items-center gap-2">
            <TrophyIcon className="w-5 h-5 shrink-0" />
            <span>{prToast}</span>
          </div>
        </div>
      )}

      {err && (
        <div className="rounded-2xl bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-sm text-red-600 dark:text-red-400">
          {err}
        </div>
      )}

      {/* Exercise cards */}
      {rx.map((p, idx) =>
        skipped[p.slot_id] ? (
          <button
            key={p.slot_id}
            type="button"
            className={`${cardClass} w-full text-left flex items-center justify-between text-sm text-zinc-500`}
            onClick={() => setSkipped((s) => ({ ...s, [p.slot_id]: false }))}
          >
            <span>Skipped: <b className="text-zinc-700 dark:text-zinc-300">{p.exercise.name}</b></span>
            <span className="text-blue-600 dark:text-blue-400 font-semibold">Restore</span>
          </button>
        ) : (
          <section key={p.slot_id} className={`${cardClass} space-y-3`}>
            {/* Exercise Header */}
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center flex-wrap gap-1.5">
                  <h2 className="text-lg font-bold leading-snug">{p.exercise.name}</h2>
                  {p.optional && <Badge tone="zinc">Optional</Badge>}
                  {p.mode === 'calibrate' && <Badge tone="blue">Calibrating</Badge>}
                  {p.mode === 'train' && p.stall_count === 1 && <Badge tone="amber">Stall 1/3</Badge>}
                  {p.mode === 'train' && p.stall_count === 2 && <Badge tone="amber">Deload · 2/3</Badge>}
                </div>

                <p className="text-xs text-zinc-500 tabular-nums">
                  {p.mode === 'calibrate'
                    ? 'Find your working weight'
                    : `Target ${p.target_weight} lb${p.exercise.is_bodyweight ? ' added' : ''}`}
                  {' '}· {p.rep_min}–{p.rep_max} reps
                </p>

                {lastSetsMap[p.exercise.id] && (
                  <p className="text-xs text-blue-600/90 dark:text-blue-400/90 font-medium tabular-nums">
                    {formatLastSets(lastSetsMap[p.exercise.id], p.exercise.is_bodyweight)}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {p.alternatives.length > 0 && (
                  <button
                    type="button"
                    aria-label="Swap exercise"
                    onClick={() => setSwapIdx(idx)}
                    className="h-9 px-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 text-xs font-semibold flex items-center gap-1 active:scale-95"
                  >
                    <SwapIcon className="w-3.5 h-3.5" />
                    Swap
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSkipped((s) => ({ ...s, [p.slot_id]: true }))}
                  className="h-9 px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-500 active:scale-95"
                >
                  Skip
                </button>
              </div>
            </div>

            {/* Column labels */}
            <div className="grid grid-cols-[20px_1fr_104px_36px_48px] gap-1.5 px-0.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              <span>#</span>
              <span className="text-center">{p.exercise.is_bodyweight ? '+lb' : 'Weight (lb)'}</span>
              <span className="text-center">Reps</span>
              <span />
              <span className="text-center">Done</span>
            </div>

            {/* Set rows */}
            <div className="space-y-2">
              {Array.from({ length: p.sets }, (_, i) => {
                const k = setKey(p, i);
                const v = vals[k] ?? {};
                const inc = Number(p.exercise.increment) > 0 ? Number(p.exercise.increment) : 5;
                const noteOpen = !!openNotes[k];
                const hasNote = !!(v.notes && v.notes.trim());

                return (
                  <div key={i} className="space-y-1.5">
                    <div className="grid grid-cols-[20px_1fr_104px_36px_48px] items-center gap-1.5">
                      <span className="text-xs font-semibold text-zinc-400 tabular-nums text-center">{i + 1}</span>

                      {/* Weight stepper */}
                      <div className="flex items-center rounded-2xl bg-zinc-100 dark:bg-zinc-800/90 h-12 overflow-hidden">
                        <button
                          type="button"
                          aria-label={`Decrease weight by ${inc}`}
                          onClick={() => stepWeight(p, i, -inc)}
                          className="h-full w-9 shrink-0 flex items-center justify-center text-zinc-500 active:bg-zinc-200 dark:active:bg-zinc-700"
                        >
                          <MinusIcon className="w-3.5 h-3.5" />
                        </button>
                        <input
                          className="w-full min-w-0 bg-transparent text-center text-base font-semibold tabular-nums outline-none"
                          inputMode="decimal"
                          placeholder={p.exercise.is_bodyweight ? '+lb' : 'lb'}
                          value={v.w ?? p.target_weight ?? ''}
                          onChange={(e) => updateField(p, i, { w: e.target.value })}
                        />
                        <button
                          type="button"
                          aria-label={`Increase weight by ${inc}`}
                          onClick={() => stepWeight(p, i, inc)}
                          className="h-full w-9 shrink-0 flex items-center justify-center text-zinc-500 active:bg-zinc-200 dark:active:bg-zinc-700"
                        >
                          <PlusIcon className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Reps stepper */}
                      <div className="flex items-center rounded-2xl bg-zinc-100 dark:bg-zinc-800/90 h-12 overflow-hidden">
                        <button
                          type="button"
                          aria-label="Decrease reps"
                          onClick={() => stepReps(p, i, -1)}
                          className="h-full w-8 shrink-0 flex items-center justify-center text-zinc-500 active:bg-zinc-200 dark:active:bg-zinc-700"
                        >
                          <MinusIcon className="w-3.5 h-3.5" />
                        </button>
                        <input
                          className="w-full min-w-0 bg-transparent text-center text-base font-semibold tabular-nums outline-none"
                          inputMode="numeric"
                          placeholder="reps"
                          value={v.r ?? p.target_reps[i]}
                          onChange={(e) => updateField(p, i, { r: e.target.value })}
                        />
                        <button
                          type="button"
                          aria-label="Increase reps"
                          onClick={() => stepReps(p, i, 1)}
                          className="h-full w-8 shrink-0 flex items-center justify-center text-zinc-500 active:bg-zinc-200 dark:active:bg-zinc-700"
                        >
                          <PlusIcon className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Note toggle */}
                      <button
                        type="button"
                        aria-label="Set note"
                        onClick={() => setOpenNotes((n) => ({ ...n, [k]: !n[k] }))}
                        className={`h-12 w-9 rounded-2xl flex items-center justify-center transition ${
                          hasNote
                            ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                            : 'bg-zinc-100 dark:bg-zinc-800/70 text-zinc-400'
                        }`}
                      >
                        <NoteIcon className="w-4 h-4" />
                      </button>

                      {/* Complete toggle */}
                      <button
                        type="button"
                        disabled={!!busyKeys[k]}
                        onClick={() => toggleSet(p, i)}
                        aria-label={v.done ? 'Undo set' : 'Complete set'}
                        className={`${btnBase} h-12 w-12 flex items-center justify-center ${
                          v.done
                            ? v.pr
                              ? 'bg-amber-500 text-zinc-950 shadow-sm shadow-amber-500/30'
                              : 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/30'
                            : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-500'
                        }`}
                      >
                        {v.done ? (v.pr ? <TrophyIcon className="w-5 h-5" /> : <CheckIcon className="w-5 h-5" />) : <span className="text-lg">○</span>}
                      </button>
                    </div>

                    {/* Inline note field */}
                    {noteOpen && (
                      <div className="pl-6">
                        <input
                          type="text"
                          placeholder="Add cue or note (e.g. seat pin #4, belt, RIR 1)…"
                          value={v.notes ?? ''}
                          onChange={(e) => updateField(p, i, { notes: e.target.value })}
                          className="w-full h-10 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 px-3 text-xs outline-none focus:border-blue-500"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )
      )}

      {/* Finish button */}
      <button
        type="button"
        disabled={finishing}
        onClick={handleFinish}
        className={`${btnBase} w-full h-14 text-base bg-blue-600 text-white shadow-lg shadow-blue-600/20`}
      >
        {finishing ? 'Saving workout…' : 'Finish workout'}
      </button>

      {/* Swap Exercise Bottom Sheet */}
      <BottomSheet
        open={swapTarget != null}
        onClose={() => setSwapIdx(null)}
        title="Swap exercise"
        subtitle={swapTarget ? `Replace ${swapTarget.exercise.name}` : ''}
      >
        <div className="space-y-2">
          {swapTarget?.alternatives.map((alt) => {
            const last = lastSetsMap[alt.exercise.id];
            const rxAlt = alt.prescription;
            return (
              <button
                key={alt.exercise.id}
                type="button"
                onClick={() => swapExercise(swapIdx, alt.exercise.id)}
                className="w-full text-left rounded-2xl p-3.5 bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200/70 dark:border-zinc-700/70 flex items-center justify-between gap-3 active:scale-[0.99] transition"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-sm">{alt.exercise.name}</p>
                  <p className="text-xs text-zinc-500 mt-0.5 tabular-nums">
                    {rxAlt.mode === 'calibrate'
                      ? 'Calibrating'
                      : `Target ${rxAlt.target_weight} lb${alt.exercise.is_bodyweight ? ' added' : ''}`}
                    {' '}· Last {fmtRelativeDays(last?.completedAt)}
                  </p>
                </div>
                <Badge tone={rxAlt.mode === 'calibrate' ? 'blue' : 'zinc'}>
                  {rxAlt.mode === 'calibrate' ? 'New' : `${rxAlt.target_weight} lb`}
                </Badge>
              </button>
            );
          })}
        </div>
      </BottomSheet>

      {/* Confirm Discard Sheet */}
      <BottomSheet
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        title="Discard workout?"
        subtitle="This will delete this unfinished session and any sets logged in it."
      >
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setConfirmDiscard(false)}
            className={`${btnBase} h-12 bg-zinc-100 dark:bg-zinc-800 text-sm`}
          >
            Keep training
          </button>
          <button
            type="button"
            onClick={handleDiscard}
            className={`${btnBase} h-12 bg-red-600 text-white text-sm`}
          >
            Discard
          </button>
        </div>
      </BottomSheet>

      {/* Rest Timer Bar */}
      <RestTimerBar
        leftSeconds={restLeft}
        totalSeconds={rest?.total ?? 0}
        onAdjust={(deltaSec) =>
          setRest((r) => {
            if (!r) return null;
            const nextEnd = Math.max(Date.now() + 1000, r.end + deltaSec * 1000);
            const nextTotal = Math.max(r.total, Math.ceil((nextEnd - Date.now()) / 1000));
            return { end: nextEnd, total: nextTotal };
          })
        }
        onSkip={() => setRest(null)}
      />
    </div>
  );
}
