import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { monthStart } from '../dates.js';
import { centsToString, toCents } from '../money.js';
import { savedRows } from '../savings/goals.js';
import { addRows } from '../summary/periodRows.js';

/** The first 'YYYY-MM' month whose planned total may not exceed its income (brief 060), counted after savings (brief 150). */
export const INCOME_RULE_START = '2026-11';

/** A month's totals, its income after savings, or a change to them, in EUR cents. */
export interface MonthTotals {
  plannedCents: bigint;
  incomeCents: bigint;
}

/** A change the rule refused: it would leave planned `overCents` above an income of `incomeCents`, after savings. */
export interface OverIncome {
  overCents: bigint;
  incomeCents: bigint;
}

/**
 * Cents by which a change leaves `month`'s planned above its income; 0n when the rule lets it through: a month
 * before INCOME_RULE_START, a change that raises no planned amount and lowers no income (it moves toward the limit,
 * or changes nothing), or one that ends within income (equal is fine).
 */
export function overIncomeBy(month: string, before: MonthTotals, after: MonthTotals): bigint {
  if (month < INCOME_RULE_START) return 0n;
  if (after.plannedCents <= before.plannedCents && after.incomeCents >= before.incomeCents) return 0n;
  const over = after.plannedCents - after.incomeCents;
  return over > 0n ? over : 0n;
}

/** The 409 body, in euros: by how much, and the income the change would leave the month with (apps from 1.51.0 name it). */
export function overIncomeError({ overCents, incomeCents }: OverIncome): {
  error: 'over_income';
  overEur: string;
  incomeAfterSavingsEur: string;
} {
  return {
    error: 'over_income',
    overEur: centsToString(overCents),
    incomeAfterSavingsEur: centsToString(incomeCents),
  };
}

/**
 * Reads the month's planned total (category_budgets of live categories with a live row in the month's list) and
 * income after savings, applies `delta`, and returns the refusal or null. Runs inside a transaction whose first
 * statement was lockLedger, so the sums see every change committed before it, savings included: their writes take the
 * same lock. Those never call this: saving isn't refused, even when it takes the income below the plan.
 */
export async function checkIncome(
  conn: PoolConnection,
  ledgerId: number,
  month: string,
  delta: MonthTotals,
): Promise<OverIncome | null> {
  // Nothing the rule could refuse: no read needed.
  if (month < INCOME_RULE_START || (delta.plannedCents <= 0n && delta.incomeCents >= 0n)) return null;
  const first = monthStart(month);
  // category_months is joined directly, not through monthLists' inMonthList, so this module imports no categories
  // code. Both sums come back as '0.00' over no rows.
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT
       (SELECT COALESCE(SUM(b.planned_eur), 0)
          FROM category_budgets b
          JOIN categories c ON c.category_id = b.category_id AND c.ledger_id = ? AND c.deleted_at IS NULL
          JOIN category_months m ON m.category_id = b.category_id AND m.list_month = b.budget_month
                                AND m.deleted_at IS NULL
         WHERE b.budget_month = ?) AS planned_eur,
       (SELECT COALESCE(SUM(amount_eur), 0)
          FROM income_items
         WHERE ledger_id = ? AND income_month = ?) AS income_eur`,
    [ledgerId, first, ledgerId, first],
  );
  const addedCents = addRows(await savedRows(conn, ledgerId, first, first), 'added_eur');
  const before: MonthTotals = {
    plannedCents: toCents(rows[0]!.planned_eur),
    incomeCents: toCents(rows[0]!.income_eur) - addedCents,
  };
  const after: MonthTotals = {
    plannedCents: before.plannedCents + delta.plannedCents,
    incomeCents: before.incomeCents + delta.incomeCents,
  };
  const overCents = overIncomeBy(month, before, after);
  return overCents > 0n ? { overCents, incomeCents: after.incomeCents } : null;
}
