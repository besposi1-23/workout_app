import { useEffect, useMemo, useRef, useState } from 'react';
import {
  createRehabLog,
  deleteRehabLog,
  getRehabData,
  updateRehabLog,
  updateRehabState,
  workoutDay,
} from '../lib/workouts';
import {
  computeTrafficLight,
  PHASE_MILESTONES,
  REHAB_PHASES,
  TRAFFIC_LIGHTS,
} from '../lib/rehabProgram';
import { playRestChime, unlockAudio } from '../lib/sound';
import {
  Badge,
  BottomSheet,
  btnBase,
  cardClass,
  fmtShortDate,
  fmtTimer,
  inputClass,
  SkeletonCard,
} from '../components/ui';
import { CheckIcon, ClockIcon, EditIcon, PlusIcon, SettingsIcon, TrashIcon } from '../components/Icons';

const LIGHT_META = {
  green: { label: 'Green', tone: 'green', dot: 'bg-emerald-500' },
  yellow: { label: 'Yellow', tone: 'amber', dot: 'bg-amber-500' },
  red: { label: 'Red', tone: 'red', dot: 'bg-red-500' },
};

function calcSymmetry(healthy, injured) {
  const h = Number(healthy);
  const i = Number(injured);
  if (!h || h <= 0 || Number.isNaN(i) || i < 0) return null;
  return Math.round((i / h) * 100);
}

