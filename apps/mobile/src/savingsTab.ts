import type { Href } from 'expo-router';

/** The Savings tab on a 'YYYY-MM' month: where a goal's page and the savings forms go back to. Null: the current one. */
export function savingsTab(month: string | null): Href {
  return month ? { pathname: '/savings', params: { month } } : '/savings';
}
