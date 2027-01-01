import { ApiError } from '@/api/apiError';
import type { SavingsGoal } from '@/api/types';
import { NOTHING_TO_UNDO } from '@/data/monthEnded';
import { restoreGoal } from '@/data/savings';
import { setPendingUndo } from '@/data/undo';

/** Offers Undo for a goal just deleted, with its money or at €0, on the next screen with an Undo bar to gain focus. */
export function offerGoalUndo(ledgerId: number, goal: Pick<SavingsGoal, 'goalId' | 'name'>): void {
  setPendingUndo({
    message: `Deleted “${goal.name}”`,
    restore: () => restoreGoal(ledgerId, goal.goalId),
    refusedText: (err) => (err instanceof ApiError && err.code === 'not_found' ? NOTHING_TO_UNDO : null),
  });
}
