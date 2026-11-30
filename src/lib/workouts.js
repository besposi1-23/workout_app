// Supabase client functions. Pass in your supabase-js client as `sb`.
import { calibrate, evaluate, pickRotation, prescribeFor } from './progression.js';
import { clearQueueForSession, enqueueMutation, flushQueue, isNetworkError } from './offlineQueue.js';

const q = async (p) => { const { data, error } = await p; if (error) throw error; return data; };
const uid = async (sb) => {
  const { data } = await sb.auth.getSession();
  if (data.session?.user?.id) return data.session.user.id;
  return (await sb.auth.getUser()).data.user.id;
};

// A "day" runs 3:00am to 3:00am (your phone's local time), so a 1am workout counts toward the previous day.
export const workoutDay = (d = new Date()) => {
  const s = new Date(d.getTime() - 3 * 3600 * 1000);
  return `${s.getFullYear()}-${String(s.getMonth() + 1).padStart(2, '0')}-${String(s.getDate()).padStart(2, '0')}`;
};

export const calcE1RM = (weight, reps) => {
  const w = Number(weight) || 0;
  const r = Number(reps) || 0;
  if (r <= 0) return 0;
  return r === 1 ? w : w * (1 + r / 30);
};

/** Day trained longest ago (never-trained first, in push/pull/legs order). */
export async function getSuggestedDay(sb) {
  const rows = await q(sb.from('workout_sessions').select('day_type,finished_at').not('finished_at', 'is', null));
  const last = {};
  for (const r of rows) if (!last[r.day_type] || r.finished_at > last[r.day_type]) last[r.day_type] = r.finished_at;
  return ['push', 'pull', 'legs']
    .map((d, i) => ({ d, i, t: last[d] ? Date.parse(last[d]) : -Infinity }))
    .sort((a, b) => a.t - b.t || a.i - b.i)[0].d;
}

/** Most recent finished session for a day type, with its sets. */
export async function getLastWorkout(sb, dayType) {
  const [s] = await q(sb.from('workout_sessions').select('*, set_logs(*)').eq('day_type', dayType)
    .not('finished_at', 'is', null).order('finished_at', { ascending: false }).limit(1));
  return s ?? null;
}

/** Most recent unfinished session (for resuming after iOS Safari reload or accidental Back). */
export async function getActiveSession(sb, dayType = null) {
  let query = sb
    .from('workout_sessions')
    .select('*, set_logs(*)')
    .is('finished_at', null)
    .order('started_at', { ascending: false })
    .limit(1);
  if (dayType) query = query.eq('day_type', dayType);
  const rows = await q(query);
  return rows[0] ?? null;
}

/** Delete an unfinished (or unwanted) workout session. */
export async function discardSession(sb, sessionId) {
  clearQueueForSession(sessionId);
  return q(sb.from('workout_sessions').delete().eq('id', sessionId));
}

/** Sets from the last session that included this exercise (for "last time" display / prefill). */
export async function getLastSets(sb, exerciseId) {
  const rows = await q(sb.from('set_logs').select('*').eq('exercise_id', exerciseId).eq('skipped', false)
    .order('completed_at', { ascending: false }).limit(15));
  if (!rows.length) return [];
  return rows.filter((r) => r.session_id === rows[0].session_id).sort((a, b) => a.set_number - b.set_number);
}

/** Batch-fetch the most recent previous session's sets for many exercises at once. */
export async function getLastSetsBatch(sb, exerciseIds, excludeSessionId = null) {
  const uniqueIds = [...new Set(exerciseIds.filter(Boolean))];
  if (!uniqueIds.length) return {};

  let query = sb
    .from('set_logs')
    .select('session_id,exercise_id,set_number,actual_weight,actual_reps,notes,completed_at')
    .in('exercise_id', uniqueIds)
    .eq('skipped', false)
    .order('completed_at', { ascending: false })
    .limit(Math.min(500, uniqueIds.length * 12));

  if (excludeSessionId) {
    query = query.neq('session_id', excludeSessionId);
  }

  const rows = await q(query);
  const byExercise = {};
  for (const r of rows) {
    const existing = byExercise[r.exercise_id];
    if (!existing) {
      byExercise[r.exercise_id] = { sessionId: r.session_id, completedAt: r.completed_at, sets: [r] };
    } else if (existing.sessionId === r.session_id) {
      existing.sets.push(r);
    }
  }
  for (const entry of Object.values(byExercise)) {
    entry.sets.sort((a, b) => a.set_number - b.set_number);
  }
  return byExercise;
}

