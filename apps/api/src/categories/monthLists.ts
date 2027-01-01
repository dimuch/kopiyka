// Brief 028, 033: a month's list is exactly its own rows in category_months; nothing carries over. Brief 036: a
// month's planned amounts live in category_budgets. Brief 038: a category is added to a month by name.
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { monthStart, nextMonthStart, previousMonthStart } from '../dates.js';
import { type Db, withTransaction } from '../db.js';
import { checkIncome, type OverIncome } from '../income/limit.js';
import { lockLedger } from '../ledgers/lock.js';
import { toCents } from '../money.js';
import { restoreGoalsWithMoney } from '../savings/goals.js';
import type { CategoryIconKey } from './icons.js';

/**
 * SQL that is true when category `c` is in the list of the date's own month; nothing carries over (brief 033). The
 * outer query must alias categories as `c` (and expenses as `e` for 'e.expense_date'). With '?', the date
 * ('YYYY-MM-DD', any day of the month) is the next param.
 */
export function inMonthList(date: '?' | 'e.expense_date'): string {
  return `EXISTS (SELECT 1 FROM category_months m
                   WHERE m.category_id = c.category_id AND m.deleted_at IS NULL
                     AND m.list_month = DATE_FORMAT(${date}, '%Y-%m-01'))`;
}

/**
 * SQL naming category `c` in a month (brief 037): the name on its row with the latest list_month on or before the
 * month, removed or not; '' (a row written before 037) or no row falls back to categories.display_name. The month's
 * first day ('YYYY-MM-01') is the next param.
 */
export const NAME_IN_MONTH = `COALESCE(NULLIF((SELECT m.display_name FROM category_months m
                                                 WHERE m.category_id = c.category_id AND m.list_month <= ?
                                                 ORDER BY m.list_month DESC LIMIT 1), ''), c.display_name)`;

/**
 * A month row's effective name: its own, or its category's when it has none (''). Aliases `m` and `c`. The collation
 * is explicit because categories.display_name takes the server's default, which may differ from the column's.
 */
export const ROW_NAME = `COALESCE(NULLIF(m.display_name, ''), c.display_name) COLLATE utf8mb4_0900_ai_ci`;

/**
 * True when another live category of the ledger is called `name` in the month (first day), ignoring case and
 * accents.
 */
async function nameTaken(
  conn: PoolConnection,
  ledgerId: number,
  first: string,
  name: string,
  categoryId: number,
): Promise<boolean> {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT 1 FROM category_months m JOIN categories c ON c.category_id = m.category_id
      WHERE c.ledger_id = ? AND c.deleted_at IS NULL AND m.deleted_at IS NULL AND m.list_month = ?
        AND m.category_id <> ? AND ${ROW_NAME} = ? LIMIT 1`,
    [ledgerId, first, categoryId, name],
  );
  return rows.length > 0;
}

/**
 * A new category's tech_name before any suffix (brief 038), from its trimmed name: lower case, each run of
 * whitespace one '_', at most 40 code points (lower-casing can lengthen a name; the column holds 50).
 */
export function techNameBase(name: string): string {
  return [...name.toLowerCase().replace(/\s+/g, '_')].slice(0, 40).join('');
}

/**
 * Removes a category from a 'YYYY-MM' month that hasn't ended, with that month's live expenses in it, under one
 * stamp (`now`). False, writing nothing, when the category isn't in the month's list (unknown, foreign, deleted
 * or already removed).
 */
export async function removeFromMonth(
  db: Db,
  ledgerId: number,
  categoryId: number,
  month: string,
  now: Date,
): Promise<boolean> {
  const first = monthStart(month);
  const next = nextMonthStart(month);
  return withTransaction(db, async (conn) => {
    await lockLedger(conn, ledgerId);
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT 1 FROM categories c
        WHERE c.category_id = ? AND c.ledger_id = ? AND c.deleted_at IS NULL AND ${inMonthList('?')}`,
      [categoryId, ledgerId, first],
    );
    if (!rows.length) return false;

    await conn.query(
      `UPDATE category_months m JOIN categories c ON c.category_id = m.category_id
          SET m.deleted_at = ?
        WHERE m.category_id = ? AND c.ledger_id = ? AND m.deleted_at IS NULL AND m.list_month = ?`,
      [now, categoryId, ledgerId, first],
    );
    await conn.query(
      `UPDATE expenses e JOIN categories c ON c.category_id = e.category_id
          SET e.deleted_at = ?, e.updated_at = e.updated_at -- not an edit; keep ON UPDATE from firing
        WHERE e.category_id = ? AND c.ledger_id = ? AND e.deleted_at IS NULL
          AND e.expense_date >= ? AND e.expense_date < ?`,
      [now, categoryId, ledgerId, first, next],
    );
    await restoreGoalsWithMoney(conn, ledgerId);
    return true;
  });
}

