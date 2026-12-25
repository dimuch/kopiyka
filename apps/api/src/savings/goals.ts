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
  /** The starting amount and every live entry, as a decimal string: over all time, or in a month's list to its end. */
  balanceEur: string;
}

export const GoalParams = z.object({ goalId: z.coerce.number().int().positive() });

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
 * A live goal of this ledger with its balance over all time, counting every live entry whatever its date; null when
 * there's none. Given a transaction's connection, it reads under the ledger's lock.
 */
export async function loadGoal(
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
