import type { FastifyInstance } from 'fastify';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import type { AppDeps } from '../app.js';
import { CATEGORY_ICONS } from '../categories/icons.js';
import { ROW_NAME } from '../categories/monthLists.js';
import { monthStart, nextMonthStart } from '../dates.js';
import { withTransaction } from '../db.js';
import { lockLedger } from '../ledgers/lock.js';
import { AMOUNT_RE, centsToString, type Currency, toCents } from '../money.js';
import { MonthParams } from '../monthChecks.js';
import { ENTRY_COLUMNS, toEntryDto } from './entryRoutes.js';
import {
  GOAL_BALANCE,
  GOAL_MOVES,
  GoalParams,
  loadGoal,
  type SavingsGoalBalanceDto,
  type SavingsGoalDto,
  toBalanceDto,
} from './goals.js';

/** A goal's figures for one month. */
export interface SavingsGoalMonthDto extends SavingsGoalBalanceDto {
  /** The month's own entries, without the starting amount: a decimal string. */
  addedEur: string;
  /** The month's own expenses paid from the goal: a decimal string >= 0. */
  usedEur: string;
}

/** An expense paid from a goal, as the goal's page lists it. */
export interface GoalExpenseDto {
  expenseId: number;
  expenseDate: string;
  name: string;
  categoryId: number;
  /** The category's name in the expense's month (brief 037). */
  categoryName: string;
  amountEur: string;
  amountUah: string;
  enteredCurrency: Currency;
}

function toGoalExpenseDto(row: RowDataPacket): GoalExpenseDto {
  return {
    expenseId: Number(row.expense_id),
    expenseDate: row.expense_date,
    name: row.name,
    categoryId: row.category_id,
    categoryName: row.category_name,
    amountEur: row.amount_eur,
    amountUah: row.amount_uah,
    enteredCurrency: row.entered_currency,
  };
}

const GoalBody = z.object({
  // 1–40 characters after trimming, like category names.
  name: z.string().trim().min(1).max(40),
  icon: z.enum(CATEGORY_ICONS).nullable(),
  // Money crosses the wire as decimal strings; most goals start at €0.
  starting: z.string().regex(AMOUNT_RE, 'expected an amount ≥ 0, 2 decimals at most'),
});

// A field left out stays as it is, so a rename can't write back a starting amount another member just changed.
const GoalEditBody = GoalBody.partial().refine(
  ({ name, icon, starting }) => name !== undefined || icon !== undefined || starting !== undefined,
  'expected a name, an icon or a starting amount',
);

/**
 * A ledger's savings goals (brief 139). Any member reads and writes any goal. A balance is worked out when read, never
 * stored. A goal isn't tied to a month, so an ended month locks only the entries dated in it (entryRoutes.ts).
 */