/**
 * Undoes the removal of a category from a month: that month's row and that month's expenses carrying its stamp.
 * Expenses deleted earlier on their own keep their own stamp and stay deleted. 'not_found' when it isn't removed
 * there: in the list, not in that month's list, unknown, foreign or deleted. 'name_taken', writing nothing, when
 * another category in that month now has its name (brief 037); the stamp stays, so the Undo works once it's free.
 * The refusal, writing nothing, when the amount it brings back would plan the month above its income (brief 060).
 */
export async function restoreToMonth(
  db: Db,
  ledgerId: number,
  categoryId: number,
  month: string,
): Promise<'restored' | 'not_found' | 'name_taken' | OverIncome> {
  const first = monthStart(month);
  return withTransaction(db, async (conn) => {
    await lockLedger(conn, ledgerId);
    // A removal keeps the budget row, so this is the amount the restore brings back.
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT m.deleted_at, ${ROW_NAME} AS name, COALESCE(b.planned_eur, 0) AS planned_eur
         FROM category_months m JOIN categories c ON c.category_id = m.category_id
         LEFT JOIN category_budgets b ON b.category_id = m.category_id AND b.budget_month = m.list_month
        WHERE m.category_id = ? AND c.ledger_id = ? AND c.deleted_at IS NULL
          AND m.list_month = ? AND m.deleted_at IS NOT NULL`,
      [categoryId, ledgerId, first],
    );
    const row = rows[0];
    if (!row) return 'not_found';
    if (await nameTaken(conn, ledgerId, first, row.name, categoryId)) return 'name_taken';
    // Brief 060: from 2026-11 an Undo may not bring the month's plan back above its income.
    const restored = toCents(row.planned_eur);
    const over = await checkIncome(conn, ledgerId, month, { plannedCents: restored, incomeCents: 0n });
    if (over) return over;
    const stamp = row.deleted_at;
    await conn.query(
      `UPDATE expenses e JOIN categories c ON c.category_id = e.category_id
          SET e.deleted_at = NULL, e.updated_at = e.updated_at
        WHERE e.category_id = ? AND c.ledger_id = ? AND e.deleted_at = ?
          AND e.expense_date >= ? AND e.expense_date < ?`,
      [categoryId, ledgerId, stamp, first, nextMonthStart(month)],
    );
    await conn.query(
      `UPDATE category_months m JOIN categories c ON c.category_id = m.category_id
          SET m.deleted_at = NULL
        WHERE m.category_id = ? AND c.ledger_id = ? AND m.list_month = ? AND m.deleted_at = ?`,
      [categoryId, ledgerId, first, stamp],
    );
    await restoreGoalsWithMoney(conn, ledgerId);
    return 'restored';
  });
}

/** Sets a category's icon (brief 114): a key the caller has checked against categories/icons.ts, or null. */
async function storeIcon(
  conn: PoolConnection,
  ledgerId: number,
  categoryId: number,
  icon: CategoryIconKey | null,
): Promise<void> {
  await conn.query('UPDATE categories SET icon = ? WHERE category_id = ? AND ledger_id = ?', [
    icon,
    categoryId,
    ledgerId,
  ]);
}

/** Stores a category's planned EUR for a month (first day); the caller has checked the income rule. */
async function storePlanned(conn: PoolConnection, categoryId: number, first: string, amount: string): Promise<void> {
  await conn.query(
    `INSERT INTO category_budgets (category_id, budget_month, planned_eur) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE planned_eur = ?`,
    [categoryId, first, amount, amount],
  );
}

/**
 * What an edit changes; a field left out stays as it is. `name` is trimmed, `amount` is EUR ('12.50', ≥ 0), `icon` a
 * key from categories/icons.ts or null for the letter (brief 114).
 */
interface CategoryEdit {
  name?: string;
  amount?: string;
  icon?: CategoryIconKey | null;
}

/**
 * Changes a category's name, planned amount or both in a 'YYYY-MM' month only (briefs 036, 037), and its icon, which
 * is the category's own and so the same in every month (brief 114), all or nothing.
 * 'not_found' when it isn't in the month's list (unknown, foreign, deleted, removed, or the month has no budget);
 * 'name_taken' when another category there has the name; the refusal when the raise would plan the month above its
 * income (brief 060).
 */
export async function editInMonth(
  db: Db,
  ledgerId: number,
  categoryId: number,
  month: string,
  { name, amount, icon }: CategoryEdit,
): Promise<'edited' | 'not_found' | 'name_taken' | OverIncome> {
  const first = monthStart(month);
  return withTransaction(db, async (conn) => {
    await lockLedger(conn, ledgerId);
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT COALESCE(b.planned_eur, 0) AS planned_eur
         FROM categories c
         LEFT JOIN category_budgets b ON b.category_id = c.category_id AND b.budget_month = ?
        WHERE c.category_id = ? AND c.ledger_id = ? AND c.deleted_at IS NULL AND ${inMonthList('?')}`,
      [first, categoryId, ledgerId, first],
    );
    const current = rows[0];
    if (!current) return 'not_found';

    // Every check comes before the first write: a normal return commits, so a later refusal would keep that write.
    if (name !== undefined && (await nameTaken(conn, ledgerId, first, name, categoryId))) return 'name_taken';
    if (amount !== undefined) {
      // Brief 060: from 2026-11 a raise may not leave the month planned above its income.
      const raise = toCents(amount) - toCents(current.planned_eur);
      const over = await checkIncome(conn, ledgerId, month, { plannedCents: raise, incomeCents: 0n });
      if (over) return over;
    }

    if (name !== undefined) {
      await conn.query(
        'UPDATE category_months SET display_name = ? WHERE category_id = ? AND list_month = ? AND deleted_at IS NULL',
        [name, categoryId, first],
      );
    }
    if (amount !== undefined) await storePlanned(conn, categoryId, first, amount);
    if (icon !== undefined) await storeIcon(conn, ledgerId, categoryId, icon);
    return 'edited';
  });
}

