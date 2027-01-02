import { eur, toCents } from '@/format';

// The shapes the API's centsToString sends: '12.50', and for an income that savings took below zero '-12.50'.
const OVER_EUR = /^\d+\.\d{2}$/;
const INCOME_EUR = /^-?\d+\.\d{2}$/;

/**
 * What a screen says when the API refused a change because it would plan the month above its income after savings
 * (briefs 060, 150), naming the income the change would leave; null for any other code. It takes the error's code and
 * body, not the error, so it's testable without the client.
 */
export function overIncomeText(code: string, body: Record<string, unknown>): string | null {
  if (code !== 'over_income') return null;
  const { overEur, incomeAfterSavingsEur } = body;
  if (typeof overEur !== 'string' || !OVER_EUR.test(overEur)) return 'Planned would exceed income.';
  // An API before 1.51.0 doesn't send the income.
  const income =
    typeof incomeAfterSavingsEur === 'string' && INCOME_EUR.test(incomeAfterSavingsEur)
      ? ` (${eur(toCents(incomeAfterSavingsEur))})`
      : '';
  return `Planned would exceed income${income} by ${eur(toCents(overEur))}.`;
}
