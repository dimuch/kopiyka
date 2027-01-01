import mysql, { type RowDataPacket } from 'mysql2/promise';
import { describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate.js';
import { resetSchema, TEST_DB_URL, testDbReachable } from './helpers.js';

describe.skipIf(!(await testDbReachable()))('migration 024_savings_goal_deleted_with_money (MySQL)', () => {
  it('adds a flag that is 0 unless set, also when run again after a crash before it was recorded', async () => {
    await resetSchema();
    const conn = await mysql.createConnection({ uri: TEST_DB_URL! });
    const shape = async () => {
      const [columns] = await conn.query<RowDataPacket[]>(
        "SHOW COLUMNS FROM savings_goals WHERE Field = 'deleted_with_money'",
      );
      return columns.map((column) => [column.Type, column.Null, column.Default]);
    };
    expect(await shape()).toEqual([['tinyint(1)', 'NO', '0']]);

    await conn.query(
      "INSERT INTO users (username, email, totp_secret_enc) VALUES ('owner', 'owner@example.test', x'00')",
    );
    await conn.query('INSERT INTO ledgers (owner_user_id) SELECT user_id FROM users');
    await conn.query("INSERT INTO savings_goals (ledger_id, name) SELECT ledger_id, 'Vacation' FROM ledgers");
    await conn.query("DELETE FROM schema_migrations WHERE version = '024_savings_goal_deleted_with_money.sql'");
    expect(await runMigrations(TEST_DB_URL!)).toEqual(['024_savings_goal_deleted_with_money.sql']);
    expect(await shape()).toEqual([['tinyint(1)', 'NO', '0']]);
    const [goals] = await conn.query<RowDataPacket[]>('SELECT name, deleted_with_money FROM savings_goals');
    expect(goals).toEqual([{ name: 'Vacation', deleted_with_money: 0 }]);
    expect(await runMigrations(TEST_DB_URL!)).toEqual([]);
    await conn.end();
  });
});