/** A category added to a month: the DTO's fields besides its name and planned amount. */
export interface AddedCategory {
  categoryId: number;
  techName: string;
  sortOrder: number;
  icon: string | null;
}

/**
 * The ledger's live category called `name` that isn't in the month (first day) already (brief 038): the month's own
 * removed row first, then the latest month's row (a live one before a removed one), then categories.display_name.
 * That last one also matches a category renamed in every month, whose display_name is still the old name.
 */
async function findByName(
  conn: PoolConnection,
  ledgerId: number,
  first: string,
  name: string,
): Promise<AddedCategory | null> {
  // inMonthList's own `m` shadows this query's; its `c` is this query's category, as meant.
  const [byRow] = await conn.query<RowDataPacket[]>(
    `SELECT c.category_id, c.tech_name, c.sort_order, c.icon
       FROM category_months m JOIN categories c ON c.category_id = m.category_id
      WHERE c.ledger_id = ? AND c.deleted_at IS NULL AND ${ROW_NAME} = ? AND NOT ${inMonthList('?')}
      ORDER BY m.list_month = ? DESC, m.list_month DESC, m.deleted_at IS NOT NULL, m.category_id
      LIMIT 1`,
    [ledgerId, name, first, first],
  );
  const [byCategory] = byRow.length
    ? [byRow]
    : await conn.query<RowDataPacket[]>(
        `SELECT c.category_id, c.tech_name, c.sort_order, c.icon FROM categories c
          WHERE c.ledger_id = ? AND c.deleted_at IS NULL AND c.display_name COLLATE utf8mb4_0900_ai_ci = ?
            AND NOT ${inMonthList('?')}
          ORDER BY c.category_id LIMIT 1`,
        [ledgerId, name, first],
      );
  const match = byCategory[0];
  return match
    ? { categoryId: match.category_id, techName: match.tech_name, sortOrder: match.sort_order, icon: match.icon }
    : null;
}

