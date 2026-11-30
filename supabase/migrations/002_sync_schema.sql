-- Sync schema with app features (idempotent: safe to run on existing databases).
-- Run in Supabase: SQL Editor -> paste -> Run.

alter type muscle_group add value if not exists 'home';

alter table workout_sessions
  add column if not exists workout_date date;

alter table exercises
  add column if not exists max_weight numeric;

-- Helpful indexes for History and Progress views
create index if not exists idx_workout_sessions_user_finished
  on workout_sessions (user_id, finished_at desc);

create index if not exists idx_set_logs_session
  on set_logs (session_id, set_number);

create index if not exists idx_body_weight_logs_user_date
  on body_weight_logs (user_id, logged_on desc);
