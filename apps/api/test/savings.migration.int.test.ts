import mysql, { type Connection, type RowDataPacket } from 'mysql2/promise';
import { describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate.js';
import { resetSchema, TEST_DB_URL, testDbReachable } from './helpers.js';

async function shape(conn: Connection, table: string) {
  const [columns] = await conn.query<RowDataPacket[]>('SHOW COLUMNS FROM ??', [table]);
  return columns.map((column) => [column.Field, column.Type, column.Null]);
}

const GOALS = [
  ['goal_id', 'int unsigned', 'NO'],
  ['ledger_id', 'int unsigned', 'NO'],
  ['name', 'varchar(40)', 'NO'],
  ['icon', 'varchar(40)', 'YES'],
  ['starting_eur', 'decimal(12,2)', 'NO'],
  ['created_at', 'datetime', 'NO'],
  ['deleted_at', 'datetime', 'YES'],
  ['deleted_with_money', 'tinyint(1)', 'NO'], // migration 024
];

const ENTRIES = [
  ['entry_id', 'bigint unsigned', 'NO'],
  ['goal_id', 'int unsigned', 'NO'],
  ['entry_date', 'date', 'NO'],
  ['note', 'varchar(200)', 'NO'],
  ['amount_eur', 'decimal(12,2)', 'NO'],
  ['amount_uah', 'decimal(14,2)', 'NO'],
  ['eur_uah_rate', 'decimal(10,4)', 'NO'],
  ['entered_currency', "enum('EUR','UAH')", 'NO'],
  ['created_by', 'int unsigned', 'NO'],
  ['created_at', 'datetime', 'NO'],
  ['deleted_at', 'datetime', 'YES'],
];

describe.skipIf(!(await testDbReachable()))('migration 022_savings (MySQL)', () => {
  it('creates both tables, and running the migrations again changes nothing', async () => {
    await resetSchema();

    const conn = await mysql.createConnection({ uri: TEST_DB_URL! });
    expect(await shape(conn, 'savings_goals')).toEqual(GOALS);
    expect(await shape(conn, 'savings_entries')).toEqual(ENTRIES);
    await conn.end();
    expect(await runMigrations(TEST_DB_URL!)).toEqual([]);
  });

  it('finishes when run again after a crash between the two tables', async () => {
    await resetSchema();

    const conn = await mysql.createConnection({ uri: TEST_DB_URL! });
    await conn.query('DROP TABLE savings_entries');
    await conn.query("DELETE FROM schema_migrations WHERE version = '022_savings.sql'");
    expect(await runMigrations(TEST_DB_URL!)).toEqual(['022_savings.sql']);
    expect(await shape(conn, 'savings_goals')).toEqual(GOALS);
    expect(await shape(conn, 'savings_entries')).toEqual(ENTRIES);
    await conn.end();
  });
});
