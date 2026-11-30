import { useEffect, useState } from 'react';
import { sb } from '../lib/supabase';
import { discardSession, getWorkoutHistory, updateSetLog } from '../lib/workouts';
import {
  Badge,
  BottomSheet,
  btnBase,
  cardClass,
  DAY_STYLES,
  fmtDurationMinutes,
  fmtShortDate,
  fmtVolume,
  inputClass,
  SkeletonCard,
} from '../components/ui';
import { ChevronLeftIcon, ChevronRightIcon, EditIcon, HistoryIcon, SettingsIcon, TrashIcon } from '../components/Icons';

function sessionMetrics(session) {
  const sets = (session.set_logs ?? []).filter((s) => !s.skipped && s.actual_reps > 0);
  const volume = sets.reduce((acc, s) => acc + (Number(s.actual_weight) || 0) * (Number(s.actual_reps) || 0), 0);
  return { setCount: sets.length, volume, duration: fmtDurationMinutes(session.started_at, session.finished_at) };
}

function groupSessionSets(session, exMap) {
  const map = new Map();
  const sorted = [...(session.set_logs ?? [])]
    .filter((s) => !s.skipped)
    .sort((a, b) => Date.parse(a.completed_at) - Date.parse(b.completed_at) || a.set_number - b.set_number);

  for (const s of sorted) {
    const key = `${s.slot_id}:${s.exercise_id}`;
    if (!map.has(key)) {
      map.set(key, {
        key,
        exercise: exMap[s.exercise_id] ?? { name: 'Exercise', is_bodyweight: false },
        sets: [],
      });
    }
    map.get(key).sets.push(s);
  }
  for (const g of map.values()) {
    g.sets.sort((a, b) => a.set_number - b.set_number);
  }
  return [...map.values()];
}

