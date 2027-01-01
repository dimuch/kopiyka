import { describe, expect, it } from 'vitest';
import type { GoalExpense, SavingsEntry, SavingsGoal } from '@/api/types';
import {
  balanceText,
  changedGoal,
  goalChoices,
  goalTileKey,
  movedText,
  movesByDay,
  savingsCard,
  savingsTotals,
} from '@/data/savingsFigures';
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

describe('goalChoices', () => {
  const [live, stored, other] = [1, 2, 3].map((goalId) => ({ ...goal('0.00', '0.00'), goalId })) as [
    SavingsGoal,
    SavingsGoal,
    SavingsGoal,
  ];

  it.each([
    ['a new expense: the live goals', null, [{ goal: live, deleted: false }]],
    ['an expense that names a live goal', 1, [{ goal: live, deleted: false }]],
    [
      'one that names a deleted goal: that one too',
      2,
      [
        { goal: live, deleted: false },
        { goal: stored, deleted: true },
      ],
    ],
  ])('%s', (_case, storedId, expected) => {
    expect(goalChoices(month([live], [stored, other]), storedId)).toEqual(expected);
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

describe('movesByDay', () => {
  const amounts = { amountEur: '100.00', amountUah: '4900.00', enteredCurrency: 'EUR' } as const;
  const entry = (entryId: number, entryDate: string): SavingsEntry => ({ entryId, entryDate, note: '', ...amounts });
  const expense = (expenseId: number, expenseDate: string): GoalExpense => ({
    expenseId,
    expenseDate,
    name: 'Fuel',
    categoryId: 3,
    categoryName: 'Car',
    ...amounts,
  });

  it('puts both lists into one, newest day first, each day’s in the order given', () => {
    const entries = [entry(3, '2026-11-06'), entry(2, '2026-11-06'), entry(1, '2025-11-06')];
    const expenses = [expense(9, '2026-11-20'), expense(8, '2026-11-06'), expense(7, '2026-01-31')];
    expect(movesByDay({ entries, expenses })).toEqual([
      { date: '2026-11-20', expenses: [expenses[0]], entries: [] },
      { date: '2026-11-06', expenses: [expenses[1]], entries: [entries[0], entries[1]] },
      { date: '2026-01-31', expenses: [expenses[2]], entries: [] },
      { date: '2025-11-06', expenses: [], entries: [entries[2]] },
    ]);
  });

  it('gives no days for a goal without either', () => {
    expect(movesByDay({ entries: [], expenses: [] })).toEqual([]);
  });
});

describe('savingsCard', () => {
  it.each([
    ['loading', null, false, null],
    ['failed', null, true, null],
    ['no goals', month([]), false, 'Not set'],
    ['only a goal deleted this month', month([], [goal('0.00', '0.00', '300.00')]), false, 'Not set'],
    ['only a goal deleted since that still held money', month([], [goal('300.00', '0.00')]), false, '€300'],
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

describe('changedGoal', () => {
  it('sends nothing for a choice that is the stored one', () => {
    expect(changedGoal(null, null)).toEqual({});
    expect(changedGoal(3, 3)).toEqual({});
  });

  it('sends a goal that was chosen or changed, and null for one taken off', () => {
    expect(changedGoal(3, null)).toEqual({ savingsGoalId: 3 });
    expect(changedGoal(4, 3)).toEqual({ savingsGoalId: 4 });
    expect(changedGoal(null, 3)).toEqual({ savingsGoalId: null });
  });
});
