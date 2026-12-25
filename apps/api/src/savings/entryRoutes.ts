import type { FastifyInstance } from 'fastify';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import type { AppDeps } from '../app.js';
import { monthOf } from '../dates.js';
import { withTransaction } from '../db.js';
import { lockLedger } from '../ledgers/lock.js';
import { type Currency, isPositiveAmount } from '../money.js';
import { checkMonthOpen } from '../monthChecks.js';
import { priceAtDate } from '../rates/pricing.js';
import { RateDate } from '../rates/service.js';
import { GoalParams, loadGoal } from './goals.js';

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
}
