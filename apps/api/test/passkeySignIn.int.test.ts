import { randomBytes } from 'node:crypto';
import { Writable } from 'node:stream';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import type { FastifyInstance } from 'fastify';
import type { RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { hotp, timeStep } from '../src/auth/totp.js';
import type { Config } from '../src/config.js';
import { createDb, type Db } from '../src/db.js';
import { deletePasskey, importPasskey } from '../src/passkeys/admin.js';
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
import { type Knobs, newKey, passkeyFileOf, TestAuthenticator } from './passkeyAuthenticator.js';

const T = new Date('2026-10-06T10:00:00Z');
const RP_ID = 'localhost';
const ORIGIN = 'http://localhost:8081';

describe.skipIf(!(await testDbReachable()))('passkey sign-in (MySQL)', () => {
  const totpKey = randomBytes(32);
  const config: Config = {
    ...testConfig(totpKey),
    logLevel: 'info',
    passkeys: { rpId: RP_ID, origins: [ORIGIN] },
  };
  let logs = '';
  const logStream = new Writable({
    write(chunk, _encoding, done) {
      logs += String(chunk);
      done();
    },
  });
  let db: Db;
  let app: FastifyInstance;
  let offApp: FastifyInstance;
  let clock: Date;
  let ann: TestUser;

  const status = (on = app) => on.inject({ method: 'GET', url: '/api/passkeys/status' });
  const startSignIn = (on = app) => on.inject({ method: 'POST', url: '/api/passkeys/sign-in/options' });

  const verify = (
    challenge: string | undefined,
    response: object,
    { on = app, ip = '127.0.0.1', deviceId }: { on?: FastifyInstance; ip?: string; deviceId?: string } = {},
  ) =>
    on.inject({
      method: 'POST',
      url: '/api/passkeys/sign-in/verify',
      remoteAddress: ip,
      cookies: challenge ? { kopiyka_passkey: challenge } : {},
      payload: { response, deviceId },
    });

  /** Gives `user` a passkey the only way there is: the admin import. */
  async function addPasskey(user: TestUser): Promise<TestAuthenticator> {
    const passkey = new TestAuthenticator({ origin: ORIGIN, rpId: RP_ID });
    const file = await passkeyFileOf(passkey, { username: user.username });
    expect(await importPasskey(db, file, clock)).toHaveProperty('passkeyId');
    return passkey;
  }

  /** The whole sign-in with the browser's answer varied by `knobs`. */
  async function signIn(passkey: TestAuthenticator, knobs: Knobs = {}) {
    const { challenge } = (await startSignIn()).json();
    return verify(challenge, passkey.signIn({ challenge }, knobs));
  }

  const sessionCount = async () =>
    Number((await db.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM sessions'))[0][0]!.n);

  beforeAll(async () => {
    await resetSchema();
    db = createDb(TEST_DB_URL!);
    app = await buildApp({ config, db, now: () => clock, fetchRate: offlineRates, logStream });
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
    logs = '';
    ann = await makeUser(db, config, 'ann');
  });

  describe('what the API can do with passkeys', () => {
    it('is asking whether they are on and signing in, nothing else', () => {
      const paths = app
        .printRoutes({ commonPrefix: false })
        .split('\n')
        .filter((line) => line.includes('passkey'))
        .map((line) => line.replace(/^[^/]*/, ''));
      expect(paths.sort()).toEqual([
        '/api/passkeys/sign-in/options (POST)',
        '/api/passkeys/sign-in/verify (POST)',
        '/api/passkeys/status (GET, HEAD)',
      ]);
    });

    it.each([
      ['GET', '/api/passkeys'],
      ['POST', '/api/passkeys/registration/options'],
      ['POST', '/api/passkeys/registration/verify'],
      ['PATCH', '/api/passkeys/1'],
      ['DELETE', '/api/passkeys/1'],
    ] as const)('is not %s %s, on or off, signed in or not', async (method, url) => {
      const signedIn = await authHeader(app, ann, clock);
      for (const on of [app, offApp]) {
        for (const headers of [signedIn, {}]) {
          const res = await on.inject({ method, url, headers });
          expect([res.statusCode, res.json()]).toEqual([404, { error: 'not_found' }]);
        }
      }
    });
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

  describe('POST /api/passkeys/sign-in/verify', () => {
    it('answers 404 when passkeys are off', async () => {
      const res = await verify('anything', {}, { on: offApp });
      expect([res.statusCode, res.json()]).toEqual([404, { error: 'not_found' }]);
    });

    it('signs in without a username, with the same session cookie as a code sign-in', async () => {
      const passkey = await addPasskey(ann);

      const res = await signIn(passkey);

      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({
        expiresAt: new Date(T.getTime() + 30 * 60_000).toISOString(),
        user: { userId: ann.userId, username: 'ann' },
      });
      const session = res.cookies.find((cookie) => cookie.name === 'kopiyka_session')!;
      expect(session).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/api' });
      expect(session.expires).toEqual(new Date(T.getTime() + 30 * 60_000));
      expect(res.cookies.find((cookie) => cookie.name === 'kopiyka_passkey')).toMatchObject({
        value: '',
        path: '/api/passkeys',
      });
      const ledgers = await app.inject({
        method: 'GET',
        url: '/api/ledgers',
        cookies: { kopiyka_session: session.value },
      });
      expect(ledgers.statusCode).toBe(200);
    });

    it('records when the passkey was last used, and its counter', async () => {
      const passkey = await addPasskey(ann);
      clock = new Date(T.getTime() + 60_000);

      expect((await signIn(passkey, { counter: 5, backedUp: false })).statusCode).toBe(200);

      const [rows] = await db.query<RowDataPacket[]>('SELECT sign_count, backed_up, last_used_at FROM passkeys');
      expect(rows).toEqual([{ sign_count: 5, backed_up: 0, last_used_at: clock }]);
    });

    it('accepts a passkey that never counts, again and again', async () => {
      const passkey = await addPasskey(ann);
      expect((await signIn(passkey, { counter: 0 })).statusCode).toBe(200);
      expect((await signIn(passkey, { counter: 0 })).statusCode).toBe(200);
    });

    type Attempt = (passkey: TestAuthenticator) => Promise<{ challenge: string | undefined; response: object }>;
    const answer =
      (knobs: Knobs): Attempt =>
      async (passkey) => {
        const { challenge } = (await startSignIn()).json();
        return { challenge, response: passkey.signIn({ challenge }, knobs) };
      };
    /** Signs in once with `first`, then answers again with `second`. */
    const afterCounter =
      (first: number, second: number): Attempt =>
      async (passkey) => {
        expect((await signIn(passkey, { counter: first })).statusCode).toBe(200);
        return answer({ counter: second })(passkey);
      };
    it.each<[string, Attempt]>([
      ['another origin', answer({ origin: 'https://evil.example' })],
      ['another rp id', answer({ rpId: 'evil.example' })],
      ['no user verification', answer({ uv: false })],
      ['an unknown passkey', async () => answer({})(new TestAuthenticator({ origin: ORIGIN, rpId: RP_ID }))],
      ['a signature by another key', answer({ signWith: newKey() })],
      [
        "another user's handle",
        async (passkey) => {
          const bobs = await addPasskey(await makeUser(db, config, 'bob'));
          return answer({ userHandle: bobs.userHandle })(passkey);
        },
      ],
      [
        'no user handle',
        async (passkey) => {
          const { challenge, response } = await answer({})(passkey);
          const signed = response as AuthenticationResponseJSON;
          delete signed.response.userHandle;
          return { challenge, response: signed };
        },
      ],
      ['a counter that went back', afterCounter(5, 3)],
      ['a counter that stood still', afterCounter(5, 5)],
      [
        'a response used before',
        async (passkey) => {
          const { challenge, response } = await answer({})(passkey);
          expect((await verify(challenge, response)).statusCode).toBe(200);
          return { challenge, response };
        },
      ],
      [
        'a response after the 5 minutes',
        async (passkey) => {
          const attempt = await answer({})(passkey);
          clock = new Date(T.getTime() + 301_000);
          return attempt;
        },
      ],
      [
        'no challenge cookie',
        async (passkey) => ({ challenge: undefined, response: (await answer({})(passkey)).response }),
      ],
    ])('refuses %s with the same answer and no session', async (_case, attempt) => {
      const passkey = await addPasskey(ann);
      const { challenge, response } = await attempt(passkey);
      const before = await sessionCount();

      const res = await verify(challenge, response);

      expect([res.statusCode, res.json()]).toEqual([401, { error: 'invalid_credentials' }]);
      expect(res.cookies.find((cookie) => cookie.name === 'kopiyka_session')).toBeUndefined();
      expect(await sessionCount()).toBe(before);
    });

    const challengeRows = async () => (await db.query<RowDataPacket[]>('SELECT 1 FROM passkey_challenges'))[0];

    it('uses the challenge up on a refusal, so a good answer to it is refused too', async () => {
      const passkey = await addPasskey(ann);
      const { challenge } = (await startSignIn()).json();
      expect((await verify(challenge, passkey.signIn({ challenge }, { signWith: newKey() }))).statusCode).toBe(401);
      expect(await challengeRows()).toEqual([]);

      const res = await verify(challenge, passkey.signIn({ challenge }));
      expect([res.statusCode, res.json()]).toEqual([401, { error: 'invalid_credentials' }]);
    });

    it('answers 400 to a malformed body and uses the challenge up', async () => {
      const passkey = await addPasskey(ann);
      const { challenge } = (await startSignIn()).json();
      const malformed = await verify(challenge, { id: 'not an answer' });
      expect([malformed.statusCode, malformed.json().error]).toEqual([400, 'invalid_request']);
      expect(await challengeRows()).toEqual([]);

      const res = await verify(challenge, passkey.signIn({ challenge }));
      expect([res.statusCode, res.json()]).toEqual([401, { error: 'invalid_credentials' }]);
    });

    it('refuses a captured answer sent with a fresh challenge, and logs neither challenge', async () => {
      const passkey = await addPasskey(ann);
      const captured = (await startSignIn()).json().challenge;
      const fresh = (await startSignIn()).json().challenge;
      const before = await sessionCount();

      const res = await verify(fresh, passkey.signIn({ challenge: captured }));

      expect([res.statusCode, res.json()]).toEqual([401, { error: 'invalid_credentials' }]);
      expect(await sessionCount()).toBe(before);
      expect(logs).toContain('"reason":"challenge_mismatch"');
      expect(logs).not.toContain(captured);
      expect(logs).not.toContain(fresh);
    });

    it('refuses a deleted passkey', async () => {
      const passkey = await addPasskey(ann);
      const [rows] = await db.query<RowDataPacket[]>('SELECT passkey_id FROM passkeys');
      expect(await deletePasskey(db, rows[0]!.passkey_id)).toEqual({ username: 'ann', name: 'MacBook' });

      expect((await signIn(passkey)).json()).toEqual({ error: 'invalid_credentials' });
    });

    describe('throttle', () => {
      /** A refused sign-in (signed by another key) from `from`. */
      async function fail(passkey: TestAuthenticator, from: { ip?: string; deviceId?: string }) {
        const { challenge } = (await startSignIn()).json();
        return verify(challenge, passkey.signIn({ challenge }, { signWith: newKey() }), from);
      }
      async function succeed(passkey: TestAuthenticator, from: { ip?: string; deviceId?: string }) {
        const { challenge } = (await startSignIn()).json();
        return verify(challenge, passkey.signIn({ challenge }), from);
      }

      it('blocks an address after 5 failures, even for a good passkey', async () => {
        const passkey = await addPasskey(ann);
        for (let i = 0; i < 5; i++) expect((await fail(passkey, { ip: '203.0.113.7' })).statusCode).toBe(401);

        const res = await succeed(passkey, { ip: '203.0.113.7' });
        expect([res.statusCode, res.json()]).toEqual([429, { error: 'blocked' }]);
        expect((await succeed(passkey, { ip: '203.0.113.8' })).statusCode).toBe(200);
      });

      it('blocks the code sign-in from that address too', async () => {
        const passkey = await addPasskey(ann);
        const codeSignIn = (remoteAddress: string) =>
          app.inject({
            method: 'POST',
            url: '/api/auth/login',
            remoteAddress,
            payload: { username: 'ann', code: hotp(ann.secret, timeStep(clock.getTime())) },
          });
        for (let i = 0; i < 5; i++) expect((await fail(passkey, { ip: '203.0.113.7' })).statusCode).toBe(401);

        const res = await codeSignIn('203.0.113.7');
        expect([res.statusCode, res.json()]).toEqual([429, { error: 'blocked' }]);
        expect((await codeSignIn('203.0.113.8')).statusCode).toBe(200);
      });

      it('counts one device across addresses', async () => {
        const passkey = await addPasskey(ann);
        const deviceId = 'device-0123456789';
        for (let i = 0; i < 5; i++) {
          expect((await fail(passkey, { ip: `203.0.113.${i + 1}`, deviceId })).statusCode).toBe(401);
        }

        const res = await succeed(passkey, { ip: '203.0.113.99', deviceId });
        expect([res.statusCode, res.json()]).toEqual([429, { error: 'blocked' }]);
      });

      it('counts an answer without a challenge, so dropping the cookie gives no free tries', async () => {
        const passkey = await addPasskey(ann);
        const { challenge } = (await startSignIn()).json();
        for (let i = 0; i < 5; i++) {
          const res = await verify(undefined, passkey.signIn({ challenge }), { ip: '203.0.113.7' });
          expect(res.statusCode).toBe(401);
        }
        expect((await succeed(passkey, { ip: '203.0.113.7' })).statusCode).toBe(429);
      });
    });

    describe('logs', () => {
      it.each<[string, Knobs, string]>([
        ['a counter that went back', { counter: 3 }, 'Response counter value 3 was lower than expected 5'],
        ['a signature by another key', { counter: 6, signWith: newKey() }, 'bad_signature'],
      ])('gives the reason for %s and none of the answer', async (_case, knobs, reason) => {
        const passkey = await addPasskey(ann);
        expect((await signIn(passkey, { counter: 5 })).statusCode).toBe(200);
        logs = '';
        const { challenge } = (await startSignIn()).json();
        const response = passkey.signIn({ challenge }, knobs);

        expect((await verify(challenge, response)).statusCode).toBe(401);

        const line = logs.split('\n').find((entry) => entry.includes('passkey sign-in failed'))!;
        const [rows] = await db.query<RowDataPacket[]>('SELECT passkey_id FROM passkeys');
        expect(JSON.parse(line)).toMatchObject({ level: 40, reason, passkeyId: rows[0]!.passkey_id });
        const { clientDataJSON, authenticatorData, signature, userHandle } = response.response;
        for (const value of [challenge, response.id, clientDataJSON, authenticatorData, signature, userHandle!]) {
          expect(logs).not.toContain(value);
        }
      });

      it('never quotes client data it could not read', async () => {
        const passkey = await addPasskey(ann);
        const { challenge } = (await startSignIn()).json();
        const response = passkey.signIn({ challenge });
        response.response.clientDataJSON = Buffer.from(`{"challenge":"${challenge}", oops`).toString('base64url');

        expect((await verify(challenge, response)).statusCode).toBe(401);

        expect(logs).toContain('"reason":"client_data"');
        expect(logs).not.toContain(challenge.slice(0, 10));
      });
    });
  });
});
