import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { hotp, timeStep } from '../src/auth/totp.js';
import type { Config } from '../src/config.js';
import { createDb, type Db } from '../src/db.js';
import {
  authHeader,
  clearData,
  makeUser,
  offlineRates,
  resetSchema,
  TEST_DB_URL,
  testConfig,
  testDbReachable,
  type TestUser,
} from './helpers.js';

const T = new Date('2026-10-06T10:00:00Z');
const RP_ID = 'localhost';
const ORIGIN = 'http://localhost:8081';

describe.skipIf(!(await testDbReachable()))('passkey routes (MySQL)', () => {
  const totpKey = randomBytes(32);
  const config: Config = { ...testConfig(totpKey), passkeys: { rpId: RP_ID, origins: [ORIGIN] } };
  let db: Db;
  let app: FastifyInstance;
  let offApp: FastifyInstance;
  let clock: Date;
  let ann: TestUser;
  let bob: TestUser;

  /** The code after the one `authHeader` spent: a fresh, unused code for a step-up on the same clock. */
  const nextCode = (user: TestUser) => hotp(user.secret, timeStep(clock.getTime()) + 1);
  const list = (headers: Record<string, string>) => app.inject({ method: 'GET', url: '/api/passkeys', headers });
  const options = (headers: Record<string, string>, payload: object, on = app) =>
    on.inject({ method: 'POST', url: '/api/passkeys/registration/options', headers, payload });

  async function seedPasskeys(user: TestUser, count: number): Promise<void> {
    for (let i = 0; i < count; i++) {
      await db.query(
        `INSERT INTO passkeys (user_id, credential_id, public_key, sign_count, backed_up, name, created_at)
         VALUES (?, ?, ?, 0, 1, 'Passkey', ?)`,
        [user.userId, randomBytes(16), randomBytes(77), T],
      );
    }
  }

  beforeAll(async () => {
    await resetSchema();
    db = createDb(TEST_DB_URL!);
    app = await buildApp({ config, db, now: () => clock, fetchRate: offlineRates });
    offApp = await buildApp({ config: testConfig(totpKey), db, now: () => clock, fetchRate: offlineRates });
  });

  afterAll(async () => {
    await app?.close();
    await offApp?.close();
    await db?.end();
  });

  beforeEach(async () => {
    await clearData(db);
    clock = T;
    ann = await makeUser(db, config, 'ann');
    bob = await makeUser(db, config, 'bob');
  });

  describe('switched off', () => {
    it('answers 404 for the list and the registration options', async () => {
      const headers = await authHeader(offApp, ann, clock);
      const listed = await offApp.inject({ method: 'GET', url: '/api/passkeys', headers });
      const started = await options(headers, { code: nextCode(ann) }, offApp);

      expect([listed.statusCode, listed.json()]).toEqual([404, { error: 'not_found' }]);
      expect([started.statusCode, started.json()]).toEqual([404, { error: 'not_found' }]);
    });
  });

  describe('GET /api/passkeys', () => {
    it('needs a session', async () => {
      expect((await list({})).statusCode).toBe(401);
    });

    it('lists none at first', async () => {
      const res = await list(await authHeader(app, ann, clock));
      expect([res.statusCode, res.json()]).toEqual([200, { passkeys: [] }]);
    });
  });

  describe('POST /api/passkeys/registration/options', () => {
    it('needs a session', async () => {
      expect((await options({}, { code: '123456' })).statusCode).toBe(401);
    });

    it('answers options for a discoverable, user-verified passkey and sets the challenge cookie', async () => {
      const res = await options(await authHeader(app, ann, clock), { code: nextCode(ann) });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.rp).toEqual({ id: RP_ID, name: 'Kopiyka' });
      expect(body.user.name).toBe('ann');
      expect(body.attestation).toBe('none');
      expect(body.authenticatorSelection).toMatchObject({ residentKey: 'required', userVerification: 'required' });
      expect(body.excludeCredentials).toEqual([]);
      expect(body.challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
      const cookie = res.cookies.find((c) => c.name === 'kopiyka_passkey');
      expect(cookie).toMatchObject({
        value: body.challenge,
        httpOnly: true,
        sameSite: 'Strict',
        path: '/api/passkeys',
        maxAge: 300,
      });
    });

    it('gives each user one random handle, never the user id or the username', async () => {
      const first = (await options(await authHeader(app, ann, clock), { code: nextCode(ann) })).json();
      clock = new Date(T.getTime() + 60_000);
      const again = (await options(await authHeader(app, ann, clock), { code: nextCode(ann) })).json();
      const bobs = (await options(await authHeader(app, bob, clock), { code: nextCode(bob) })).json();

      const handle = Buffer.from(first.user.id, 'base64url');
      expect(handle).toHaveLength(32);
      expect(again.user.id).toBe(first.user.id);
      expect(bobs.user.id).not.toBe(first.user.id);
      expect(handle.toString('utf8')).not.toContain('ann');
      expect(first.user.id).not.toBe(Buffer.from(String(ann.userId)).toString('base64url'));
      const [rows] = await db.query<RowDataPacket[]>('SELECT passkey_user_id FROM users WHERE user_id = ?', [
        ann.userId,
      ]);
      expect(Buffer.from(rows[0]!.passkey_user_id).equals(handle)).toBe(true);
    });

    it('lists the passkeys the user already has as excluded', async () => {
      await seedPasskeys(ann, 2);
      const res = await options(await authHeader(app, ann, clock), { code: nextCode(ann) });
      expect(res.json().excludeCredentials).toHaveLength(2);
    });

    it('refuses the code the sign-in just used, as already spent', async () => {
      const headers = await authHeader(app, ann, clock);
      const res = await options(headers, { code: hotp(ann.secret, timeStep(clock.getTime())) });
      expect([res.statusCode, res.json()]).toEqual([403, { error: 'invalid_code' }]);
    });

    it('refuses a wrong code with 403, not 401, so the app stays signed in', async () => {
      const res = await options(await authHeader(app, ann, clock), { code: '000000' });
      expect([res.statusCode, res.json()]).toEqual([403, { error: 'invalid_code' }]);
      expect(res.cookies.find((c) => c.name === 'kopiyka_passkey')).toBeUndefined();
    });

    it('blocks after 5 wrong codes', async () => {
      const headers = await authHeader(app, ann, clock);
      for (let i = 0; i < 5; i++) expect((await options(headers, { code: '000000' })).statusCode).toBe(403);

      const res = await options(headers, { code: nextCode(ann) });
      expect([res.statusCode, res.json()]).toEqual([429, { error: 'blocked' }]);
    });

    it('refuses an 11th passkey before it spends the code', async () => {
      await seedPasskeys(ann, 10);
      const headers = await authHeader(app, ann, clock);

      const res = await options(headers, { code: nextCode(ann) });
      expect([res.statusCode, res.json()]).toEqual([409, { error: 'passkey_limit' }]);
      await db.query('DELETE FROM passkeys WHERE user_id = ?', [ann.userId]);
      expect((await options(headers, { code: nextCode(ann) })).statusCode).toBe(200);
    });

    it('refuses a code that is not 6 digits', async () => {
      const res = await options(await authHeader(app, ann, clock), { code: '12345' });
      expect([res.statusCode, res.json().error]).toEqual([400, 'invalid_request']);
    });
  });
});
