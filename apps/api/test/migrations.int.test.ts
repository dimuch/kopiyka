import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { afterAll, describe, expect, it } from 'vitest';
import { createUserWithLedger } from '../src/admin.js';
import { buildApp } from '../src/app.js';
import { encryptSecret } from '../src/auth/secretBox.js';
import { generateSecret } from '../src/auth/totp.js';
import type { Config } from '../src/config.js';
import { addDays, kyivToday, nextMonthStart } from '../src/dates.js';
import { createDb, type Db } from '../src/db.js';
import { DEFAULT_CATEGORIES } from '../src/defaultCategories.js';
import { MIGRATIONS_DIR, runMigrations } from '../src/migrate.js';
import {
  authHeader,
  makeUser,
  offlineRates,
  resetSchema,
  TEST_DB_URL,
  testConfig,
  testDbReachable,
  type TestUser,
} from './helpers.js';

/** Resets the test DB to the schema after migrations 001…`last`, copied to a temp dir that is returned. */
async function oldSchema(last: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'kopiyka-migrations-'));
  // The same listing as runMigrations: every .sql file, in name order.
  const files = (await readdir(MIGRATIONS_DIR)).filter((file) => file.endsWith('.sql')).sort();
  for (const file of files) {
    await copyFile(join(MIGRATIONS_DIR, file), join(dir, file));
    if (file === last) break;
  }
  await resetSchema(dir);
  return dir;
}

/**
 * A user who can log in, with a ledger and these categories, written as raw SQL: `makeUser` writes tables that
 * later migrations add, so it can't run on an older schema.
 */
async function rawUser(
  db: Db,
  config: Config,
  username: string,
  categories: ReadonlyArray<{ techName: string; sortOrder: number }>,
): Promise<TestUser> {
  const secret = generateSecret();
  const [user] = await db.query<ResultSetHeader>(
    'INSERT INTO users (username, email, totp_secret_enc) VALUES (?, ?, ?)',
    [username, `${username}@example.com`, encryptSecret(secret, config.totpKey)],
  );
  const [ledger] = await db.query<ResultSetHeader>('INSERT INTO ledgers (name, owner_user_id) VALUES (?, ?)', [
    'Home',
    user.insertId,
  ]);
  await db.query("INSERT INTO ledger_members (ledger_id, user_id, role) VALUES (?, ?, 'owner')", [
    ledger.insertId,
    user.insertId,
  ]);
  await db.query('INSERT INTO categories (ledger_id, tech_name, display_name, sort_order) VALUES ?', [
    categories.map((c) => [ledger.insertId, c.techName, c.techName.replace('_', ' '), c.sortOrder]),
  ]);
  return { userId: user.insertId, ledgerId: ledger.insertId, username, secret };
}

