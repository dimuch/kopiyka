import { describe, expect, it } from 'vitest';
import type { Category, Expense, MonthIncome } from '@/api/types';
import { moneyCards } from '@/data/homeCards';

const category = (plannedEur: string) => ({ plannedEur }) as Category;
const expense = (amountEur: string) => ({ amountEur }) as Expense;
/** A month's income as the API totals it, from one item, or none when nothing was earned. */
const earned = (earnedEur: string, addedToSavingsEur = '0.00', incomeAfterSavingsEur = earnedEur): MonthIncome => ({
  items: earnedEur === '0.00' ? [] : [{ incomeId: 1, title: 'Salary', amountEur: earnedEur, addedBy: 'dimuch' }],
  earnedEur,
  addedToSavingsEur,
  incomeAfterSavingsEur,
});
const month = {
  data: { categories: [category('100.00'), category('50.50')], expenses: [expense('12.50')] },
  error: false,
};
const income = { value: earned('1750.00'), error: false };

type Args = Parameters<typeof moneyCards>;

const figures = (...args: Args) => moneyCards(...args).map((card) => [card.title, card.figure, card.failed]);

describe('moneyCards', () => {
  it.each<[string, Args[0], Args[1], [string, string | null, boolean][]]>([
    [
      'loading',
      { data: null, error: false },
      { value: null, error: false },
      [
        ['Income', null, false],
        ['Budget', null, false],
        ['Expenses', null, false],
      ],
    ],
    [
      'nothing set',
      { data: { categories: [], expenses: [] }, error: false },
      { value: earned('0.00'), error: false },
      [
        ['Income', 'Not set', false],
        ['Budget', 'Not set', false],
        ['Expenses', '€0', false],
      ],
    ],
    [
      'figures',
      month,
      income,
      [
        ['Income', '€1,750', false],
        ['Budget', '€150.50', false],
        ['Expenses', '€12.50', false],
      ],
    ],
    [
      'savings, which income is shown after',
      month,
      {
        value: earned('14599.00', '4400.00', '10199.00'),
        error: false,
      },
      [
        ['Income', '€10,199', false],
        ['Budget', '€150.50', false],
        ['Expenses', '€12.50', false],
      ],
    ],
    [
      'savings before any income',
      month,
      {
        value: earned('0.00', '100.00', '-100.00'),
        error: false,
      },
      [
        ['Income', '−€100', false],
        ['Budget', '€150.50', false],
        ['Expenses', '€12.50', false],
      ],
    ],
    [
      'the month failed',
      { data: null, error: true },
      income,
      [
        ['Income', '€1,750', false],
        ['Budget', null, true],
        ['Expenses', null, true],
      ],
    ],
    [
      'income failed',
      month,
      { value: null, error: true },
      [
        ['Income', null, true],
        ['Budget', '€150.50', false],
        ['Expenses', '€12.50', false],
      ],
    ],
  ])('%s', (_case, monthState, incomeState, expected) => {
    expect(figures(monthState, incomeState)).toEqual(expected);
  });

  it('links each card to its tab', () => {
    expect(moneyCards(month, income).map((card) => [card.href, card.icon])).toEqual([
      ['/income', 'income'],
      ['/budget', 'budget'],
      ['/expenses', 'expenses'],
    ]);
  });
});