export async function savingsRoutes(app: FastifyInstance, { db, now }: AppDeps): Promise<void> {
  const guards = { preHandler: [app.requireAuth, app.requireLedger] };

  // Deleted goals come apart from the others, and only in a month they held money at the end of or moved any in: an app
  // that doesn't know of them (1.37.0 and earlier) would show one as a goal to edit.
  app.get('/api/ledgers/:id/savings', guards, async (req) => {
    const { month } = MonthParams.parse(req.query);
    const first = monthStart(month);
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT g.goal_id, g.name, g.icon, g.starting_eur, g.deleted_at, ${GOAL_BALANCE} AS balance_eur,
              COALESCE(SUM(CASE WHEN m.moved_on >= ? THEN m.added_eur END), 0) AS added_eur,
              COALESCE(SUM(CASE WHEN m.moved_on >= ? THEN m.used_eur END), 0) AS used_eur
         FROM savings_goals g LEFT JOIN ${GOAL_MOVES} m ON m.goal_id = g.goal_id AND m.moved_on < ?
        WHERE g.ledger_id = ?
        GROUP BY g.goal_id
       HAVING g.deleted_at IS NULL OR balance_eur <> 0 OR MAX(m.moved_on) >= ?
        ORDER BY g.goal_id`,
      [first, first, nextMonthStart(month), req.ledger!.ledgerId, first],
    );
    const inList = (deleted: boolean): SavingsGoalMonthDto[] =>
      rows
        .filter((row) => (row.deleted_at !== null) === deleted)
        .map((row) => ({ ...toBalanceDto(row), addedEur: row.added_eur, usedEur: row.used_eur }));
    return { goals: inList(false), deletedGoals: inList(true) };
  });

  app.post('/api/ledgers/:id/savings/goals', guards, async (req, reply) => {
    const { name, icon, starting } = GoalBody.parse(req.body);
    const startingEur = centsToString(toCents(starting));
    const [res] = await db.query<ResultSetHeader>(
      'INSERT INTO savings_goals (ledger_id, name, icon, starting_eur) VALUES (?, ?, ?, ?)',
      [req.ledger!.ledgerId, name, icon, startingEur],
    );
    const dto: SavingsGoalDto = { goalId: res.insertId, name, icon, startingEur };
    return reply.code(201).send(dto);
  });

  app.get('/api/ledgers/:id/savings/goals/:goalId', guards, async (req, reply) => {
    const { goalId } = GoalParams.parse(req.params);
    const goal = await loadGoal(db, req.ledger!.ledgerId, goalId);
    if (!goal) return reply.code(404).send({ error: 'not_found' });
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT ${ENTRY_COLUMNS} FROM savings_entries
        WHERE goal_id = ? AND deleted_at IS NULL
        ORDER BY entry_date DESC, entry_id DESC`,
      [goalId],
    );
    const [expenses] = await db.query<RowDataPacket[]>(
      `SELECT e.expense_id, e.expense_date, e.name, e.category_id, ${ROW_NAME} AS category_name,
              e.amount_eur, e.amount_uah, e.entered_currency
         FROM expenses e
         JOIN categories c ON c.category_id = e.category_id
         LEFT JOIN category_months m ON m.category_id = e.category_id
                                    AND m.list_month = DATE_FORMAT(e.expense_date, '%Y-%m-01')
        WHERE e.savings_goal_id = ? AND e.deleted_at IS NULL
        ORDER BY e.expense_date DESC, e.created_at DESC, e.expense_id DESC`,
      [goalId],
    );
    return { ...goal, entries: rows.map(toEntryDto), expenses: expenses.map(toGoalExpenseDto) };
  });

  // Under the ledger's lock, so a starting amount can't land between a deletion's balance check and its write.
  app.put('/api/ledgers/:id/savings/goals/:goalId', guards, async (req, reply) => {
    const { goalId } = GoalParams.parse(req.params);
    const { name, icon, starting } = GoalEditBody.parse(req.body);
    const ledgerId = req.ledger!.ledgerId;
    const found = await withTransaction(db, async (conn) => {
      await lockLedger(conn, ledgerId);
      // Null is a value for the icon (the letter), so it can't also mean "left out" as it does for the other two.
      const [res] = await conn.query<ResultSetHeader>(
        `UPDATE savings_goals
            SET name = COALESCE(?, name), icon = IF(?, ?, icon), starting_eur = COALESCE(?, starting_eur)
          WHERE goal_id = ? AND ledger_id = ? AND deleted_at IS NULL`,
        [name ?? null, icon !== undefined, icon ?? null, starting ?? null, goalId, ledgerId],
      );
      // Rows matched, not rows changed: saving a goal unchanged is found too.
      return res.affectedRows === 1;
    });
    return found ? reply.code(204).send() : reply.code(404).send({ error: 'not_found' });
  });

  // Only at exactly €0. The row, its entries and its expenses stay, for past figures.
  app.delete('/api/ledgers/:id/savings/goals/:goalId', guards, async (req, reply) => {
    const { goalId } = GoalParams.parse(req.params);
    const ledgerId = req.ledger!.ledgerId;
    const refused = await withTransaction(db, async (conn) => {
      await lockLedger(conn, ledgerId);
      const goal = await loadGoal(conn, ledgerId, goalId);
      if (!goal) return 'not_found';
      if (toCents(goal.balanceEur) !== 0n) return 'goal_not_empty';
      await conn.query('UPDATE savings_goals SET deleted_at = ? WHERE goal_id = ?', [now(), goalId]);
      return null;
    });
    if (refused) return reply.code(refused === 'not_found' ? 404 : 409).send({ error: refused });
    return reply.code(204).send();
  });
}
