// Export all user workout data to CSV or JSON without modifying any database state.

function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function toCsv(rows, columns) {
  const header = columns.map((c) => escapeCsvCell(c.label)).join(',');
  const lines = rows.map((row) =>
    columns.map((c) => escapeCsvCell(typeof c.get === 'function' ? c.get(row) : row[c.key])).join(',')
  );
  return [header, ...lines].join('\r\n');
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportWorkoutData(sb, format = 'csv') {
  const [sessionsRes, setsRes, bwRes, exRes, stateRes] = await Promise.all([
    sb.from('workout_sessions').select('*').order('started_at', { ascending: false }),
    sb.from('set_logs').select('*').order('completed_at', { ascending: false }),
    sb.from('body_weight_logs').select('*').order('logged_on', { ascending: false }),
    sb.from('exercises').select('id,name,muscle_group,pool,is_bodyweight'),
    sb.from('exercise_state').select('*'),
  ]);

  for (const r of [sessionsRes, setsRes, bwRes, exRes, stateRes]) {
    if (r.error) throw r.error;
  }

  const sessions = sessionsRes.data ?? [];
  const sets = setsRes.data ?? [];
  const bodyweight = bwRes.data ?? [];
  const exercises = exRes.data ?? [];
  const exerciseState = stateRes.data ?? [];

  const dateStamp = new Date().toISOString().slice(0, 10);

  if (format === 'json') {
    const payload = {
      exported_at: new Date().toISOString(),
      sessions,
      set_logs: sets,
      body_weight_logs: bodyweight,
      exercise_state: exerciseState,
      exercises,
    };
    downloadFile(`lift-log-export-${dateStamp}.json`, JSON.stringify(payload, null, 2), 'application/json');
    return { setsCount: sets.length, bwCount: bodyweight.length };
  }

  const exMap = Object.fromEntries(exercises.map((e) => [e.id, e]));
  const sessionMap = Object.fromEntries(sessions.map((s) => [s.id, s]));

  const setsCsv = toCsv(sets, [
    { label: 'completed_at', key: 'completed_at' },
    { label: 'workout_date', get: (r) => sessionMap[r.session_id]?.workout_date ?? '' },
    { label: 'day_type', get: (r) => sessionMap[r.session_id]?.day_type ?? '' },
    { label: 'exercise', get: (r) => exMap[r.exercise_id]?.name ?? r.exercise_id },
    { label: 'muscle_group', get: (r) => exMap[r.exercise_id]?.muscle_group ?? '' },
    { label: 'set_number', key: 'set_number' },
    { label: 'target_weight', key: 'target_weight' },
    { label: 'target_reps', key: 'target_reps' },
    { label: 'actual_weight', key: 'actual_weight' },
    { label: 'actual_reps', key: 'actual_reps' },
    { label: 'skipped', key: 'skipped' },
    { label: 'notes', key: 'notes' },
  ]);

  downloadFile(`lift-log-sets-${dateStamp}.csv`, setsCsv, 'text/csv;charset=utf-8');

  if (bodyweight.length > 0) {
    const bwCsv = toCsv(bodyweight, [
      { label: 'logged_on', key: 'logged_on' },
      { label: 'weight_lb', key: 'weight' },
    ]);
    setTimeout(() => {
      downloadFile(`lift-log-bodyweight-${dateStamp}.csv`, bwCsv, 'text/csv;charset=utf-8');
    }, 300);
  }

  return { setsCount: sets.length, bwCount: bodyweight.length };
}