export default function HistoryView({ onOpenSettings }) {
  const [data, setData] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [editingSet, setEditingSet] = useState(null);
  const [editW, setEditW] = useState('');
  const [editR, setEditR] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    let mounted = true;
    getWorkoutHistory(sb, 50)
      .then((res) => { if (mounted) setData(res); })
      .catch((e) => { if (mounted) setErr(e.message || 'Could not load history'); });
    return () => { mounted = false; };
  }, []);

  const selected = data?.sessions.find((s) => s.id === selectedId) ?? null;

  function openEdit(setRow) {
    setEditingSet(setRow);
    setEditW(String(setRow.actual_weight ?? ''));
    setEditR(String(setRow.actual_reps ?? ''));
    setEditNotes(setRow.notes ?? '');
  }

  async function saveEdit(e) {
    e.preventDefault();
    if (!editingSet || savingEdit) return;
    const w = parseFloat(editW);
    const r = parseInt(editR, 10);
    if (Number.isNaN(w) || !r || r <= 0) return;

    setSavingEdit(true);
    try {
      const updated = await updateSetLog(sb, editingSet.id, {
        actual_weight: w,
        actual_reps: r,
        notes: editNotes.trim() || null,
      });
      setData((prev) => ({
        ...prev,
        sessions: prev.sessions.map((s) =>
          s.id !== selected.id
            ? s
            : { ...s, set_logs: s.set_logs.map((l) => (l.id === updated.id ? updated : l)) }
        ),
      }));
      setEditingSet(null);
    } catch (e2) {
      setErr(e2.message || 'Could not update set');
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDeleteSession() {
    if (!selected) return;
    try {
      await discardSession(sb, selected.id);
      setData((prev) => ({ ...prev, sessions: prev.sessions.filter((s) => s.id !== selected.id) }));
      setConfirmDelete(false);
      setSelectedId(null);
    } catch (e) {
      setErr(e.message || 'Could not delete workout');
      setConfirmDelete(false);
    }
  }

  // Session Detail view
  if (selected) {
    const metrics = sessionMetrics(selected);
    const groups = groupSessionSets(selected, data.exMap);
    return (
      <div className="space-y-4 pt-3 pb-24">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setSelectedId(null)}
            className="h-10 px-2 -ml-2 text-blue-600 dark:text-blue-400 flex items-center gap-0.5 font-semibold text-sm"
          >
            <ChevronLeftIcon className="w-5 h-5" /> History
          </button>
          <button
            type="button"
            aria-label="Delete workout"
            onClick={() => setConfirmDelete(true)}
            className="h-10 w-10 rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 flex items-center justify-center"
          >
            <TrashIcon />
          </button>
        </div>

        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold capitalize">
              {selected.day_type === 'home' ? 'At-home workout' : `${selected.day_type} day`}
            </h1>
            <Badge className={DAY_STYLES[selected.day_type] ?? ''}>{selected.day_type}</Badge>
          </div>
          <p className="text-xs text-zinc-500">
            {fmtShortDate(selected.workout_date || selected.finished_at)}
            {selected.finished_at && ` · ${new Date(selected.finished_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div className={`${cardClass} text-center py-3`}>
            <p className="text-xs text-zinc-500">Duration</p>
            <p className="text-base font-bold tabular-nums mt-0.5">{metrics.duration ?? '—'}</p>
          </div>
          <div className={`${cardClass} text-center py-3`}>
            <p className="text-xs text-zinc-500">Sets</p>
            <p className="text-base font-bold tabular-nums mt-0.5">{metrics.setCount}</p>
          </div>
          <div className={`${cardClass} text-center py-3`}>
            <p className="text-xs text-zinc-500">Volume</p>
            <p className="text-base font-bold tabular-nums mt-0.5">{fmtVolume(metrics.volume)}</p>
          </div>
        </div>

        {err && <p className="text-sm text-red-500">{err}</p>}

        {groups.length === 0 ? (
          <div className={`${cardClass} text-center py-6 text-sm text-zinc-500`}>No sets logged in this session.</div>
        ) : (
          <div className="space-y-3">
            {groups.map((g) => (
              <div key={g.key} className={`${cardClass} space-y-2.5`}>
                <h2 className="font-bold text-base">{g.exercise.name}</h2>
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                  {g.sets.map((s) => (
                    <div key={s.id} className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-2 tabular-nums text-sm">
                          <span className="text-xs font-semibold text-zinc-400 w-5">#{s.set_number}</span>
                          <span className="font-semibold">
                            {g.exercise.is_bodyweight ? `+${s.actual_weight}` : s.actual_weight} lb × {s.actual_reps}
                          </span>
                          {s.target_weight != null && s.target_reps != null && (
                            <span className="text-xs text-zinc-400">
                              (target {s.target_weight}×{s.target_reps})
                            </span>
                          )}
                        </div>
                        {s.notes && <p className="text-xs text-zinc-500 pl-7 mt-0.5">{s.notes}</p>}
                      </div>
                      <button
                        type="button"
                        aria-label="Edit set"
                        onClick={() => openEdit(s)}
                        className="h-8 w-8 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-500 flex items-center justify-center shrink-0"
                      >
                        <EditIcon className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Edit Set Sheet */}
        <BottomSheet
          open={editingSet != null}
          onClose={() => setEditingSet(null)}
          title={`Edit set #${editingSet?.set_number ?? ''}`}
          subtitle="Updates your logged workout history"
        >
          <form onSubmit={saveEdit} className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs font-semibold text-zinc-500 block mb-1">Weight (lb)</label>
                <input className={inputClass} inputMode="decimal" value={editW} onChange={(e) => setEditW(e.target.value)} />
              </div>
              <div>
                <label className="text-xs font-semibold text-zinc-500 block mb-1">Reps</label>
                <input className={inputClass} inputMode="numeric" value={editR} onChange={(e) => setEditR(e.target.value)} />
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-zinc-500 block mb-1">Notes</label>
              <input
                className={`${inputClass} text-left px-3.5 text-sm`}
                placeholder="Optional note…"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
              />
            </div>
            <button type="submit" disabled={savingEdit} className={`${btnBase} w-full h-12 bg-blue-600 text-white text-sm`}>
              {savingEdit ? 'Saving…' : 'Save changes'}
            </button>
          </form>
        </BottomSheet>

        {/* Confirm Delete Sheet */}
        <BottomSheet
          open={confirmDelete}
          onClose={() => setConfirmDelete(false)}
          title="Delete this workout?"
          subtitle="This permanently removes the session and its sets from your history."
        >
          <div className="grid grid-cols-2 gap-2.5">
            <button type="button" onClick={() => setConfirmDelete(false)} className={`${btnBase} h-12 bg-zinc-100 dark:bg-zinc-800 text-sm`}>
              Cancel
            </button>
            <button type="button" onClick={handleDeleteSession} className={`${btnBase} h-12 bg-red-600 text-white text-sm`}>
              Delete
            </button>
          </div>
        </BottomSheet>
      </div>
    );
  }

  // History List view
  return (
    <div className="space-y-4 pt-3 pb-24">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">History</h1>
          <p className="text-xs text-zinc-500 mt-0.5">Tap any session to inspect or edit sets</p>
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

      {data === null ? (
        <div className="space-y-3">
          <SkeletonCard lines={2} />
          <SkeletonCard lines={2} />
          <SkeletonCard lines={2} />
        </div>
      ) : data.sessions.length === 0 ? (
        <div className={`${cardClass} text-center py-10 space-y-2`}>
          <HistoryIcon className="w-8 h-8 mx-auto text-zinc-400" />
          <p className="text-sm text-zinc-500">No finished workouts yet. Complete a session to see it here.</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {data.sessions.map((s) => {
            const m = sessionMetrics(s);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedId(s.id)}
                className={`${cardClass} w-full text-left flex items-center justify-between gap-3 active:scale-[0.99] transition`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-base capitalize">
                      {s.day_type === 'home' ? 'At-home' : `${s.day_type} day`}
                    </span>
                    <Badge className={DAY_STYLES[s.day_type] ?? ''}>{fmtShortDate(s.workout_date || s.finished_at)}</Badge>
                  </div>
                  <p className="text-xs text-zinc-500 tabular-nums">
                    {m.setCount} sets · {fmtVolume(m.volume)}
                    {m.duration ? ` · ${m.duration}` : ''}
                  </p>
                </div>
                <ChevronRightIcon className="w-5 h-5 text-zinc-400 shrink-0" />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
