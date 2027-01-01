import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import type { AppDeps } from '../app.js';
import { monthOf, monthStart, nextMonthStart, previousMonthStart } from '../dates.js';
import { type Db, withTransaction } from '../db.js';
import { inMonthList } from '../categories/monthLists.js';
import { lockLedger } from '../ledgers/lock.js';
import { isPositiveAmount } from '../money.js';
import { checkMonthOpen, MonthString } from '../monthChecks.js';
import { type PricedAmount, priceAtDate } from '../rates/pricing.js';
import { RateDate } from '../rates/service.js';
import { GOAL_IS_GONE, loadGoal, restoreGoalsWithMoney } from '../savings/goals.js';
import { rankNames } from './nameSuggestions.js';
import { findRepeat } from './repeatCall.js';

export interface ExpenseDto {
  expenseId: number;
  categoryId: number;
  expenseDate: string;
  name: string;
  /** Decimal strings, exactly as stored: '12.50', '631.04', '50.4830'. */
  amountEur: string;
  amountUah: string;
  eurUahRate: string;
  enteredCurrency: 'EUR' | 'UAH';
  /**
   * The savings goal it was paid from, deleted since or not (brief 139f); null when none, or when the goal was deleted
   * with its money (brief 145).
   */
  savingsGoalId: number | null;
  createdBy: number;
  createdAt: string;
  updatedAt: string;
}

// The link to a goal deleted with its money is hidden here but stays stored, so the goal's restore brings it back.
const EXPENSE_COLUMNS = `e.expense_id, e.category_id, e.expense_date, e.name, e.amount_eur, e.amount_uah,
  e.eur_uah_rate, e.entered_currency, e.created_by, e.created_at, e.updated_at,
  (SELECT g.goal_id FROM savings_goals g
    WHERE g.goal_id = e.savings_goal_id AND NOT ${GOAL_IS_GONE}) AS savings_goal_id`;

function toDto(row: RowDataPacket): ExpenseDto {
  return {
    expenseId: Number(row.expense_id),
    categoryId: row.category_id,
    expenseDate: row.expense_date,
    name: row.name,
    amountEur: row.amount_eur,
    amountUah: row.amount_uah,
    eurUahRate: row.eur_uah_rate,
    enteredCurrency: row.entered_currency,
    savingsGoalId: row.savings_goal_id,
    createdBy: row.created_by,
    createdAt: (row.created_at as Date).toISOString(),
    updatedAt: (row.updated_at as Date).toISOString(),
  };
}

const ExpenseBody = z.object({
  categoryId: z.number().int().positive(),
  expenseDate: RateDate,
  name: z.string().trim().max(200).default(''),
  // A string keeps the cents exact; numbers like 12.5 are accepted too.
  amount: z
    .union([z.string(), z.number()])
    .transform(String)
    .refine(isPositiveAmount, 'expected a positive amount with at most 2 decimals'),
  currency: z.enum(['EUR', 'UAH']),
  // Null for none. Left out, an edit keeps the goal: older apps and the Claude connector don't know of it.
  savingsGoalId: z.number().int().positive().nullable().optional(),
});
type ExpenseInput = z.infer<typeof ExpenseBody>;

const ExpenseParams = z.object({ expenseId: z.coerce.number().int().positive() });

