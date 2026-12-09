import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { Config } from '../src/config.js';
import { createDb, type Db } from '../src/db.js';
import { clearData, offlineRates, resetSchema, TEST_DB_URL, testConfig, testDbReachable } from './helpers.js';

const T = new Date('2026-10-06T10:00:00Z');
const RP_ID = 'localhost';
const ORIGIN = 'http://localhost:8081';

describe.skipIf(!(await testDbReachable()))('passkey sign-in (MySQL)', () => {
  const totpKey = randomBytes(32);
  const config: Config = { ...testConfig(totpKey), passkeys: { rpId: RP_ID, origins: [ORIGIN] } };
  let db: Db;
  let app: FastifyInstance;
  let offApp: FastifyInstance;
  let clock: Date;

  const status = (on = app) => on.inject({ method: 'GET', url: '/api/passkeys/status' });
  const startSignIn = (on = app) => on.inject({ method: 'POST', url: '/api/passkeys/sign-in/options' });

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
  });

  describe('GET /api/passkeys/status', () => {
    it('answers 204 when passkeys are on and 404 when they are off', async () => {
      expect((await status()).statusCode).toBe(204);
      const off = await status(offApp);
      expect([off.statusCode, off.json()]).toEqual([404, { error: 'not_found' }]);
    });
  });

  describe('POST /api/passkeys/sign-in/options', () => {
    it('answers 404 when passkeys are off', async () => {
      const res = await startSignIn(offApp);
      expect([res.statusCode, res.json()]).toEqual([404, { error: 'not_found' }]);
    });

    it('needs no username, names no credentials and sets a sign-in challenge', async () => {
      const res = await startSignIn();

      expect(res.statusCode).toBe(200);
      const options = res.json();
      expect(options).toMatchObject({ rpId: RP_ID, userVerification: 'required' });
      expect(options.allowCredentials ?? []).toEqual([]);
      expect(options.challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(res.cookies.find((cookie) => cookie.name === 'kopiyka_passkey')).toMatchObject({
        value: options.challenge,
        httpOnly: true,
        sameSite: 'Strict',
        path: '/api/passkeys',
        maxAge: 300,
      });
      const [rows] = await db.query<RowDataPacket[]>('SELECT ceremony, user_id FROM passkey_challenges');
      expect(rows).toEqual([{ ceremony: 'sign_in', user_id: null }]);
    });
  });
});
