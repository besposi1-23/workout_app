# Lift Log (`workout_app`)

A private, self-hosted iPhone Progressive Web App (PWA) for strength training built with **React**, **Vite**, **Tailwind CSS**, **Express**, and **SQLite** — designed to run 24/7 on a **Raspberry Pi over Tailscale** with zero cloud database pauses and no login screen.

## Features
- **Double-Progression Engine:** Automatically calibrates working weights, prescribes rep and weight increases, runs a 3-step stall ladder (repeat → 10% deload → pool rotation), and handles bodyweight / max-weight caps.
- **Gym-Ready Workout Logging:**
  - Suggested Push / Pull / Legs rotation plus At-home full-body workouts
  - Quick `−` / `+` weight (stepped by exercise increment) and rep steppers
  - "Last time" performance reference under every exercise & swap alternative
  - Per-set notes, live session timer, completion progress bar, and screen wake-lock
  - Active session recovery (resumes seamlessly if iOS Safari reloads mid-workout)
  - Offline-resilient set queue that auto-syncs when back online
  - Upgraded rest timer with configurable compound/isolation defaults, `-15s / +30s`, progress bar, and chime
- **Workout History & Inline Editing:** Browse past sessions with duration, sets, and volume; edit past sets inline.
- **Progress & PRs:** Weekly consistency & streak tracker, 30-day sets per split, per-exercise e1RM / top-weight trend charts, bodyweight trend chart with 7-entry moving average, and searchable Personal Records.
- **Data Portability:** One-tap CSV and JSON export from Settings, plus WAL-safe SQLite backups.

---

## Raspberry Pi + Tailscale Setup

### Prerequisites on the Pi
1. **Tailscale** installed and connected, with **HTTPS Certificates** enabled in the [Tailscale Admin Console → DNS](https://login.tailscale.com/admin/dns).
2. Either **Node.js 20/22** (recommended for native setup) or **Docker + Docker Compose**.

### Option A: Native Node + `systemd` (Simplest)
```bash
git clone https://github.com/besposi1-23/workout_app.git
cd workout_app
bash deploy/setup-pi.sh
```
This installs dependencies, builds the PWA, enables the `lift-log.service` background service (auto-starts on reboot), and exposes it over HTTPS via `tailscale serve --bg 3000`.

### Option B: Docker Compose
```bash
git clone https://github.com/besposi1-23/workout_app.git
cd workout_app
docker compose up -d --build
sudo tailscale serve --bg 3000
```

---

## Migrating Existing Data from Supabase (Zero Data Loss)

Wake your Supabase project one last time, then run this on the Pi from the `workout_app` folder:

```bash
npm run migrate:supabase -- \
  --url https://YOUR-PROJECT.supabase.co \
  --key YOUR_SUPABASE_ANON_KEY \
  --email your-email@example.com \
  --password "your-password"
```

What this does:
1. Pulls **all 7 tables** (`exercises`, `program_slots`, `slot_state`, `exercise_state`, `workout_sessions`, `set_logs`, `body_weight_logs`) with full pagination.
2. Saves a raw JSON safety backup in `data/supabase-backup-YYYY-MM-DD.json`.
3. Imports everything into `data/liftlog.db` in a single atomic transaction, preserving all UUIDs, current working weights, rotations, notes, and PRs.

*(If running in Docker, run the migration inside the container: `docker compose exec lift-log npm run migrate:supabase -- --url ...`)*

---

## Daily SQLite Backups
Add a daily 4:00 AM cron job (`crontab -e`) on your Pi:
```cron
0 4 * * * /home/pi/workout_app/deploy/backup-db.sh
```
This creates WAL-safe snapshots in `data/backups/` and keeps the last 14 days.

## Install on iPhone
1. Check your Pi's private HTTPS URL: `tailscale serve status` (e.g. `https://raspberrypi.tailXXXX.ts.net`).
2. Make sure the **Tailscale** app is connected on your iPhone.
3. Open that HTTPS URL in **Safari** → tap **Share** → **Add to Home Screen**.
