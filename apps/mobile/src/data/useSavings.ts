import { useCallback } from 'react';
import { api } from '@/api/client';
import type { SavingsGoal } from '@/api/types';
import { useFocusLoad } from '@/data/useFocusLoad';

/**
 * The ledger's savings goals with their figures for a 'YYYY-MM' month, oldest first, reloaded whenever the screen comes
 * into focus (brief 139d). `goals` is null until this ledger and month have loaded; a failed refetch keeps them and
 * sets `error`.
 */
export function useSavings(ledgerId: number, month: string) {
  const load = useCallback(
    () => api<{ goals: SavingsGoal[] }>(`/api/ledgers/${ledgerId}/savings?month=${month}`).then(({ goals }) => goals),
    [ledgerId, month],
  );
  const { value, error, reload } = useFocusLoad(`${ledgerId}/${month}`, load);
  return { goals: value, error, reload };
}
