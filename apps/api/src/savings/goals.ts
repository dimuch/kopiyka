import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import type { Db } from '../db.js';

export interface SavingsGoalDto {
  goalId: number;
  name: string;
  /** A key from categories/icons.ts; null shows the letter. */
  icon: string | null;
  /** Saved before the goal was in the app: a decimal string >= 0, as stored. */
  startingEur: string;
}

export interface SavingsGoalBalanceDto extends SavingsGoalDto {
  /**
   * The starting amount and every live entry, less every live expense paid from the goal: over all time, or in a month's
   * list to its end. A decimal string, negative when more was spent than saved.
   */
  balanceEur: string;
}

export const GoalParams = z.object({ goalId: z.coerce.number().int().positive() });

/**
 * SQL for the money moved in and out of goals, a row per live entry and per live expense, to join as `m` on `m.goal_id`.
 * One under the other: joined side by side, each entry would count once per expense and the other way round.
 */
export const GOAL_MOVES = `(SELECT goal_id, entry_date AS moved_on, amount_eur AS added_eur, 0 AS used_eur
                              FROM savings_entries WHERE deleted_at IS NULL
                             UNION ALL
                            SELECT savings_goal_id, expense_date, 0, amount_eur
                              FROM expenses WHERE deleted_at IS NULL AND savings_goal_id IS NOT NULL)`;

/** SQL for the balance of goal `g`, grouped by goal, over the joined GOAL_MOVES. */
export const GOAL_BALANCE = 'g.starting_eur + COALESCE(SUM(m.added_eur - m.used_eur), 0)';

export function toBalanceDto(row: RowDataPacket): SavingsGoalBalanceDto {
  return {
    goalId: row.goal_id,
    name: row.name,
    icon: row.icon,
    startingEur: row.starting_eur,
    balanceEur: row.balance_eur,
  };
}

/**
 * A live goal of this ledger with its balance over all time, counting what is dated after today too; null when there's
 * none. Given a transaction's connection, it reads under the ledger's lock.
 */
export async function loadGoal(
  db: Db | PoolConnection,
  ledgerId: number,
  goalId: number,
): Promise<SavingsGoalBalanceDto | null> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT g.goal_id, g.name, g.icon, g.starting_eur, ${GOAL_BALANCE} AS balance_eur
       FROM savings_goals g LEFT JOIN ${GOAL_MOVES} m ON m.goal_id = g.goal_id
      WHERE g.goal_id = ? AND g.ledger_id = ? AND g.deleted_at IS NULL
      GROUP BY g.goal_id`,
    [goalId, ledgerId],
  );
  return rows[0] ? toBalanceDto(rows[0]) : null;
}

/**
 * Brings back this ledger's deleted goals whose balance is no longer €0. Call it after any write that can change what
 * expenses took from a goal, in the same transaction and under the ledger's lock, so a goal's deletion can't come between.
 */
export async function restoreGoalsWithMoney(conn: PoolConnection, ledgerId: number): Promise<void> {
  // Read first, then written by id: one UPDATE with this join would lock other ledgers' entries and expenses too.
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT g.goal_id, ${GOAL_BALANCE} AS balance_eur
       FROM savings_goals g LEFT JOIN ${GOAL_MOVES} m ON m.goal_id = g.goal_id
      WHERE g.ledger_id = ? AND g.deleted_at IS NOT NULL
      GROUP BY g.goal_id
     HAVING balance_eur <> 0`,
    [ledgerId],
  );
  if (!rows.length) return;
  await conn.query('UPDATE savings_goals SET deleted_at = NULL WHERE goal_id IN (?)', [rows.map((row) => row.goal_id)]);
}
