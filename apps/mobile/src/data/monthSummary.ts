import type { Category, Expense, IncomeItem, MonthIncome, SummaryMonth } from '@/api/types';
import { eur, monthName, toCents, uah } from '@/format';

/** The EUR spent over `expenses`, in integer cents. */
export function sumCents(expenses: Expense[]): number {
  return expenses.reduce((sum, expense) => sum + toCents(expense.amountEur), 0);
}

/** The month's planned EUR over `categories`, in integer cents. */
export function plannedCents(categories: Category[]): number {
  return categories.reduce((sum, category) => sum + toCents(category.plannedEur), 0);
}

/**
 * Spent, Budgeted and Remaining (Budgeted − Spent), in the Budget card's order (briefs 107, 112): the month's on the
 * Expenses card, or one category's on its page (brief 147). A month without categories has no budget; otherwise its plan
 * is the sum of theirs, €0 plans included. `over` colours Remaining.
 */
export function spendingFigures(
  spentCents: number,
  categories: Category[],
): { spent: string; budgeted: string; remaining: string; over: boolean; label: string } {
  const spent = eur(spentCents);
  if (categories.length === 0) {
    return { spent, budgeted: 'Not set', remaining: '—', over: false, label: `Spent ${spent}, budget not set` };
  }
  const budgetedCents = plannedCents(categories);
  const remainingCents = budgetedCents - spentCents;
  const remaining = eur(remainingCents);
  const budgeted = eur(budgetedCents);
  return {
    spent,
    budgeted,
    remaining,
    over: remainingCents < 0,
    label: `Spent ${spent}, budgeted ${budgeted}, remaining ${remaining}`,
  };
}

/** The month's income over `items`, in integer cents. */
export function incomeCents(items: IncomeItem[]): number {
  return items.reduce((sum, item) => sum + toCents(item.amountEur), 0);
}

/**
 * Why a month's income is lower than its items add up to, '€14,599 earned − €4,400 to savings' (brief 150), or null when
 * nothing was added to savings.
 */
export function earnedText({ earnedEur, addedToSavingsEur }: MonthIncome): string | null {
  const addedCents = toCents(addedToSavingsEur);
  return addedCents === 0 ? null : `${eur(toCents(earnedEur))} earned − ${eur(addedCents)} to savings`;
}

/**
 * The Income tab's year row (brief 138): the ledger's income after savings from January through `month`, or null when
 * nothing came in or was saved. `income` is the month's own as the screen shows it, so its figure in `yearMonths` is
 * ignored: that way the row and the month's total always agree.
 */
export function incomeYearTotal(
  month: string,
  yearMonths: Pick<SummaryMonth, 'month' | 'incomeEur' | 'incomeAfterSavingsEur'>[],
  income: MonthIncome,
): { title: string; amount: string; label: string } | null {
  const earlier = yearMonths.filter((candidate) => candidate.month < month);
  const totalCents = earlier.reduce(
    (sum, { incomeAfterSavingsEur }) => sum + toCents(incomeAfterSavingsEur),
    toCents(income.incomeAfterSavingsEur),
  );
  const earned = [income.earnedEur, ...earlier.map(({ incomeEur }) => incomeEur)].some((amount) => toCents(amount) > 0);
  if (!earned && totalCents === 0) return null;
  const title = `Total ${month.slice(0, 4)}`;
  const amount = eur(totalCents);
  const months = month.endsWith('-01') ? 'January' : `January to ${monthName(month)}`;
  return { title, amount, label: `${title}, ${months}, ${amount}` };
}

/** '0 expenses', '1 expense', '23 expenses'. */
export function expenseCount(count: number): string {
  return `${count} ${count === 1 ? 'expense' : 'expenses'}`;
}

/** EUR cents spent per category id; categories without expenses are absent. */
export function spentByCategory(expenses: Expense[]): Map<number, number> {
  const spent = new Map<number, number>();
  for (const expense of expenses)
    spent.set(expense.categoryId, (spent.get(expense.categoryId) ?? 0) + toCents(expense.amountEur));
  return spent;
}

export interface Day {
  date: string;
  items: Expense[];
  /** EUR cents. */
  totalCents: number;
}

/** Expenses grouped by `expenseDate`, days and items in the order given (the API sends newest first). */
export function groupByDay(expenses: Expense[]): Day[] {
  const byDay = new Map<string, Expense[]>();
  for (const expense of expenses) {
    const items = byDay.get(expense.expenseDate);
    if (items) items.push(expense);
    else byDay.set(expense.expenseDate, [expense]);
  }
  return [...byDay].map(([date, items]) => ({ date, items, totalCents: sumCents(items) }));
}

/** An expense as a row of the Expenses tab's list (brief 143). */
export interface ExpenseRow {
  expenseId: number;
  /** The category's, for the tile: its colour, icon and letter. */
  techName: string;
  icon: string | null;
  category: string;
  amountCents: number;
  /** The expense's name, or its category's when it has none. */
  name: string;
  /** 'Groceries · ₴1,450', or only the amount when `name` already says the category. */
  detail: string;
  /** What a screen reader says for the whole row. */
  label: string;
}

/** A day of the Expenses tab's list (brief 144). */
export interface ExpenseDay {
  date: string;
  /** EUR cents. */
  totalCents: number;
  rows: ExpenseRow[];
}

/**
 * The month's expenses as rows by day, days and rows in the order given (the API sends newest first). An expense whose
 * category isn't in `categories` is left out: the two come from separate requests, so another member's change can land
 * between them. The category rows skip it too, so the days still add up to the same spent total, and the next load puts
 * it right.
 */
export function expenseDays(expenses: Expense[], categories: Category[]): ExpenseDay[] {
  const byId = new Map(categories.map((category) => [category.categoryId, category]));
  return groupByDay(expenses).flatMap(({ date, items }) => {
    const rows = items.flatMap((expense) => {
      const category = byId.get(expense.categoryId);
      return category ? toRow(expense, category) : [];
    });
    if (rows.length === 0) return [];
    return { date, totalCents: rows.reduce((sum, row) => sum + row.amountCents, 0), rows };
  });
}

function toRow(expense: Expense, { techName, icon, displayName }: Category): ExpenseRow {
  const amountCents = toCents(expense.amountEur);
  const amountUah = uah(toCents(expense.amountUah));
  const name = expense.name || displayName;
  const category = expense.name ? [displayName] : [];
  return {
    expenseId: expense.expenseId,
    techName,
    icon,
    category: displayName,
    amountCents,
    name,
    detail: [...category, amountUah].join(' · '),
    label: [name, ...category, eur(amountCents), amountUah].join(', '),
  };
}
