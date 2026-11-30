# Lift Log (`workout_app`)

A mobile-first, iPhone-ready Progressive Web App (PWA) for strength training built with **React**, **Vite**, **Tailwind CSS**, and **Supabase**.

## Features
- **Double-Progression Engine:** Automatically calibrates working weights, prescribes rep and weight increases, runs a 3-step stall ladder (repeat → 10% deload → pool rotation), and handles bodyweight / max-weight caps.
- **Gym-Ready Workout Logging:**
  - Suggested Push / Pull / Legs rotation plus an At-home full-body option
  - Quick `−` / `+` weight (stepped by exercise increment) and rep steppers
  - "Last time" performance reference under every exercise and swap option
  - Per-set notes, live session timer, completion progress bar, and screen wake-lock
  - Active session recovery (resumes seamlessly if iOS Safari reloads mid-workout)
  - Offline-resilient set queue that auto-syncs when your connection returns
  - Upgraded rest timer with configurable compound/isolation defaults, `-15s / +30s` controls, progress bar, and chime
- **Workout History:** Browse past sessions with duration, set count, and volume; inspect sets vs. targets; edit past sets inline.
- **Progress & PRs:** Weekly consistency & streak tracker, 30-day sets per split, per-exercise e1RM / top-weight trend charts, bodyweight trend chart with 7-entry moving average, and searchable Personal Records.
- **Data Portability:** One-tap CSV and JSON export of your full training and bodyweight history from Settings.

## Setup

### 1. Environment variables
Copy `.env.example` to `.env` and add your Supabase credentials:
```bash
VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-public-key
```

### 2. Database migrations
Run the SQL files in `supabase/migrations/` inside your Supabase **SQL Editor** in order:
1. `supabase/migrations/001_init.sql` — initial tables, RLS policies, PR view, and exercise/slot seeds
2. `supabase/migrations/002_sync_schema.sql` — idempotent sync (`home` day type, `workout_date`, `max_weight`, and performance indexes)

### 3. Local development & tests
```bash
npm install
npm run dev      # start local dev server
npm test         # run Vitest unit tests
npm run build    # production build + PWA service worker
```

### 4. Install on iPhone
Open the deployed URL in Safari → tap **Share** → **Add to Home Screen**.
