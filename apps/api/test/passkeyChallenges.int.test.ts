import type { RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashToken } from '../src/auth/sessions.js';
import { createDb, type Db } from '../src/db.js';
import { issueChallenge, takeChallenge } from '../src/passkeys/challenges.js';
import { clearData, makeUser, resetSchema, TEST_DB_URL, testConfig, testDbReachable } from './helpers.js';

const T = new Date('2026-10-06T10:00:00Z');
const secondsAfterT = (seconds: number) => new Date(T.getTime() + seconds * 1000);

describe.skipIf(!(await testDbReachable()))('passkey challenges (MySQL)', () => {
  let db: Db;
  let userId: number;

  beforeAll(async () => {
    await resetSchema();
    db = createDb(TEST_DB_URL!);
  });
  afterAll(async () => db.end());
  beforeEach(async () => {
    await clearData(db);
    userId = (await makeUser(db, testConfig(), 'ann')).userId;
  });

  const rows = async () =>
    (
      await db.query<RowDataPacket[]>('SELECT challenge_hash, ceremony, user_id, expires_at FROM passkey_challenges')
    )[0];

  it('stores only the hash of a random base64url challenge, for 5 minutes', async () => {
    const challenge = await issueChallenge(db, { ceremony: 'register', userId }, T);

    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await rows()).toEqual([
      { challenge_hash: hashToken(challenge), ceremony: 'register', user_id: userId, expires_at: secondsAfterT(300) },
    ]);
    expect(await issueChallenge(db, { ceremony: 'sign_in', userId: null }, T)).not.toBe(challenge);
  });

  it('gives a challenge back once, then never again', async () => {
    const challenge = await issueChallenge(db, { ceremony: 'register', userId }, T);

    expect(await takeChallenge(db, challenge, 'register', secondsAfterT(300))).toEqual({ userId });
    expect(await takeChallenge(db, challenge, 'register', secondsAfterT(300))).toBeNull();
    expect(await rows()).toEqual([]);
  });

  it('keeps a sign-in challenge without a user', async () => {
    const challenge = await issueChallenge(db, { ceremony: 'sign_in', userId: null }, T);
    expect(await takeChallenge(db, challenge, 'sign_in', T)).toEqual({ userId: null });
  });

  it('refuses an expired challenge and deletes it', async () => {
    const challenge = await issueChallenge(db, { ceremony: 'register', userId }, T);

    expect(await takeChallenge(db, challenge, 'register', secondsAfterT(301))).toBeNull();
    expect(await rows()).toEqual([]);
  });

  it('refuses a challenge made for the other ceremony and deletes it', async () => {
    const challenge = await issueChallenge(db, { ceremony: 'sign_in', userId: null }, T);

    expect(await takeChallenge(db, challenge, 'register', T)).toBeNull();
    expect(await rows()).toEqual([]);
  });

  it('refuses a challenge it never issued', async () => {
    expect(await takeChallenge(db, 'never-issued', 'sign_in', T)).toBeNull();
  });

  it('removes expired challenges when it issues a new one', async () => {
    await issueChallenge(db, { ceremony: 'sign_in', userId: null }, T);
    const kept = await issueChallenge(db, { ceremony: 'sign_in', userId: null }, secondsAfterT(200));

    await issueChallenge(db, { ceremony: 'sign_in', userId: null }, secondsAfterT(301));

    const hashes = (await rows()).map((row) => row.challenge_hash);
    expect(hashes).toHaveLength(2);
    expect(hashes).toContain(hashToken(kept));
  });
});
