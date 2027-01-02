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
   * The starting amount and every live entry, less every live expense paid from the goal: over all time, or to
   * the end of the period asked for. A decimal string, negative when more was spent than saved.
   */
  balanceEur: string;
}

/** A goal's figures over a period of months; its balance is the one at the period's end. */
export interface SavingsGoalPeriodDto extends SavingsGoalBalanceDto {
  /** The period's own entries, without the starting amount: a decimal string. */
  addedEur: string;
  /** The period's own expenses paid from the goal: a decimal string >= 0. */
  usedEur: string;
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

/**
 * SQL that is true when goal `g` was deleted with its money (brief 145): it counts in no month and nothing but its own
 * restore brings it back. One deleted at €0 isn't: its past figures stay. The flag alone may be left from before a goal
 * came back, so it takes both.
 */
export const GOAL_IS_GONE = '(g.deleted_at IS NOT NULL AND g.deleted_with_money)';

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
 * A ledger's goals over months `first…last` ('YYYY-MM-01' each, both included), oldest first. Deleted goals come apart
 * from the others, and only when they held money at the period's end or moved any in it: an app that doesn't know of
 * them (1.37.0 and earlier) would show one as a goal to edit. One deleted with its money never comes. The month's list
 * and Statistics share it, so they agree.
 */
export async function goalsInPeriod(
  db: Db,
  ledgerId: number,
  first: string,
  last: string,
): Promise<{ goals: SavingsGoalPeriodDto[]; deletedGoals: SavingsGoalPeriodDto[] }> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT g.goal_id, g.name, g.icon, g.starting_eur, g.deleted_at, ${GOAL_BALANCE} AS balance_eur,
            COALESCE(SUM(CASE WHEN m.moved_on >= ? THEN m.added_eur END), 0) AS added_eur,
            COALESCE(SUM(CASE WHEN m.moved_on >= ? THEN m.used_eur END), 0) AS used_eur
       FROM savings_goals g LEFT JOIN ${GOAL_MOVES} m ON m.goal_id = g.goal_id AND m.moved_on <= LAST_DAY(?)
      WHERE g.ledger_id = ? AND NOT ${GOAL_IS_GONE}
      GROUP BY g.goal_id
     HAVING g.deleted_at IS NULL OR balance_eur <> 0 OR MAX(m.moved_on) >= ?
      ORDER BY g.goal_id`,
    [first, first, last, ledgerId, first],
  );
  const inList = (deleted: boolean): SavingsGoalPeriodDto[] =>
    rows
      .filter((row) => (row.deleted_at !== null) === deleted)
      .map((row) => ({ ...toBalanceDto(row), addedEur: row.added_eur, usedEur: row.used_eur }));
  return { goals: inList(false), deletedGoals: inList(true) };
}

/**
 * `{ month: 'YYYY-MM', added_eur, saved_eur }`, one row per month of `first…last` in which money moved: what was added,
 * and that less what was used, over all of the ledger's goals, ones deleted at €0 too. This is the one place that says
 * what a month put into savings (brief 150). The rows go with summary/periodRows.ts's, and `addRows` sums them.
 * Given a transaction's connection, it reads under the ledger's lock.
 */
export async function savedRows(
  db: Db | PoolConnection,
  ledgerId: number,
  first: string,
  last: string,
): Promise<RowDataPacket[]> {
  const [saved] = await db.query<RowDataPacket[]>(
    `SELECT DATE_FORMAT(m.moved_on, '%Y-%m') AS month, SUM(m.added_eur) AS added_eur,
            SUM(m.added_eur - m.used_eur) AS saved_eur
       FROM savings_goals g JOIN ${GOAL_MOVES} m ON m.goal_id = g.goal_id
      WHERE g.ledger_id = ? AND NOT ${GOAL_IS_GONE} AND m.moved_on BETWEEN ? AND LAST_DAY(?)
      GROUP BY month`,
    [ledgerId, first, last],
  );
  return saved;
}

/**
 * Brings back this ledger's goals deleted at €0 whose balance is now another. Call it after any write that can change
 * what expenses took from a goal, in the same transaction and under the ledger's lock, so a goal's deletion can't come
 * between.
 */
export async function restoreGoalsWithMoney(conn: PoolConnection, ledgerId: number): Promise<void> {
  // Read first, then written by id: one UPDATE with this join would lock other ledgers' entries and expenses too.
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT g.goal_id, ${GOAL_BALANCE} AS balance_eur
       FROM savings_goals g LEFT JOIN ${GOAL_MOVES} m ON m.goal_id = g.goal_id
      WHERE g.ledger_id = ? AND g.deleted_at IS NOT NULL AND NOT ${GOAL_IS_GONE}
      GROUP BY g.goal_id
     HAVING balance_eur <> 0`,
    [ledgerId],
  );
  if (!rows.length) return;
  await conn.query('UPDATE savings_goals SET deleted_at = NULL WHERE goal_id IN (?)', [rows.map((row) => row.goal_id)]);
}
