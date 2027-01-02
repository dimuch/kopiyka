import { describe, expect, it } from 'vitest';
import type { PeriodSummary, SavingsGoal, SummaryCategory } from '@/api/types';
import {
  isEmptySummary,
  periodGoals,
  periodSavings,
  planGap,
  savedBars,
  savedFigure,
  spentBars,
} from '@/data/periodSummary';
import { savingsTotals } from '@/data/savingsFigures';

const category = (plannedEur: string, spentEur: string): SummaryCategory => ({
  categoryId: 1,
  name: 'rent',
  techName: 'rent',
  plannedEur,
  spentEur,
});

/** A period's summary; without `savings` it's what an API before 139h sends. */
const summary = (
  figures: { incomeEur?: string; leftEur?: string; categories?: SummaryCategory[] },
  savings?: Pick<PeriodSummary, 'goals' | 'deletedGoals'>,
): PeriodSummary => {
  const { incomeEur = '0.00', leftEur = incomeEur, categories = [] } = figures;
  const afterSavings = { incomeAfterSavingsEur: incomeEur, leftAfterSavingsEur: leftEur };
  return {
    totals: { incomeEur, plannedEur: '0.00', spentEur: '0.00', leftEur, ...afterSavings },
    months: [{ month: '2026-11', incomeEur, spentEur: '0.00', leftEur, ...afterSavings }],
    categories,
    ...savings,
  };
};

const goal = (addedEur: string, usedEur: string, balanceEur = '0.00'): SavingsGoal => ({
  goalId: 1,
  name: 'Vacation',
  icon: null,
  startingEur: '0.00',
  balanceEur,
  addedEur,
  usedEur,
});

describe('planGap', () => {
  it('says how far spent is over or under plan', () => {
    expect(planGap(category('100.00', '120.00'))).toEqual({ text: '€20 over', over: true });
    expect(planGap(category('100.00', '70.00'))).toEqual({ text: '€30 under', over: false });
    expect(planGap(category('100.00', '100.00'))).toEqual({ text: 'On plan', over: false });
    expect(planGap(category('0.00', '12.50'))).toEqual({ text: '€12.50 over', over: true });
  });
});

describe('isEmptySummary', () => {
  it('is empty only with no categories and no income', () => {
    expect(isEmptySummary(summary({}))).toBe(true);
    expect(isEmptySummary(summary({ incomeEur: '1750.00' }))).toBe(false);
    expect(isEmptySummary(summary({ categories: [category('0.00', '0.00')] }))).toBe(false);
  });

  it('isn’t empty with only savings, though a goal that moved no money doesn’t count', () => {
    expect(isEmptySummary(summary({}, { goals: [goal('200.00', '0.00')], deletedGoals: [] }))).toBe(false);
    expect(isEmptySummary(summary({}, { goals: [goal('0.00', '0.00', '500.00')], deletedGoals: [] }))).toBe(true);
  });
});

describe('periodSavings', () => {
  it.each([
    ['€200 added', [goal('200.00', '0.00')], [], { savedCents: 20000, freeCents: 30000 }],
    ['€300 used', [goal('0.00', '300.00')], [], { savedCents: -30000, freeCents: 80000 }],
    // Left €500 is all free: nothing more was set apart than before.
    ['as much used as added', [goal('100.00', '100.00')], [], { savedCents: 0, freeCents: 50000 }],
    // 0.10 + 150.20 − 30.05
    [
      'more goals, one deleted since',
      [goal('0.10', '0.00'), goal('150.20', '0.00')],
      [goal('0.00', '30.05')],
      { savedCents: 12025, freeCents: 37975 },
    ],
  ])('%s, with €500 left', (_case, goals, deletedGoals, expected) => {
    expect(periodSavings(summary({ incomeEur: '2000.00', leftEur: '500.00' }, { goals, deletedGoals }))).toEqual(
      expected,
    );
  });

  it.each([
    ['an API that sends no goals', undefined],
    ['no goals', { goals: [], deletedGoals: [] }],
    [
      'goals that moved no money',
      { goals: [goal('0.00', '0.00', '500.00')], deletedGoals: [goal('0.00', '0.00', '20.00')] },
    ],
  ])('is null with %s', (_case, savings) => {
    expect(periodSavings(summary({ incomeEur: '2000.00', leftEur: '500.00' }, savings))).toBeNull();
  });
});

