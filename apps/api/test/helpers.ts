import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import mysql from 'mysql2/promise';
import { createUserWithLedger } from '../src/admin.js';
import { base32Decode, hotp, timeStep } from '../src/auth/totp.js';
import type { Config } from '../src/config.js';
import type { Db } from '../src/db.js';
import { runMigrations } from '../src/migrate.js';
import type { RateFetcher } from '../src/rates/nbu.js';

export const TEST_DB_URL = process.env.DATABASE_URL_TEST;

/** Default rate lookup for tests: never touches the network. */
export const offlineRates: RateFetcher = async () => {
  throw new Error('NBU is not reachable in tests');
};

export async function testDbReachable(): Promise<boolean> {
  if (!TEST_DB_URL) return false;
  try {
    const conn = await mysql.createConnection({ uri: TEST_DB_URL, connectTimeout: 1000 });
    await conn.end();
    return true;
  } catch {
    return false;
  }
}

export function testConfig(totpKey = randomBytes(32)): Config {
  return {
    env: 'test',
    host: '127.0.0.1',
    port: 0,
    logLevel: 'silent',
    databaseUrl: TEST_DB_URL!,
    totpKey,
    sessionTtlMinutes: 30,
    cookieSecure: false,
    corsOrigins: [],
  };
}

/** Drops every table in the test database and runs all migrations (or those in `migrationsDir`). */
export async function resetSchema(migrationsDir?: string): Promise<void> {
  const conn = await mysql.createConnection({ uri: TEST_DB_URL!, multipleStatements: true });
  const [tables] = await conn.query<mysql.RowDataPacket[]>('SHOW TABLES');
  const names = tables.map((t) => Object.values(t)[0] as string);
  if (names.length) {
    await conn.query(
      `SET FOREIGN_KEY_CHECKS = 0; DROP TABLE ${names.map((n) => `\`${n}\``).join(', ')}; SET FOREIGN_KEY_CHECKS = 1;`,
    );
  }
  await conn.end();
  await runMigrations(TEST_DB_URL!, migrationsDir);
}

const DATA_TABLES = [
  'category_orders',
  'exchange_rates',
  'income_items',
  'month_actual_ends',
  'month_balances',
  'savings_entries',
  'savings_goals',
  'category_budgets',
  'expenses',
  'category_months',
  'categories',
  'ledger_invites',
  'ledger_members',
  'ledgers',
  'passkey_challenges',
  'passkeys',
  'sessions',
  'login_throttle',
  'known_devices',
  'users',
];

export async function clearData(db: Db): Promise<void> {
  const conn = await db.getConnection();
  try {
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const t of DATA_TABLES) await conn.query(`DELETE FROM ${t}`);
    await conn.query('SET FOREIGN_KEY_CHECKS = 1');
  } finally {
    conn.release();
  }
}

export interface TestUser {
  userId: number;
  ledgerId: number;
  username: string;
  secret: Buffer;
}

/** A user with a ledger whose September and October 2026 have the 15 defaults; other months have no budget. */
export async function makeUser(db: Db, config: Config, username: string): Promise<TestUser> {
  const created = await createUserWithLedger(
    db,
    config.totpKey,
    { username, email: `${username}@example.com`, ledgerName: 'Home' },
    new Date('2026-10-06T10:00:00Z'), // every suite's clock
  );
  await storeMonthList(db, created.ledgerId, '2026-09', []);
  const secret = base32Decode(new URL(created.otpauthUri).searchParams.get('secret')!);
  return { userId: created.userId, ledgerId: created.ledgerId, username, secret };
}

/**
 * Replaces a month's own category list ('YYYY-MM'): every category of the ledger except the `without` tech_names.
 * Other months keep their own lists.
 */
export async function storeMonthList(db: Db, ledgerId: number, month: string, without: string[]): Promise<void> {
  await db.query(
    `DELETE m FROM category_months m JOIN categories c ON c.category_id = m.category_id
      WHERE c.ledger_id = ? AND m.list_month = ?`,
    [ledgerId, `${month}-01`],
  );
  // mysql2 turns an empty NOT IN () into a syntax error, so the condition is only added when there's something to skip.
  await db.query(
    `INSERT INTO category_months (category_id, list_month, display_name)
     SELECT category_id, ?, display_name FROM categories WHERE ledger_id = ?${without.length ? ' AND tech_name NOT IN (?)' : ''}`,
    [`${month}-01`, ledgerId, ...(without.length ? [without] : [])],
  );
}

/** A savings goal stored with raw SQL; returns its id. `withMoney` is how a goal deleted with its money is marked. */
export async function insertGoal(
  db: Db,
  ledgerId: number,
  {
    name = 'School',
    starting = '0.00',
    deletedAt = null,
    withMoney = false,
  }: { name?: string; starting?: string; deletedAt?: Date | null; withMoney?: boolean } = {},
): Promise<number> {
  const [res] = await db.query<mysql.ResultSetHeader>(
    'INSERT INTO savings_goals (ledger_id, name, starting_eur, deleted_at, deleted_with_money) VALUES (?, ?, ?, ?, ?)',
    [ledgerId, name, starting, deletedAt, withMoney],
  );
  return res.insertId;
}

/** Money added to a goal on `date`, stored with raw SQL, so that any date can be used; returns the entry's id. */
export async function insertSavingsEntry(
  db: Db,
  goalId: number,
  date: string,
  amount: string,
  userId: number,
  deletedAt: Date | null = null,
): Promise<number> {
  const [res] = await db.query<mysql.ResultSetHeader>(
    `INSERT INTO savings_entries (goal_id, entry_date, amount_eur, amount_uah, eur_uah_rate, entered_currency,
                                  created_by, deleted_at)
     VALUES (?, ?, ?, '0.00', '50.0000', 'EUR', ?, ?)`,
    [goalId, date, amount, userId, deletedAt],
  );
  return res.insertId;
}

/** Logs in as a native client and returns the bearer header for later requests. */
export async function authHeader(app: FastifyInstance, user: TestUser, now: Date): Promise<{ authorization: string }> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username: user.username, code: hotp(user.secret, timeStep(now.getTime())), client: 'native' },
  });
  if (res.statusCode !== 200) throw new Error(`login failed: ${res.statusCode} ${res.body}`);
  return { authorization: `Bearer ${res.json().token}` };
}

/**
 * The exact 400 body for malformed 'YYYY-MM' months, one Zod issue per field in the order given. The pattern is
 * written out, not imported, so a changed month regex fails the tests that use it.
 */
export function badMonthReply(...fields: string[]) {
  return {
    error: 'invalid_request',
    issues: fields.map((field) => ({
      origin: 'string',
      code: 'invalid_format',
      format: 'regex',
      pattern: '/^\\d{4}-(0[1-9]|1[0-2])$/',
      path: [field],
      message: 'expected YYYY-MM',
    })),
  };
}
