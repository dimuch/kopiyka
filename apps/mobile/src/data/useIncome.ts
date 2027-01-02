import { useCallback } from 'react';
import { api } from '@/api/client';
import type { MonthIncome } from '@/api/types';
import { useFocusLoad } from '@/data/useFocusLoad';

/**
 * A 'YYYY-MM' month's income items, oldest first, with its totals, reloaded whenever the screen comes into focus
 * (briefs 059, 150). `value` is null until this ledger and month have loaded; a failed refetch keeps it and sets
 * `error`.
 */
export function useIncome(ledgerId: number, month: string) {
  const load = useCallback(
    () => api<MonthIncome>(`/api/ledgers/${ledgerId}/months/${month}/income`),
    [ledgerId, month],
  );
  return useFocusLoad(`${ledgerId}/${month}`, load);
}