/** Inserts a priced expense entered by `userId` at `at`, and returns its id. */
async function insertExpense(
  conn: PoolConnection,
  input: ExpenseInput,
  priced: PricedAmount,
  userId: number,
  at: Date,
): Promise<number> {
  const [res] = await conn.query<ResultSetHeader>(
    `INSERT INTO expenses (category_id, expense_date, name, amount_eur, amount_uah, eur_uah_rate,
                           entered_currency, savings_goal_id, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.categoryId,
      input.expenseDate,
      input.name,
      priced.amountEur,
      priced.amountUah,
      priced.rate,
      input.currency,
      input.savingsGoalId ?? null,
      userId,
      at,
      at,
    ],
  );
  return res.insertId;
}

const MonthQuery = z.object({
  month: MonthString,
  categoryId: z.coerce.number().int().positive().optional(),
});

const NamesQuery = z.object({
  categoryId: z.coerce.number().int().positive(),
  month: MonthString,
});

export async function expenseRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  const { db, now } = deps;
  const guards = { preHandler: [app.requireAuth, app.requireLedger] };

  /**
   * Replies 400 and returns false unless the category is a live (not deleted) one in this ledger and in the list of
   * the expense date's month.
   */
  async function checkCategory(
    req: FastifyRequest,
    reply: FastifyReply,
    categoryId: number,
    expenseDate: string,
  ): Promise<boolean> {
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT ${inMonthList('?')} AS in_month FROM categories c
        WHERE c.category_id = ? AND c.ledger_id = ? AND c.deleted_at IS NULL`,
      [expenseDate, categoryId, req.ledger!.ledgerId],
    );
    if (rows[0]?.in_month) return true;
    reply.code(400).send({ error: rows.length ? 'category_not_in_month' : 'unknown_category' });
    return false;
  }

  const price = (req: FastifyRequest, reply: FastifyReply, { expenseDate, amount, currency }: ExpenseInput) =>
    priceAtDate(deps, req, reply, { date: expenseDate, amount, currency }, 'expense');

  /** An expense of this ledger: a live one, or with `deleted` a soft-deleted one (for its restore). */
  async function loadExpense(
    conn: Db | PoolConnection,
    ledgerId: number,
    expenseId: number,
    deleted = false,
  ): Promise<ExpenseDto | null> {
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT ${EXPENSE_COLUMNS} FROM expenses e JOIN categories c ON c.category_id = e.category_id
        WHERE e.expense_id = ? AND c.ledger_id = ? AND e.deleted_at IS ${deleted ? 'NOT ' : ''}NULL`,
      [expenseId, ledgerId],
    );
    return rows[0] ? toDto(rows[0]) : null;
  }

  /** Whether an expense may name the goal: none, the one it names `already` even if deleted at €0 since, or a live one. */
  const canPayFrom = async (
    conn: Db | PoolConnection,
    ledgerId: number,
    goalId: number | null,
    already: number | null = null,
  ) => goalId === null || goalId === already || (await loadGoal(conn, ledgerId, goalId)) !== null;

  app.get('/api/ledgers/:id/expenses', guards, async (req) => {
    const { month, categoryId } = MonthQuery.parse(req.query);
    const first = monthStart(month);
    const next = nextMonthStart(month);
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT ${EXPENSE_COLUMNS} FROM expenses e JOIN categories c ON c.category_id = e.category_id
        WHERE c.ledger_id = ? AND c.deleted_at IS NULL AND e.deleted_at IS NULL
          AND e.expense_date >= ? AND e.expense_date < ?
          ${categoryId ? 'AND e.category_id = ?' : ''}
        ORDER BY e.expense_date DESC, e.created_at DESC, e.expense_id DESC`,
      [req.ledger!.ledgerId, first, next, ...(categoryId ? [categoryId] : [])],
    );
    return { expenses: rows.map(toDto) };
  });

  // Name suggestions for the expense form (brief 108). The month before is included so the list isn't empty early in
  // a month. A category of another ledger simply has no rows here.
  app.get('/api/ledgers/:id/expenses/names', guards, async (req) => {
    const { categoryId, month } = NamesQuery.parse(req.query);
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT e.name, e.expense_date FROM expenses e JOIN categories c ON c.category_id = e.category_id
        WHERE c.ledger_id = ? AND c.deleted_at IS NULL AND e.deleted_at IS NULL AND e.category_id = ?
          AND e.expense_date >= ? AND e.expense_date < ?
        ORDER BY e.expense_date DESC, e.created_at DESC, e.expense_id DESC`,
      [req.ledger!.ledgerId, categoryId, previousMonthStart(month), nextMonthStart(month)],
    );
    return { names: rankNames(rows.map((row) => ({ name: row.name, expenseDate: row.expense_date }))) };
  });

  app.get('/api/ledgers/:id/expenses/:expenseId', guards, async (req, reply) => {
    const { expenseId } = ExpenseParams.parse(req.params);
    const expense = await loadExpense(db, req.ledger!.ledgerId, expenseId);
    if (!expense) return reply.code(404).send({ error: 'not_found' });
    return expense;
  });

  // An ended month is read-only (briefs 028, 041), so it's refused before anything is read or priced. The goal is looked
  // up before the rate, so an unknown one costs no NBU call, and again under the lock its deletion takes too.
  app.post('/api/ledgers/:id/expenses', guards, async (req, reply) => {
    const input = ExpenseBody.parse(req.body);
    if (!checkMonthOpen(reply, now(), monthOf(input.expenseDate))) return reply;
    if (!(await checkCategory(req, reply, input.categoryId, input.expenseDate))) return reply;
    const ledgerId = req.ledger!.ledgerId;
    const goalId = input.savingsGoalId ?? null;
    if (!(await canPayFrom(db, ledgerId, goalId))) return reply.code(400).send({ error: 'unknown_goal' });
    const priced = await price(req, reply, input);
    if (!priced) return reply;

    const at = now();
    const saved = await withTransaction(db, async (conn) => {
      await lockLedger(conn, ledgerId);
      if (!(await canPayFrom(conn, ledgerId, goalId))) return null;
      // Only a connector's call: the app has no retries, and two identical coffees there are two coffees.
      const repeatId = req.auth!.apiTokenScope
        ? await findRepeat(
            conn,
            ledgerId,
            {
              userId: req.auth!.userId,
              categoryId: input.categoryId,
              expenseDate: input.expenseDate,
              name: input.name,
              currency: input.currency,
              amountEur: priced.amountEur,
              amountUah: priced.amountUah,
            },
            at,
          )
        : null;
      if (repeatId) return { expenseId: repeatId, alreadySaved: true };
      return { expenseId: await insertExpense(conn, input, priced, req.auth!.userId, at), alreadySaved: false };
    });
    if (!saved) return reply.code(400).send({ error: 'unknown_goal' });
    const expense = await loadExpense(db, ledgerId, saved.expenseId);
    return saved.alreadySaved
      ? reply.code(200).send({ ...expense, alreadySaved: true })
      : reply.code(201).send(expense);
  });

  app.put('/api/ledgers/:id/expenses/:expenseId', guards, async (req, reply) => {
    const { expenseId } = ExpenseParams.parse(req.params);
    const input = ExpenseBody.parse(req.body);
    const ledgerId = req.ledger!.ledgerId;
    const current = await loadExpense(db, ledgerId, expenseId);
    if (!current) return reply.code(404).send({ error: 'not_found' });
    // Both ends: an expense can neither change inside an ended month nor move into or out of one.
    const at = now();
    if (!checkMonthOpen(reply, at, monthOf(current.expenseDate), monthOf(input.expenseDate))) return reply;
    if (!(await checkCategory(req, reply, input.categoryId, input.expenseDate))) return reply;
    const goalId = input.savingsGoalId ?? null;
    if (!(await canPayFrom(db, ledgerId, goalId, current.savingsGoalId)))
      return reply.code(400).send({ error: 'unknown_goal' });
    const priced = await price(req, reply, input);
    if (!priced) return reply;

    // Read again under the lock: while the rate was being fetched, the expense or the goal can have been deleted, or
    // another member can have changed the expense's goal.
    const saved = await withTransaction(db, async (conn) => {
      await lockLedger(conn, ledgerId);
      const stored = await loadExpense(conn, ledgerId, expenseId);
      if (!stored) return 'not_found';
      if (!(await canPayFrom(conn, ledgerId, goalId, stored.savingsGoalId))) return 'unknown_goal';
      // Left out, the goal stays as stored, not as read: a link to a goal deleted with its money reads as null.
      await conn.query(
        `UPDATE expenses
            SET category_id = ?, expense_date = ?, name = ?, amount_eur = ?, amount_uah = ?, eur_uah_rate = ?,
                entered_currency = ?, savings_goal_id = IF(?, ?, savings_goal_id), updated_at = ?
          WHERE expense_id = ?`,
        [
          input.categoryId,
          input.expenseDate,
          input.name,
          priced.amountEur,
          priced.amountUah,
          priced.rate,
          input.currency,
          input.savingsGoalId !== undefined,
          goalId,
          now(),
          expenseId,
        ],
      );
      await restoreGoalsWithMoney(conn, ledgerId);
      return loadExpense(conn, ledgerId, expenseId);
    });
    if (typeof saved === 'string') return reply.code(saved === 'not_found' ? 404 : 400).send({ error: saved });
    return saved;
  });

  /**
   * Sets or clears deleted_at on an expense of this ledger; false when no expense was in the other state.
   * A restore also needs a live category: a deleted one's expenses come back with it. Both change what the expense's
   * goal holds, so they take the lock its deletion takes.
   */
  async function setDeleted(ledgerId: number, expenseId: number, deleted: boolean): Promise<boolean> {
    return withTransaction(db, async (conn) => {
      await lockLedger(conn, ledgerId);
      const [res] = await conn.query<ResultSetHeader>(
        `UPDATE expenses e JOIN categories c ON c.category_id = e.category_id
            SET e.deleted_at = ?, e.updated_at = e.updated_at -- not an edit; keep ON UPDATE from firing
          WHERE e.expense_id = ? AND c.ledger_id = ? AND e.deleted_at IS ${deleted ? '' : 'NOT '}NULL
            ${deleted ? '' : `AND c.deleted_at IS NULL AND ${inMonthList('e.expense_date')}`}`,
        [deleted ? now() : null, expenseId, ledgerId],
      );
      if (res.affectedRows !== 1) return false;
      await restoreGoalsWithMoney(conn, ledgerId);
      return true;
    });
  }

  // Soft delete: the row stays so the app's Undo can restore it. An ended month's expenses stay as they are (brief 041).
  app.delete('/api/ledgers/:id/expenses/:expenseId', guards, async (req, reply) => {
    const { expenseId } = ExpenseParams.parse(req.params);
    const expense = await loadExpense(db, req.ledger!.ledgerId, expenseId);
    if (!expense) return reply.code(404).send({ error: 'not_found' });
    if (!checkMonthOpen(reply, now(), monthOf(expense.expenseDate))) return reply;
    if (!(await setDeleted(req.ledger!.ledgerId, expenseId, true))) return reply.code(404).send({ error: 'not_found' });
    return reply.code(204).send();
  });

  app.post('/api/ledgers/:id/expenses/:expenseId/restore', guards, async (req, reply) => {
    const { expenseId } = ExpenseParams.parse(req.params);
    const expense = await loadExpense(db, req.ledger!.ledgerId, expenseId, true);
    if (!expense) return reply.code(404).send({ error: 'not_found' });
    if (!checkMonthOpen(reply, now(), monthOf(expense.expenseDate))) return reply;
    if (!(await setDeleted(req.ledger!.ledgerId, expenseId, false)))
      return reply.code(404).send({ error: 'not_found' });
    return loadExpense(db, req.ledger!.ledgerId, expenseId);
  });
}