/** Today's prescription: one entry per slot, plus swap options from the same pool. */
export async function getTodayPrescription(sb, dayType) {
  const slots = await q(sb.from('program_slots').select('*').eq('day_type', dayType).order('position'));
  if (!slots.length) return [];
  const [exercises, slotState] = await Promise.all([
    q(sb.from('exercises').select('*').in('pool', [...new Set(slots.map((s) => s.pool))]).order('sort_order')),
    q(sb.from('slot_state').select('*').in('slot_id', slots.map((s) => s.id))),
  ]);
  const exState = exercises.length
    ? await q(sb.from('exercise_state').select('*').in('exercise_id', exercises.map((e) => e.id)))
    : [];
  return slots.map((slot) => {
    const options = exercises.filter((e) => e.pool === slot.pool);
    if (!options.length) return null;
    const currentId = slotState.find((s) => s.slot_id === slot.id)?.exercise_id ?? options[0].id;
    const ex = options.find((e) => e.id === currentId) ?? options[0];
    return {
      ...prescribeFor(slot, ex, exState.find((s) => s.exercise_id === ex.id)),
      alternatives: options
        .filter((e) => e.id !== ex.id)
        .map((e) => ({ exercise: e, prescription: prescribeFor(slot, e, exState.find((s) => s.exercise_id === e.id)) })),
    };
  }).filter(Boolean);
}

export async function startSession(sb, dayType) {
  return (await q(sb.from('workout_sessions').insert({ day_type: dayType, workout_date: workoutDay() }).select().single())).id;
}

/** Log or edit a set (upsert). Skipping an exercise = just log nothing for it. */
export async function logSet(sb, sessionId, p, setNumber, actual) {
  return q(sb.from('set_logs').upsert({
    user_id: await uid(sb), session_id: sessionId, slot_id: p.slot_id, exercise_id: p.exercise.id, set_number: setNumber,
    target_weight: p.target_weight, target_reps: p.target_reps?.[setNumber - 1] ?? null,
    actual_weight: actual.weight, actual_reps: actual.reps, notes: actual.notes ?? null,
  }, { onConflict: 'session_id,slot_id,exercise_id,set_number' }));
}

export const undoSet = (sb, sessionId, p, setNumber) =>
  q(sb.from('set_logs').delete().match({ session_id: sessionId, slot_id: p.slot_id, exercise_id: p.exercise.id, set_number: setNumber }));

/** Offline-resilient wrappers that queue set mutations in localStorage if network drops. */
export async function logSetSafe(sb, sessionId, p, setNumber, actual) {
  const payload = {
    type: 'log',
    sessionId,
    slotId: p.slot_id,
    exerciseId: p.exercise.id,
    setNumber,
    targetWeight: p.target_weight,
    targetReps: p.target_reps?.[setNumber - 1] ?? null,
    actualWeight: actual.weight,
    actualReps: actual.reps,
    notes: actual.notes ?? null,
  };
  try {
    await logSet(sb, sessionId, p, setNumber, actual);
    return { queued: false };
  } catch (err) {
    if (isNetworkError(err)) {
      enqueueMutation(payload);
      return { queued: true };
    }
    throw err;
  }
}

export async function undoSetSafe(sb, sessionId, p, setNumber) {
  const payload = {
    type: 'undo',
    sessionId,
    slotId: p.slot_id,
    exerciseId: p.exercise.id,
    setNumber,
  };
  try {
    await undoSet(sb, sessionId, p, setNumber);
    return { queued: false };
  } catch (err) {
    if (isNetworkError(err)) {
      enqueueMutation(payload);
      return { queued: true };
    }
    throw err;
  }
}

export async function syncOfflineQueue(sb) {
  return flushQueue({
    log: async (op) => q(sb.from('set_logs').upsert({
      user_id: await uid(sb),
      session_id: op.sessionId,
      slot_id: op.slotId,
      exercise_id: op.exerciseId,
      set_number: op.setNumber,
      target_weight: op.targetWeight,
      target_reps: op.targetReps,
      actual_weight: op.actualWeight,
      actual_reps: op.actualReps,
      notes: op.notes ?? null,
    }, { onConflict: 'session_id,slot_id,exercise_id,set_number' })),
    undo: async (op) => q(sb.from('set_logs').delete().match({
      session_id: op.sessionId,
      slot_id: op.slotId,
      exercise_id: op.exerciseId,
      set_number: op.setNumber,
    })),
  });
}

export async function logBodyweight(sb, weight, date = workoutDay()) {
  return q(sb.from('body_weight_logs').upsert({ user_id: await uid(sb), logged_on: date, weight }, { onConflict: 'user_id,logged_on' }));
}

export async function getRecentBodyweight(sb, limit = 90) {
  return q(sb.from('body_weight_logs').select('*').order('logged_on', { ascending: false }).limit(limit));
}

/** Past finished workouts with sets and exercise metadata. */
export async function getWorkoutHistory(sb, limit = 50) {
  const [sessions, exercises] = await Promise.all([
    q(sb.from('workout_sessions')
      .select('*, set_logs(*)')
      .not('finished_at', 'is', null)
      .order('finished_at', { ascending: false })
      .limit(limit)),
    q(sb.from('exercises').select('id,name,muscle_group,is_bodyweight')),
  ]);
  const exMap = Object.fromEntries(exercises.map((e) => [e.id, e]));
  return { sessions, exMap };
}

