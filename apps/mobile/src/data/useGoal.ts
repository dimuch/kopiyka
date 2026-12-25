import { useCallback } from 'react';
import { ApiError } from '@/api/apiError';
import { api } from '@/api/client';
import type { SavingsGoalEntries } from '@/api/types';
import { useFocusLoad } from '@/data/useFocusLoad';

/** A loaded goal; `goal` is null when it was deleted, or never was in this ledger. */
export interface LoadedGoal {
  goal: SavingsGoalEntries | null;
}

/**
 * A savings goal with all its entries, newest first, reloaded whenever the screen comes into focus (brief 139e).
 * `value` is null until it has loaded; a failed refetch keeps it and sets `error`. A goal that's gone isn't an error:
 * trying again can't help.
 */
export function useGoal(ledgerId: number, goalId: number) {
  const load = useCallback(
    () =>
      api<SavingsGoalEntries>(`/api/ledgers/${ledgerId}/savings/goals/${goalId}`).then(
        (goal): LoadedGoal => ({ goal }),
        (err: unknown): LoadedGoal => {
          if (err instanceof ApiError && err.code === 'not_found') return { goal: null };
          throw err;
        },
      ),
    [ledgerId, goalId],
  );
  return useFocusLoad(`${ledgerId}/${goalId}`, load);
}
