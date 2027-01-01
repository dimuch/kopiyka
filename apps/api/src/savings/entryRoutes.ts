import type { FastifyInstance } from 'fastify';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import type { AppDeps } from '../app.js';
import { monthEnded, monthOf } from '../dates.js';
import { type Db, withTransaction } from '../db.js';
import { lockLedger } from '../ledgers/lock.js';
import { type Currency, isPositiveAmount } from '../money.js';
import { checkMonthOpen } from '../monthChecks.js';
import { priceAtDate } from '../rates/pricing.js';
import { RateDate } from '../rates/service.js';
import { GOAL_IS_GONE, GoalParams, loadGoal } from './goals.js';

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

/** What `toEntryDto` reads. */
export const ENTRY_COLUMNS = 'entry_id, entry_date, note, amount_eur, amount_uah, entered_currency';

const EntryParams = z.object({ entryId: z.coerce.number().int().positive() });
const EntryBody = z.object({
  entryDate: RateDate,
  note: z.string().trim().max(200).default(''),
  amount: z.string().refine(isPositiveAmount, 'expected an amount > 0, 2 decimals at most'),
  currency: z.enum(['EUR', 'UAH']),
});

export function toEntryDto(row: RowDataPacket): SavingsEntryDto {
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
 * An entry of this ledger: a live one in a live goal, or with `deleted` a soft-deleted one (for its restore), unless its
 * goal was deleted with its money. Null when there's none.
 */
async function loadEntry(
  db: Db | PoolConnection,
  ledgerId: number,
  entryId: number,
  deleted = false,
): Promise<SavingsEntryDto | null> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT ${ENTRY_COLUMNS} FROM savings_entries s JOIN savings_goals g ON g.goal_id = s.goal_id
      WHERE s.entry_id = ? AND g.ledger_id = ?
        AND ${deleted ? `s.deleted_at IS NOT NULL AND NOT ${GOAL_IS_GONE}` : 's.deleted_at IS NULL AND g.deleted_at IS NULL'}`,
    [entryId, ledgerId],
  );
  return rows[0] ? toEntryDto(rows[0]) : null;
}

/** The money added to savings goals (brief 139b). Any member writes any entry; one dated in an ended month is locked. */
export async function savingsEntryRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  const { db, now } = deps;
  const guards = { preHandler: [app.requireAuth, app.requireLedger] };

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

  // The whole entry, as for an expense: its price depends on the date, amount and currency together. The rate is fetched
  // before the lock here too, so the entry is looked up again under it: it or its goal may be deleted by then. Its month
  // isn't: only midnight on the 1st could change that answer, as when an entry is added or an expense edited.
  app.put('/api/ledgers/:id/savings/entries/:entryId', guards, async (req, reply) => {
    const { entryId } = EntryParams.parse(req.params);
    const { entryDate, note, amount, currency } = EntryBody.parse(req.body);
    const ledgerId = req.ledger!.ledgerId;
    const current = await loadEntry(db, ledgerId, entryId);
    if (!current) return reply.code(404).send({ error: 'not_found' });
    // Both ends: an entry can neither change inside an ended month nor move into or out of one.
    if (!checkMonthOpen(reply, now(), monthOf(current.entryDate), monthOf(entryDate))) return reply;
    const priced = await priceAtDate(deps, req, reply, { date: entryDate, amount, currency }, 'savings entry');
    if (!priced) return reply;

    const { amountEur, amountUah, rate } = priced;
    const found = await withTransaction(db, async (conn) => {
      await lockLedger(conn, ledgerId);
      if (!(await loadEntry(conn, ledgerId, entryId))) return false;
      await conn.query(
        `UPDATE savings_entries
            SET entry_date = ?, note = ?, amount_eur = ?, amount_uah = ?, eur_uah_rate = ?, entered_currency = ?
          WHERE entry_id = ?`,
        [entryDate, note, amountEur, amountUah, rate, currency, entryId],
      );
      return true;
    });
    if (!found) return reply.code(404).send({ error: 'not_found' });
    const dto: SavingsEntryDto = { entryId, entryDate, note, amountEur, amountUah, enteredCurrency: currency };
    return dto;
  });

  // Soft delete: the row stays, so it can be restored.
  app.delete('/api/ledgers/:id/savings/entries/:entryId', guards, async (req, reply) => {
    const { entryId } = EntryParams.parse(req.params);
    const ledgerId = req.ledger!.ledgerId;
    const refused = await withTransaction(db, async (conn) => {
      await lockLedger(conn, ledgerId);
      const entry = await loadEntry(conn, ledgerId, entryId);
      if (!entry) return 'not_found';
      if (monthEnded(monthOf(entry.entryDate), now())) return 'month_ended';
      await conn.query('UPDATE savings_entries SET deleted_at = ? WHERE entry_id = ?', [now(), entryId]);
      return null;
    });
    if (refused) return reply.code(refused === 'not_found' ? 404 : 409).send({ error: refused });
    return reply.code(204).send();
  });

  // A goal deleted at €0 since comes back with its entry, one of €0.00 too: in a deleted goal nobody could reach the
  // entry again.
  app.post('/api/ledgers/:id/savings/entries/:entryId/restore', guards, async (req, reply) => {
    const { entryId } = EntryParams.parse(req.params);
    const ledgerId = req.ledger!.ledgerId;
    const restored = await withTransaction(db, async (conn) => {
      await lockLedger(conn, ledgerId);
      const entry = await loadEntry(conn, ledgerId, entryId, true);
      if (!entry) return 'not_found';
      if (monthEnded(monthOf(entry.entryDate), now())) return 'month_ended';
      await conn.query(
        `UPDATE savings_entries s JOIN savings_goals g ON g.goal_id = s.goal_id
            SET s.deleted_at = NULL, g.deleted_at = NULL
          WHERE s.entry_id = ?`,
        [entryId],
      );
      return entry;
    });
    if (typeof restored === 'string') return reply.code(restored === 'not_found' ? 404 : 409).send({ error: restored });
    return restored;
  });
}
