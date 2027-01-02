import { describe, expect, it } from 'vitest';
import type { Category, Expense, IncomeItem, MonthIncome } from '@/api/types';
import {
  earnedText,
  expenseCount,
  expenseDays,
  groupByDay,
  incomeCents,
  incomeYearTotal,
  plannedCents,
  spendingFigures,
  spentByCategory,
  sumCents,
} from '@/data/monthSummary';

describe('expenseCount', () => {
  it('says how many expenses, singular for one', () => {
    expect(expenseCount(0)).toBe('0 expenses');
    expect(expenseCount(1)).toBe('1 expense');
    expect(expenseCount(23)).toBe('23 expenses');
  });
});

function expense(
  expenseId: number,
  categoryId: number,
  expenseDate: string,
  amountEur: string,
  amountUah: string,
): Expense {
  return {
    expenseId,
    categoryId,
    expenseDate,
    name: `Expense ${expenseId}`,
    amountEur,
    amountUah,
    eurUahRate: '50.4830',
    enteredCurrency: 'EUR',
    savingsGoalId: null,
    createdBy: 1,
    createdAt: '2026-10-06T10:00:00.000Z',
    updatedAt: '2026-10-06T10:00:00.000Z',
  };
}

describe('monthSummary', () => {
  it('sums the EUR spent in cents', () => {
    const expenses = [
      expense(1, 1, '2026-10-06', '12.50', '631.04'),
      expense(2, 1, '2026-10-06', '0.05', '2.52'),
      expense(3, 2, '2026-10-05', '7', '353.38'),
    ];
    expect(sumCents([])).toBe(0);
    expect(sumCents(expenses)).toBe(1955);
    // 0.1 + 0.2 in floats is 0.30000000000000004; in cents it's exactly 30.
    const dimes = [expense(4, 1, '2026-10-06', '0.10', '5'), expense(5, 1, '2026-10-06', '0.20', '10')];
    expect(sumCents(dimes)).toBe(30);
  });

  it('adds up EUR spent per category, leaving out categories without expenses', () => {
    const spent = spentByCategory([
      expense(1, 1, '2026-10-06', '12.50', '631.04'),
      expense(2, 2, '2026-10-06', '3', '151.45'),
      expense(3, 1, '2026-10-05', '0.05', '2.52'),
    ]);
    expect([...spent]).toEqual([
      [1, 1255],
      [2, 300],
    ]);
    expect(spentByCategory([]).size).toBe(0);
  });

  it('groups by day in the order given, with each day’s EUR total', () => {
    const a = expense(1, 1, '2026-10-06', '12.50', '631.04');
    const b = expense(2, 2, '2026-10-05', '3', '151.45');
    const c = expense(3, 1, '2026-10-06', '0.05', '2.52');
    expect(groupByDay([a, b, c])).toEqual([
      { date: '2026-10-06', items: [a, c], totalCents: 1255 },
      { date: '2026-10-05', items: [b], totalCents: 300 },
    ]);
    expect(groupByDay([])).toEqual([]);
  });

  it('sums the planned amounts in cents', () => {
    const planned = (plannedEur: string, categoryId: number): Category => ({
      categoryId,
      techName: `category_${categoryId}`,
      displayName: `Category ${categoryId}`,
      sortOrder: categoryId,
      plannedEur,
      icon: null,
    });
    expect(plannedCents([])).toBe(0);
    // 120.50 + 0 + 0.10 + 0.20; in floats 0.1 + 0.2 isn't 0.3, in cents it's exactly 30.
    expect(plannedCents(['120.50', '0.00', '0.10', '0.20'].map(planned))).toBe(12080);
  });
});

describe('incomeCents', () => {
  const item = (amountEur: string, incomeId = 1): IncomeItem => ({
    incomeId,
    title: 'Salary',
    amountEur,
    addedBy: 'dimuch',
  });

  it("sums the month's income in integer cents", () => {
    expect(incomeCents([item('2500.00', 1), item('300.50', 2), item('0.01', 3)])).toBe(280051);
    expect(incomeCents([])).toBe(0);
    // In floats 0.1 + 0.2 isn't 0.3; in cents it's exactly 30.
    expect(incomeCents([item('0.10', 1), item('0.20', 2)])).toBe(30);
  });
});

