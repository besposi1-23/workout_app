#!/usr/bin/env node
/**
 * One-shot migration from Supabase -> local SQLite (preserves 100% of workout history & state).
 *
 * Usage (Option 1 - pull directly from Supabase):
 *   node server/migrate-from-supabase.js \
 *     --url https://YOUR-PROJECT.supabase.co \
 *     --key YOUR_ANON_KEY \
 *     --email you@example.com \
 *     --password "your-password"
 *
 * Usage (Option 2 - import from a previously saved JSON backup):
 *   node server/migrate-from-supabase.js --file data/supabase-backup.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { db, DB_PATH, initSchema } from './db.js';

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i += 1) {
    if (argv[i].startsWith('--')) {
      const k = argv[i].slice(2);
      args[k] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    }
  }
  return args;
}

async function signIn(url, apiKey, email, password) {
  const res = await fetch(`${url.replace(/\/$/, '')}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error_description || data.msg || `Auth failed (${res.status})`);
  return data.access_token;
}

async function fetchAllRows(url, apiKey, token, table) {
  const rows = [];
  const pageSize = 1000;
  let from = 0;

  while (true) {
    const to = from + pageSize - 1;
    const res = await fetch(`${url.replace(/\/$/, '')}/rest/v1/${table}?select=*`, {
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${token}`,
        Range: `${from}-${to}`,
      },
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Failed reading ${table} (${res.status}): ${txt}`);
    }
    const batch = await res.json();
    rows.push(...batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }
  return rows;
}

async function loadFromSupabase(args) {
  const url = args.url || process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const apiKey = args['service-key'] || args.key || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  const email = args.email || process.env.SUPABASE_EMAIL;
  const password = args.password || process.env.SUPABASE_PASSWORD;

  if (!url || !apiKey) {
    throw new Error('Provide --url and --key (or --service-key), or use --file <backup.json>.');
  }

  let token = apiKey;
  if (!args['service-key']) {
    if (!email || !password) {
      throw new Error('Provide --email and --password (your Lift Log login) so Supabase RLS returns your rows.');
    }
    console.log('Signing into Supabase...');
    token = await signIn(url, apiKey, email, password);
  }

  const tables = [
    'exercises',
    'program_slots',
    'slot_state',
    'exercise_state',
    'workout_sessions',
    'set_logs',
    'body_weight_logs',
  ];

  const dump = { exported_at: new Date().toISOString() };
  for (const t of tables) {
    process.stdout.write(`Fetching ${t}... `);
    dump[t] = await fetchAllRows(url, apiKey, token, t);
    console.log(`${dump[t].length} rows`);
  }

  // Save a raw JSON safety copy before touching SQLite
  const backupPath = path.join(path.dirname(DB_PATH), `supabase-backup-${new Date().toISOString().slice(0, 10)}.json`);
  fs.writeFileSync(backupPath, JSON.stringify(dump, null, 2));
  console.log(`Saved raw safety backup to: ${backupPath}`);
  return dump;
}

function importDump(dump) {
  initSchema();

  const exercises = dump.exercises ?? [];
  const programSlots = dump.program_slots ?? [];
  const slotState = dump.slot_state ?? [];
  const exerciseState = dump.exercise_state ?? [];
  const sessions = dump.workout_sessions ?? dump.sessions ?? [];
  const setLogs = dump.set_logs ?? [];
  const bwLogs = dump.body_weight_logs ?? [];

  if (!exercises.length || !programSlots.length) {
    throw new Error('Backup is missing exercises or program_slots. Aborting without modifying SQLite.');
  }

  const tx = db.transaction(() => {
    // Replace tables cleanly in reverse FK order so exact Supabase UUIDs are preserved
    db.pragma('foreign_keys = OFF');
    db.exec(`
      delete from set_logs;
      delete from workout_sessions;
      delete from exercise_state;
      delete from slot_state;
      delete from body_weight_logs;
      delete from program_slots;
      delete from exercises;
    `);

    const insEx = db.prepare(`
      insert or replace into exercises (id, name, pool, muscle_group, is_bodyweight, increment, max_weight, sort_order)
      values (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const e of exercises) {
      insEx.run(
        e.id,
        e.name,
        e.pool,
        e.muscle_group,
        e.is_bodyweight ? 1 : 0,
        e.increment ?? 5,
        e.max_weight ?? null,
        e.sort_order ?? 0
      );
    }

    const insSlot = db.prepare(`
      insert or replace into program_slots (id, day_type, position, pool, sets, rep_min, rep_max, optional)
      values (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const s of programSlots) {
      insSlot.run(s.id, s.day_type, s.position, s.pool, s.sets ?? 3, s.rep_min, s.rep_max, s.optional ? 1 : 0);
    }

    const insSlotState = db.prepare('insert or replace into slot_state (slot_id, exercise_id) values (?, ?)');
    for (const st of slotState) {
      insSlotState.run(st.slot_id, st.exercise_id);
    }

    const insExState = db.prepare(`
      insert or replace into exercise_state (
        exercise_id, status, current_weight, target_reps, stall_count,
        last_total_reps, last_weight, last_progressed_at, updated_at
      ) values (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const st of exerciseState) {
      const targetReps = Array.isArray(st.target_reps)
        ? JSON.stringify(st.target_reps)
        : typeof st.target_reps === 'string'
          ? st.target_reps
          : null;
      insExState.run(
        st.exercise_id,
        st.status ?? 'calibrating',
        st.current_weight ?? null,
        targetReps,
        st.stall_count ?? 0,
        st.last_total_reps ?? null,
        st.last_weight ?? null,
        st.last_progressed_at ?? null,
        st.updated_at ?? new Date().toISOString()
      );
    }

    const insSession = db.prepare(`
      insert or replace into workout_sessions (id, day_type, workout_date, started_at, finished_at)
      values (?, ?, ?, ?, ?)
    `);
    for (const s of sessions) {
      insSession.run(s.id, s.day_type, s.workout_date ?? null, s.started_at, s.finished_at ?? null);
    }

    const insSet = db.prepare(`
      insert or replace into set_logs (
        id, session_id, slot_id, exercise_id, set_number,
        target_weight, target_reps, actual_weight, actual_reps, skipped, notes, completed_at
      ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const l of setLogs) {
      insSet.run(
        l.id,
        l.session_id,
        l.slot_id,
        l.exercise_id,
        l.set_number,
        l.target_weight ?? null,
        l.target_reps ?? null,
        l.actual_weight ?? null,
        l.actual_reps ?? null,
        l.skipped ? 1 : 0,
        l.notes ?? null,
        l.completed_at ?? new Date().toISOString()
      );
    }

    const insBw = db.prepare('insert or replace into body_weight_logs (id, logged_on, weight) values (?, ?, ?)');
    for (const b of bwLogs) {
      insBw.run(b.id, b.logged_on, b.weight);
    }

    db.pragma('foreign_keys = ON');
  });

  tx();

  // Verify row counts
  console.log('\nMigration complete! SQLite row counts:');
  for (const t of [
    'exercises',
    'program_slots',
    'slot_state',
    'exercise_state',
    'workout_sessions',
    'set_logs',
    'body_weight_logs',
  ]) {
    const c = db.prepare(`select count(*) as c from ${t}`).get().c;
    console.log(`  - ${t.padEnd(18)} ${c}`);
  }
  console.log(`\nSQLite database ready at: ${DB_PATH}`);
}

async function main() {
  const args = parseArgs(process.argv);
  const dump = args.file
    ? JSON.parse(fs.readFileSync(args.file, 'utf8'))
    : await loadFromSupabase(args);
  importDump(dump);
}

main().catch((err) => {
  console.error('\nMigration error:', err.message);
  process.exit(1);
});