describe.skipIf(!(await testDbReachable()))('003_category_soft_delete (MySQL)', () => {
  const config = testConfig();
  const clock = new Date('2026-10-06T10:00:00Z');
  let dir: string | undefined;
  let db: Db | undefined;
  let app: FastifyInstance | undefined;

  afterAll(async () => {
    await app?.close();
    await db?.end();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it('brings hidden categories back with their expenses and drops is_active', async () => {
    // The schema as it was before 003, with a hidden category that has an expense.
    dir = await oldSchema('002_exchange_rates.sql');
    db = createDb(TEST_DB_URL!);
    const owner = await rawUser(
      db,
      config,
      'ivanka',
      DEFAULT_CATEGORIES.map((c, i) => ({ techName: c.techName, sortOrder: (i + 1) * 10 })),
    );
    await db.query("UPDATE categories SET is_active = 0 WHERE ledger_id = ? AND tech_name = 'gym'", [owner.ledgerId]);
    await db.query(
      `INSERT INTO expenses (category_id, expense_date, name, amount_eur, created_by)
       SELECT category_id, '2026-10-01', 'yoga', 10, ? FROM categories WHERE ledger_id = ? AND tech_name = 'gym'`,
      [owner.userId, owner.ledgerId],
    );

    expect(await runMigrations(TEST_DB_URL!)).toContain('003_category_soft_delete.sql');
    expect(await runMigrations(TEST_DB_URL!)).toEqual([]);

    const [columns] = await db.query<RowDataPacket[]>('SHOW COLUMNS FROM categories');
    const names = columns.map((c) => c.Field as string);
    expect(names).toContain('deleted_at');
    expect(names).not.toContain('is_active');

    app = await buildApp({ config, db, now: () => clock, fetchRate: offlineRates });
    const auth = await authHeader(app, owner, clock);
    const { categories } = (
      await app.inject({ method: 'GET', url: `/api/ledgers/${owner.ledgerId}/categories?month=2026-10`, headers: auth })
    ).json();
    expect(categories).toHaveLength(15);
    expect(categories.map((c: { techName: string }) => c.techName)).toContain('gym');
    const { expenses } = (
      await app.inject({ method: 'GET', url: `/api/ledgers/${owner.ledgerId}/expenses?month=2026-10`, headers: auth })
    ).json();
    expect(expenses.map((e: { name: string }) => e.name)).toEqual(['yoga']);
  });
});

describe.skipIf(!(await testDbReachable()))('007_category_months (MySQL)', () => {
  const config = testConfig();
  let dir: string | undefined;
  let db: Db | undefined;

  afterAll(async () => {
    await db?.end();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it('starts every category, deleted ones too, with one list for all months', async () => {
    // The schema as it was before 007, with a deleted category and expenses in two months.
    dir = await oldSchema('006_notion_totals.sql');
    db = createDb(TEST_DB_URL!);
    const owner = await rawUser(db, config, 'ivanka', [
      { techName: 'rent', sortOrder: 10 },
      { techName: 'groceries', sortOrder: 20 },
      { techName: 'gym', sortOrder: 30 },
    ]);
    await db.query("UPDATE categories SET deleted_at = NOW() WHERE ledger_id = ? AND tech_name = 'gym'", [
      owner.ledgerId,
    ]);
    await db.query(
      `INSERT INTO expenses (category_id, expense_date, name, amount_eur, created_by)
       SELECT category_id, d, 'Lidl', 10, ? FROM categories, (SELECT '2026-09-15' AS d UNION SELECT '2026-10-01') ds
        WHERE ledger_id = ? AND tech_name = 'groceries'`,
      [owner.userId, owner.ledgerId],
    );

    // 007 alone: later migrations rewrite its rows.
    await copyFile(join(MIGRATIONS_DIR, '007_category_months.sql'), join(dir, '007_category_months.sql'));
    expect(await runMigrations(TEST_DB_URL!, dir)).toEqual(['007_category_months.sql']);
    expect(await runMigrations(TEST_DB_URL!, dir)).toEqual([]);

    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT c.tech_name, DATE_FORMAT(m.list_month, '%Y-%m-%d') AS list_month, m.deleted_at
         FROM category_months m JOIN categories c ON c.category_id = m.category_id
        ORDER BY c.sort_order`,
    );
    expect(rows).toEqual([
      { tech_name: 'rent', list_month: '2000-01-01', deleted_at: null },
      { tech_name: 'groceries', list_month: '2000-01-01', deleted_at: null },
      { tech_name: 'gym', list_month: '2000-01-01', deleted_at: null },
    ]);
  });
});

describe.skipIf(!(await testDbReachable()))('008_months_stand_alone (MySQL)', () => {
  const config = testConfig();
  let dir: string | undefined;
  let db: Db | undefined;

  afterAll(async () => {
    await db?.end();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  /** The tech names of a month's live rows of live categories, in list order. */
  async function own(ledgerId: number, month: string): Promise<string[]> {
    const [rows] = await db!.query<RowDataPacket[]>(
      `SELECT c.tech_name FROM category_months m JOIN categories c ON c.category_id = m.category_id
        WHERE c.ledger_id = ? AND c.deleted_at IS NULL AND m.deleted_at IS NULL AND m.list_month = ?
        ORDER BY c.sort_order`,
      [ledgerId, `${month}-01`],
    );
    return rows.map((r) => r.tech_name as string);
  }

  async function addExpense(owner: TestUser, techName: string, date: string, deleted: boolean): Promise<void> {
    await db!.query(
      `INSERT INTO expenses (category_id, expense_date, name, amount_eur, created_by, deleted_at)
       SELECT category_id, ?, 'x', 10, ?, ? FROM categories WHERE ledger_id = ? AND tech_name = ?`,
      [date, owner.userId, deleted ? '2026-10-01 10:00:00' : null, owner.ledgerId, techName],
    );
  }

  it("writes out each month's inherited list from the ledger's first month up to now", async () => {
    // The schema as it was after 007: every category with a 2000-01 row, and one month with its own list.
    dir = await oldSchema('007_category_months.sql');
    db = createDb(TEST_DB_URL!);
    const a = await rawUser(db, config, 'ivanka', [
      { techName: 'rent', sortOrder: 10 },
      { techName: 'groceries', sortOrder: 20 },
      { techName: 'gym', sortOrder: 30 },
    ]);
    const b = await rawUser(db, config, 'dmytro', [{ techName: 'car', sortOrder: 10 }]);
    await db.query(
      "INSERT INTO category_months (category_id, list_month) SELECT category_id, '2000-01-01' FROM categories",
    );
    await db.query("UPDATE categories SET deleted_at = NOW() WHERE ledger_id = ? AND tech_name = 'gym'", [a.ledgerId]);
    await db.query(
      `INSERT INTO category_months (category_id, list_month, deleted_at)
       SELECT category_id, '2026-08-01', IF(tech_name = 'groceries', '2026-08-20 10:00:00', NULL)
         FROM categories WHERE ledger_id = ? AND tech_name IN ('rent', 'groceries')`,
      [a.ledgerId],
    );
    // A's first month is May, from a deleted expense before it was created in June.
    await db.query("UPDATE ledgers SET created_at = '2026-06-10 12:00:00' WHERE ledger_id = ?", [a.ledgerId]);
    await addExpense(a, 'rent', '2026-05-20', true);
    // B's first month is this month, from its creation; a live expense keeps a later month's list, a deleted one doesn't.
    const thisMonth = kyivToday(new Date()).slice(0, 7);
    const plus = (n: number): string => {
      let month = thisMonth;
      for (let i = 0; i < n; i++) month = nextMonthStart(month).slice(0, 7);
      return month;
    };
    const lastMonth = addDays(`${thisMonth}-01`, -1).slice(0, 7);
    await db.query('UPDATE ledgers SET created_at = ? WHERE ledger_id = ?', [`${thisMonth}-15 12:00:00`, b.ledgerId]);
    await addExpense(b, 'car', `${plus(3)}-15`, false);
    await addExpense(b, 'car', `${plus(5)}-15`, true);

    // 008 alone: later migrations change its table.
    await copyFile(join(MIGRATIONS_DIR, '008_months_stand_alone.sql'), join(dir, '008_months_stand_alone.sql'));
    expect(await runMigrations(TEST_DB_URL!, dir)).toEqual(['008_months_stand_alone.sql']);
    expect(await runMigrations(TEST_DB_URL!, dir)).toEqual([]);

    expect(await own(a.ledgerId, '2000-01')).toEqual([]);
    expect(await own(a.ledgerId, '2026-04')).toEqual([]);
    expect(await own(a.ledgerId, '2026-05')).toEqual(['rent', 'groceries']);
    expect(await own(a.ledgerId, '2026-07')).toEqual(['rent', 'groceries']);
    expect(await own(a.ledgerId, '2026-08')).toEqual(['rent']);
    const [stamped] = await db.query<RowDataPacket[]>(
      `SELECT DATE_FORMAT(m.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at
         FROM category_months m JOIN categories c ON c.category_id = m.category_id
        WHERE c.ledger_id = ? AND c.tech_name = 'groceries' AND m.list_month = '2026-08-01'`,
      [a.ledgerId],
    );
    expect(stamped).toEqual([{ deleted_at: '2026-08-20 10:00:00' }]);
    expect(await own(a.ledgerId, '2026-09')).toEqual(['rent']);
    expect(await own(a.ledgerId, thisMonth)).toEqual(['rent']);
    // Next month isn't asserted: on a month's last evening in winter, UTC+3 is already the next month.
    expect(await own(a.ledgerId, plus(2))).toEqual([]);
    expect(await own(a.ledgerId, plus(3))).toEqual([]);

    expect(await own(b.ledgerId, lastMonth)).toEqual([]);
    expect(await own(b.ledgerId, thisMonth)).toEqual(['car']);
    expect(await own(b.ledgerId, plus(3))).toEqual(['car']);
    expect(await own(b.ledgerId, plus(4))).toEqual([]);

    const [gym] = await db.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS n FROM category_months m JOIN categories c ON c.category_id = m.category_id
        WHERE c.tech_name = 'gym'`,
    );
    expect(Number(gym[0]!.n)).toBe(0);
    const [seed] = await db.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS n FROM category_months WHERE list_month = '2000-01-01'",
    );
    expect(Number(seed[0]!.n)).toBe(0);
  });
});

describe.skipIf(!(await testDbReachable()))('009_category_month_names (MySQL)', () => {
  const config = testConfig();
  let dir: string | undefined;
  let db: Db | undefined;

  afterAll(async () => {
    await db?.end();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("starts every month's name as its category's name", async () => {
    // The schema as it was after 008, with two months of rows and one removed there.
    dir = await oldSchema('008_months_stand_alone.sql');
    db = createDb(TEST_DB_URL!);
    const owner = await rawUser(db, config, 'ivanka', [
      { techName: 'rent', sortOrder: 10 },
      { techName: 'eating_out', sortOrder: 20 },
      { techName: 'gym', sortOrder: 30 },
    ]);
    await db.query(
      "UPDATE categories SET display_name = 'Eating Out' WHERE ledger_id = ? AND tech_name = 'eating_out'",
      [owner.ledgerId],
    );
    await db.query(
      `INSERT INTO category_months (category_id, list_month, deleted_at)
       SELECT category_id, d, IF(tech_name = 'eating_out' AND d = '2026-10-01', '2026-10-05 10:00:00', NULL)
         FROM categories, (SELECT '2026-09-01' AS d UNION SELECT '2026-10-01') ds WHERE ledger_id = ?`,
      [owner.ledgerId],
    );

    await copyFile(join(MIGRATIONS_DIR, '009_category_month_names.sql'), join(dir, '009_category_month_names.sql'));
    expect(await runMigrations(TEST_DB_URL!, dir)).toEqual(['009_category_month_names.sql']);
    expect(await runMigrations(TEST_DB_URL!, dir)).toEqual([]);

    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT c.tech_name, DATE_FORMAT(m.list_month, '%Y-%m') AS month, m.display_name,
              DATE_FORMAT(m.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at
         FROM category_months m JOIN categories c ON c.category_id = m.category_id
        ORDER BY m.list_month, c.sort_order`,
    );
    expect(rows).toEqual(
      ['2026-09', '2026-10'].flatMap((month) => [
        { tech_name: 'rent', month, display_name: 'rent', deleted_at: null },
        {
          tech_name: 'eating_out',
          month,
          display_name: 'Eating Out',
          deleted_at: month === '2026-10' ? '2026-10-05 10:00:00' : null,
        },
        { tech_name: 'gym', month, display_name: 'gym', deleted_at: null },
      ]),
    );

    // Code from before 037 doesn't know the column: its rows store '' (reads fall back to the category's name).
    await db.query(
      `INSERT INTO category_months (category_id, list_month)
       SELECT category_id, '2026-11-01' FROM categories WHERE ledger_id = ?`,
      [owner.ledgerId],
    );
    const [blank] = await db.query<RowDataPacket[]>(
      "SELECT DISTINCT display_name FROM category_months WHERE list_month = '2026-11-01'",
    );
    expect(blank).toEqual([{ display_name: '' }]);
  });

  it('starts a new ledger with the defaults, named, in its own Kyiv month', async () => {
    // 1 November, 00:30 in Kyiv.
    const later = await createUserWithLedger(
      db!,
      config.totpKey,
      { username: 'olena', email: 'olena@example.com', ledgerName: 'Home' },
      new Date('2026-10-31T22:30:00Z'),
    );
    const [seeded] = await db!.query<RowDataPacket[]>(
      `SELECT DATE_FORMAT(m.list_month, '%Y-%m-%d') AS list_month, m.deleted_at, m.display_name
         FROM category_months m JOIN categories c ON c.category_id = m.category_id
        WHERE c.ledger_id = ? ORDER BY c.sort_order`,
      [later.ledgerId],
    );
    expect(seeded).toHaveLength(15);
    expect(new Set(seeded.map((r) => `${r.list_month}/${r.deleted_at}`))).toEqual(new Set(['2026-11-01/null']));
    expect(seeded.map((r) => r.display_name)).toEqual(DEFAULT_CATEGORIES.map((c) => c.displayName));
  });
});

describe.skipIf(!(await testDbReachable()))('020_drop_notion_tables (MySQL)', () => {
  const config = testConfig();
  const migration = '020_drop_notion_tables.sql';
  const keptTables = ['expenses', 'categories', 'ledgers', 'income_items', 'month_balances'];
  let dir: string | undefined;
  let db: Db | undefined;

  afterAll(async () => {
    await db?.end();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  async function notionTables(): Promise<string[]> {
    const [tables] = await db!.query<RowDataPacket[]>("SHOW TABLES LIKE 'notion%'");
    return tables.map((table) => Object.values(table)[0] as string);
  }

  /** Every row of each kept table, in primary-key order. */
  async function keptRows(): Promise<Record<string, RowDataPacket[]>> {
    const snapshot: Record<string, RowDataPacket[]> = {};
    for (const table of keptTables) {
      const [rows] = await db!.query<RowDataPacket[]>(`SELECT * FROM ${table} ORDER BY 1, 2`);
      snapshot[table] = rows;
    }
    return snapshot;
  }

  it('leaves a fresh database with no notion tables', async () => {
    await resetSchema();
    db = createDb(TEST_DB_URL!);
    expect(await notionTables()).toEqual([]);
    expect(await runMigrations(TEST_DB_URL!)).toEqual([]);
  });

  it('drops the tables and their rows from a 019 database, and keeps everything else', async () => {
    dir = await oldSchema('019_category_icons.sql');
    const owner = await makeUser(db!, config, 'ivanka');
    const [[groceries]] = await db!.query<RowDataPacket[]>(
      "SELECT category_id FROM categories WHERE ledger_id = ? AND tech_name = 'groceries'",
      [owner.ledgerId],
    );
    const categoryId = groceries!.category_id as number;
    const [grocery] = await db!.query<ResultSetHeader>(
      "INSERT INTO expenses (category_id, expense_date, name, amount_eur, created_by) VALUES (?, '2026-10-01', 'Lidl', 12.5, ?)",
      [categoryId, owner.userId],
    );
    const [counted] = await db!.query<ResultSetHeader>(
      "INSERT INTO expenses (category_id, expense_date, name, amount_eur, created_by) VALUES (?, '2026-10-02', 'Billa', 7, ?)",
      [categoryId, owner.userId],
    );
    await db!.query(
      "INSERT INTO income_items (ledger_id, income_month, title, amount_eur, created_by) VALUES (?, '2026-10-01', 'Salary', 3000, ?)",
      [owner.ledgerId, owner.userId],
    );
    await db!.query(
      "INSERT INTO month_balances (ledger_id, balance_month, opening_eur, closing_eur) VALUES (?, '2026-10-01', 100, 80)",
      [owner.ledgerId],
    );
    const pageId = 'a'.repeat(32);
    await db!.query('INSERT INTO notion_syncs (ledger_id, last_synced_at) VALUES (?, NOW())', [owner.ledgerId]);
    await db!.query(
      "INSERT INTO notion_grocery_rows (expense_id, notion_page_id, sent_name, sent_amount_eur, sent_date) VALUES (?, ?, 'Lidl', 12.5, '2026-10-01')",
      [grocery.insertId, pageId],
    );
    const [add] = await db!.query<ResultSetHeader>(
      "INSERT INTO notion_total_adds (category_id, add_month, notion_page_id, base_amount, expected_amount) VALUES (?, '2026-10-01', ?, 0, 7)",
      [categoryId, pageId],
    );
    await db!.query('INSERT INTO notion_counted_expenses (expense_id, add_id) VALUES (?, ?)', [
      counted.insertId,
      add.insertId,
    ]);
    expect(await notionTables()).toHaveLength(4);
    const before = await keptRows();
    expect(before.expenses).toHaveLength(2);

    await copyFile(join(MIGRATIONS_DIR, migration), join(dir, migration));
    expect(await runMigrations(TEST_DB_URL!, dir)).toEqual([migration]);
    expect(await runMigrations(TEST_DB_URL!, dir)).toEqual([]);

    expect(await notionTables()).toEqual([]);
    expect(await keptRows()).toEqual(before);
  });

  it('runs cleanly where the tables are already gone, or only some are', async () => {
    // What a crash would leave: some tables dropped, and no schema_migrations row for 020.
    await db!.query('CREATE TABLE notion_syncs (ledger_id INT UNSIGNED PRIMARY KEY)');
    await db!.query('DELETE FROM schema_migrations WHERE version = ?', [migration]);

    expect(await runMigrations(TEST_DB_URL!, dir)).toEqual([migration]);
    expect(await notionTables()).toEqual([]);
  });
});
