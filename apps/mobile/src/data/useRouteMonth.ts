import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { kyivMonth } from '@/format';
import { parseMonthParam } from '@/linkParams';

const setMonth = (month: string) => router.setParams({ month });

/**
 * A month tab's 'YYYY-MM' month, kept in its route (`/budget?month=2026-11`) so other tabs can open it on a month. A
 * missing or malformed one is the current month in Kyiv, which is read once, so it doesn't move while the tab is open.
 */
export function useRouteMonth() {
  const params = useLocalSearchParams<{ month?: string | string[] }>();
  const [thisMonth] = useState(() => kyivMonth(new Date()));
  return { month: parseMonthParam(params.month) ?? thisMonth, thisMonth, setMonth };
}
