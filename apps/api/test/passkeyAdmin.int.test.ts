import type { RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/db.js';
import { importPasskey } from '../src/passkeys/admin.js';
import type { PasskeyFile } from '../src/passkeys/passkeyFile.js';
import {
  clearData,
  makeUser,
  resetSchema,
  TEST_DB_URL,
  testConfig,
  testDbReachable,
  type TestUser,
} from './helpers.js';
import { passkeyFileOf, TestAuthenticator } from './passkeyAuthenticator.js';

const T = new Date('2026-10-06T10:00:00Z');

describe.skipIf(!(await testDbReachable()))('passkey admin (MySQL)', () => {
  let db: Db;
  let ann: TestUser;
  let bob: TestUser;

  /** The file of a new passkey for `username`. */
  const newFile = (username: string, fields: Partial<PasskeyFile> = {}) =>
    passkeyFileOf(new TestAuthenticator({ origin: 'http://localhost:8081', rpId: 'localhost' }), {
      username,
      ...fields,
    });

  /** Everything an import may change: who has which handle, and every stored passkey. */
  async function stored() {
    const [users] = await db.query<RowDataPacket[]>('SELECT username, passkey_user_id FROM users ORDER BY username');
    const [passkeys] = await db.query<RowDataPacket[]>('SELECT * FROM passkeys ORDER BY passkey_id');
    return { users, passkeys };
  }

  beforeAll(async () => {
    await resetSchema();
    db = createDb(TEST_DB_URL!);
  });
  afterAll(async () => db?.end());
  beforeEach(async () => {
    await clearData(db);
    bob = await makeUser(db, testConfig(), 'bob');
    ann = await makeUser(db, testConfig(), 'ann');
  });

  describe('importPasskey', () => {
    it('stores the passkey for the user with that username, and their handle', async () => {
      const file = await newFile('ann');

      const imported = await importPasskey(db, file, T);

      const { users, passkeys } = await stored();
      expect(imported).toEqual({ passkeyId: passkeys[0]!.passkey_id });
      expect(passkeys).toEqual([
        {
          passkey_id: expect.any(Number),
          user_id: ann.userId,
          credential_id: Buffer.from(file.credentialId, 'base64url'),
          public_key: Buffer.from(file.publicKey, 'base64url'),
          sign_count: 0,
          transports: 'hybrid,internal',
          backed_up: 1,
          name: 'MacBook',
          created_at: T,
          last_used_at: null,
        },
      ]);
      expect(users).toEqual([
        { username: 'ann', passkey_user_id: Buffer.from(file.userHandle, 'base64url') },
        { username: 'bob', passkey_user_id: null },
      ]);
    });

    it('gives each of two users their own', async () => {
      expect(await importPasskey(db, await newFile('ann'), T)).toHaveProperty('passkeyId');
      expect(await importPasskey(db, await newFile('bob'), T)).toHaveProperty('passkeyId');
      expect((await stored()).passkeys.map((passkey) => passkey.user_id)).toEqual([ann.userId, bob.userId]);
    });

    it.each<[string, string, (annsFile: PasskeyFile) => Promise<PasskeyFile>]>([
      ['an unknown username', 'no_such_user', () => newFile('carol')],
      ['the same file twice', 'already_stored', async (annsFile) => annsFile],
      [
        'a passkey another user has',
        'already_stored',
        ({ credentialId, publicKey }) => newFile('bob', { credentialId, publicKey }),
      ],
      ['a second passkey for a user', 'has_passkey', () => newFile('ann')],
      ["another user's handle", 'handle_taken', ({ userHandle }) => newFile('bob', { userHandle })],
    ])('refuses %s and changes nothing', async (_case, error, makeFile) => {
      const annsFile = await newFile('ann');
      await importPasskey(db, annsFile, T);
      const before = await stored();

      expect(await importPasskey(db, await makeFile(annsFile), T)).toEqual({ error });

      expect(await stored()).toEqual(before);
    });

    it('accepts the same file again after a delete, and so a new passkey with a new handle', async () => {
      const first = await newFile('ann');
      const second = await newFile('ann');
      for (const file of [first, first, second]) {
        expect(await importPasskey(db, file, T)).toHaveProperty('passkeyId');
        expect((await stored()).users[0]!.passkey_user_id).toEqual(Buffer.from(file.userHandle, 'base64url'));
        await db.query('DELETE FROM passkeys');
      }
    });

    it('stores one of two passkeys imported for a user at once, with its handle', async () => {
      const files = [await newFile('ann'), await newFile('ann')];

      const results = await Promise.all(files.map((file) => importPasskey(db, file, T)));

      expect(results).toContainEqual({ error: 'has_passkey' });
      const winner = files[results.findIndex((result) => 'passkeyId' in result)]!;
      const { users, passkeys } = await stored();
      expect(passkeys.map((passkey) => passkey.credential_id)).toEqual([Buffer.from(winner.credentialId, 'base64url')]);
      expect(users[0]!.passkey_user_id).toEqual(Buffer.from(winner.userHandle, 'base64url'));
    });
  });
});
