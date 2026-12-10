import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'liftlog.db');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

export function initSchema() {
  db.exec(`
    create table if not exists exercises (
      id text primary key,
      name text not null unique,
      pool text not null,
      muscle_group text not null,
      is_bodyweight integer not null default 0,
      increment real not null default 5,
      max_weight real,
      sort_order integer not null default 0
    );

    create table if not exists program_slots (
      id text primary key,
      day_type text not null,
      position integer not null,
      pool text not null,
      sets integer not null default 3,
      rep_min integer not null,
      rep_max integer not null,
      optional integer not null default 0
    );

    create table if not exists slot_state (
      slot_id text primary key references program_slots(id) on delete cascade,
      exercise_id text not null references exercises(id)
    );

    create table if not exists exercise_state (
      exercise_id text primary key references exercises(id) on delete cascade,
      status text not null default 'calibrating' check (status in ('calibrating','active')),
      current_weight real,
      target_reps text,
      stall_count integer not null default 0,
      last_total_reps integer,
      last_weight real,
      last_progressed_at text,
      updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );

    create table if not exists workout_sessions (
      id text primary key,
      day_type text not null,
      workout_date text,
      started_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      finished_at text
    );

    create table if not exists set_logs (
      id text primary key,
      session_id text not null references workout_sessions(id) on delete cascade,
      slot_id text not null references program_slots(id),
      exercise_id text not null references exercises(id),
      set_number integer not null,
      target_weight real,
      target_reps integer,
      actual_weight real,
      actual_reps integer,
      skipped integer not null default 0,
      notes text,
      completed_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      unique (session_id, slot_id, exercise_id, set_number)
    );

    create table if not exists body_weight_logs (
      id text primary key,
      logged_on text not null unique,
      weight real not null
    );

    create table if not exists rehab_state (
      id integer primary key check (id = 1),
      current_phase integer not null default 1 check (current_phase between 1 and 4),
      baseline_machine text,
      baseline_healthy_8rm real,
      baseline_injured_8rm real,
      baseline_next_am integer,
      milestones text not null default '{}',
      updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );

    insert or ignore into rehab_state (id, current_phase, milestones) values (1, 1, '{}');

    create table if not exists rehab_logs (
      id text primary key,
      logged_on text not null,
      phase integer not null check (phase between 1 and 4),
      healthy_load real,
      injured_load real,
      pain_during integer,
      next_am_pain integer,
      traffic_light text not null default 'green' check (traffic_light in ('green','yellow','red')),
      notes text,
      completed_exercises text not null default '[]',
      created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );

    create index if not exists idx_rehab_logs_date
      on rehab_logs (logged_on desc, created_at desc);

    create index if not exists idx_set_logs_exercise_completed
      on set_logs (exercise_id, completed_at desc);

    create index if not exists idx_set_logs_session
      on set_logs (session_id, set_number);

    create index if not exists idx_workout_sessions_finished
      on workout_sessions (finished_at desc);

    create index if not exists idx_body_weight_logs_date
      on body_weight_logs (logged_on desc);
  `);
}

