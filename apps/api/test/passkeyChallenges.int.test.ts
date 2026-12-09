import type { RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashToken } from '../src/auth/sessions.js';
import { createDb, type Db } from '../src/db.js';
import { issueChallenge, takeChallenge } from '../src/passkeys/challenges.js';
import { clearData, resetSchema, TEST_DB_URL, testDbReachable } from './helpers.js';

const T = new Date('2026-10-06T10:00:00Z');
const secondsAfterT = (seconds: number) => new Date(T.getTime() + seconds * 1000);

describe.skipIf(!(await testDbReachable()))('passkey challenges (MySQL)', () => {
  let db: Db;

  beforeAll(async () => {
    await resetSchema();
    db = createDb(TEST_DB_URL!);
  });
  afterAll(async () => db.end());
  beforeEach(async () => {
    await clearData(db);
  });

  const rows = async () =>
    (
      await db.query<RowDataPacket[]>('SELECT challenge_hash, ceremony, user_id, expires_at FROM passkey_challenges')
    )[0];

  it('stores only the hash of a random base64url challenge, for 5 minutes', async () => {
    const challenge = await issueChallenge(db, T);

    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await rows()).toEqual([
      { challenge_hash: hashToken(challenge), ceremony: 'sign_in', user_id: null, expires_at: secondsAfterT(300) },
    ]);
    expect(await issueChallenge(db, T)).not.toBe(challenge);
  });

  it('accepts a challenge once, then never again', async () => {
    const challenge = await issueChallenge(db, T);

    expect(await takeChallenge(db, challenge, secondsAfterT(300))).toBe(true);
    expect(await takeChallenge(db, challenge, secondsAfterT(300))).toBe(false);
    expect(await rows()).toEqual([]);
  });

  it('accepts a challenge for only one of two requests that both found it', async () => {
    const challenge = await issueChallenge(db, T);
    // Holds each request after its SELECT until the other has read the row too, so both go on to the DELETE.
    let reads = 0;
    let release = () => {};
    const bothRead = new Promise<void>((resolve) => (release = resolve));
    const overlapping = {
      query: async (sql: string, values: unknown[]) => {
        const result = await db.query(sql, values);
        if (sql.startsWith('SELECT')) {
          if (++reads === 2) release();
          await bothRead;
        }
        return result;
      },
    } as unknown as Db;

    const taken = await Promise.all([
      takeChallenge(overlapping, challenge, T),
      takeChallenge(overlapping, challenge, T),
    ]);

    expect(taken.sort()).toEqual([false, true]);
  });

  it('refuses an expired challenge and deletes it', async () => {
    const challenge = await issueChallenge(db, T);

    expect(await takeChallenge(db, challenge, secondsAfterT(301))).toBe(false);
    expect(await rows()).toEqual([]);
  });

  it('refuses a challenge it never issued', async () => {
    expect(await takeChallenge(db, 'never-issued', T)).toBe(false);
  });

  it('removes expired challenges when it issues a new one', async () => {
    await issueChallenge(db, T);
    const kept = await issueChallenge(db, secondsAfterT(200));

    await issueChallenge(db, secondsAfterT(301));

    const hashes = (await rows()).map((row) => row.challenge_hash);
    expect(hashes).toHaveLength(2);
    expect(hashes).toContain(hashToken(kept));
  });
});