/** A month's income as the API totals it: what was earned in one item, if any, and what was added to savings. */
const income = (earnedEur: string, addedToSavingsEur: string, incomeAfterSavingsEur: string): MonthIncome => ({
  items: earnedEur === '0.00' ? [] : [{ incomeId: 1, title: 'Salary', amountEur: earnedEur, addedBy: 'dimuch' }],
  earnedEur,
  addedToSavingsEur,
  incomeAfterSavingsEur,
});

describe('earnedText', () => {
  it.each([
    ['savings', income('14599.00', '4400.00', '10199.00'), '€14,599 earned − €4,400 to savings'],
    ['savings but no income', income('0.00', '100.50', '-100.50'), '€0 earned − €100.50 to savings'],
    ['no savings', income('14599.00', '0.00', '14599.00'), null],
  ])('with %s', (_case, month, expected) => {
    expect(earnedText(month)).toBe(expected);
  });
});

describe('incomeYearTotal', () => {
  const figures = (month: string, incomeEur: string, incomeAfterSavingsEur = incomeEur) => ({
    month,
    incomeEur,
    incomeAfterSavingsEur,
  });

  it('adds the earlier months to the month on screen, not to its own, older figure, each after savings', () => {
    const months = [
      figures('2026-09', '1000.00'),
      figures('2026-10', '500.50', '400.50'),
      figures('2026-11', '999.00'),
    ];
    // 1000 + 400.50 + 250.25
    expect(incomeYearTotal('2026-11', months, income('300.25', '50.00', '250.25'))).toEqual({
      title: 'Total 2026',
      amount: '€1,650.75',
      label: 'Total 2026, January to November, €1,650.75',
    });
  });

  it('starts again in January, which is named alone', () => {
    const months = [figures('2027-01', '10.00')];
    expect(incomeYearTotal('2027-01', months, income('2500.00', '0.00', '2500.00'))).toEqual({
      title: 'Total 2027',
      amount: '€2,500',
      label: 'Total 2027, January, €2,500',
    });
  });

  it('counts the earlier months when this one has no income, and is null when none has', () => {
    const nothing = income('0.00', '0.00', '0.00');
    const months = (october: string) => [figures('2026-10', october), figures('2026-11', '0.00')];
    expect(incomeYearTotal('2026-11', months('500.50'), nothing)?.amount).toBe('€500.50');
    expect(incomeYearTotal('2026-11', months('0.00'), nothing)).toBeNull();
  });

  it('shows a total below zero, and €0 when everything earned was saved', () => {
    expect(incomeYearTotal('2027-01', [], income('0.00', '100.00', '-100.00'))?.amount).toBe('−€100');
    expect(incomeYearTotal('2027-01', [], income('100.00', '100.00', '0.00'))?.amount).toBe('€0');
  });
});

describe('spendingFigures', () => {
  const category = (plannedEur: string, categoryId = 1): Category => ({
    categoryId,
    techName: `category_${categoryId}`,
    displayName: `Category ${categoryId}`,
    sortOrder: categoryId,
    plannedEur,
    icon: null,
  });

  it.each([
    {
      name: 'under plan',
      spent: 25050,
      categories: [category('600.00', 1), category('400.00', 2)],
      expected: {
        spent: '€250.50',
        budgeted: '€1,000',
        remaining: '€749.50',
        over: false,
        label: 'Spent €250.50, budgeted €1,000, remaining €749.50',
      },
    },
    {
      name: 'nothing spent',
      spent: 0,
      categories: [category('650.00')],
      expected: {
        spent: '€0',
        budgeted: '€650',
        remaining: '€650',
        over: false,
        label: 'Spent €0, budgeted €650, remaining €650',
      },
    },
    {
      name: 'over plan',
      spent: 100900,
      categories: [category('1000.00')],
      expected: {
        spent: '€1,009',
        budgeted: '€1,000',
        remaining: '−€9',
        over: true,
        label: 'Spent €1,009, budgeted €1,000, remaining −€9',
      },
    },
    {
      name: 'exactly on plan',
      spent: 100000,
      categories: [category('1000.00')],
      expected: {
        spent: '€1,000',
        budgeted: '€1,000',
        remaining: '€0',
        over: false,
        label: 'Spent €1,000, budgeted €1,000, remaining €0',
      },
    },
    {
      name: 'categories planned at €0',
      spent: 1200,
      categories: [category('0.00', 1), category('0.00', 2)],
      expected: {
        spent: '€12',
        budgeted: '€0',
        remaining: '−€12',
        over: true,
        label: 'Spent €12, budgeted €0, remaining −€12',
      },
    },
    {
      name: 'no budget',
      spent: 0,
      categories: [],
      expected: { spent: '€0', budgeted: 'Not set', remaining: '—', over: false, label: 'Spent €0, budget not set' },
    },
  ])('shows Spent, Budgeted and Remaining: $name', ({ spent, categories, expected }) => {
    expect(spendingFigures(spent, categories)).toEqual(expected);
  });
});

