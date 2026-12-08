import { randomBytes } from 'node:crypto';
import { Writable } from 'node:stream';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/server';
import type { FastifyInstance } from 'fastify';
import type { RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { hotp, timeStep } from '../src/auth/totp.js';
import type { Config } from '../src/config.js';
import { createDb, type Db } from '../src/db.js';
import { issueChallenge } from '../src/passkeys/challenges.js';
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
import { TestAuthenticator } from './passkeyAuthenticator.js';

const T = new Date('2026-10-06T10:00:00Z');
const RP_ID = 'localhost';
const ORIGIN = 'http://localhost:8081';

describe.skipIf(!(await testDbReachable()))('passkey routes (MySQL)', () => {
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
  let bob: TestUser;

  /** The code after the one `authHeader` spent: a fresh, unused code for a step-up on the same clock. */
  const nextCode = (user: TestUser) => hotp(user.secret, timeStep(clock.getTime()) + 1);
  const list = (headers: Record<string, string>) => app.inject({ method: 'GET', url: '/api/passkeys', headers });
  const options = (headers: Record<string, string>, payload: object, on = app) =>
    on.inject({ method: 'POST', url: '/api/passkeys/registration/options', headers, payload });

  const verify = (headers: Record<string, string>, challenge: string | undefined, response: object) =>
    app.inject({
      method: 'POST',
      url: '/api/passkeys/registration/verify',
      headers,
      cookies: challenge ? { kopiyka_passkey: challenge } : {},
      payload: { response },
    });

  /** Signs in and asks for registration options: the session header and the options (their challenge is the cookie's). */
  async function startAdding(
    user: TestUser,
  ): Promise<{ headers: Record<string, string>; options: PublicKeyCredentialCreationOptionsJSON }> {
    const headers = await authHeader(app, user, clock);
    const res = await options(headers, { code: nextCode(user) });
    expect(res.statusCode).toBe(200);
    return { headers, options: res.json() };
  }

  const rename = (headers: Record<string, string>, passkeyId: number, payload: object, on = app) =>
    on.inject({ method: 'PATCH', url: `/api/passkeys/${passkeyId}`, headers, payload });
  const remove = (headers: Record<string, string>, passkeyId: number, payload: object, on = app) =>
    on.inject({ method: 'DELETE', url: `/api/passkeys/${passkeyId}`, headers, payload });

  /** Stores one passkey for `user` directly and returns its id. */
  async function seedPasskey(user: TestUser): Promise<number> {
    await seedPasskeys(user, 1);
    const [rows] = await db.query<RowDataPacket[]>('SELECT MAX(passkey_id) AS id FROM passkeys WHERE user_id = ?', [
      user.userId,
    ]);
    return rows[0]!.id as number;
  }

  const challengeRows = async () => (await db.query<RowDataPacket[]>('SELECT 1 FROM passkey_challenges'))[0];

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
    bob = await makeUser(db, config, 'bob');
  });

  describe('switched off', () => {
    it('answers 404 for finishing, renaming and deleting', async () => {
      const headers = await authHeader(offApp, ann, clock);
      const finished = await offApp.inject({
        method: 'POST',
        url: '/api/passkeys/registration/verify',
        headers,
        payload: { response: {} },
      });
      const renamed = await rename(headers, 1, { name: 'Phone' }, offApp);
      const deleted = await remove(headers, 1, { code: nextCode(ann) }, offApp);

      for (const res of [finished, renamed, deleted])
        expect([res.statusCode, res.json()]).toEqual([404, { error: 'not_found' }]);
    });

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

  describe('POST /api/passkeys/registration/verify', () => {
    const authenticator = () => new TestAuthenticator({ origin: ORIGIN, rpId: RP_ID });

    it('stores the passkey, clears the challenge cookie and lists it', async () => {
      const passkey = authenticator();
      const { headers, options: opts } = await startAdding(ann);

      const res = await verify(headers, opts.challenge, passkey.register(opts));

      expect(res.statusCode).toBe(201);
      const added = res.json();
      expect(added).toEqual({
        passkeyId: expect.any(Number),
        name: 'Passkey',
        createdAt: T.toISOString(),
        lastUsedAt: null,
      });
      expect(res.cookies.find((c) => c.name === 'kopiyka_passkey')).toMatchObject({ value: '', path: '/api/passkeys' });
      expect((await list(headers)).json()).toEqual({ passkeys: [added] });
      const [rows] = await db.query<RowDataPacket[]>(
        'SELECT user_id, credential_id, sign_count, transports, backed_up FROM passkeys',
      );
      expect(rows).toEqual([
        {
          user_id: ann.userId,
          credential_id: passkey.credentialId,
          sign_count: 0,
          transports: 'hybrid,internal',
          backed_up: 1,
        },
      ]);
    });

    it('stores each known transport once and drops unknown ones', async () => {
      const { headers, options: opts } = await startAdding(ann);
      const response = authenticator().register(opts);
      response.response.transports = [...Array(15).fill('internal'), 'hybrid', 'teleport'];

      expect((await verify(headers, opts.challenge, response)).statusCode).toBe(201);
      const [rows] = await db.query<RowDataPacket[]>('SELECT transports FROM passkeys');
      expect(rows).toEqual([{ transports: 'internal,hybrid' }]);
    });

    it('logs the new passkey without any of the response', async () => {
      const passkey = authenticator();
      const { headers, options: opts } = await startAdding(ann);
      const response = passkey.register(opts);

      const res = await verify(headers, opts.challenge, response);

      expect(logs).toContain('"msg":"passkey added"');
      expect(logs).toContain(`"passkeyId":${res.json().passkeyId}`);
      for (const value of [
        response.id,
        response.response.attestationObject,
        response.response.clientDataJSON,
        opts.challenge,
      ]) {
        expect(logs).not.toContain(value);
      }
    });

    it.each([
      ['another origin', { origin: 'https://evil.example' }],
      ['another rp id', { rpId: 'evil.example' }],
      ['no user verification', { uv: false }],
    ])('refuses a response from %s and stores nothing', async (_case, knobs) => {
      const { headers, options: opts } = await startAdding(ann);

      const res = await verify(headers, opts.challenge, authenticator().register(opts, knobs));

      expect([res.statusCode, res.json()]).toEqual([400, { error: 'passkey_rejected' }]);
      expect((await list(headers)).json()).toEqual({ passkeys: [] });
      expect(await challengeRows()).toEqual([]);
    });

    it('uses the challenge up on a refusal, so a good response with it is refused too', async () => {
      const passkey = authenticator();
      const { headers, options: opts } = await startAdding(ann);
      expect(
        (await verify(headers, opts.challenge, passkey.register(opts, { origin: 'https://evil.example' }))).statusCode,
      ).toBe(400);

      const res = await verify(headers, opts.challenge, passkey.register(opts));

      expect([res.statusCode, res.json()]).toEqual([400, { error: 'passkey_rejected' }]);
      expect((await list(headers)).json()).toEqual({ passkeys: [] });
    });

    it('uses the challenge up on a malformed body', async () => {
      const passkey = authenticator();
      const { headers, options: opts } = await startAdding(ann);
      const malformed = await verify(headers, opts.challenge, { id: 'not a response' });
      expect([malformed.statusCode, malformed.json().error]).toEqual([400, 'invalid_request']);

      const res = await verify(headers, opts.challenge, passkey.register(opts));

      expect([res.statusCode, res.json()]).toEqual([400, { error: 'passkey_rejected' }]);
      expect(await challengeRows()).toEqual([]);
    });

    it('refuses a sign-in challenge', async () => {
      const { headers, options: opts } = await startAdding(ann);
      const signInChallenge = await issueChallenge(db, { ceremony: 'sign_in', userId: null }, clock);

      const res = await verify(
        headers,
        signInChallenge,
        authenticator().register({ ...opts, challenge: signInChallenge }),
      );

      expect([res.statusCode, res.json()]).toEqual([400, { error: 'passkey_rejected' }]);
      expect((await list(headers)).json()).toEqual({ passkeys: [] });
    });

    it('needs a session', async () => {
      const { options: opts } = await startAdding(ann);
      const res = await verify({}, opts.challenge, authenticator().register(opts));
      expect(res.statusCode).toBe(401);
    });

    it('refuses a response without the challenge cookie', async () => {
      const { headers, options: opts } = await startAdding(ann);
      const res = await verify(headers, undefined, authenticator().register(opts));
      expect([res.statusCode, res.json()]).toEqual([400, { error: 'passkey_rejected' }]);
    });

    it('refuses the same response twice', async () => {
      const { headers, options: opts } = await startAdding(ann);
      const response = authenticator().register(opts);
      expect((await verify(headers, opts.challenge, response)).statusCode).toBe(201);

      await db.query('DELETE FROM passkeys');
      const res = await verify(headers, opts.challenge, response);
      expect([res.statusCode, res.json()]).toEqual([400, { error: 'passkey_rejected' }]);
    });

    it('refuses a response after the 5 minutes, and the challenge is gone', async () => {
      const { headers, options: opts } = await startAdding(ann);
      clock = new Date(T.getTime() + 301_000);

      const res = await verify(headers, opts.challenge, authenticator().register(opts));

      expect([res.statusCode, res.json()]).toEqual([400, { error: 'passkey_rejected' }]);
      expect((await db.query<RowDataPacket[]>('SELECT 1 FROM passkey_challenges'))[0]).toEqual([]);
    });

    it("refuses another user's challenge", async () => {
      const bobs = await startAdding(bob);
      const anns = await authHeader(app, ann, clock);

      const res = await verify(anns, bobs.options.challenge, authenticator().register(bobs.options));

      expect([res.statusCode, res.json()]).toEqual([400, { error: 'passkey_rejected' }]);
      expect((await db.query<RowDataPacket[]>('SELECT 1 FROM passkeys'))[0]).toEqual([]);
    });

    it('refuses a passkey that is already registered, for this user or another', async () => {
      const passkey = authenticator();
      const first = await startAdding(ann);
      expect((await verify(first.headers, first.options.challenge, passkey.register(first.options))).statusCode).toBe(
        201,
      );
      clock = new Date(T.getTime() + 60_000); // two steps on: fresh codes for the login and the step-up

      const again = await startAdding(ann);
      const byAnn = await verify(again.headers, again.options.challenge, passkey.register(again.options));
      const bobs = await startAdding(bob);
      const byBob = await verify(bobs.headers, bobs.options.challenge, passkey.register(bobs.options));

      expect([byAnn.statusCode, byAnn.json()]).toEqual([409, { error: 'passkey_exists' }]);
      expect([byBob.statusCode, byBob.json()]).toEqual([409, { error: 'passkey_exists' }]);
      expect((await db.query<RowDataPacket[]>('SELECT user_id FROM passkeys'))[0]).toEqual([{ user_id: ann.userId }]);
    });

    it('refuses an 11th passkey that got its options before the 10th was stored', async () => {
      const { headers, options: opts } = await startAdding(ann);
      await seedPasskeys(ann, 10);

      const res = await verify(headers, opts.challenge, authenticator().register(opts));

      expect([res.statusCode, res.json()]).toEqual([409, { error: 'passkey_limit' }]);
      expect((await list(headers)).json().passkeys).toHaveLength(10);
    });
  });

  describe('PATCH /api/passkeys/:passkeyId', () => {
    it('needs a session', async () => {
      const passkeyId = await seedPasskey(ann);
      expect((await rename({}, passkeyId, { name: 'Phone' })).statusCode).toBe(401);
    });

    it('renames a passkey, trimmed', async () => {
      const passkeyId = await seedPasskey(ann);
      const headers = await authHeader(app, ann, clock);

      const res = await rename(headers, passkeyId, { name: '  iPhone  ' });

      expect(res.statusCode).toBe(204);
      expect((await list(headers)).json().passkeys.map((p: { name: string }) => p.name)).toEqual(['iPhone']);
    });

    it('accepts the name it already has', async () => {
      const passkeyId = await seedPasskey(ann);
      expect((await rename(await authHeader(app, ann, clock), passkeyId, { name: 'Passkey' })).statusCode).toBe(204);
    });

    it.each([[''], ['   '], ['x'.repeat(101)]])('refuses the name %j', async (name) => {
      const passkeyId = await seedPasskey(ann);
      const res = await rename(await authHeader(app, ann, clock), passkeyId, { name });
      expect([res.statusCode, res.json().error]).toEqual([400, 'invalid_request']);
    });

    it("doesn't rename or show another user's passkey", async () => {
      const passkeyId = await seedPasskey(bob);
      const headers = await authHeader(app, ann, clock);

      const res = await rename(headers, passkeyId, { name: 'Mine now' });

      expect([res.statusCode, res.json()]).toEqual([404, { error: 'not_found' }]);
      expect((await list(headers)).json()).toEqual({ passkeys: [] });
      const [rows] = await db.query<RowDataPacket[]>('SELECT name FROM passkeys WHERE passkey_id = ?', [passkeyId]);
      expect(rows).toEqual([{ name: 'Passkey' }]);
    });
  });

  describe('DELETE /api/passkeys/:passkeyId', () => {
    const count = async () => (await db.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM passkeys'))[0][0]!.n;

    it('needs a session', async () => {
      const passkeyId = await seedPasskey(ann);
      expect((await remove({}, passkeyId, { code: nextCode(ann) })).statusCode).toBe(401);
      expect(await count()).toBe(1);
    });

    it.each([[{}], [{ code: '12345' }]])('refuses the body %j', async (payload) => {
      const passkeyId = await seedPasskey(ann);
      const res = await remove(await authHeader(app, ann, clock), passkeyId, payload);
      expect([res.statusCode, res.json().error]).toEqual([400, 'invalid_request']);
      expect(await count()).toBe(1);
    });

    it('deletes a passkey after a fresh code and logs it without key material', async () => {
      const passkeyId = await seedPasskey(ann);
      const [stored] = await db.query<RowDataPacket[]>('SELECT credential_id, public_key FROM passkeys');
      const headers = await authHeader(app, ann, clock);

      const res = await remove(headers, passkeyId, { code: nextCode(ann) });

      expect(res.statusCode).toBe(204);
      expect((await list(headers)).json()).toEqual({ passkeys: [] });
      expect(logs).toContain('"msg":"passkey deleted"');
      expect(logs).toContain(`"passkeyId":${passkeyId}`);
      for (const bytes of [stored[0]!.credential_id, stored[0]!.public_key] as Buffer[]) {
        expect(logs).not.toContain(bytes.toString('base64url'));
        expect(logs).not.toContain(bytes.toString('base64'));
      }
    });

    it('keeps the passkey after a wrong code, and blocks after 5', async () => {
      const passkeyId = await seedPasskey(ann);
      const headers = await authHeader(app, ann, clock);

      for (let i = 0; i < 5; i++) {
        const res = await remove(headers, passkeyId, { code: '000000' });
        expect([res.statusCode, res.json()]).toEqual([403, { error: 'invalid_code' }]);
      }
      const blocked = await remove(headers, passkeyId, { code: nextCode(ann) });

      expect([blocked.statusCode, blocked.json()]).toEqual([429, { error: 'blocked' }]);
      expect(await count()).toBe(1);
    });

    it("answers 404 for another user's passkey before it spends the code", async () => {
      const passkeyId = await seedPasskey(bob);
      const headers = await authHeader(app, ann, clock);

      const res = await remove(headers, passkeyId, { code: nextCode(ann) });

      expect([res.statusCode, res.json()]).toEqual([404, { error: 'not_found' }]);
      expect(await count()).toBe(1);
      const ownId = await seedPasskey(ann);
      expect((await remove(headers, ownId, { code: nextCode(ann) })).statusCode).toBe(204);
    });
  });
});
