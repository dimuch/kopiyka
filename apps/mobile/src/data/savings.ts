import { api } from '@/api/client';
import type { GoalFields } from '@/data/goalForm';

/** Adds a savings goal to the ledger (brief 139d). The reply isn't read: screens reload on focus. */
export async function addGoal(ledgerId: number, fields: GoalFields): Promise<void> {
  await api(`/api/ledgers/${ledgerId}/savings/goals`, { method: 'POST', body: fields });
}

/** Changes the given fields of any member's goal, in every month; the ones left out stay as they are. */
export async function editGoal(ledgerId: number, goalId: number, changes: Partial<GoalFields>): Promise<void> {
  await api(`/api/ledgers/${ledgerId}/savings/goals/${goalId}`, { method: 'PUT', body: changes });
}

/** Deletes a goal that holds no money (else 409 goal_not_empty); there's no Undo. */
export async function deleteGoal(ledgerId: number, goalId: number): Promise<void> {
  await api(`/api/ledgers/${ledgerId}/savings/goals/${goalId}`, { method: 'DELETE' });
}
