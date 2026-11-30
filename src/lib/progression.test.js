import { describe, expect, it } from 'vitest';
import { calibrate, evaluate, MAX_STALLS, pickRotation, prescribeFor } from './progression.js';

const slot = { id: 'slot-1', sets: 3, rep_min: 6, rep_max: 10, optional: false };
const bench = { id: 'ex-bench', name: 'Barbell bench press', increment: 5, is_bodyweight: false, max_weight: null };

describe('prescribeFor', () => {
  it('returns calibrate mode when no exercise_state exists', () => {
    const rx = prescribeFor(slot, bench, undefined);
    expect(rx.mode).toBe('calibrate');
    expect(rx.target_weight).toBeNull();
    expect(rx.target_reps).toEqual([6, 6, 6]);
    expect(rx.stall_count).toBe(0);
  });

  it('returns train mode with current target weight, reps, and stall_count', () => {
    const rx = prescribeFor(slot, bench, {
      status: 'active',
      current_weight: 185,
      target_reps: [8, 8, 7],
      stall_count: 1,
    });
    expect(rx.mode).toBe('train');
    expect(rx.target_weight).toBe(185);
    expect(rx.target_reps).toEqual([8, 8, 7]);
    expect(rx.stall_count).toBe(1);
  });
});

describe('calibrate', () => {
  it('returns null when nothing was logged', () => {
    expect(calibrate(slot, bench, [])).toBeNull();
    expect(calibrate(slot, bench, [{ weight: 135, reps: 0 }])).toBeNull();
  });

  it('sets working weight from the last logged set and resets stall_count to 0', () => {
    const res = calibrate(slot, bench, [
      { weight: 135, reps: 8 },
      { weight: 155, reps: 8 },
      { weight: 155, reps: 7 },
    ]);
    expect(res.outcome).toBe('calibrated');
    expect(res.state.status).toBe('active');
    expect(res.state.current_weight).toBe(155);
    expect(res.state.stall_count).toBe(0);
  });
});

describe('evaluate', () => {
  const active = { status: 'active', current_weight: 185, last_weight: 185, last_total_reps: 22, stall_count: 0 };

  it('increases weight and resets reps when all sets reach rep_max', () => {
    const res = evaluate(active, slot, bench, [
      { weight: 185, reps: 10 },
      { weight: 185, reps: 10 },
      { weight: 185, reps: 10 },
    ]);
    expect(res.outcome).toBe('weight_up');
    expect(res.state.current_weight).toBe(190);
    expect(res.state.target_reps).toEqual([6, 6, 6]);
    expect(res.state.stall_count).toBe(0);
  });

  it('progresses reps when all sets >= rep_min and total reps beat prior', () => {
    const res = evaluate(active, slot, bench, [
      { weight: 185, reps: 8 },
      { weight: 185, reps: 8 },
      { weight: 185, reps: 7 },
    ]);
    expect(res.outcome).toBe('progressed');
    expect(res.state.target_reps).toEqual([9, 9, 8]);
    expect(res.state.stall_count).toBe(0);
  });

  it('follows the 3-step stall ladder: held -> deload -> rotate', () => {
    const same = [
      { weight: 185, reps: 8 },
      { weight: 185, reps: 7 },
      { weight: 185, reps: 7 },
    ];
    const s1 = evaluate(active, slot, bench, same);
    expect(s1.outcome).toBe('held');
    expect(s1.state.stall_count).toBe(1);

    const s2 = evaluate(s1.state, slot, bench, same);
    expect(s2.outcome).toBe('deload');
    expect(s2.state.stall_count).toBe(2);
    expect(s2.state.current_weight).toBe(165); // 185 * 0.9 = 166.5 -> rounded to 5 = 165
    expect(s2.state.target_reps).toEqual([6, 6, 6]);

    const s3 = evaluate({ ...active, stall_count: MAX_STALLS - 1 }, slot, bench, same);
    expect(s3.outcome).toBe('rotate');
    expect(s3.state.stall_count).toBe(MAX_STALLS);
  });

  it('keeps progressing reps uncapped when at max_weight cap', () => {
    const cappedDb = { ...bench, max_weight: 50 };
    const st = { status: 'active', current_weight: 50, last_weight: 50, last_total_reps: 28, stall_count: 0 };
    const res = evaluate(st, slot, cappedDb, [
      { weight: 50, reps: 10 },
      { weight: 50, reps: 10 },
      { weight: 50, reps: 10 },
    ]);
    expect(res.outcome).toBe('progressed');
    expect(res.state.current_weight).toBe(50);
    expect(res.state.target_reps).toEqual([11, 11, 11]);
  });
});

describe('pickRotation', () => {
  const options = [
    { id: 'a', sort_order: 1 },
    { id: 'b', sort_order: 2 },
    { id: 'c', sort_order: 3 },
  ];

  it('prefers never-used exercises first, then least recently used', () => {
    const next1 = pickRotation(options, 'a', { b: '2026-10-01T12:00:00Z' });
    expect(next1.id).toBe('c');

    const next2 = pickRotation(options, 'a', {
      b: '2026-10-01T12:00:00Z',
      c: '2026-11-01T12:00:00Z',
    });
    expect(next2.id).toBe('b');
  });
});
