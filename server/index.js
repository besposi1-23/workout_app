import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  applyProgramUpdates,
  db,
  DB_PATH,
  initSchema,
  mapExercise,
  mapExerciseState,
  mapRehabLog,
  mapRehabState,
  mapSetLog,
  mapSlot,
  seedIfEmpty,
} from './db.js';
import { calibrate, evaluate, pickRotation, prescribeFor } from '../src/lib/progression.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT || 3000);

initSchema();
seedIfEmpty();
applyProgramUpdates();

const app = express();
app.use(express.json({ limit: '2mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, db: path.basename(DB_PATH), time: new Date().toISOString() });
});

// Dashboard summary (suggested day, active session, latest bodyweight, last trained by day)
app.get('/api/dashboard', (_req, res) => {
  const finished = db
    .prepare('select day_type, finished_at from workout_sessions where finished_at is not null order by finished_at desc')
    .all();

  const lastByDay = {};
  for (const r of finished) {
    if (!lastByDay[r.day_type]) lastByDay[r.day_type] = r.finished_at;
  }

  const suggested = ['push', 'pull', 'legs']
    .map((d, i) => ({ d, i, t: lastByDay[d] ? Date.parse(lastByDay[d]) : -Infinity }))
    .sort((a, b) => a.t - b.t || a.i - b.i)[0].d;

  const active = db
    .prepare('select * from workout_sessions where finished_at is null order by started_at desc limit 1')
    .get();

  let activeSession = null;
  if (active) {
    const sets = db
      .prepare('select * from set_logs where session_id = ? order by set_number asc')
      .all(active.id)
      .map(mapSetLog);
    activeSession = { ...active, set_logs: sets };
  }

  const latestBodyweight =
    db.prepare('select * from body_weight_logs order by logged_on desc limit 1').get() ?? null;

  res.json({ suggested, activeSession, latestBodyweight, lastByDay });
});

// Today's prescription for a day type
app.get('/api/prescription/:dayType', (req, res) => {
  const { dayType } = req.params;
  const slots = db
    .prepare('select * from program_slots where day_type = ? order by position asc')
    .all(dayType)
    .map(mapSlot);

  if (!slots.length) return res.json([]);

  const pools = [...new Set(slots.map((s) => s.pool))];
  const poolPlaceholders = pools.map(() => '?').join(',');
  const exercises = db
    .prepare(`select * from exercises where pool in (${poolPlaceholders}) order by sort_order asc`)
    .all(...pools)
    .map(mapExercise);

  const slotIds = slots.map((s) => s.id);
  const slotStates = db
    .prepare(`select * from slot_state where slot_id in (${slotIds.map(() => '?').join(',')})`)
    .all(...slotIds);

  const exIds = exercises.map((e) => e.id);
  const exStates = exIds.length
    ? db
        .prepare(`select * from exercise_state where exercise_id in (${exIds.map(() => '?').join(',')})`)
        .all(...exIds)
        .map(mapExerciseState)
    : [];

  const result = slots
    .map((slot) => {
      const options = exercises.filter((e) => e.pool === slot.pool);
      if (!options.length) return null;
      const currentId = slotStates.find((s) => s.slot_id === slot.id)?.exercise_id ?? options[0].id;
      const ex = options.find((e) => e.id === currentId) ?? options[0];
      return {
        ...prescribeFor(slot, ex, exStates.find((s) => s.exercise_id === ex.id)),
        alternatives: options
          .filter((e) => e.id !== ex.id)
          .map((e) => ({
            exercise: e,
            prescription: prescribeFor(slot, e, exStates.find((s) => s.exercise_id === e.id)),
          })),
      };
    })
    .filter(Boolean);

  res.json(result);
});

// Active unfinished session (optionally filtered by dayType)
app.get('/api/sessions/active', (req, res) => {
  const { dayType } = req.query;
  const row = dayType
    ? db
        .prepare('select * from workout_sessions where finished_at is null and day_type = ? order by started_at desc limit 1')
        .get(dayType)
    : db
        .prepare('select * from workout_sessions where finished_at is null order by started_at desc limit 1')
        .get();

  if (!row) return res.json(null);
  const set_logs = db
    .prepare('select * from set_logs where session_id = ? order by set_number asc')
    .all(row.id)
    .map(mapSetLog);
  res.json({ ...row, set_logs });
});

// Start a new workout session
app.post('/api/sessions', (req, res) => {
  const { day_type, workout_date } = req.body ?? {};
  if (!day_type) return res.status(400).json({ error: 'day_type is required' });
  const id = crypto.randomUUID();
  const started_at = new Date().toISOString();
  db.prepare(
    'insert into workout_sessions (id, day_type, workout_date, started_at) values (?, ?, ?, ?)'
  ).run(id, day_type, workout_date ?? null, started_at);
  res.json({ id, day_type, workout_date: workout_date ?? null, started_at, finished_at: null });
});

// Delete / discard a session
app.delete('/api/sessions/:id', (req, res) => {
  db.prepare('delete from workout_sessions where id = ?').run(req.params.id);
  res.json({ ok: true });
});

// Upsert a set log
app.post('/api/sets', (req, res) => {
  const {
    session_id,
    slot_id,
    exercise_id,
    set_number,
    target_weight,
    target_reps,
    actual_weight,
    actual_reps,
    notes,
  } = req.body ?? {};

  if (!session_id || !slot_id || !exercise_id || !set_number) {
    return res.status(400).json({ error: 'Missing required set fields' });
  }

  const now = new Date().toISOString();
  db.prepare(`
    insert into set_logs (
      id, session_id, slot_id, exercise_id, set_number,
      target_weight, target_reps, actual_weight, actual_reps, skipped, notes, completed_at
    ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    on conflict(session_id, slot_id, exercise_id, set_number) do update set
      target_weight = excluded.target_weight,
      target_reps = excluded.target_reps,
      actual_weight = excluded.actual_weight,
      actual_reps = excluded.actual_reps,
      skipped = 0,
      notes = excluded.notes,
      completed_at = excluded.completed_at
  `).run(
    crypto.randomUUID(),
    session_id,
    slot_id,
    exercise_id,
    set_number,
    target_weight ?? null,
    target_reps ?? null,
    actual_weight ?? null,
    actual_reps ?? null,
    notes ?? null,
    now
  );

  res.json({ ok: true });
});

// Undo (delete) a set log
app.delete('/api/sets', (req, res) => {
  const { session_id, slot_id, exercise_id, set_number } = req.body ?? {};
  db.prepare(
    'delete from set_logs where session_id = ? and slot_id = ? and exercise_id = ? and set_number = ?'
  ).run(session_id, slot_id, exercise_id, set_number);
  res.json({ ok: true });
});

// Edit an existing historical set log by ID
app.patch('/api/sets/:id', (req, res) => {
  const { actual_weight, actual_reps, notes } = req.body ?? {};
  db.prepare(
    'update set_logs set actual_weight = ?, actual_reps = ?, notes = ? where id = ?'
  ).run(actual_weight, actual_reps, notes ?? null, req.params.id);
  const updated = db.prepare('select * from set_logs where id = ?').get(req.params.id);
  if (!updated) return res.status(404).json({ error: 'Set not found' });
  res.json(mapSetLog(updated));
});

// Batched "last time" sets for multiple exercises
app.post('/api/sets/last-batch', (req, res) => {
  const { exerciseIds = [], excludeSessionId = null } = req.body ?? {};
  const uniqueIds = [...new Set(exerciseIds.filter(Boolean))];
  if (!uniqueIds.length) return res.json({});

  const placeholders = uniqueIds.map(() => '?').join(',');
  const sql = excludeSessionId
    ? `select session_id, exercise_id, set_number, actual_weight, actual_reps, notes, completed_at
       from set_logs
       where exercise_id in (${placeholders}) and skipped = 0 and session_id != ?
       order by completed_at desc
       limit ?`
    : `select session_id, exercise_id, set_number, actual_weight, actual_reps, notes, completed_at
       from set_logs
       where exercise_id in (${placeholders}) and skipped = 0
       order by completed_at desc
       limit ?`;

  const limit = Math.min(500, uniqueIds.length * 12);
  const params = excludeSessionId ? [...uniqueIds, excludeSessionId, limit] : [...uniqueIds, limit];
  const rows = db.prepare(sql).all(...params);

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
  res.json(byExercise);
});

// Finish session & run progression engine atomically in a transaction
app.post('/api/sessions/:id/finish', (req, res) => {
  const sessionId = req.params.id;
  const finishTx = db.transaction(() => {
    const logs = db
      .prepare('select * from set_logs where session_id = ? and skipped = 0 order by set_number asc')
      .all(sessionId)
      .map(mapSetLog);

    const allSlots = db.prepare('select * from program_slots').all().map(mapSlot);
    const allExercises = db.prepare('select * from exercises').all().map(mapExercise);
    const allStates = db.prepare('select * from exercise_state').all().map(mapExerciseState);
    const allSlotStates = db.prepare('select * from slot_state').all();

    const groups = new Map();
    for (const l of logs) {
      const k = `${l.slot_id}|${l.exercise_id}`;
      groups.set(k, [...(groups.get(k) ?? []), l]);
    }

    const upsertExState = db.prepare(`
      insert into exercise_state (
        exercise_id, status, current_weight, target_reps, stall_count,
        last_total_reps, last_weight, last_progressed_at, updated_at
      ) values (?, ?, ?, ?, ?, ?, ?, ?, ?)
      on conflict(exercise_id) do update set
        status = excluded.status,
        current_weight = excluded.current_weight,
        target_reps = excluded.target_reps,
        stall_count = excluded.stall_count,
        last_total_reps = excluded.last_total_reps,
        last_weight = excluded.last_weight,
        last_progressed_at = coalesce(excluded.last_progressed_at, exercise_state.last_progressed_at),
        updated_at = excluded.updated_at
    `);

    const upsertSlotState = db.prepare(`
      insert into slot_state (slot_id, exercise_id) values (?, ?)
      on conflict(slot_id) do update set exercise_id = excluded.exercise_id
    `);

    const now = new Date().toISOString();
    const summary = [];

    for (const [, rows] of groups) {
      const slot = allSlots.find((s) => s.id === rows[0].slot_id);
      const ex = allExercises.find((e) => e.id === rows[0].exercise_id);
      if (!slot || !ex) continue;

      const st = allStates.find((s) => s.exercise_id === ex.id);
      const logged = [];
      rows.forEach((r) => {
        logged[r.set_number - 1] = { weight: r.actual_weight, reps: r.actual_reps };
      });

      const result = !st || st.status === 'calibrating'
        ? calibrate(slot, ex, logged)
        : evaluate(st, slot, ex, logged);
      if (!result) continue;

      const progressed = ['progressed', 'weight_up', 'calibrated'].includes(result.outcome);
      const nextStall = result.outcome === 'rotate' ? 0 : (result.state.stall_count ?? 0);

      upsertExState.run(
        ex.id,
        result.state.status ?? 'active',
        result.state.current_weight ?? null,
        JSON.stringify(result.state.target_reps ?? []),
        nextStall,
        result.state.last_total_reps ?? null,
        result.state.last_weight ?? null,
        progressed ? now : null,
        now
      );

      const poolOptions = allExercises
        .filter((e) => e.pool === slot.pool)
        .sort((a, b) => a.sort_order - b.sort_order);

      const currentSlotExId = allSlotStates.find((s) => s.slot_id === slot.id)?.exercise_id ?? null;
      const isCurrent = currentSlotExId === ex.id || (!currentSlotExId && ex.id === poolOptions[0]?.id);

      if (result.outcome === 'rotate' && isCurrent) {
        const optIds = poolOptions.map((e) => e.id);
        const usedRows = optIds.length
          ? db
              .prepare(`select exercise_id, max(completed_at) as last_at from set_logs where exercise_id in (${optIds.map(() => '?').join(',')}) group by exercise_id`)
              .all(...optIds)
          : [];
        const lastUsed = Object.fromEntries(usedRows.map((u) => [u.exercise_id, u.last_at]));
        const next = pickRotation(poolOptions, ex.id, lastUsed);
        if (next) upsertSlotState.run(slot.id, next.id);
        summary.push({ exercise: ex.name, outcome: 'rotate', rotatedTo: next?.name });
      } else {
        summary.push({ exercise: ex.name, outcome: result.outcome });
      }
    }

    db.prepare('update workout_sessions set finished_at = ? where id = ?').run(now, sessionId);
    return summary;
  });

  const summary = finishTx();
  res.json(summary);
});

// Bodyweight logs
app.post('/api/bodyweight', (req, res) => {
  const { weight, logged_on } = req.body ?? {};
  const w = Number(weight);
  if (!Number.isFinite(w) || w <= 0 || !logged_on) {
    return res.status(400).json({ error: 'Valid weight and logged_on date are required' });
  }
  db.prepare(`
    insert into body_weight_logs (id, logged_on, weight) values (?, ?, ?)
    on conflict(logged_on) do update set weight = excluded.weight
  `).run(crypto.randomUUID(), logged_on, w);
  res.json({ ok: true });
});

app.get('/api/bodyweight', (req, res) => {
  const limit = Math.min(365, Math.max(1, Number(req.query.limit || 90)));
  const rows = db.prepare('select * from body_weight_logs order by logged_on desc limit ?').all(limit);
  res.json(rows);
});

// Workout history
app.get('/api/history', (req, res) => {
  const limit = Math.min(200, Math.max(1, Number(req.query.limit || 50)));
  const sessions = db
    .prepare('select * from workout_sessions where finished_at is not null order by finished_at desc limit ?')
    .all(limit);

  const sessionIds = sessions.map((s) => s.id);
  const allSets = sessionIds.length
    ? db
        .prepare(`select * from set_logs where session_id in (${sessionIds.map(() => '?').join(',')}) order by set_number asc`)
        .all(...sessionIds)
        .map(mapSetLog)
    : [];

  const setsBySession = {};
  for (const l of allSets) {
    (setsBySession[l.session_id] ??= []).push(l);
  }

  const exercises = db.prepare('select id, name, muscle_group, is_bodyweight from exercises').all().map(mapExercise);
  const exMap = Object.fromEntries(exercises.map((e) => [e.id, e]));

  res.json({
    sessions: sessions.map((s) => ({ ...s, set_logs: setsBySession[s.id] ?? [] })),
    exMap,
  });
});

// Progress charts data
app.get('/api/progress', (_req, res) => {
  const bwRows = db
    .prepare('select * from body_weight_logs order by logged_on asc limit 180')
    .all();
  const sessions = db
    .prepare('select id, day_type, started_at, finished_at, workout_date from workout_sessions where finished_at is not null order by finished_at desc limit 180')
    .all();
  const setLogs = db
    .prepare('select session_id, exercise_id, actual_weight, actual_reps, completed_at from set_logs where skipped = 0 order by completed_at asc limit 2000')
    .all();
  const exercises = db
    .prepare('select id, name, muscle_group, is_bodyweight from exercises')
    .all()
    .map(mapExercise);

  res.json({ bwRows, sessions, setLogs, exercises });
});

// Personal records
app.get('/api/prs', (_req, res) => {
  const rows = db.prepare(`
    select
      s.exercise_id,
      max(s.actual_weight) as best_weight,
      max(s.actual_weight * (1.0 + s.actual_reps / 30.0)) as best_e1rm,
      e.name,
      e.muscle_group,
      e.is_bodyweight
    from set_logs s
    left join exercises e on e.id = s.exercise_id
    where s.actual_reps > 0 and s.skipped = 0
    group by s.exercise_id
  `).all();

  res.json(
    rows.map((r) => ({
      ...r,
      name: r.name ?? 'Unknown exercise',
      muscle_group: r.muscle_group ?? 'push',
      is_bodyweight: Boolean(r.is_bodyweight),
    }))
  );
});

// Calf / Soleus Rehab state & tracking logs
app.get('/api/rehab', (_req, res) => {
  const state = mapRehabState(db.prepare('select * from rehab_state where id = 1').get());
  const logs = db
    .prepare('select * from rehab_logs order by logged_on desc, created_at desc limit 100')
    .all()
    .map(mapRehabLog);
  res.json({ state, logs });
});

app.patch('/api/rehab/state', (req, res) => {
  const curr = mapRehabState(db.prepare('select * from rehab_state where id = 1').get());
  const b = req.body ?? {};
  const next = {
    current_phase: b.current_phase != null ? Math.min(4, Math.max(1, Number(b.current_phase))) : curr.current_phase,
    baseline_machine: b.baseline_machine !== undefined ? b.baseline_machine : curr.baseline_machine,
    baseline_healthy_8rm: b.baseline_healthy_8rm !== undefined ? b.baseline_healthy_8rm : curr.baseline_healthy_8rm,
    baseline_injured_8rm: b.baseline_injured_8rm !== undefined ? b.baseline_injured_8rm : curr.baseline_injured_8rm,
    baseline_next_am: b.baseline_next_am !== undefined ? b.baseline_next_am : curr.baseline_next_am,
    milestones: b.milestones !== undefined ? b.milestones : curr.milestones,
  };
  const now = new Date().toISOString();
  db.prepare(`
    update rehab_state set
      current_phase = ?,
      baseline_machine = ?,
      baseline_healthy_8rm = ?,
      baseline_injured_8rm = ?,
      baseline_next_am = ?,
      milestones = ?,
      updated_at = ?
    where id = 1
  `).run(
    next.current_phase,
    next.baseline_machine ?? null,
    next.baseline_healthy_8rm ?? null,
    next.baseline_injured_8rm ?? null,
    next.baseline_next_am ?? null,
    JSON.stringify(next.milestones ?? {}),
    now
  );
  res.json(mapRehabState(db.prepare('select * from rehab_state where id = 1').get()));
});

app.post('/api/rehab/logs', (req, res) => {
  const b = req.body ?? {};
  if (!b.logged_on) return res.status(400).json({ error: 'logged_on is required' });
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const phase = Math.min(4, Math.max(1, Number(b.phase || 1)));
  const light = ['green', 'yellow', 'red'].includes(b.traffic_light) ? b.traffic_light : 'green';
  db.prepare(`
    insert into rehab_logs (
      id, logged_on, phase, healthy_load, injured_load,
      pain_during, next_am_pain, traffic_light, notes, completed_exercises, created_at
    ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    b.logged_on,
    phase,
    b.healthy_load ?? null,
    b.injured_load ?? null,
    b.pain_during ?? null,
    b.next_am_pain ?? null,
    light,
    b.notes ?? null,
    JSON.stringify(Array.isArray(b.completed_exercises) ? b.completed_exercises : []),
    now
  );
  res.json(mapRehabLog(db.prepare('select * from rehab_logs where id = ?').get(id)));
});

app.patch('/api/rehab/logs/:id', (req, res) => {
  const curr = mapRehabLog(db.prepare('select * from rehab_logs where id = ?').get(req.params.id));
  if (!curr) return res.status(404).json({ error: 'Rehab log not found' });
  const b = req.body ?? {};
  const light = ['green', 'yellow', 'red'].includes(b.traffic_light) ? b.traffic_light : curr.traffic_light;
  db.prepare(`
    update rehab_logs set
      logged_on = ?,
      phase = ?,
      healthy_load = ?,
      injured_load = ?,
      pain_during = ?,
      next_am_pain = ?,
      traffic_light = ?,
      notes = ?,
      completed_exercises = ?
    where id = ?
  `).run(
    b.logged_on ?? curr.logged_on,
    b.phase != null ? Math.min(4, Math.max(1, Number(b.phase))) : curr.phase,
    b.healthy_load !== undefined ? b.healthy_load : curr.healthy_load,
    b.injured_load !== undefined ? b.injured_load : curr.injured_load,
    b.pain_during !== undefined ? b.pain_during : curr.pain_during,
    b.next_am_pain !== undefined ? b.next_am_pain : curr.next_am_pain,
    light,
    b.notes !== undefined ? b.notes : curr.notes,
    JSON.stringify(Array.isArray(b.completed_exercises) ? b.completed_exercises : curr.completed_exercises),
    req.params.id
  );
  res.json(mapRehabLog(db.prepare('select * from rehab_logs where id = ?').get(req.params.id)));
});

app.delete('/api/rehab/logs/:id', (req, res) => {
  db.prepare('delete from rehab_logs where id = ?').run(req.params.id);
  res.json({ ok: true });
});

// Full data export (used by Settings -> Export CSV / JSON)
app.get('/api/export', (_req, res) => {
  res.json({
    exported_at: new Date().toISOString(),
    exercises: db.prepare('select * from exercises').all().map(mapExercise),
    program_slots: db.prepare('select * from program_slots').all().map(mapSlot),
    slot_state: db.prepare('select * from slot_state').all(),
    exercise_state: db.prepare('select * from exercise_state').all().map(mapExerciseState),
    sessions: db.prepare('select * from workout_sessions order by started_at desc').all(),
    set_logs: db.prepare('select * from set_logs order by completed_at desc').all().map(mapSetLog),
    body_weight_logs: db.prepare('select * from body_weight_logs order by logged_on desc').all(),
    rehab_state: mapRehabState(db.prepare('select * from rehab_state where id = 1').get()),
    rehab_logs: db.prepare('select * from rehab_logs order by logged_on desc, created_at desc').all().map(mapRehabLog),
  });
});

// Serve built React PWA from dist/
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Lift Log running on http://0.0.0.0:${PORT} (DB: ${DB_PATH})`);
});
