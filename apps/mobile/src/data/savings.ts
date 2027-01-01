import { api } from '@/api/client';
import type { Currency } from '@/api/types';
import type { GoalFields } from '@/data/goalForm';

/** Adds a savings goal to the ledger (brief 139d). The reply isn't read: screens reload on focus. */
export async function addGoal(ledgerId: number, fields: GoalFields): Promise<void> {
  await api(`/api/ledgers/${ledgerId}/savings/goals`, { method: 'POST', body: fields });
}

/** Changes the given fields of any member's goal, in every month; the ones left out stay as they are. */
export async function editGoal(ledgerId: number, goalId: number, changes: Partial<GoalFields>): Promise<void> {
  await api(`/api/ledgers/${ledgerId}/savings/goals/${goalId}`, { method: 'PUT', body: changes });
}

/**
 * Deletes a goal. One whose balance isn't €0 takes `withMoney` (else 409 goal_not_empty): it then leaves every month with
 * its money.
 */
export async function deleteGoal(ledgerId: number, goalId: number, withMoney = false): Promise<void> {
  await api(`/api/ledgers/${ledgerId}/savings/goals/${goalId}${withMoney ? '?withMoney=true' : ''}`, {
    method: 'DELETE',
  });
}

/** Brings back a deleted goal (Undo) with its money and its expenses' link to it. */
export async function restoreGoal(ledgerId: number, goalId: number): Promise<void> {
  await api(`/api/ledgers/${ledgerId}/savings/goals/${goalId}/restore`, { method: 'POST' });
}

/** The POST/PUT body: only the entered side; the API prices the other at the date's NBU rate. */
export interface EntryInput {
  entryDate: string;
  note: string;
  amount: string;
  currency: Currency;
}

/** Adds money to a goal, or replaces entry `entryId` when given. */
export async function saveEntry(
  ledgerId: number,
  goalId: number,
  entryId: number | null,
  input: EntryInput,
): Promise<void> {
  const base = `/api/ledgers/${ledgerId}/savings`;
  if (entryId === null) await api(`${base}/goals/${goalId}/entries`, { method: 'POST', body: input });
  else await api(`${base}/entries/${entryId}`, { method: 'PUT', body: input });
}

/** Soft-deletes an entry, so it can still be restored (Undo). */
export async function deleteEntry(ledgerId: number, entryId: number): Promise<void> {
  await api(`/api/ledgers/${ledgerId}/savings/entries/${entryId}`, { method: 'DELETE' });
}

/** Brings back a soft-deleted entry (Undo), and its goal if that was deleted at €0 since. */
export async function restoreEntry(ledgerId: number, entryId: number): Promise<void> {
  await api(`/api/ledgers/${ledgerId}/savings/entries/${entryId}/restore`, { method: 'POST' });
}
