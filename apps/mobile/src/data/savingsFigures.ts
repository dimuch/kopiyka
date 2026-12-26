import type { SavingsEntry, SavingsGoal } from '@/api/types';
import type { HomeCard } from '@/components/HomeCards';
import { eur, monthName, toCents } from '@/format';

/**
 * What picks a goal's tile colour. From its id, so a rename keeps it. The id comes first because `categoryTile`'s hash
 * moves the hue by one degree per step of the last character: 'goal-1' and 'goal-2' would look the same.
 */
export function goalTileKey(goalId: number): string {
  return `${goalId}-goal`;
}

/** The goals' balances and what was added to them in the month, in integer cents. */
export function savingsTotals(goals: SavingsGoal[]): { savedCents: number; addedCents: number } {
  return {
    savedCents: goals.reduce((sum, goal) => sum + toCents(goal.balanceEur), 0),
    addedCents: goals.reduce((sum, goal) => sum + toCents(goal.addedEur), 0),
  };
}

/** A balance in words: '€200', or '€20 short' below €0. Screens show the short one in `danger`. */
export function balanceText(cents: number): string {
  return cents < 0 ? `${eur(-cents)} short` : eur(cents);
}

/** '€50 added in October'. */
export function addedText(addedCents: number, month: string): string {
  return `${eur(addedCents)} added in ${monthName(month)}`;
}

/** Entries grouped by date, days and entries in the order given (the API sends newest first). */
export function entriesByDay(entries: SavingsEntry[]): { date: string; entries: SavingsEntry[] }[] {
  const byDay = new Map<string, SavingsEntry[]>();
  for (const entry of entries) {
    const day = byDay.get(entry.entryDate);
    if (day) day.push(entry);
    else byDay.set(entry.entryDate, [entry]);
  }
  return [...byDay].map(([date, dayEntries]) => ({ date, entries: dayEntries }));
}

/** Home's Savings card: the total saved now. Not one of `moneyCards`, which the demo shows too. */
export function savingsCard({ goals, error }: { goals: SavingsGoal[] | null; error: boolean }): HomeCard {
  return {
    title: 'Savings',
    href: '/savings',
    icon: 'savings',
    figure: !goals ? null : goals.length === 0 ? 'Not set' : balanceText(savingsTotals(goals).savedCents),
    failed: error,
  };
}