/** The ledger's first free tech_name for `name`: its base, else the base with the first free `_2`, `_3`… suffix. */
async function freeTechName(conn: PoolConnection, ledgerId: number, name: string): Promise<string> {
  const base = techNameBase(name);
  let techName = base;
  // Compared under the column's own collation, the one its unique index uses.
  for (let suffix = 2; ; suffix++) {
    const [rows] = await conn.query<RowDataPacket[]>(
      'SELECT 1 FROM categories WHERE ledger_id = ? AND tech_name = ? LIMIT 1',
      [ledgerId, techName],
    );
    if (!rows.length) break;
    techName = `${base}_${suffix}`;
  }
  return techName;
}

/** Creates a category called `name` at the end of the ledger's order, listed in the month with `amount` planned. */
async function createCategory(
  conn: PoolConnection,
  ledgerId: number,
  first: string,
  name: string,
  amount: string,
  icon?: CategoryIconKey | null,
): Promise<AddedCategory> {
  // Deleted categories count for both: their tech_names stay taken (brief 014) and their order stays theirs.
  const [[order]] = await conn.query<RowDataPacket[]>(
    'SELECT COALESCE(MAX(sort_order), 0) + 10 AS next FROM categories WHERE ledger_id = ?',
    [ledgerId],
  );
  const sortOrder = Number(order!.next);
  const techName = await freeTechName(conn, ledgerId, name);
  const [created] = await conn.query<ResultSetHeader>(
    'INSERT INTO categories (ledger_id, tech_name, display_name, sort_order, icon) VALUES (?, ?, ?, ?, ?)',
    [ledgerId, techName, name, sortOrder, icon ?? null],
  );
  await conn.query('INSERT INTO category_months (category_id, list_month, display_name) VALUES (?, ?, ?)', [
    created.insertId,
    first,
    name,
  ]);
  await storePlanned(conn, created.insertId, first, amount);
  return { categoryId: created.insertId, techName, sortOrder, icon: icon ?? null };
}

/**
 * Adds a category called `name` (trimmed) to a 'YYYY-MM' month with `amount` planned in EUR ('12.50', ≥ 0; brief 038).
 * It reuses the ledger's category with that name that isn't in the month already (see findByName), so its history
 * stays one category; a removed row comes back, and the expenses removed with it stay deleted. Without a match it
 * creates a category at the end of the ledger's order. Writes nothing on 'name_taken', when a category in the month
 * has the name, or on the refusal when the amount would plan the month above its income (brief 060). An `icon` given
 * (a key or null) is written to the new or reused category; left out, a reused category keeps its own (brief 114).
 */