export default function RehabView({ settings, onOpenSettings }) {
  const [state, setState] = useState(null);
  const [logs, setLogs] = useState([]);
  const [subtab, setSubtab] = useState('protocol'); // 'protocol' | 'log' | 'benchmarks'
  const [checkedToday, setCheckedToday] = useState({});
  const [showTrafficGuide, setShowTrafficGuide] = useState(false);

  // Isometric hold timer
  const [holdTimer, setHoldTimer] = useState(null); // { id, end, total }
  const [now, setNow] = useState(Date.now());
  const chimedRef = useRef(false);

  // Log/Edit modal state
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [editingLog, setEditingLog] = useState(null);
  const [formDate, setFormDate] = useState(() => workoutDay());
  const [formPhase, setFormPhase] = useState(1);
  const [formHealthy, setFormHealthy] = useState('');
  const [formInjured, setFormInjured] = useState('');
  const [formPain, setFormPain] = useState('1');
  const [formNextAm, setFormNextAm] = useState('');
  const [formLight, setFormLight] = useState('green');
  const [formLightManual, setFormLightManual] = useState(false);
  const [formNotes, setFormNotes] = useState('');
  const [savingLog, setSavingLog] = useState(false);

  // Baseline form state
  const [baseMachine, setBaseMachine] = useState('');
  const [baseHealthy, setBaseHealthy] = useState('');
  const [baseInjured, setBaseInjured] = useState('');
  const [baseNextAm, setBaseNextAm] = useState('');
  const [savingBase, setSavingBase] = useState(false);
  const [baseMsg, setBaseMsg] = useState('');

  const [err, setErr] = useState('');

  useEffect(() => {
    let mounted = true;
    getRehabData()
      .then(({ state: st, logs: ls }) => {
        if (!mounted) return;
        setState(st);
        setLogs(ls ?? []);
        setBaseMachine(st?.baseline_machine ?? '');
        setBaseHealthy(st?.baseline_healthy_8rm != null ? String(st.baseline_healthy_8rm) : '');
        setBaseInjured(st?.baseline_injured_8rm != null ? String(st.baseline_injured_8rm) : '');
        setBaseNextAm(st?.baseline_next_am != null ? String(st.baseline_next_am) : '');
      })
      .catch((e) => {
        if (mounted) setErr(e.message || 'Could not load rehab plan');
      });
    return () => { mounted = false; };
  }, []);

  // Isometric hold timer tick
  useEffect(() => {
    if (!holdTimer) return;
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [holdTimer]);

  const holdLeft = holdTimer ? Math.max(0, Math.ceil((holdTimer.end - now) / 1000)) : 0;

  useEffect(() => {
    if (holdTimer && holdLeft === 0 && !chimedRef.current) {
      chimedRef.current = true;
      playRestChime(settings?.sound ?? true);
      setHoldTimer(null);
    }
  }, [holdTimer, holdLeft, settings?.sound]);

  function startHoldTimer(id, seconds) {
    unlockAudio();
    chimedRef.current = false;
    setNow(Date.now());
    setHoldTimer({ id, end: Date.now() + seconds * 1000, total: seconds });
  }

  const phaseObj = useMemo(
    () => REHAB_PHASES.find((p) => p.phase === (state?.current_phase ?? 1)) ?? REHAB_PHASES[0],
    [state]
  );

  // Latest symmetry % (from most recent log with both loads, or fallback to Step Zero baseline)
  const symmetryInfo = useMemo(() => {
    const withLoads = logs.find((l) => l.healthy_load > 0 && l.injured_load != null);
    if (withLoads) {
      return {
        pct: calcSymmetry(withLoads.healthy_load, withLoads.injured_load),
        healthy: withLoads.healthy_load,
        injured: withLoads.injured_load,
        source: fmtShortDate(withLoads.logged_on),
      };
    }
    if (state?.baseline_healthy_8rm > 0 && state?.baseline_injured_8rm != null) {
      return {
        pct: calcSymmetry(state.baseline_healthy_8rm, state.baseline_injured_8rm),
        healthy: state.baseline_healthy_8rm,
        injured: state.baseline_injured_8rm,
        source: 'Baseline',
      };
    }
    return null;
  }, [logs, state]);

  // 48-hour collagen recovery check
  const recoveryStatus = useMemo(() => {
    if (!logs.length) return { ready: true, label: 'Ready to start' };
    const lastTs = Date.parse(logs[0].created_at || `${logs[0].logged_on}T12:00:00`);
    const hours = Math.floor((Date.now() - lastTs) / 3600000);
    if (hours >= 42) return { ready: true, label: `Ready (${Math.floor(hours / 24)}d since last)` };
    const remaining = Math.max(1, 48 - hours);
    return { ready: false, label: `Rest ~${remaining}h (48h rule)` };
  }, [logs]);

  // Most recent log missing Next-AM pain check
  const pendingNextAmLog = useMemo(() => {
    const first = logs[0];
    if (!first || first.next_am_pain != null) return null;
    return first;
  }, [logs]);

  async function selectPhase(phaseNum) {
    if (!state || state.current_phase === phaseNum) return;
    setState((s) => ({ ...s, current_phase: phaseNum }));
    try {
      const updated = await updateRehabState({ current_phase: phaseNum });
      setState(updated);
    } catch (e) {
      setErr(e.message || 'Could not update phase');
    }
  }

  async function toggleMilestone(id) {
    if (!state) return;
    const nextMilestones = { ...(state.milestones ?? {}), [id]: !state.milestones?.[id] };
    setState((s) => ({ ...s, milestones: nextMilestones }));
    try {
      const updated = await updateRehabState({ milestones: nextMilestones });
      setState(updated);
    } catch (e) {
      setErr(e.message || 'Could not save milestone');
    }
  }

  async function saveBaseline(e) {
    e.preventDefault();
    if (savingBase) return;
    setSavingBase(true);
    setBaseMsg('');
    try {
      const updated = await updateRehabState({
        baseline_machine: baseMachine.trim() || null,
        baseline_healthy_8rm: baseHealthy !== '' ? parseFloat(baseHealthy) : null,
        baseline_injured_8rm: baseInjured !== '' ? parseFloat(baseInjured) : null,
        baseline_next_am: baseNextAm !== '' ? parseInt(baseNextAm, 10) : null,
      });
      setState(updated);
      setBaseMsg('Baseline saved');
    } catch (e2) {
      setBaseMsg(e2.message || 'Could not save baseline');
    } finally {
      setSavingBase(false);
    }
  }

  function openNewLogModal() {
    const latestWithLoads = logs.find((l) => l.healthy_load != null || l.injured_load != null);
    const doneNames = phaseObj.items.filter((it) => checkedToday[it.id]).map((it) => it.name.replace(/^\d+\.\s*/, ''));
    setEditingLog(null);
    setFormDate(workoutDay());
    setFormPhase(state?.current_phase ?? 1);
    setFormHealthy(
      latestWithLoads?.healthy_load != null
        ? String(latestWithLoads.healthy_load)
        : state?.baseline_healthy_8rm != null
          ? String(state.baseline_healthy_8rm)
          : ''
    );
    setFormInjured(
      latestWithLoads?.injured_load != null
        ? String(latestWithLoads.injured_load)
        : state?.baseline_injured_8rm != null
          ? String(state.baseline_injured_8rm)
          : ''
    );
    setFormPain('1');
    setFormNextAm('');
    setFormLight('green');
    setFormLightManual(false);
    setFormNotes(doneNames.length ? `Done: ${doneNames.join(', ')}` : '');
    setLogModalOpen(true);
  }

  function openEditLogModal(entry) {
    setEditingLog(entry);
    setFormDate(entry.logged_on);
    setFormPhase(entry.phase);
    setFormHealthy(entry.healthy_load != null ? String(entry.healthy_load) : '');
    setFormInjured(entry.injured_load != null ? String(entry.injured_load) : '');
    setFormPain(entry.pain_during != null ? String(entry.pain_during) : '');
    setFormNextAm(entry.next_am_pain != null ? String(entry.next_am_pain) : '');
    setFormLight(entry.traffic_light || 'green');
    setFormLightManual(true);
    setFormNotes(entry.notes ?? '');
    setLogModalOpen(true);
  }

  function onPainChange(nextPain, nextAm) {
    setFormPain(nextPain);
    setFormNextAm(nextAm);
    if (!formLightManual) {
      setFormLight(computeTrafficLight(nextPain, nextAm));
    }
  }

  async function handleSaveLog(e) {
    e.preventDefault();
    if (savingLog) return;
    setSavingLog(true);
    setErr('');
    try {
      const payload = {
        logged_on: formDate,
        phase: Number(formPhase),
        healthy_load: formHealthy !== '' ? parseFloat(formHealthy) : null,
        injured_load: formInjured !== '' ? parseFloat(formInjured) : null,
        pain_during: formPain !== '' ? parseInt(formPain, 10) : null,
        next_am_pain: formNextAm !== '' ? parseInt(formNextAm, 10) : null,
        traffic_light: formLight,
        notes: formNotes.trim() || null,
        completed_exercises: editingLog
          ? editingLog.completed_exercises
          : Object.keys(checkedToday).filter((k) => checkedToday[k]),
      };

      if (editingLog) {
        const updated = await updateRehabLog(editingLog.id, payload);
        setLogs((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
      } else {
        const created = await createRehabLog(payload);
        setLogs((prev) => [created, ...prev]);
        setCheckedToday({});
      }
      setLogModalOpen(false);
    } catch (e2) {
      setErr(e2.message || 'Could not save rehab log');
    } finally {
      setSavingLog(false);
    }
  }

  async function handleQuickNextAm(entry, score) {
    const light = computeTrafficLight(entry.pain_during, score);
    try {
      const updated = await updateRehabLog(entry.id, { next_am_pain: score, traffic_light: light });
      setLogs((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
    } catch (e) {
      setErr(e.message || 'Could not update next-morning score');
    }
  }

  async function handleDeleteLog(id) {
    try {
      await deleteRehabLog(id);
      setLogs((prev) => prev.filter((l) => l.id !== id));
    } catch (e) {
      setErr(e.message || 'Could not delete entry');
    }
  }

  if (!state) {
    return (
      <div className="space-y-4 pt-3 pb-24">
        <h1 className="text-3xl font-bold tracking-tight">Calf Rehab</h1>
        {err ? <p className="text-sm text-red-500">{err}</p> : (
          <div className="space-y-3">
            <SkeletonCard lines={2} />
            <SkeletonCard lines={3} />
          </div>
        )}
      </div>
    );
  }

  const milestonesDone = Object.values(state.milestones ?? {}).filter(Boolean).length;

  return (
    <div className="space-y-4 pt-3 pb-24">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Calf Rehab</h1>
          <p className="text-xs text-zinc-500 mt-0.5">Soleus &amp; Return-to-Soccer Protocol</p>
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

      {/* Phase Selector */}
      <div className="grid grid-cols-4 gap-1.5">
        {REHAB_PHASES.map((p) => {
          const active = state.current_phase === p.phase;
          return (
            <button
              key={p.phase}
              type="button"
              onClick={() => selectPhase(p.phase)}
              className={`${btnBase} h-10 text-xs ${
                active
                  ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/20'
                  : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border border-zinc-200/70 dark:border-zinc-800'
              }`}
            >
              {p.shortTitle}
            </button>
          );
        })}
      </div>

      {/* Status Strip: Symmetry + 48h Recovery */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className={`${cardClass} py-3`}>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Seated SL Symmetry</p>
          {symmetryInfo ? (
            <>
              <p className="text-xl font-bold tabular-nums mt-0.5">
                {symmetryInfo.pct}%
                <span className="text-xs font-normal text-zinc-500"> / {phaseObj.targetSymmetry}% goal</span>
              </p>
              <p className="text-[11px] text-zinc-500 tabular-nums mt-0.5">
                {symmetryInfo.injured} / {symmetryInfo.healthy} lb · {symmetryInfo.source}
              </p>
            </>
          ) : (
            <p className="text-xs text-zinc-500 mt-1">Log Step Zero baseline or first session</p>
          )}
        </div>

        <div className={`${cardClass} py-3`}>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Recovery Window</p>
          <div className="mt-1">
            <Badge tone={recoveryStatus.ready ? 'green' : 'amber'}>{recoveryStatus.label}</Badge>
          </div>
          <p className="text-[11px] text-zinc-500 mt-1 tabular-nums">
            {logs.length} sessions · {milestonesDone}/8 milestones
          </p>
        </div>
      </div>

      {/* One-tap Next-Morning Pain Check-In Banner */}
      {pendingNextAmLog && (
        <div className="rounded-3xl bg-amber-500/10 border border-amber-500/30 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-amber-700 dark:text-amber-400">
                Next-Morning Check-In ({fmtShortDate(pendingNextAmLog.logged_on)})
              </p>
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                Tap how your soleus feels this morning (0–10) to set Traffic Light:
              </p>
            </div>
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {[0, 1, 2, 3, 4, 5].map((score) => (
              <button
                key={score}
                type="button"
                onClick={() => handleQuickNextAm(pendingNextAmLog, score)}
                className={`${btnBase} h-10 text-xs tabular-nums ${
                  score <= 2
                    ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-400'
                    : score === 3
                      ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                      : 'bg-red-500/15 text-red-600 dark:text-red-400'
                }`}
              >
                {score === 5 ? '5+' : score}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Sub-navigation: Protocol / Log / Benchmarks */}
      <div className="grid grid-cols-3 rounded-2xl bg-zinc-200/70 dark:bg-zinc-900 p-1">
        {[
          { id: 'protocol', label: 'Protocol' },
          { id: 'log', label: `Log (${logs.length})` },
          { id: 'benchmarks', label: 'Benchmarks' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubtab(t.id)}
            className={`h-9 rounded-xl text-xs font-semibold transition ${
              subtab === t.id
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
                : 'text-zinc-500'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* SUBTAB 1: PROTOCOL */}
      {subtab === 'protocol' && (
        <div className="space-y-3">
          {/* Phase overview card */}
          <div className={`${cardClass} space-y-1.5`}>
            <div className="flex items-center justify-between gap-2">
              <Badge tone="blue">{phaseObj.shortTitle}</Badge>
              <span className="text-[11px] text-zinc-500 font-medium">{phaseObj.schedule}</span>
            </div>
            <h2 className="text-base font-bold pt-0.5">{phaseObj.title}</h2>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">{phaseObj.goal}</p>
            {phaseObj.note && (
              <p className="text-xs text-blue-600 dark:text-blue-400 pt-1">{phaseObj.note}</p>
            )}
          </div>

          {/* Exercise / Tier / Ladder Cards */}
          {phaseObj.items.map((item) => {
            const done = !!checkedToday[item.id];
            const timerRunning = holdTimer?.id === item.id && holdLeft > 0;
            return (
              <div
                key={item.id}
                className={`${cardClass} space-y-2.5 transition ${done ? 'border-emerald-500/40 bg-emerald-500/[0.03]' : ''}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <h3 className="font-bold text-sm leading-snug">{item.name}</h3>
                    <p className="text-xs font-semibold text-blue-600 dark:text-blue-400">{item.dose}</p>
                  </div>
                  <button
                    type="button"
                    aria-label="Toggle completed"
                    onClick={() => setCheckedToday((c) => ({ ...c, [item.id]: !c[item.id] }))}
                    className={`${btnBase} h-10 w-10 shrink-0 flex items-center justify-center ${
                      done ? 'bg-emerald-600 text-white' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {done ? <CheckIcon className="w-5 h-5" /> : <span className="text-base">○</span>}
                  </button>
                </div>

                <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">{item.cues}</p>
                <p className="text-[11px] text-zinc-500">
                  <b className="text-zinc-700 dark:text-zinc-300">Progression:</b> {item.progression}
                </p>

                {/* Built-in Isometric Hold Timer */}
                {item.timerSec && (
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-100 dark:border-zinc-800">
                    {timerRunning ? (
                      <>
                        <span className="text-lg font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
                          <ClockIcon className="w-4 h-4" /> {fmtTimer(holdLeft)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setHoldTimer(null)}
                          className={`${btnBase} h-8 px-3 text-xs bg-zinc-200 dark:bg-zinc-800`}
                        >
                          Stop
                        </button>
                      </>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-zinc-500 mr-1">Hold timer:</span>
                        {(item.timerSec === 45 ? [30, 45] : [10, 15]).map((sec) => (
                          <button
                            key={sec}
                            type="button"
                            onClick={() => startHoldTimer(item.id, sec)}
                            className={`${btnBase} h-8 px-3 text-xs tabular-nums bg-blue-600/10 text-blue-600 dark:text-blue-400`}
                          >
                            {sec}s
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Log Session CTA */}
          <button
            type="button"
            onClick={openNewLogModal}
            className={`${btnBase} w-full h-14 bg-blue-600 text-white text-base shadow-lg shadow-blue-600/20 flex items-center justify-center gap-2`}
          >
            <PlusIcon className="w-5 h-5" />
            Log rehab session
          </button>

          {/* Green Light Advancement Criteria */}
          <div className="rounded-3xl bg-emerald-500/10 border border-emerald-500/25 p-4 space-y-1.5">
            <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">{phaseObj.greenLightTitle}</p>
            <ul className="space-y-1 text-xs text-zinc-700 dark:text-zinc-300 list-disc pl-4">
              {phaseObj.greenLight.map((line, idx) => (
                <li key={idx}>{line}</li>
              ))}
            </ul>
          </div>

          {/* Collapsible Pain Traffic-Light Reference */}
          <div className={cardClass}>
            <button
              type="button"
              onClick={() => setShowTrafficGuide((v) => !v)}
              className="w-full flex items-center justify-between text-left"
            >
              <span className="font-bold text-sm">Pain Traffic-Light Rule</span>
              <span className="text-xs text-blue-600 dark:text-blue-400 font-semibold">
                {showTrafficGuide ? 'Hide' : 'Show'}
              </span>
            </button>
            {showTrafficGuide && (
              <div className="space-y-2 pt-3 mt-2 border-t border-zinc-100 dark:border-zinc-800">
                {TRAFFIC_LIGHTS.map((t) => (
                  <div key={t.id} className="rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 p-3 space-y-1">
                    <Badge tone={t.tone}>{t.label}</Badge>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400">{t.summary}</p>
                    <p className="text-xs font-semibold">→ {t.action}</p>
                  </div>
                ))}
                <p className="text-[11px] text-zinc-500 pt-1">
                  Pause aggressive static calf stretching—persistent tightness is usually protective guarding or remodeling collagen.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 2: WEEKLY REHAB LOG */}
      {subtab === 'log' && (
        <div className="space-y-3">
          <button
            type="button"
            onClick={openNewLogModal}
            className={`${btnBase} w-full h-12 bg-blue-600 text-white text-sm flex items-center justify-center gap-1.5`}
          >
            <PlusIcon className="w-4 h-4" />
            Log rehab session
          </button>

          {logs.length === 0 ? (
            <div className={`${cardClass} text-center py-8 text-sm text-zinc-500`}>
              No rehab sessions logged yet. Tap above after your first session.
            </div>
          ) : (
            logs.map((entry) => {
              const meta = LIGHT_META[entry.traffic_light] ?? LIGHT_META.green;
              const sym = calcSymmetry(entry.healthy_load, entry.injured_load);
              return (
                <div key={entry.id} className={`${cardClass} space-y-2`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center flex-wrap gap-1.5">
                      <span className="font-bold text-sm">{fmtShortDate(entry.logged_on)}</span>
                      <Badge tone="blue">Phase {entry.phase}</Badge>
                      <Badge tone={meta.tone}>
                        <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                        {meta.label}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label="Edit log"
                        onClick={() => openEditLogModal(entry)}
                        className="h-8 w-8 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-500 flex items-center justify-center"
                      >
                        <EditIcon className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Delete log"
                        onClick={() => handleDeleteLog(entry.id)}
                        className="h-8 w-8 rounded-xl bg-red-500/10 text-red-500 flex items-center justify-center"
                      >
                        <TrashIcon className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs tabular-nums bg-zinc-50 dark:bg-zinc-800/60 rounded-2xl p-2.5">
                    <div>
                      <p className="text-[10px] text-zinc-400 uppercase font-semibold">Seated SL</p>
                      <p className="font-semibold mt-0.5">
                        {entry.healthy_load ?? '—'} / {entry.injured_load ?? '—'} lb
                      </p>
                      {sym != null && <p className="text-[10px] text-zinc-500">{sym}% sym</p>}
                    </div>
                    <div>
                      <p className="text-[10px] text-zinc-400 uppercase font-semibold">Pain</p>
                      <p className="font-semibold mt-0.5">
                        {entry.pain_during != null ? `${entry.pain_during}/10` : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-zinc-400 uppercase font-semibold">Next-AM</p>
                      <p className="font-semibold mt-0.5">
                        {entry.next_am_pain != null ? `${entry.next_am_pain}/10` : 'Pending'}
                      </p>
                    </div>
                  </div>

                  {entry.notes && <p className="text-xs text-zinc-600 dark:text-zinc-400">{entry.notes}</p>}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* SUBTAB 3: STEP ZERO BASELINE & PHASE BENCHMARKS */}
      {subtab === 'benchmarks' && (
        <div className="space-y-4">
          {/* Step Zero Baseline Test */}
          <form onSubmit={saveBaseline} className={`${cardClass} space-y-3`}>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">Step Zero</p>
              <h2 className="text-base font-bold">Seated Single-Leg Baseline Test</h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                Strict 8-RM (3s up / 3s down) on healthy leg, then injured leg up to ≤2/10. Train healthy leg heavy too (cross-education).
              </p>
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="text-xs font-semibold text-zinc-500 block mb-1">Machine used</label>
                <input
                  className={`${inputClass} h-11 text-left px-3.5 text-sm`}
                  placeholder="e.g. Smith machine + 2-inch plate"
                  value={baseMachine}
                  onChange={(e) => setBaseMachine(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-xs font-semibold text-zinc-500 block mb-1">Healthy 8-RM</label>
                  <input
                    className={`${inputClass} h-11 text-base`}
                    inputMode="decimal"
                    placeholder="lb"
                    value={baseHealthy}
                    onChange={(e) => setBaseHealthy(e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-zinc-500 block mb-1">Injured 8-RM</label>
                  <input
                    className={`${inputClass} h-11 text-base`}
                    inputMode="decimal"
                    placeholder="lb"
                    value={baseInjured}
                    onChange={(e) => setBaseInjured(e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-zinc-500 block mb-1">Next-AM</label>
                  <input
                    className={`${inputClass} h-11 text-base`}
                    inputMode="numeric"
                    placeholder="0–10"
                    value={baseNextAm}
                    onChange={(e) => setBaseNextAm(e.target.value)}
                  />
                </div>
              </div>
            </div>

            {calcSymmetry(baseHealthy, baseInjured) != null && (
              <p className="text-xs text-zinc-500 tabular-nums">
                Baseline symmetry: <b className="text-zinc-900 dark:text-zinc-100">{calcSymmetry(baseHealthy, baseInjured)}%</b>
              </p>
            )}

            <button
              type="submit"
              disabled={savingBase}
              className={`${btnBase} w-full h-11 bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 text-sm`}
            >
              {savingBase ? 'Saving…' : 'Save baseline'}
            </button>
            {baseMsg && <p className="text-xs text-emerald-600 dark:text-emerald-400">{baseMsg}</p>}
          </form>

          {/* Phase Advancement Checklist */}
          <div className="space-y-3">
            <h2 className="font-bold text-sm px-1">Phase Advancement Checklist</h2>
            {PHASE_MILESTONES.map((section) => (
              <div key={section.group} className={`${cardClass} space-y-2.5`}>
                <p className="text-xs font-bold uppercase tracking-wider text-zinc-500">{section.group}</p>
                {section.checks.map((chk) => {
                  const checked = !!state.milestones?.[chk.id];
                  return (
                    <button
                      key={chk.id}
                      type="button"
                      onClick={() => toggleMilestone(chk.id)}
                      className="w-full flex items-center gap-3 text-left py-1 active:opacity-80"
                    >
                      <span
                        className={`h-6 w-6 rounded-lg shrink-0 flex items-center justify-center transition ${
                          checked
                            ? 'bg-emerald-600 text-white'
                            : 'bg-zinc-100 dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700'
                        }`}
                      >
                        {checked && <CheckIcon className="w-4 h-4" />}
                      </span>
                      <span className={`text-sm ${checked ? 'line-through text-zinc-400' : ''}`}>
                        {chk.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Log / Edit Rehab Session Bottom Sheet */}
      <BottomSheet
        open={logModalOpen}
        onClose={() => setLogModalOpen(false)}
        title={editingLog ? 'Edit rehab session' : 'Log rehab session'}
        subtitle="Saved to your Raspberry Pi SQLite database"
      >
        <form onSubmit={handleSaveLog} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="text-xs font-semibold text-zinc-500 block mb-1">Date</label>
              <input
                type="date"
                required
                className={`${inputClass} h-11 text-sm`}
                value={formDate}
                onChange={(e) => setFormDate(e.target.value)}
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-zinc-500 block mb-1">Phase</label>
              <select
                className={`${inputClass} h-11 text-sm`}
                value={formPhase}
                onChange={(e) => setFormPhase(Number(e.target.value))}
              >
                {[1, 2, 3, 4].map((n) => (
                  <option key={n} value={n}>Phase {n}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="text-xs font-semibold text-zinc-500 block mb-1">Healthy Seated SL (lb)</label>
              <input
                className={`${inputClass} h-11 text-base`}
                inputMode="decimal"
                placeholder="lb"
                value={formHealthy}
                onChange={(e) => setFormHealthy(e.target.value)}
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-zinc-500 block mb-1">Injured Seated SL (lb)</label>
              <input
                className={`${inputClass} h-11 text-base`}
                inputMode="decimal"
                placeholder="lb"
                value={formInjured}
                onChange={(e) => setFormInjured(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="text-xs font-semibold text-zinc-500 block mb-1">Pain during (0–10)</label>
              <input
                className={`${inputClass} h-11 text-base`}
                inputMode="numeric"
                placeholder="0–10"
                value={formPain}
                onChange={(e) => onPainChange(e.target.value, formNextAm)}
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-zinc-500 block mb-1">Next-AM (optional)</label>
              <input
                className={`${inputClass} h-11 text-base`}
                inputMode="numeric"
                placeholder="Log tomorrow"
                value={formNextAm}
                onChange={(e) => onPainChange(formPain, e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-zinc-500 block mb-1.5">Traffic Light</label>
            <div className="grid grid-cols-3 gap-2">
              {['green', 'yellow', 'red'].map((id) => {
                const active = formLight === id;
                const activeStyles = {
                  green: 'bg-emerald-600 text-white',
                  yellow: 'bg-amber-500 text-zinc-950',
                  red: 'bg-red-600 text-white',
                };
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => { setFormLight(id); setFormLightManual(true); }}
                    className={`${btnBase} h-10 text-xs capitalize ${
                      active ? activeStyles[id] : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {id}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-zinc-500 block mb-1">Isometrics / Plyos / Run notes</label>
            <textarea
              rows={2}
              placeholder="e.g. 4×45s iso @ 135 lb, 4×8 SL @ 95 lb, felt smooth…"
              value={formNotes}
              onChange={(e) => setFormNotes(e.target.value)}
              className="w-full rounded-2xl bg-zinc-100 dark:bg-zinc-800/90 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <button
            type="submit"
            disabled={savingLog}
            className={`${btnBase} w-full h-12 bg-blue-600 text-white text-sm`}
          >
            {savingLog ? 'Saving…' : editingLog ? 'Update entry' : 'Save rehab log'}
          </button>
        </form>
      </BottomSheet>
    </div>
  );
}
