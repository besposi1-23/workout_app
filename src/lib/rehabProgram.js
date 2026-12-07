// Structured Soleus Rehab & Return-to-Soccer Protocol (from Soleus_Rehab_Plan.pdf)

export const TRAFFIC_LIGHTS = [
  {
    id: 'green',
    label: 'GREEN (0–2 / 10)',
    tone: 'green',
    summary: 'Mild awareness/tightness during sets that settles immediately and feels no worse next morning.',
    action: 'Progress load/reps.',
  },
  {
    id: 'yellow',
    label: 'YELLOW (3 / 10)',
    tone: 'amber',
    summary: 'Noticeable discomfort during work that settles cleanly within 24 hours.',
    action: 'Hold weight steady; do not advance yet.',
  },
  {
    id: 'red',
    label: 'RED (>3 / 10 or Flare)',
    tone: 'red',
    summary: 'Sharp/grabbing pain OR next-day stiffness lasting >24 hrs.',
    action: 'Drop load or volume 20–30% next session.',
  },
];

export function computeTrafficLight(painDuring, nextAmPain) {
  const maxPain = Math.max(
    painDuring != null && painDuring !== '' ? Number(painDuring) : 0,
    nextAmPain != null && nextAmPain !== '' ? Number(nextAmPain) : 0
  );
  if (maxPain > 3) return 'red';
  if (maxPain === 3) return 'yellow';
  return 'green';
}

