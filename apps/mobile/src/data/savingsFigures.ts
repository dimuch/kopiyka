import type { SavingsEntry, SavingsMonth } from '@/api/types';
import type { HomeCard } from '@/components/HomeCards';
import { eur, monthName, toCents } from '@/format';

/**
 * What picks a goal's tile colour. From its id, so a rename keeps it. The id comes first because `categoryTile`'s hash
 * moves the hue by one degree per step of the last character: 'goal-1' and 'goal-2' would look the same.
 */
export function goalTileKey(goalId: number): string {
  return `${goalId}-goal`;
}

/** The month's balances, and what was added and used in it, in integer cents. Goals deleted since count too. */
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
export function savingsCard({ value, error }: { value: SavingsMonth | null; error: boolean }): HomeCard {
  return {
    title: 'Savings',
    href: '/savings',
    icon: 'savings',
    figure: !value ? null : value.goals.length === 0 ? 'Not set' : balanceText(savingsTotals(value).savedCents),
    failed: error,
  };
}