export async function addToMonth(
  db: Db,
  ledgerId: number,
  month: string,
  name: string,
  amount: string,
  icon?: CategoryIconKey | null,
): Promise<AddedCategory | 'name_taken' | OverIncome> {
  const first = monthStart(month);
  return withTransaction(db, async (conn) => {
    await lockLedger(conn, ledgerId);
    // Ids are positive, so 0 excludes no category.
    if (await nameTaken(conn, ledgerId, first, name, 0)) return 'name_taken';
    // All of it is a raise: nothing the category planned before counts until it's back in the month.
    const over = await checkIncome(conn, ledgerId, month, { plannedCents: toCents(amount), incomeCents: 0n });
    if (over) return over;

    const found = await findByName(conn, ledgerId, first, name);
    if (found) {
      await storePlanned(conn, found.categoryId, first, amount);
      // No live row can exist: findByName skips categories already in the month.
      await conn.query(
        `INSERT INTO category_months (category_id, list_month, display_name) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE deleted_at = NULL, display_name = ?`,
        [found.categoryId, first, name, name],
      );
      if (icon === undefined) return found;
      await storeIcon(conn, ledgerId, found.categoryId, icon);
      return { ...found, icon };
    }

    return createCategory(conn, ledgerId, first, name, amount, icon);
  });
}

/** True when a month (its first day) has at least one live category of the ledger. */
async function hasBudget(conn: PoolConnection, ledgerId: number, first: string): Promise<boolean> {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT 1 FROM category_months m JOIN categories c ON c.category_id = m.category_id
      WHERE c.ledger_id = ? AND c.deleted_at IS NULL AND m.deleted_at IS NULL AND m.list_month = ? LIMIT 1`,
    [ledgerId, first],
  );
  return rows.length > 0;
}

/** What copying the previous month's list into a month did. */
export type CopyResult = 'copied' | 'budget_exists' | 'no_previous_budget';

/**
 * Sets up a 'YYYY-MM' month with no budget (no live category) with the previous month's live categories and their
 * planned amounts (brief 149). The income rule (brief 060) isn't checked, on purpose: a month can be set up before its
 * income is known. Rows removed from it earlier are deleted first, with their amounts: their Undo then answers 404,
 * and their expenses stay deleted.
 */
export async function copyPreviousMonth(db: Db, ledgerId: number, month: string): Promise<CopyResult> {
  const first = monthStart(month);
  const previous = previousMonthStart(month);
  return withTransaction(db, async (conn) => {
    await lockLedger(conn, ledgerId);
    if (await hasBudget(conn, ledgerId, first)) return 'budget_exists';
    if (!(await hasBudget(conn, ledgerId, previous))) return 'no_previous_budget';
    await conn.query(
      `DELETE m FROM category_months m JOIN categories c ON c.category_id = m.category_id
        WHERE c.ledger_id = ? AND m.list_month = ?`,
      [ledgerId, first],
    );
    await conn.query(
      `DELETE b FROM category_budgets b JOIN categories c ON c.category_id = b.category_id
        WHERE c.ledger_id = ? AND b.budget_month = ?`,
      [ledgerId, first],
    );
    await conn.query(
      `INSERT INTO category_months (category_id, list_month, display_name)
       SELECT m.category_id, ?, m.display_name FROM category_months m JOIN categories c ON c.category_id = m.category_id
        WHERE c.ledger_id = ? AND c.deleted_at IS NULL AND m.deleted_at IS NULL AND m.list_month = ?`,
      [first, ledgerId, previous],
    );
    // Joined on the new month's rows: a category removed from the previous month still has its amount there.
    await conn.query(
      `INSERT INTO category_budgets (category_id, budget_month, planned_eur)
       SELECT b.category_id, ?, b.planned_eur
         FROM category_budgets b
         JOIN category_months m ON m.category_id = b.category_id AND m.list_month = ?
         JOIN categories c ON c.category_id = b.category_id
        WHERE c.ledger_id = ? AND b.budget_month = ?`,
      [first, first, ledgerId, previous],
    );
    return 'copied';
  });
}
