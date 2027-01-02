import { centsToInput } from '@/format';
import { monthIncomeCents, plannedKey, refuse, type StoreData } from './state';

/** A month's totals, or a change to them, in EUR cents (the API's `MonthTotals`). */
interface MonthTotals {
  plannedCents: number;
  incomeCents: number;
}

/** The month's planned total (listed rows only) and income total. Expenses never count. */
function monthTotals(data: StoreData, month: string): MonthTotals {
  const plannedCents = data.monthRows
    .filter((row) => row.month === month && row.removal === null)
    .reduce((sum, row) => sum + (data.planned.get(plannedKey(row.categoryId, month)) ?? 0), 0);
  return { plannedCents, incomeCents: monthIncomeCents(data, month) };
}

/**
 * Refuses a change that would leave the month planned above its income (brief 060, apps/api/src/income/limit.ts), with
 * the API's 409 body. Only a change that raises planned or lowers income can be refused, and ending level is fine. The
 * API's `INCOME_RULE_START` isn't here: every caller checks `month_ended` first, and no open month is before it.
 */
export function refuseOverIncome(data: StoreData, month: string, change: MonthTotals): void {
  if (change.plannedCents <= 0 && change.incomeCents >= 0) return;
  const before = monthTotals(data, month);
  const incomeCents = before.incomeCents + change.incomeCents;
  const overCents = before.plannedCents + change.plannedCents - incomeCents;
  if (overCents > 0) {
    // The demo has no savings, so its income after them is all of it.
    refuse(409, 'over_income', { overEur: centsToInput(overCents), incomeAfterSavingsEur: centsToInput(incomeCents) });
  }
}
