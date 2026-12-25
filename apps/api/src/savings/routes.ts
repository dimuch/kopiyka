import type { FastifyInstance } from 'fastify';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import type { AppDeps } from '../app.js';
import { CATEGORY_ICONS } from '../categories/icons.js';
import { monthStart, nextMonthStart } from '../dates.js';
import { withTransaction } from '../db.js';
import { lockLedger } from '../ledgers/lock.js';
import { AMOUNT_RE, centsToString, toCents } from '../money.js';
import { MonthParams } from '../monthChecks.js';

export interface SavingsGoalDto {
  goalId: number;
  name: string;
  /** A key from categories/icons.ts; null shows the letter. */
  icon: string | null;
  /** Saved before the goal was in the app: a decimal string >= 0, as stored. */
  startingEur: string;
}

/** A goal's figures for one month, as decimal strings. */
export interface SavingsGoalMonthDto extends SavingsGoalDto {
  /** The starting amount and every entry up to the month's last day. */
  balanceEur: string;
  /** The month's own entries, without the starting amount. */
  addedEur: string;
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

function toMonthDto(row: RowDataPacket): SavingsGoalMonthDto {
  return {
    goalId: row.goal_id,
    name: row.name,
    icon: row.icon,
    startingEur: row.starting_eur,
    balanceEur: row.balance_eur,
    addedEur: row.added_eur,
  };
}

/**
 * A ledger's savings goals (brief 139). Any member reads and writes any goal. A balance is worked out when read, never
 * stored, and a goal isn't tied to a month, so an ended month locks none of these.
 */
export async function savingsRoutes(app: FastifyInstance, { db, now }: AppDeps): Promise<void> {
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
    return { goals: rows.map(toMonthDto) };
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

  // Only at €0, counting every live entry whatever its date. The row and its entries stay, for past figures.
  app.delete('/api/ledgers/:id/savings/goals/:goalId', guards, async (req, reply) => {
    const { goalId } = GoalParams.parse(req.params);
    const ledgerId = req.ledger!.ledgerId;
    const refused = await withTransaction(db, async (conn) => {
      await lockLedger(conn, ledgerId);
      const [rows] = await conn.query<RowDataPacket[]>(
        `SELECT g.starting_eur + COALESCE(SUM(s.amount_eur), 0) AS balance_eur
           FROM savings_goals g
           LEFT JOIN savings_entries s ON s.goal_id = g.goal_id AND s.deleted_at IS NULL
          WHERE g.goal_id = ? AND g.ledger_id = ? AND g.deleted_at IS NULL
          GROUP BY g.goal_id`,
        [goalId, ledgerId],
      );
      const goal = rows[0];
      if (!goal) return 'not_found';
      if (toCents(goal.balance_eur) !== 0n) return 'goal_not_empty';
      await conn.query('UPDATE savings_goals SET deleted_at = ? WHERE goal_id = ?', [now(), goalId]);
      return null;
    });
    if (refused) return reply.code(refused === 'not_found' ? 404 : 409).send({ error: refused });
    return reply.code(204).send();
  });
}
