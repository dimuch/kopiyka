import type { GoalExpense, SavingsEntry, SavingsGoal, SavingsGoalEntries, SavingsMonth } from '@/api/types';
import type { HomeCard } from '@/components/HomeCards';
import { eur, monthName, toCents } from '@/format';

/**
 * What picks a goal's tile colour. From its id, so a rename keeps it. The id comes first because `categoryTile`'s hash
 * moves the hue by one degree per step of the last character: 'goal-1' and 'goal-2' would look the same.
 */
export function goalTileKey(goalId: number): string {
  return `${goalId}-goal`;
}

/** A goal an expense can be paid from. */
export interface GoalChoice {
  goal: SavingsGoal;
  deleted: boolean;
}

/** The goals an expense can be paid from: the live ones, then the one it already names if that was deleted since. */
export function goalChoices({ goals, deletedGoals }: SavingsMonth, storedId: number | null): GoalChoice[] {
  return [
    ...goals.map((goal) => ({ goal, deleted: false })),
    ...deletedGoals.filter((goal) => goal.goalId === storedId).map((goal) => ({ goal, deleted: true })),
  ];
}

/** The month's balances, and what was added and used in it, in integer cents. Goals deleted at €0 since count too. */
export function savingsTotals({ goals, deletedGoals }: SavingsMonth) {
  const sum = (field: 'balanceEur' | 'addedEur' | 'usedEur') =>
    [...goals, ...deletedGoals].reduce((total, goal) => total + toCents(goal[field]), 0);
  return { savedCents: sum('balanceEur'), addedCents: sum('addedEur'), usedCents: sum('usedEur') };
}

/** A balance in words: '€200', or '€20 short' below €0. Screens show the short one in `danger`. */
export function balanceText(cents: number): string {
  return cents < 0 ? `${eur(-cents)} short` : eur(cents);
}

/** '€50 added in October', '€300 used in October' or '€50 added, €300 used in October'. */
export function movedText(addedCents: number, usedCents: number, month: string): string {
  const added = `${eur(addedCents)} added`;
  const used = `${eur(usedCents)} used`;
  const moved = usedCents === 0 ? added : addedCents === 0 ? used : `${added}, ${used}`;
  return `${moved} in ${monthName(month)}`;
}

export interface GoalDay {
  date: string;
  expenses: GoalExpense[];
  entries: SavingsEntry[];
}

/** A goal's expenses and entries by date, newest day first, each list in the order given (the API sends newest first). */
export function movesByDay({ expenses, entries }: Pick<SavingsGoalEntries, 'expenses' | 'entries'>): GoalDay[] {
  const days = new Map<string, GoalDay>();
  const dayOf = (date: string) => {
    const day = days.get(date) ?? { date, expenses: [], entries: [] };
    days.set(date, day);
    return day;
  };
  for (const expense of expenses) dayOf(expense.expenseDate).expenses.push(expense);
  for (const entry of entries) dayOf(entry.entryDate).entries.push(entry);
  return [...days.values()].sort((left, right) => right.date.localeCompare(left.date));
}

/** What was saved by the month's end, or 'Not set' when no goal is left and none deleted since held money then. */
function savedText(savings: SavingsMonth): string {
  const { savedCents } = savingsTotals(savings);
  return savings.goals.length === 0 && savedCents === 0 ? 'Not set' : balanceText(savedCents);
}

/**
 * Home's Savings card: the total saved by the month's end. Not one of `moneyCards`, which the demo shows too.
 */
export function savingsCard({ value, error }: { value: SavingsMonth | null; error: boolean }): HomeCard {
  return {
    title: 'Savings',
    href: '/savings',
    icon: 'savings',
    figure: value && savedText(value),
    failed: error,
  };
}

/**
 * The expense's savings goal as the API takes it, or nothing when the choice is the stored one: an edit then keeps a goal
 * another member set meanwhile, or one deleted since. For a new expense the stored one is null.
 */
export function changedGoal(goalId: number | null, storedId: number | null): { savingsGoalId?: number | null } {
  return goalId === storedId ? {} : { savingsGoalId: goalId };
}
