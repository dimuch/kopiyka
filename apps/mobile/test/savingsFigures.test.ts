import { describe, expect, it } from 'vitest';
import type { SavingsEntry, SavingsGoal } from '@/api/types';
import { balanceText, entriesByDay, goalTileKey, movedText, savingsCard, savingsTotals } from '@/data/savingsFigures';
import { categoryTile } from '@/theme';

const goal = (balanceEur: string, addedEur: string, usedEur = '0.00'): SavingsGoal => ({
  goalId: 1,
  name: 'Vacation',
  icon: null,
  startingEur: '0.00',
  balanceEur,
  addedEur,
  usedEur,
});
/** A month's goals, with none deleted unless given. */
const month = (goals: SavingsGoal[], deletedGoals: SavingsGoal[] = []) => ({ goals, deletedGoals });

describe('savingsTotals', () => {
  it('adds up balances, added and used to the cent, with the goals deleted since', () => {
    // 0.10 + 0.20 is 0.30 in cents; floats would give 0.30000000000000004.
    expect(
      savingsTotals(month([goal('150.10', '0.10', '40.55'), goal('-20.20', '0.00', '0.05')], [goal('30.00', '0.20')])),
    ).toEqual({ savedCents: 15990, addedCents: 30, usedCents: 4060 });
  });

  it('is €0 without goals', () => {
    expect(savingsTotals(month([]))).toEqual({ savedCents: 0, addedCents: 0, usedCents: 0 });
  });
});

describe('balanceText', () => {
  it.each([
    [20000, '€200'],
    [0, '€0'],
    [-1, '€0.01 short'],
    [-2000, '€20 short'],
  ])('%i cents → %s', (cents, expected) => {
    expect(balanceText(cents)).toBe(expected);
  });
});

describe('movedText', () => {
  it.each([
    [1250, 0, '€12.50 added in October'],
    [0, 0, '€0 added in October'],
    [0, 30000, '€300 used in October'],
    [5000, 30000, '€50 added, €300 used in October'],
  ])('%i added and %i used → %s', (added, used, expected) => {
    expect(movedText(added, used, '2026-10')).toBe(expected);
  });
});

describe('goalTileKey', () => {
  it('gives goals made one after another clearly different hues', () => {
    const hues = Array.from({ length: 30 }, (_, index) =>
      Number(/\d+/.exec(categoryTile(goalTileKey(index + 1), 'light').fg)![0]),
    );
    const apart = (first: number, second: number) => Math.min(Math.abs(first - second), 360 - Math.abs(first - second));

    // Each goal against the next three.
    const closest = Math.min(
      ...hues.flatMap((hue, index) => hues.slice(index + 1, index + 4).map((later) => apart(hue, later))),
    );
    expect(closest).toBeGreaterThanOrEqual(15);
  });
});

describe('entriesByDay', () => {
  it('groups by date, days and entries in the order given', () => {
    const entry = (entryId: number, entryDate: string): SavingsEntry => ({
      entryId,
      entryDate,
      note: '',
      amountEur: '100.00',
      amountUah: '4900.00',
      enteredCurrency: 'EUR',
    });
    const [latest, sameDay, lastYear] = [entry(3, '2026-11-06'), entry(2, '2026-11-06'), entry(1, '2025-11-06')];
    expect(entriesByDay([latest, sameDay, lastYear])).toEqual([
      { date: '2026-11-06', entries: [latest, sameDay] },
      { date: '2025-11-06', entries: [lastYear] },
    ]);
    expect(entriesByDay([])).toEqual([]);
  });
});

describe('savingsCard', () => {
  it.each([
    ['loading', null, false, null],
    ['failed', null, true, null],
    ['no goals', month([]), false, 'Not set'],
    ['only a goal deleted this month', month([], [goal('0.00', '0.00', '300.00')]), false, 'Not set'],
    ['goals at €0', month([goal('0.00', '0.00')]), false, '€0'],
    ['goals', month([goal('150.10', '0.10'), goal('20.20', '0.20')]), false, '€170.30'],
    ['goals short together', month([goal('50.00', '0.00'), goal('-70.00', '0.00')]), false, '€20 short'],
    ['a failed refresh', month([goal('150.00', '0.00')]), true, '€150'],
  ])('%s', (_case, value, error, figure) => {
    expect(savingsCard({ value, error })).toEqual({
      title: 'Savings',
      href: '/savings',
      icon: 'savings',
      figure,
      failed: error,
    });
  });
});
