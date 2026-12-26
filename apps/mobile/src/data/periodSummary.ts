// Brief 089. How a period's figures read on screen; the server sends the facts.
import type { PeriodSummary, SavingsGoal, SummaryCategory } from '@/api/types';
import { eur, toCents } from '@/format';
import { budgetProgress } from './budgetProgress';
import { savingsTotals } from './savingsFigures';

/** '€20 over', '€30 under' or 'On plan', from spent − planned; `over` colours it. */
export function planGap({ plannedEur, spentEur }: SummaryCategory): { text: string; over: boolean } {
  const spent = toCents(spentEur);
  const planned = toCents(plannedEur);
  // "Over" as the Budget tab's progress bar has it, so both screens agree.
  const { state, overCents, leftCents } = budgetProgress(spent, planned);
  if (state === 'over') return { text: `${eur(overCents)} over`, over: true };
  return { text: spent === planned ? 'On plan' : `${eur(leftCents)} under`, over: false };
}

/** Nothing planned, spent, earned or saved: no categories (so no plans or spending), no income and no savings. */
export function isEmptySummary(summary: PeriodSummary): boolean {
  const { totals, categories } = summary;
  return categories.length === 0 && toCents(totals.incomeEur) === 0 && periodSavings(summary) === null;
}

/** What a period did to the ledger's savings (brief 139i), in integer cents. */
export interface PeriodSavings {
  /** Added less used; negative when more was used. */
  savedCents: number;
  /** What's left of the period's income once savings are set apart: left − saved. */
  freeCents: number;
}

/**
 * The period's savings, or null when no money was added or used in it: Statistics then shows nothing of savings. An
 * older API sends no goals, which is null too. Goals deleted since count.
 */
export function periodSavings({ totals, goals = [], deletedGoals = [] }: PeriodSummary): PeriodSavings | null {
  const { addedCents, usedCents } = savingsTotals({ goals, deletedGoals });
  // Not savedCents: €100 added and €100 used is €0 saved, in a period that had savings.
  if (addedCents === 0 && usedCents === 0) return null;
  // The period's own; `savingsTotals`' savedCents is what all goals hold.
  const savedCents = addedCents - usedCents;
  return { savedCents, freeCents: toCents(totals.leftEur) - savedCents };
}

/** Added less used, named so that the amount is never negative: 'Saved' €200, or 'Used from savings' €300. */
export function savedFigure(savedCents: number): { name: string; cents: number } {
  return { name: savedCents < 0 ? 'Used from savings' : 'Saved', cents: Math.abs(savedCents) };
}

/** A savings goal's figures over a period, in integer cents; its balance is at the period's end, and may be negative. */
export interface PeriodGoal {
  goalId: number;
  name: string;
  /** Deleted since, so it has no page. */
  deleted: boolean;
  addedCents: number;
  usedCents: number;
  balanceCents: number;
}

/** The summary's goals, also those that moved no money: the live ones, then those deleted since, oldest first. */
export function periodGoals({ goals = [], deletedGoals = [] }: PeriodSummary): PeriodGoal[] {
  const figures =
    (deleted: boolean) =>
    ({ goalId, name, addedEur, usedEur, balanceEur }: SavingsGoal): PeriodGoal => ({
      goalId,
      name,
      deleted,
      addedCents: toCents(addedEur),
      usedCents: toCents(usedEur),
      balanceCents: toCents(balanceEur),
    });
  return [...goals.map(figures(false)), ...deletedGoals.map(figures(true))];
}

/** A bar of Statistics' "Spent by category" chart (brief 134); `fill` is 0–1 of the track, 1 for the largest. */
export interface SpentBar {
  categoryId: number;
  name: string;
  techName: string;
  spentCents: number;
  fill: number;
}

/** The categories with spending > 0, in the summary's order (largest spent first), each measured against the largest. */
export function spentBars(categories: SummaryCategory[]): SpentBar[] {
  const spending = categories
    .map(({ categoryId, name, techName, spentEur }) => ({ categoryId, name, techName, spentCents: toCents(spentEur) }))
    .filter((category) => category.spentCents > 0);
  const largestCents = Math.max(...spending.map((category) => category.spentCents));
  return spending.map((category) => ({ ...category, fill: category.spentCents / largestCents }));
}

/** A bar of Statistics' "Added by goal" chart (brief 139i); `fill` as SpentBar's. */
export interface SavedBar extends PeriodGoal {
  fill: number;
}

/** The goals money was added to, largest first, each measured against the largest; together they're all that was added. */
export function savedBars(goals: PeriodGoal[]): SavedBar[] {
  const adding = goals.filter((goal) => goal.addedCents > 0).sort((left, right) => right.addedCents - left.addedCents);
  const largestCents = Math.max(...adding.map((goal) => goal.addedCents));
  return adding.map((goal) => ({ ...goal, fill: goal.addedCents / largestCents }));
}
