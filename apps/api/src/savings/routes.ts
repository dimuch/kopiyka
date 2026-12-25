import type { FastifyInstance } from 'fastify';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import type { AppDeps } from '../app.js';
import { CATEGORY_ICONS } from '../categories/icons.js';
import { monthOf, monthStart, nextMonthStart } from '../dates.js';
import { type Db, withTransaction } from '../db.js';
import { lockLedger } from '../ledgers/lock.js';
import { AMOUNT_RE, centsToString, type Currency, isPositiveAmount, toCents } from '../money.js';
import { checkMonthOpen, MonthParams } from '../monthChecks.js';
import { priceAtDate } from '../rates/pricing.js';
import { RateDate } from '../rates/service.js';

export interface SavingsGoalDto {
  goalId: number;
  name: string;
  /** A key from categories/icons.ts; null shows the letter. */
  icon: string | null;
  /** Saved before the goal was in the app: a decimal string >= 0, as stored. */
  startingEur: string;
}

export interface SavingsGoalBalanceDto extends SavingsGoalDto {
  /** The starting amount and every live entry, as a decimal string: over all time, or in a month's list to its end. */
  balanceEur: string;
}

/** A goal's figures for one month. */
export interface SavingsGoalMonthDto extends SavingsGoalBalanceDto {
  /** The month's own entries, without the starting amount: a decimal string. */
  addedEur: string;
}

/** Money added to a goal (brief 139b), at the NBU rate of its date. */
export interface SavingsEntryDto {
  entryId: number;
  entryDate: string;
  note: string;
  /** Decimal strings, exactly as stored. */
  amountEur: string;
  amountUah: string;
  enteredCurrency: Currency;
}

const GoalParams = z.object({ goalId: z.coerce.number().int().positive() });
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

const EntryBody = z.object({
  entryDate: RateDate,
  note: z.string().trim().max(200).default(''),
  amount: z.string().refine(isPositiveAmount, 'expected an amount > 0, 2 decimals at most'),
  currency: z.enum(['EUR', 'UAH']),
});

function toBalanceDto(row: RowDataPacket): SavingsGoalBalanceDto {
  return {
    goalId: row.goal_id,
    name: row.name,
    icon: row.icon,
    startingEur: row.starting_eur,
    balanceEur: row.balance_eur,
  };
}

function toEntryDto(row: RowDataPacket): SavingsEntryDto {
  return {
    entryId: Number(row.entry_id),
    entryDate: row.entry_date,
    note: row.note,
    amountEur: row.amount_eur,
    amountUah: row.amount_uah,
    enteredCurrency: row.entered_currency,
  };
}

/**
 * A live goal of this ledger with its balance over all time, counting every live entry whatever its date; null when
 * there's none. Given a transaction's connection, it reads under the ledger's lock.
 */
async function loadGoal(
  db: Db | PoolConnection,
  ledgerId: number,
  goalId: number,
): Promise<SavingsGoalBalanceDto | null> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT g.goal_id, g.name, g.icon, g.starting_eur,
            g.starting_eur + COALESCE(SUM(s.amount_eur), 0) AS balance_eur
       FROM savings_goals g
       LEFT JOIN savings_entries s ON s.goal_id = g.goal_id AND s.deleted_at IS NULL
      WHERE g.goal_id = ? AND g.ledger_id = ? AND g.deleted_at IS NULL
      GROUP BY g.goal_id`,
    [goalId, ledgerId],
  );
  return rows[0] ? toBalanceDto(rows[0]) : null;
}

/**
 * A ledger's savings goals (brief 139). Any member reads and writes any goal. A balance is worked out when read, never
 * stored. A goal isn't tied to a month, so an ended month locks only the entries dated in it (brief 139b).
 */
export async function savingsRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  const { db, now } = deps;
  const guards = { preHandler: [app.requireAuth, app.requireLedger] };

  app.get('/api/ledgers/:id/savings', guards, async (req) => {
    const { month } = MonthParams.parse(req.query);
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT g.goal_id, g.name, g.icon, g.starting_eur,
              g.starting_eur + COALESCE(SUM(s.amount_eur), 0) AS balance_eur,
              COALESCE(SUM(CASE WHEN s.entry_date >= ? THEN s.amount_eur END), 0) AS added_eur
         FROM savings_goals g
         LEFT JOIN savings_entries s ON s.goal_id = g.goal_id AND s.deleted_at IS NULL AND s.entry_date < ?
        WHERE g.ledger_id = ? AND g.deleted_at IS NULL
        GROUP BY g.goal_id
        ORDER BY g.goal_id`,
      [monthStart(month), nextMonthStart(month), req.ledger!.ledgerId],
    );
    const goals: SavingsGoalMonthDto[] = rows.map((row) => ({ ...toBalanceDto(row), addedEur: row.added_eur }));
    return { goals };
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
      `SELECT entry_id, entry_date, note, amount_eur, amount_uah, entered_currency
         FROM savings_entries
        WHERE goal_id = ? AND deleted_at IS NULL
        ORDER BY entry_date DESC, entry_id DESC`,
      [goalId],
    );
    return { ...goal, entries: rows.map(toEntryDto) };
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

  // Only at €0. The row and its entries stay, for past figures.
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

  // The rate is fetched before the lock, so the goal is looked up twice: first so an unknown one costs no NBU call, and
  // again under the lock its deletion takes too, so money can't land in a goal that has just been deleted.
  app.post('/api/ledgers/:id/savings/goals/:goalId/entries', guards, async (req, reply) => {
    const { goalId } = GoalParams.parse(req.params);
    const { entryDate, note, amount, currency } = EntryBody.parse(req.body);
    const ledgerId = req.ledger!.ledgerId;
    if (!(await loadGoal(db, ledgerId, goalId))) return reply.code(404).send({ error: 'not_found' });
    if (!checkMonthOpen(reply, now(), monthOf(entryDate))) return reply;
    const priced = await priceAtDate(deps, req, reply, { date: entryDate, amount, currency }, 'savings entry');
    if (!priced) return reply;

    const { amountEur, amountUah, rate } = priced;
    const entryId = await withTransaction(db, async (conn) => {
      await lockLedger(conn, ledgerId);
      if (!(await loadGoal(conn, ledgerId, goalId))) return null;
      const [res] = await conn.query<ResultSetHeader>(
        `INSERT INTO savings_entries (goal_id, entry_date, note, amount_eur, amount_uah, eur_uah_rate,
                                      entered_currency, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [goalId, entryDate, note, amountEur, amountUah, rate, currency, req.auth!.userId],
      );
      return res.insertId;
    });
    if (entryId === null) return reply.code(404).send({ error: 'not_found' });
    const dto: SavingsEntryDto = { entryId, entryDate, note, amountEur, amountUah, enteredCurrency: currency };
    return reply.code(201).send(dto);
  });
}
