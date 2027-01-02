import type { FastifyInstance } from 'fastify';
import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import type { AppDeps } from '../app.js';
import { NAME_IN_MONTH } from '../categories/monthLists.js';
import { monthStart } from '../dates.js';
import { centsToString } from '../money.js';
import { MonthString } from '../monthChecks.js';
import { goalsInPeriod, savedRows } from '../savings/goals.js';
import { addRows, incomeRows, spentRows } from './periodRows.js';

/**
 * What came in, went out and was saved, in EUR as decimal strings: over the period, or in one month of it ('0.00' when
 * nothing happened). Left, saved and the two after savings may be negative ('-12.50').
 */
interface SummaryFiguresDto {
  incomeEur: string;
  spentEur: string;
  /** Income − spent. Apps up to 1.48.0 take `savedEur` off this themselves, so it must not start counting savings. */
  leftEur: string;
  /** Added to savings goals less the expenses paid from them, which `spentEur` counts too. */
  savedEur: string;
  /** Income − added to savings (brief 150). */
  incomeAfterSavingsEur: string;
  /** Left − saved: what's free to spend, with expenses paid from a goal taken from savings instead (brief 150). */
  leftAfterSavingsEur: string;
}

/** The period's figures. */
export interface SummaryTotalsDto extends SummaryFiguresDto {
  plannedEur: string;
}

/** One month of the period. */
export interface SummaryMonthDto extends SummaryFiguresDto {
  /** 'YYYY-MM'. */
  month: string;
}

/** A category's figures over the period. */
export interface SummaryCategoryDto {
  categoryId: number;
  /** Its name in the period's last month. */
  name: string;
  /** Its stable tech name; the app picks the category's tile colour from it. */
  techName: string;
  plannedEur: string;
  spentEur: string;
}

const MAX_MONTHS = 24;

/** 'YYYY-MM' as a count of months since year 0, so months can be counted and stepped without dates. */
const monthIndex = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;

/** How many months `from…to` covers, both ends counted: 2026-01…2026-03 is 3. */
function monthSpan(from: string, to: string): number {
  return monthIndex(to) - monthIndex(from) + 1;
}

const PeriodQuery = z
  .object({
    from: MonthString,
    to: MonthString,
  })
  .refine((period) => period.from <= period.to, 'from must not be after to')
  .refine((period) => monthSpan(period.from, period.to) <= MAX_MONTHS, `at most ${MAX_MONTHS} months`);

/** -1, 0 or 1, for sorting by an amount. */
function compareCents(left: bigint, right: bigint): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

/** Every month `from…to`, oldest first. */
function periodMonths(from: string, to: string): string[] {
  // Arithmetic, not dates: 9999-12 has no next month to step to.
  return Array.from({ length: monthSpan(from, to) }, (_, offset) => {
    const index = monthIndex(from) + offset;
    return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
  });
}

/** The period's income, spent and saved rows, which its totals and its months both add up. */
interface PeriodRows {
  income: RowDataPacket[];
  spent: RowDataPacket[];
  saved: RowDataPacket[];
}

/** The figures of all the rows, or with `month` only of that month's. */
function figuresOf({ income, spent, saved }: PeriodRows, month?: string): SummaryFiguresDto {
  const incomeCents = addRows(income, 'income_eur', month);
  const spentCents = addRows(spent, 'spent_eur', month);
  const savedCents = addRows(saved, 'saved_eur', month);
  const leftCents = incomeCents - spentCents;
  return {
    incomeEur: centsToString(incomeCents),
    spentEur: centsToString(spentCents),
    leftEur: centsToString(leftCents),
    savedEur: centsToString(savedCents),
    incomeAfterSavingsEur: centsToString(incomeCents - addRows(saved, 'added_eur', month)),
    leftAfterSavingsEur: centsToString(leftCents - savedCents),
  };
}

/** The period's categories with their planned and spent figures, largest spent first. */
function categoryFigures(
  named: RowDataPacket[],
  planned: RowDataPacket[],
  spent: RowDataPacket[],
): SummaryCategoryDto[] {
  // Listed in a month of the period, or spent on there; the planned and spent rows already leave deleted data out.
  const inPeriod = new Set([...planned, ...spent].map((row) => row.category_id as number));
  const ofCategory = (rows: RowDataPacket[], categoryId: number) =>
    rows.filter((row) => row.category_id === categoryId);
  return named
    .filter((row) => inPeriod.has(row.category_id))
    .map((row) => ({
      categoryId: row.category_id as number,
      name: row.name as string,
      techName: row.tech_name as string,
      sortOrder: row.sort_order as number,
      plannedCents: addRows(ofCategory(planned, row.category_id), 'planned_eur'),
      spentCents: addRows(ofCategory(spent, row.category_id), 'spent_eur'),
    }))
    .sort(
      (left, right) =>
        compareCents(right.spentCents, left.spentCents) ||
        left.sortOrder - right.sortOrder ||
        left.categoryId - right.categoryId,
    )
    .map(({ categoryId, name, techName, plannedCents, spentCents }) => ({
      categoryId,
      name,
      techName,
      plannedEur: centsToString(plannedCents),
      spentEur: centsToString(spentCents),
    }));
}

/**
 * A period's totals for the open ledger, all members together (brief 089), read-only. Each figure uses the same rows
 * as its month endpoint: planned as `GET /categories` (a plan counts while its category is in the month's list),
 * spent as `GET /expenses`, income as `GET /months/:month/income`, savings goals as `GET /savings`. Deleted categories
 * and expenses never count; a deleted goal does, for what it moved or held.
 */
export async function summaryRoutes(app: FastifyInstance, { db }: AppDeps): Promise<void> {
  const guards = { preHandler: [app.requireAuth, app.requireLedger] };

  app.get('/api/ledgers/:id/summary', guards, async (req) => {
    const { from, to } = PeriodQuery.parse(req.query);
    const ledgerId = req.ledger!.ledgerId;
    const first = monthStart(from);
    const last = monthStart(to);

    const [planned] = await db.query<RowDataPacket[]>(
      `SELECT m.category_id, DATE_FORMAT(m.list_month, '%Y-%m') AS month, COALESCE(b.planned_eur, 0) AS planned_eur
         FROM category_months m
         JOIN categories c ON c.category_id = m.category_id
         LEFT JOIN category_budgets b ON b.category_id = m.category_id AND b.budget_month = m.list_month
        WHERE c.ledger_id = ? AND c.deleted_at IS NULL AND m.deleted_at IS NULL AND m.list_month BETWEEN ? AND ?`,
      [ledgerId, first, last],
    );
    const rows: PeriodRows = {
      income: await incomeRows(db, ledgerId, first, last),
      spent: await spentRows(db, ledgerId, first, last),
      saved: await savedRows(db, ledgerId, first, last),
    };
    const totals: SummaryTotalsDto = {
      ...figuresOf(rows),
      plannedEur: centsToString(addRows(planned, 'planned_eur')),
    };
    const months = periodMonths(from, to).map((month): SummaryMonthDto => ({ month, ...figuresOf(rows, month) }));
    const [named] = await db.query<RowDataPacket[]>(
      `SELECT c.category_id, ${NAME_IN_MONTH} AS name, c.tech_name, c.sort_order FROM categories c
        WHERE c.ledger_id = ? AND c.deleted_at IS NULL`,
      [last, ledgerId],
    );
    const categories = categoryFigures(named, planned, rows.spent);
    const { goals, deletedGoals } = await goalsInPeriod(db, ledgerId, first, last);
    return { totals, months, categories, goals, deletedGoals };
  });
}
