// API client functions talking to the local Raspberry Pi Express + SQLite server (/api/*).
import { clearQueueForSession, enqueueMutation, flushQueue, isNetworkError } from './offlineQueue.js';

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(options.headers ?? {}) },
    ...options,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data;
}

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

export const getDashboard = () => api('/api/dashboard');

export const getTodayPrescription = (dayType) => api(`/api/prescription/${encodeURIComponent(dayType)}`);

export const getActiveSession = (dayType = null) =>
  api(dayType ? `/api/sessions/active?dayType=${encodeURIComponent(dayType)}` : '/api/sessions/active');

export async function startSession(dayType) {
  const s = await api('/api/sessions', {
    method: 'POST',
    body: { day_type: dayType, workout_date: workoutDay() },
  });
  return s.id;
}

export async function discardSession(sessionId) {
  clearQueueForSession(sessionId);
  return api(`/api/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
}

export const getLastSetsBatch = (exerciseIds, excludeSessionId = null) =>
  api('/api/sets/last-batch', { method: 'POST', body: { exerciseIds, excludeSessionId } });

export const logSet = (sessionId, p, setNumber, actual) =>
  api('/api/sets', {
    method: 'POST',
    body: {
      session_id: sessionId,
      slot_id: p.slot_id,
      exercise_id: p.exercise.id,
      set_number: setNumber,
      target_weight: p.target_weight,
      target_reps: p.target_reps?.[setNumber - 1] ?? null,
      actual_weight: actual.weight,
      actual_reps: actual.reps,
      notes: actual.notes ?? null,
    },
  });

export const undoSet = (sessionId, p, setNumber) =>
  api('/api/sets', {
    method: 'DELETE',
    body: {
      session_id: sessionId,
      slot_id: p.slot_id,
      exercise_id: p.exercise.id,
      set_number: setNumber,
    },
  });

/** Offline-resilient wrappers that queue set mutations in localStorage if network/Tailscale drops. */
export async function logSetSafe(sessionId, p, setNumber, actual) {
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
    await logSet(sessionId, p, setNumber, actual);
    return { queued: false };
  } catch (err) {
    if (isNetworkError(err)) {
      enqueueMutation(payload);
      return { queued: true };
    }
    throw err;
  }
}

export async function undoSetSafe(sessionId, p, setNumber) {
  const payload = {
    type: 'undo',
    sessionId,
    slotId: p.slot_id,
    exerciseId: p.exercise.id,
    setNumber,
  };
  try {
    await undoSet(sessionId, p, setNumber);
    return { queued: false };
  } catch (err) {
    if (isNetworkError(err)) {
      enqueueMutation(payload);
      return { queued: true };
    }
    throw err;
  }
}

export async function syncOfflineQueue() {
  return flushQueue({
    log: (op) =>
      api('/api/sets', {
        method: 'POST',
        body: {
          session_id: op.sessionId,
          slot_id: op.slotId,
          exercise_id: op.exerciseId,
          set_number: op.setNumber,
          target_weight: op.targetWeight,
          target_reps: op.targetReps,
          actual_weight: op.actualWeight,
          actual_reps: op.actualReps,
          notes: op.notes ?? null,
        },
      }),
    undo: (op) =>
      api('/api/sets', {
        method: 'DELETE',
        body: {
          session_id: op.sessionId,
          slot_id: op.slotId,
          exercise_id: op.exerciseId,
          set_number: op.setNumber,
        },
      }),
  });
}

export async function finishSession(sessionId) {
  await syncOfflineQueue();
  return api(`/api/sessions/${encodeURIComponent(sessionId)}/finish`, { method: 'POST' });
}

export const logBodyweight = (weight, date = workoutDay()) =>
  api('/api/bodyweight', { method: 'POST', body: { weight, logged_on: date } });

export const getWorkoutHistory = (limit = 50) => api(`/api/history?limit=${limit}`);

export const updateSetLog = (setLogId, { actual_weight, actual_reps, notes }) =>
  api(`/api/sets/${encodeURIComponent(setLogId)}`, {
    method: 'PATCH',
    body: { actual_weight, actual_reps, notes: notes ?? null },
  });

export const getProgressData = () => api('/api/progress');

export const getPRs = () => api('/api/prs');

export const getRehabData = () => api('/api/rehab');

export const updateRehabState = (patch) =>
  api('/api/rehab/state', { method: 'PATCH', body: patch });

export const createRehabLog = (entry) =>
  api('/api/rehab/logs', { method: 'POST', body: entry });

export const updateRehabLog = (id, patch) =>
  api(`/api/rehab/logs/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch });

export const deleteRehabLog = (id) =>
  api(`/api/rehab/logs/${encodeURIComponent(id)}`, { method: 'DELETE' });
