import mysql, { type RowDataPacket } from 'mysql2/promise';
import { describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate.js';
import { resetSchema, TEST_DB_URL, testDbReachable } from './helpers.js';

describe.skipIf(!(await testDbReachable()))('migration 023_expense_savings_goal (MySQL)', () => {
  it('adds a nullable goal to expenses, also when run again after a crash before it was recorded', async () => {
    await resetSchema();
    const conn = await mysql.createConnection({ uri: TEST_DB_URL! });
    const shape = async () => {
      const [columns] = await conn.query<RowDataPacket[]>("SHOW COLUMNS FROM expenses WHERE Field = 'savings_goal_id'");
      const [keys] = await conn.query<RowDataPacket[]>(
        `SELECT constraint_name AS name, referenced_table_name AS parent FROM information_schema.key_column_usage
          WHERE table_schema = DATABASE() AND table_name = 'expenses' AND column_name = 'savings_goal_id'`,
      );
      return [columns.map((column) => [column.Type, column.Null, column.Default]), keys];
    };
    const added = [[['int unsigned', 'YES', null]], [{ name: 'fk_expenses_savings_goal', parent: 'savings_goals' }]];
    expect(await shape()).toEqual(added);

    await conn.query("DELETE FROM schema_migrations WHERE version = '023_expense_savings_goal.sql'");
    expect(await runMigrations(TEST_DB_URL!)).toEqual(['023_expense_savings_goal.sql']);
    expect(await shape()).toEqual(added);
    expect(await runMigrations(TEST_DB_URL!)).toEqual([]);
    await conn.end();
  });
});