export function seedIfEmpty() {
  const count = db.prepare('select count(*) as c from exercises').get().c;
  if (count > 0) return;

  const pools = [
    ['horizontal_press', 'push', 5, ['Barbell bench press', 'Dumbbell bench press', 'Machine chest press', 'Weighted dips']],
    ['incline_press', 'push', 5, ['Incline barbell bench press', 'Incline dumbbell press', 'Incline machine press']],
    ['overhead_press', 'push', 5, ['Barbell shoulder press', 'Dumbbell shoulder press', 'Machine shoulder press', 'Landmine press']],
    ['lateral_delts', 'push', 2.5, ['Cable lateral raise', 'Dumbbell lateral raise', 'Machine lateral raise']],
    ['triceps', 'push', 2.5, ['Cable pushdown', 'Cable triceps extension', 'Overhead cable extension', 'Skull crushers', 'Close-grip bench press']],
    ['bodyweight_push', 'push', 5, ['Push-ups', 'Weighted push-ups', 'Deficit push-ups', 'Decline push-ups']],
    ['chest_isolation', 'push', 2.5, ['Cable fly', 'Pec deck']],
    ['vertical_pull', 'pull', 5, ['Pull-ups', 'Weighted pull-ups', 'Chin-ups', 'Neutral-grip pull-ups', 'Lat pulldown', 'Assisted pull-ups']],
    ['horizontal_row', 'pull', 5, ['Cable row', 'Dumbbell row', 'Chest-supported row', 'Barbell row', 'T-bar row']],
    ['rear_delts', 'pull', 2.5, ['Face pulls', 'Rear delt fly', 'Reverse pec deck']],
    ['biceps', 'pull', 2.5, ['Cable curl', 'Machine curl', 'Preacher curl', 'Dumbbell curl', 'Hammer curl', 'Incline dumbbell curl', 'EZ-bar curl']],
    ['squat_pattern', 'legs', 10, ['Back squat', 'Front squat', 'Leg press', 'Hack squat', 'Bulgarian split squat', 'Goblet squat']],
    ['hip_hinge', 'legs', 10, ['Barbell RDL', 'Dumbbell RDL', 'Hip thrust']],
    ['quads', 'legs', 5, ['Leg extension', 'Sissy squat']],
    ['hamstrings', 'legs', 5, ['Hamstring curl', 'Nordic curl']],
    ['calves', 'legs', 5, ['Calf machine', 'Standing calf raise', 'Seated calf raise']],
  ];

  const bodyweightSet = new Set([
    'Push-ups', 'Weighted push-ups', 'Deficit push-ups', 'Decline push-ups',
    'Pull-ups', 'Weighted pull-ups', 'Chin-ups', 'Neutral-grip pull-ups',
    'Weighted dips', 'Nordic curl', 'Sissy squat',
  ]);

  const slots = [
    ['push', 1, 'horizontal_press', 3, 6, 10, 0],
    ['push', 2, 'incline_press', 3, 6, 10, 0],
    ['push', 3, 'overhead_press', 3, 6, 10, 0],
    ['push', 4, 'lateral_delts', 3, 10, 15, 0],
    ['push', 5, 'triceps', 3, 10, 15, 0],
    ['push', 6, 'bodyweight_push', 3, 8, 15, 1],
    ['push', 7, 'chest_isolation', 3, 10, 15, 1],
    ['pull', 1, 'vertical_pull', 3, 6, 10, 0],
    ['pull', 2, 'horizontal_row', 3, 6, 10, 0],
    ['pull', 3, 'rear_delts', 3, 10, 15, 0],
    ['pull', 4, 'biceps', 3, 10, 15, 0],
    ['legs', 1, 'squat_pattern', 3, 6, 10, 0],
    ['legs', 2, 'hip_hinge', 3, 6, 10, 0],
    ['legs', 3, 'quads', 3, 10, 15, 0],
    ['legs', 4, 'hamstrings', 3, 10, 15, 0],
    ['legs', 5, 'calves', 3, 10, 15, 0],
  ];

  const insEx = db.prepare(`
    insert into exercises (id, name, pool, muscle_group, is_bodyweight, increment, sort_order)
    values (?, ?, ?, ?, ?, ?, ?)
  `);
  const insSlot = db.prepare(`
    insert into program_slots (id, day_type, position, pool, sets, rep_min, rep_max, optional)
    values (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const tx = db.transaction(() => {
    for (const [pool, grp, inc, names] of pools) {
      names.forEach((name, idx) => {
        insEx.run(crypto.randomUUID(), name, pool, grp, bodyweightSet.has(name) ? 1 : 0, inc, idx + 1);
      });
    }
    for (const [day, pos, pool, sets, rmin, rmax, opt] of slots) {
      insSlot.run(crypto.randomUUID(), day, pos, pool, sets, rmin, rmax, opt);
    }
  });
  tx();
}

/** Idempotent program updates applied automatically on startup for existing databases. */
export function applyProgramUpdates() {
  const tx = db.transaction(() => {
    const existingEx = db.prepare('select id from exercises where name = ?').get('Hex bar deadlift');
    if (!existingEx) {
      db.prepare(`
        insert into exercises (id, name, pool, muscle_group, is_bodyweight, increment, sort_order)
        values (?, 'Hex bar deadlift', 'hex_bar_deadlift', 'legs', 0, 10, 1)
      `).run(crypto.randomUUID());
    }

    const existingSlot = db
      .prepare("select id from program_slots where day_type = 'legs' and pool = 'hex_bar_deadlift'")
      .get();
    if (!existingSlot) {
      db.prepare("update program_slots set position = position + 1 where day_type = 'legs'").run();
      db.prepare(`
        insert into program_slots (id, day_type, position, pool, sets, rep_min, rep_max, optional)
        values (?, 'legs', 1, 'hex_bar_deadlift', 3, 6, 10, 0)
      `).run(crypto.randomUUID());
    }
  });
  tx();
}

// Helpers to normalize SQLite rows to the exact JS shapes used by the app & progression engine
export const mapExercise = (r) =>
  r ? { ...r, is_bodyweight: Boolean(r.is_bodyweight) } : null;

export const mapSlot = (r) =>
  r ? { ...r, optional: Boolean(r.optional) } : null;

export const mapExerciseState = (r) =>
  r
    ? {
        ...r,
        target_reps: r.target_reps ? JSON.parse(r.target_reps) : null,
      }
    : null;

export const mapSetLog = (r) =>
  r ? { ...r, skipped: Boolean(r.skipped) } : null;

export const mapRehabState = (r) =>
  r
    ? {
        ...r,
        milestones: r.milestones ? JSON.parse(r.milestones) : {},
      }
    : null;

export const mapRehabLog = (r) =>
  r
    ? {
        ...r,
        completed_exercises: r.completed_exercises ? JSON.parse(r.completed_exercises) : [],
      }
    : null;