export const REHAB_PHASES = [
  {
    phase: 1,
    shortTitle: 'Phase 1',
    title: 'Heavy Isolated Soleus & Isometric Stiffness',
    schedule: 'Weeks 1–4 · 3 Sessions/Wk (Mon / Wed / Fri)',
    goal: 'Break the 5-month plateau with heavy isolated tension and 48 hrs of collagen recovery between sessions (no calf work on off days).',
    targetSymmetry: 85,
    items: [
      {
        id: 'p1_iso',
        name: '1. Seated Soleus Mid-Range Isometrics',
        cues: 'Seated in Smith machine or seated calf machine (knee 90°, forefoot on plate). Lift heel to neutral/mid-range—do not drop into a deep stretch. Hold rock-steady.',
        dose: '4 × 30–45 sec (2 min rest)',
        progression: 'Add weight when 45s feels controlled at ≤2/10.',
        timerSec: 45,
      },
      {
        id: 'p1_seated_sl',
        name: '2. Heavy Slow Seated Single-Leg Calf Raises',
        cues: 'Knee at 90°. Weeks 1–2: stop at neutral (floor level) at bottom; add depth below neutral once ≤2/10. Tempo: 3s up / 1s hold / 3s down.',
        dose: '4 × 6–8 / leg (2 min rest)',
        progression: 'Add 5–10 lbs whenever 4×8 is Green next day.',
      },
      {
        id: 'p1_standing_sl',
        name: '3. Standing Straight-Knee SL Calf Raises',
        cues: 'Maintain gastrocnemius strength. Full controlled range, heavy single-leg loading.',
        dose: '3 × 8–10 / leg',
        progression: 'Progress gradually past +30 lbs.',
      },
      {
        id: 'p1_wall_sit',
        name: '4. Wall-Sit Bent-Knee Heel Raises',
        cues: 'Back against wall, knees bent 45–60° (soccer stance). Lift heels high and lower smoothly.',
        dose: '3 × 15–20',
        progression: 'Progress from 2-leg to single-leg.',
      },
    ],
    greenLightTitle: 'Green Light to Enter Phase 2',
    greenLight: [
      'Injured seated single-leg calf raise within 15–20% of healthy leg (well past 25 lbs; typically ~70–90+ lbs on Smith machine).',
      'Two consecutive weeks with zero next-day flare-ups.',
    ],
  },
  {
    phase: 2,
    shortTitle: 'Phase 2',
    title: 'Peak Strength, Endurance & Contraction Speed',
    schedule: 'Weeks 4–7 · 2–3 Sessions/Wk (Heavy+Fast / Heavy+Endurance)',
    goal: 'Close the side-to-side strength gap, build slow-twitch endurance so the soleus won’t fail mid-jog, and introduce fast force production.',
    targetSymmetry: 90,
    note: 'Zero-impact cardio allowed: Stationary bike (higher cadence) or brisk flat/light-incline treadmill walking if 0–1/10 during and next morning.',
    items: [
      {
        id: 'p2_seated_rom',
        name: '1. Heavy Seated SL Calf Raises (Full ROM)',
        cues: 'Full smooth stretch at bottom to peak top squeeze. Push both healthy and injured legs progressively heavier.',
        dose: '4 × 6 / leg (2–3 min rest)',
        progression: 'Target: Toward 0.8–1.0× BW (~145–180 lbs Smith).',
      },
      {
        id: 'p2_short_iso',
        name: '2. Heavy Short-Hold Seated Isometrics',
        cues: 'Load heavier than dynamic sets in mid-range ankle position. Builds tendon/aponeurosis stiffness.',
        dose: '4 × 10–15 sec (2 min rest)',
        progression: 'Target: Toward 1.0–1.25× BW (~180–225 lbs Smith).',
        timerSec: 15,
      },
      {
        id: 'p2_endurance',
        name: '3. Bent-Knee SL Endurance Raises',
        cues: 'Standing with knee bent 30–40°, light fingertip support for balance. Crisp, full-height reps at 1 rep every 2 sec.',
        dose: '2–3 sets to 25–30 reps',
        progression: 'Target: 25+ clean reps symmetrical, no cramping.',
      },
      {
        id: 'p2_snap_up',
        name: '4. Explosive “Snap-Up” Seated Raises',
        cues: '~40–50% of working load. Drive up as fast as possible (0.5s), lower under control (2s).',
        dose: '3 × 8–10 / leg',
        progression: 'Target: Crisp, snappy lift without guarding.',
      },
    ],
    greenLightTitle: 'Green Light to Enter Phase 3 (Plyometrics)',
    greenLight: [
      'Seated single-leg strength within 10% of healthy leg • 25+ clean bent-knee SL raises symmetrically without tightening.',
      'Full-depth bent-knee wall stretch feels smooth with no sharp grabbing sensation.',
    ],
  },
  {
    phase: 3,
    shortTitle: 'Phase 3',
    title: 'The Missing Bridge — Elastic / Plyometric Rehab',
    schedule: 'Weeks 7–10 · 2 Plyo Days (Tue/Fri) + 2 Strength Days (Mon/Thu)',
    goal: 'Re-condition the soleus to absorb 6–8× BW spring impacts in <200 ms before taking a single jogging stride. Drop strength days to 3 sets so legs stay fresh. Advance only one tier/week.',
    targetSymmetry: 95,
    items: [
      {
        id: 'p3_tier_a',
        name: 'Tier A (Week 7) — Double-Leg Pogo Hops',
        cues: 'Small, quiet, springy hops in place (1–2″ height). Mix straight-knee and slightly bent-knee pogos (biases soleus).',
        dose: '3 × 15–20 → 4 × 30 contacts',
        progression: 'Advance when next-day ≤2/10.',
      },
      {
        id: 'p3_tier_b',
        name: 'Tier B (Week 8) — Split & Decel Hops',
        cues: 'A-skips, low split-stance pogos, and 2-leg takeoff → 1-leg stiff landing (3 × 8/leg).',
        dose: '~100–120 low contacts/session',
        progression: 'Advance when next-day ≤2/10.',
      },
      {
        id: 'p3_tier_c',
        name: 'Tier C (Weeks 9–10) — Single-Leg Pogo Hops',
        cues: 'Small single-leg hops in place, then gentle forward/back and lateral hops.',
        dose: '3 × 10 → 3 × 20–25 / leg',
        progression: 'Symmetrical bounce, 0–2/10 next AM.',
      },
    ],
    greenLightTitle: 'Green Light to Start Jogging (Phase 4)',
    greenLight: [
      '3 × 20–25 pain-free, bouncy single-leg pogo hops matching healthy-side height and rhythm.',
      'Seated single-leg strength ≥90–95% of healthy side • Zero next-day tightening after Tier C sessions.',
    ],
  },
  {
    phase: 4,
    shortTitle: 'Phase 4',
    title: 'Structured Return-to-Run & Full-Speed Soccer',
    schedule: 'Weeks 10–14+ · Max 3 Runs/Wk (48 hrs Between Runs)',
    goal: 'Run on a flat, forgiving surface (track, turf, or treadmill—no hills initially) at a light, quick cadence (~170–180 steps/min). Very slow shuffling jogs aggravate the soleus more than crisp rhythmic running. Never skip a rung even if it feels 100%.',
    targetSymmetry: 95,
    note: 'Permanent Reinjury Insurance: Keep 1–2 sessions/week of heavy seated single-leg calf raises in your gym routine indefinitely once back playing full soccer.',
    items: [
      {
        id: 'p4_run_12',
        name: 'Walk / Run Ladder — Sessions 1–2',
        cues: 'Flat, forgiving surface; light, quick cadence (~170–180 spm). 48 hrs between runs.',
        dose: '1 min easy run / 2 min walk × 5–6',
        progression: '0–2/10 next morning before advancing.',
      },
      {
        id: 'p4_run_34',
        name: 'Walk / Run Ladder — Sessions 3–4',
        cues: 'Maintain crisp rhythm; avoid slow shuffling.',
        dose: '2 min run / 1 min walk × 5–6',
        progression: '0–2/10 next morning before advancing.',
      },
      {
        id: 'p4_run_56',
        name: 'Walk / Run Ladder — Sessions 5–6',
        cues: 'Keep cadence snappy and relaxed.',
        dose: '3 min run / 1 min walk × 5',
        progression: '0–2/10 next morning before advancing.',
      },
      {
        id: 'p4_run_78',
        name: 'Walk / Run Ladder — Sessions 7–8',
        cues: 'Continuous rhythmic easy running.',
        dose: 'Continuous 15–20 min easy run',
        progression: 'Ready for Soccer Return Progression.',
      },
      {
        id: 'p4_soccer_strides',
        name: 'Soccer 1 — Strides',
        cues: '60% → 75% → 90% → 100% over 40–60m (gradual coast-downs; no hard braking).',
        dose: '2–3 weeks progressive build',
        progression: 'Pain-free 100% straight strides.',
      },
      {
        id: 'p4_soccer_cutting',
        name: 'Soccer 2 — Cutting',
        cues: 'Planned 45° → 90° cuts → sharp decel → reactive ball work.',
        dose: 'Progressive field sessions',
        progression: 'Crisp decel & reactive cuts without guarding.',
      },
      {
        id: 'p4_soccer_match',
        name: 'Soccer 3 — Match Return',
        cues: 'Non-contact practice → 15–20 min match cameo → full match.',
        dose: 'Staged match minutes',
        progression: 'Keep 1–2×/wk heavy seated SL raises permanently.',
      },
    ],
    greenLightTitle: 'Full Match Play Readiness',
    greenLight: [
      '20-min easy run + 100% straight strides.',
      'Full cutting/decel + non-contact practice with zero next-day flare.',
    ],
  },
];

export const PHASE_MILESTONES = [
  {
    group: 'Phase 1 → Phase 2',
    checks: [
      { id: 'm1_strength', label: 'Seated SL within 15–20% of healthy leg' },
      { id: 'm1_no_flare', label: '2 consecutive weeks with zero next-day flares' },
    ],
  },
  {
    group: 'Phase 2 → Phase 3 (Plyos)',
    checks: [
      { id: 'm2_strength', label: 'Seated SL within 10% of healthy leg' },
      { id: 'm2_endurance', label: '25+ clean bent-knee SL raises symmetrically' },
    ],
  },
  {
    group: 'Phase 3 → Phase 4 (Jogging)',
    checks: [
      { id: 'm3_pogos', label: '3 × 20–25 symmetrical single-leg pogo hops' },
      { id: 'm3_strength', label: 'Seated SL ≥90–95% & 0–2/10 next morning' },
    ],
  },
  {
    group: 'Phase 4 → Full Match Play',
    checks: [
      { id: 'm4_run', label: '20-min easy run + 100% straight strides' },
      { id: 'm4_cutting', label: 'Full cutting/decel + non-contact practice' },
    ],
  },
];
