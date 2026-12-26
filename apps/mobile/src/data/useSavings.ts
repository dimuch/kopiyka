import { useCallback } from 'react';
import { api } from '@/api/client';
import type { SavingsMonth } from '@/api/types';
import { useFocusLoad } from '@/data/useFocusLoad';

/**
 * The ledger's savings goals with their figures for a 'YYYY-MM' month, reloaded whenever the screen comes into focus
 * (brief 139d). `value` is null until this ledger and month have loaded; a failed refetch keeps it and sets `error`.
 */
export function useSavings(ledgerId: number, month: string) {
  const load = useCallback(
    () => api<SavingsMonth>(`/api/ledgers/${ledgerId}/savings?month=${month}`),
    [ledgerId, month],
  );
  return useFocusLoad(`${ledgerId}/${month}`, load);
}
