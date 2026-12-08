import mysql, { type RowDataPacket } from 'mysql2/promise';
import { describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate.js';
import { resetSchema, TEST_DB_URL, testDbReachable } from './helpers.js';

const shape = (columns: RowDataPacket[]) => columns.map((column) => [column.Field, column.Type, column.Null]);

describe.skipIf(!(await testDbReachable()))('migration 021_passkeys (MySQL)', () => {
  it('adds passkeys, passkey_challenges and the user handle, and running the migrations again changes nothing', async () => {
    await resetSchema();

    const conn = await mysql.createConnection({ uri: TEST_DB_URL! });
    const [passkeys] = await conn.query<RowDataPacket[]>('SHOW COLUMNS FROM passkeys');
    const [challenges] = await conn.query<RowDataPacket[]>('SHOW COLUMNS FROM passkey_challenges');
    const [handle] = await conn.query<RowDataPacket[]>("SHOW COLUMNS FROM users LIKE 'passkey_user_id'");
    await conn.end();

    expect(shape(passkeys)).toEqual([
      ['passkey_id', 'int unsigned', 'NO'],
      ['user_id', 'int unsigned', 'NO'],
      ['credential_id', 'varbinary(1023)', 'NO'],
      ['public_key', 'blob', 'NO'],
      ['sign_count', 'int unsigned', 'NO'],
      ['transports', 'varchar(100)', 'NO'],
      ['backed_up', 'tinyint(1)', 'NO'],
      ['name', 'varchar(100)', 'NO'],
      ['created_at', 'datetime', 'NO'],
      ['last_used_at', 'datetime', 'YES'],
    ]);
    expect(shape(challenges)).toEqual([
      ['challenge_hash', 'char(64)', 'NO'],
      ['ceremony', "enum('register','sign_in')", 'NO'],
      ['user_id', 'int unsigned', 'YES'],
      ['expires_at', 'datetime', 'NO'],
    ]);
    expect(shape(handle)).toEqual([['passkey_user_id', 'binary(32)', 'YES']]);
    expect(await runMigrations(TEST_DB_URL!)).toEqual([]);
  });
});