describe('expenseDays', () => {
  const groceries: Category = {
    categoryId: 1,
    techName: 'groceries',
    displayName: 'Groceries',
    sortOrder: 0,
    plannedEur: '300.00',
    icon: 'cart',
  };
  const eatingOut: Category = {
    categoryId: 2,
    techName: 'eating_out',
    displayName: 'Eating out',
    sortOrder: 1,
    plannedEur: '0.00',
    icon: null,
  };

  it('describes a named expense by its name, category and both amounts', () => {
    const market = { ...expense(7, 1, '2026-12-25', '28.72', '1449.87'), name: 'Market' };
    expect(expenseDays([market], [groceries, eatingOut])).toEqual([
      {
        date: '2026-12-25',
        totalCents: 2872,
        rows: [
          {
            expenseId: 7,
            techName: 'groceries',
            icon: 'cart',
            category: 'Groceries',
            amountCents: 2872,
            name: 'Market',
            detail: 'Groceries · ₴1,450',
            label: 'Market, Groceries, €28.72, ₴1,450',
          },
        ],
      },
    ]);
  });

  it('says the category once for an expense without a name', () => {
    const unnamed = { ...expense(8, 2, '2026-12-01', '12.00', '605.80'), name: '' };
    expect(expenseDays([unnamed], [groceries, eatingOut])).toEqual([
      {
        date: '2026-12-01',
        totalCents: 1200,
        rows: [
          {
            expenseId: 8,
            techName: 'eating_out',
            icon: null,
            category: 'Eating out',
            amountCents: 1200,
            name: 'Eating out',
            detail: '₴606',
            label: 'Eating out, €12, ₴606',
          },
        ],
      },
    ]);
  });

  /** Each day as [date, total in cents, expense ids]. */
  const outline = (expenses: Expense[]) =>
    expenseDays(expenses, [groceries, eatingOut]).map((day) => [
      day.date,
      day.totalCents,
      day.rows.map((row) => row.expenseId),
    ]);

  it('keeps the order given, across days and within one, and totals each day', () => {
    expect(
      outline([
        expense(5, 2, '2026-12-25', '1.10', '55'),
        expense(9, 1, '2026-12-25', '2.20', '111'),
        expense(3, 2, '2026-12-24', '3', '151'),
      ]),
    ).toEqual([
      ['2026-12-25', 330, [5, 9]],
      ['2026-12-24', 300, [3]],
    ]);
    expect(outline([])).toEqual([]);
  });

  it('leaves out an expense of a category the month lacks, so the days add up to the spent total', () => {
    const expenses = [
      expense(1, 1, '2026-12-25', '10.50', '530'),
      expense(2, 99, '2026-12-25', '7', '353'),
      // The only one of its day, so the day goes too.
      expense(4, 99, '2026-12-24', '8', '404'),
      expense(3, 2, '2026-12-23', '4.25', '214'),
    ];
    expect(outline(expenses)).toEqual([
      ['2026-12-25', 1050, [1]],
      ['2026-12-23', 425, [3]],
    ]);
    const spent = spentByCategory(expenses);
    // 10.50 + 4.25 = 14.75
    expect(spent.get(1)! + spent.get(2)!).toBe(1475);
  });
});