/** Edit a logged set from workout history. */
export async function updateSetLog(sb, setLogId, { actual_weight, actual_reps, notes }) {
  return q(sb.from('set_logs').update({
    actual_weight,
    actual_reps,
    notes: notes ?? null,
  }).eq('id', setLogId).select().single());
}

/** Fetch data needed for Progress charts & consistency stats. */
export async function getProgressData(sb) {
  const [bwRows, sessions, setLogs, exercises] = await Promise.all([
    q(sb.from('body_weight_logs').select('*').order('logged_on', { ascending: true }).limit(180)),
    q(sb.from('workout_sessions').select('id,day_type,started_at,finished_at,workout_date').not('finished_at', 'is', null).order('finished_at', { ascending: false }).limit(180)),
    q(sb.from('set_logs').select('session_id,exercise_id,actual_weight,actual_reps,completed_at').eq('skipped', false).order('completed_at', { ascending: true }).limit(2000)),
    q(sb.from('exercises').select('id,name,muscle_group,is_bodyweight')),
  ]);
  return { bwRows, sessions, setLogs, exercises };
}

/** Close the session, run the progression engine per exercise, write new state, rotate if needed. */
export async function finishSession(sb, sessionId) {
  // Flush any offline-queued set logs before evaluating progression
  await syncOfflineQueue(sb);

  const user = await uid(sb);
  const logs = await q(sb.from('set_logs').select('*').eq('session_id', sessionId).eq('skipped', false).order('set_number'));
  const slotIds = [...new Set(logs.map((l) => l.slot_id))];
  const exIds = [...new Set(logs.map((l) => l.exercise_id))];

  const [slots, exercises, states, slotStates] = await Promise.all([
    slotIds.length ? q(sb.from('program_slots').select('*').in('id', slotIds)) : Promise.resolve([]),
    q(sb.from('exercises').select('*')),
    exIds.length ? q(sb.from('exercise_state').select('*').in('exercise_id', exIds)) : Promise.resolve([]),
    slotIds.length ? q(sb.from('slot_state').select('*').in('slot_id', slotIds)) : Promise.resolve([]),
  ]);

  const groups = new Map();
  for (const l of logs) {
    const k = `${l.slot_id}|${l.exercise_id}`;
    groups.set(k, [...(groups.get(k) ?? []), l]);
  }
  const summary = [];
  for (const [, rows] of groups) {
    const slot = slots.find((s) => s.id === rows[0].slot_id);
    const ex = exercises.find((e) => e.id === rows[0].exercise_id);
    if (!slot || !ex) continue;
    const st = states.find((s) => s.exercise_id === ex.id);
    const logged = [];
    rows.forEach((r) => { logged[r.set_number - 1] = { weight: r.actual_weight, reps: r.actual_reps }; });
    const res = !st || st.status === 'calibrating' ? calibrate(slot, ex, logged) : evaluate(st, slot, ex, logged);
    if (!res) continue;
    const progressed = ['progressed', 'weight_up', 'calibrated'].includes(res.outcome);
    await q(sb.from('exercise_state').upsert({
      ...res.state, user_id: user, exercise_id: ex.id, updated_at: new Date().toISOString(),
      ...(progressed ? { last_progressed_at: new Date().toISOString() } : {}),
      ...(res.outcome === 'rotate' ? { stall_count: 0 } : {}), // fresh start if you rotate back later
    }, { onConflict: 'user_id,exercise_id' }));

    const poolOptions = exercises.filter((e) => e.pool === slot.pool).sort((a, b) => a.sort_order - b.sort_order);
    const isCurrent = (slotStates.find((s) => s.slot_id === slot.id)?.exercise_id ?? null) === ex.id
      || (!slotStates.some((s) => s.slot_id === slot.id) && ex.id === poolOptions[0]?.id);
    if (res.outcome === 'rotate' && isCurrent) {
      const options = exercises.filter((e) => e.pool === slot.pool && (e.user_id === null || e.user_id === user));
      const used = await q(sb.from('set_logs').select('exercise_id,completed_at').in('exercise_id', options.map((e) => e.id)).order('completed_at', { ascending: false }));
      const lastUsed = {};
      used.forEach((u) => { lastUsed[u.exercise_id] ??= u.completed_at; });
      const next = pickRotation(options, ex.id, lastUsed);
      if (next) await q(sb.from('slot_state').upsert({ user_id: user, slot_id: slot.id, exercise_id: next.id }, { onConflict: 'user_id,slot_id' }));
      summary.push({ exercise: ex.name, outcome: 'rotate', rotatedTo: next?.name });
    } else summary.push({ exercise: ex.name, outcome: res.outcome });
  }
  await q(sb.from('workout_sessions').update({ finished_at: new Date().toISOString() }).eq('id', sessionId));
  return summary;
}