describe('periodGoals', () => {
  it('lists every goal in cents, the ones deleted since after the others', () => {
    const goals = [goal('200.00', '50.05', '649.95'), { ...goal('0.00', '0.00', '-20.00'), goalId: 3, name: 'Tyres' }];
    const deletedGoals = [{ ...goal('0.00', '300.00'), goalId: 2, name: 'Old bike' }];
    expect(periodGoals(summary({}, { goals, deletedGoals }))).toEqual([
      { goalId: 1, name: 'Vacation', deleted: false, addedCents: 20000, usedCents: 5005, balanceCents: 64995 },
      { goalId: 3, name: 'Tyres', deleted: false, addedCents: 0, usedCents: 0, balanceCents: -2000 },
      { goalId: 2, name: 'Old bike', deleted: true, addedCents: 0, usedCents: 30000, balanceCents: 0 },
    ]);
  });
});

describe('savedBars', () => {
  it('has a bar for each goal money was added to, the largest first, adding up to all that was added', () => {
    const goals = [
      { ...goal('50.00', '0.00'), goalId: 1 },
      { ...goal('0.00', '90.00'), goalId: 2 },
      { ...goal('200.00', '300.00'), goalId: 3 },
    ];
    const deletedGoals = [{ ...goal('150.00', '150.00'), goalId: 4 }];

    const bars = savedBars(periodGoals(summary({}, { goals, deletedGoals })));
    expect(bars.map(({ goalId, addedCents, fill }) => [goalId, addedCents, fill])).toEqual([
      [3, 20000, 1],
      [4, 15000, 0.75],
      [1, 5000, 0.25],
    ]);
    expect(bars.reduce((sum, bar) => sum + bar.addedCents, 0)).toBe(savingsTotals({ goals, deletedGoals }).addedCents);
  });

  it('has none when money was only used', () => {
    expect(savedBars(periodGoals(summary({}, { goals: [goal('0.00', '300.00')], deletedGoals: [] })))).toEqual([]);
  });
});

describe('savedFigure', () => {
  it.each([
    [20000, { name: 'Saved', cents: 20000 }],
    [0, { name: 'Saved', cents: 0 }],
    [-30000, { name: 'Used from savings', cents: 30000 }],
  ])('%i cents → %o', (cents, expected) => {
    expect(savedFigure(cents)).toEqual(expected);
  });
});

describe('spentBars', () => {
  const spending = (...spent: string[]): SummaryCategory[] =>
    spent.map((spentEur, index) => ({
      categoryId: index + 1,
      name: `category ${index + 1}`,
      techName: `tech_${index + 1}`,
      plannedEur: '0.00',
      spentEur,
    }));

  it('keeps the categories with spending, in order, each against the largest', () => {
    expect(spentBars(spending('200.00', '150.00', '50.00', '0.00'))).toEqual([
      { categoryId: 1, name: 'category 1', techName: 'tech_1', spentCents: 20000, fill: 1 },
      { categoryId: 2, name: 'category 2', techName: 'tech_2', spentCents: 15000, fill: 0.75 },
      { categoryId: 3, name: 'category 3', techName: 'tech_3', spentCents: 5000, fill: 0.25 },
    ]);
  });

  it('gives a lone category the full track', () => {
    expect(spentBars(spending('0.00', '12.34'))).toEqual([
      { categoryId: 2, name: 'category 2', techName: 'tech_2', spentCents: 1234, fill: 1 },
    ]);
  });

  it('has no bars when nothing was spent', () => {
    expect(spentBars([])).toEqual([]);
    expect(spentBars(spending('0.00', '0.00'))).toEqual([]);
  });
});
