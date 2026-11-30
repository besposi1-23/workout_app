import { describe, expect, it } from 'vitest';
import { toCsv } from './exportData.js';
import { calcE1RM, workoutDay } from './workouts.js';

describe('toCsv', () => {
  it('escapes commas, quotes, and newlines properly', () => {
    const csv = toCsv(
      [{ name: 'Bench, "Flat"', note: 'Seat #4\nFelt strong', weight: 185 }],
      [
        { label: 'exercise', key: 'name' },
        { label: 'notes', key: 'note' },
        { label: 'weight', key: 'weight' },
      ]
    );
    expect(csv).toBe('exercise,notes,weight\r\n"Bench, ""Flat""","Seat #4\nFelt strong",185');
  });
});

describe('workoutDay', () => {
  it('counts 1:30am toward the previous calendar day (3am cutoff)', () => {
    const earlyMorning = new Date(2026, 10, 15, 1, 30, 0);
    expect(workoutDay(earlyMorning)).toBe('2026-11-14');

    const morning = new Date(2026, 10, 15, 6, 0, 0);
    expect(workoutDay(morning)).toBe('2026-11-15');
  });
});

describe('calcE1RM', () => {
  it('computes Epley e1RM and returns exact weight for 1 rep', () => {
    expect(calcE1RM(225, 1)).toBe(225);
    expect(calcE1RM(180, 10)).toBeCloseTo(240, 5);
    expect(calcE1RM(180, 0)).toBe(0);
  });
});
