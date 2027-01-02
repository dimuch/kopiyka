import { eur, toCents } from '../money.js';

export interface ApiCategory {
  categoryId: number;
  displayName: string;
  plannedEur: string;
}

interface ExpenseAmount {
  categoryId: number;
  amountEur: string;
}

/** A month's income totals, as the API works them out. */
export interface ApiIncomeTotals {
  earnedEur: string;
  addedToSavingsEur: string;
  /** Earned − added to savings; may be negative. */
  incomeAfterSavingsEur: string;
}

/** The income totals as the tools answer with them. `total` is what the app shows as the month's income. */
export function incomeTotals({ earnedEur, addedToSavingsEur, incomeAfterSavingsEur }: ApiIncomeTotals) {
  return {
    earned: eur(toCents(earnedEur)),
    addedToSavings: eur(toCents(addedToSavingsEur)),
    total: eur(toCents(incomeAfterSavingsEur)),
  };
}

const sumCents = (amounts: ExpenseAmount[]) => amounts.reduce((total, { amountEur }) => total + toCents(amountEur), 0n);

/** A month's figures: `left` is planned − spent, `leftToPlan` is income after savings − planned. */
export function monthSummary(categories: ApiCategory[], expenses: ExpenseAmount[], income: ApiIncomeTotals) {
  const rows = categories.map(({ categoryId, displayName, plannedEur }) => {
    const ofCategory = expenses.filter((expense) => expense.categoryId === categoryId);
    return { categoryId, name: displayName, planned: toCents(plannedEur), spent: sumCents(ofCategory), ofCategory };
  });
  const planned = rows.reduce((total, row) => total + row.planned, 0n);
  const spent = rows.reduce((total, row) => total + row.spent, 0n);

  return {
    categories: rows.map((row) => ({
      categoryId: row.categoryId,
      name: row.name,
      planned: eur(row.planned),
      spent: eur(row.spent),
      left: eur(row.planned - row.spent),
      expenseCount: row.ofCategory.length,
    })),
    totals: { planned: eur(planned), spent: eur(spent), left: eur(planned - spent) },
    income: { ...incomeTotals(income), leftToPlan: eur(toCents(income.incomeAfterSavingsEur) - planned) },
  };
}
