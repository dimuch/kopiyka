import { randomBytes } from 'node:crypto';
import {
  generateRegistrationOptions,
  type RegistrationResponseJSON,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import type { AppDeps } from '../app.js';
import { redeemCode } from '../auth/codes.js';
import { ipKey } from '../auth/ipKey.js';
import { throttledAttempt, throttleKeys } from '../auth/throttle.js';
import { withTransaction } from '../db.js';
import { CHALLENGE_COOKIE, challengeCookie, issueChallenge, takeChallenge } from './challenges.js';

/** More would only mean forgotten ones; the brief's limit. */
const MAX_PASSKEYS = 10;

const DeviceId = z
  .string()
  .regex(/^[A-Za-z0-9_-]{8,64}$/)
  .optional();
const StepUpBody = z.object({ code: z.string().regex(/^\d{6}$/), deviceId: DeviceId });
const PasskeyParams = z.object({ passkeyId: z.coerce.number().int().positive() });
const RenameBody = z.object({ name: z.string().trim().min(1).max(100) });
const Base64Url = z.string().regex(/^[A-Za-z0-9_-]*$/);
/** The browser's answer to the registration options; the library checks what's inside. */
const RegistrationBody = z.object({
  response: z.looseObject({
    id: Base64Url,
    rawId: Base64Url,
    type: z.literal('public-key'),
    response: z.looseObject({
      clientDataJSON: Base64Url,
      attestationObject: Base64Url,
      transports: z.array(z.string().max(32)).max(20).optional(),
    }),
    clientExtensionResults: z.looseObject({}),
  }),
});

/** Transports a browser may report; others are dropped, not refused, so a new one can't break adding a passkey. */
const KNOWN_TRANSPORTS = new Set(['ble', 'cable', 'hybrid', 'internal', 'nfc', 'smart-card', 'usb']);

const isDuplicate = (err: unknown) => (err as { code?: string }).code === 'ER_DUP_ENTRY';

/** Passkeys (brief 137): nothing is registered while they're switched off, so every route answers the global 404. */
export async function passkeyRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  const { db, config, now } = deps;
  const { passkeys } = config;
  if (!passkeys) return;

  /**
   * The step-up: a fresh one-time code of the signed-in user, checked and spent like the login's and counted in the
   * same throttle, so a stolen session can't add a passkey of its own or remove the owner's. A wrong code answers 403,
   * not 401, which the app would take as "signed out".
   */
  async function stepUp(
    req: FastifyRequest,
    reply: FastifyReply,
    code: string,
    deviceId: string | undefined,
  ): Promise<boolean> {
    const { username } = req.auth!;
    const at = now();
    const keys = throttleKeys({ username, ip: ipKey(req.ip), deviceId: deviceId ?? '' });
    const attempt = await throttledAttempt(db, keys, at, (conn) =>
      redeemCode(conn, config.totpKey, username, code, at),
    );
    if (attempt.outcome === 'blocked') {
      void reply.code(429).send({ error: 'blocked' });
      return false;
    }
    if (attempt.outcome === 'rejected') {
      void reply.code(403).send({ error: 'invalid_code' });
      return false;
    }
    return true;
  }

  async function ownCredentials(userId: number): Promise<{ credentialId: Buffer; transports: string }[]> {
    const [rows] = await db.query<RowDataPacket[]>(
      'SELECT credential_id, transports FROM passkeys WHERE user_id = ? ORDER BY passkey_id',
      [userId],
    );
    return rows.map((row) => ({ credentialId: row.credential_id as Buffer, transports: row.transports as string }));
  }

  /** The user's WebAuthn handle: 32 random bytes, made on the first registration and kept. */
  async function userHandle(userId: number): Promise<Buffer> {
    await db.query('UPDATE users SET passkey_user_id = ? WHERE user_id = ? AND passkey_user_id IS NULL', [
      randomBytes(32),
      userId,
    ]);
    const [rows] = await db.query<RowDataPacket[]>('SELECT passkey_user_id FROM users WHERE user_id = ?', [userId]);
    return rows[0]!.passkey_user_id as Buffer;
  }

  app.get('/api/passkeys', { preHandler: app.requireAuth }, async (req) => {
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT passkey_id, name, created_at, last_used_at
         FROM passkeys
        WHERE user_id = ?
        ORDER BY created_at, passkey_id`,
      [req.auth!.userId],
    );
    return {
      passkeys: rows.map((row) => ({
        passkeyId: row.passkey_id as number,
        name: row.name as string,
        createdAt: (row.created_at as Date).toISOString(),
        lastUsedAt: row.last_used_at ? (row.last_used_at as Date).toISOString() : null,
      })),
    };
  });

  app.post('/api/passkeys/registration/options', { preHandler: app.requireAuth }, async (req, reply) => {
    const body = StepUpBody.parse(req.body);
    const { userId, username } = req.auth!;
    // The limit comes first, so a user who can't add one more doesn't spend a code finding out.
    const existing = await ownCredentials(userId);
    if (existing.length >= MAX_PASSKEYS) return reply.code(409).send({ error: 'passkey_limit' });
    if (!(await stepUp(req, reply, body.code, body.deviceId))) return reply;

    const challenge = await issueChallenge(db, { ceremony: 'register', userId }, now());
    const options = await generateRegistrationOptions({
      rpName: 'Kopiyka',
      rpID: passkeys.rpId,
      userName: username,
      userID: new Uint8Array(await userHandle(userId)),
      // As bytes, so the options carry the same base64url string the cookie holds.
      challenge: isoBase64URL.toBuffer(challenge),
      attestationType: 'none',
      excludeCredentials: existing.map((credential) => ({
        id: isoBase64URL.fromBuffer(new Uint8Array(credential.credentialId)),
        transports: credential.transports ? credential.transports.split(',') : [],
      })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
    reply.setCookie(CHALLENGE_COOKIE, challenge, challengeCookie(config.cookieSecure));
    return options;
  });

  app.post('/api/passkeys/registration/verify', { preHandler: app.requireAuth }, async (req, reply) => {
    const { userId } = req.auth!;
    const at = now();
    const challenge = req.cookies[CHALLENGE_COOKIE];
    reply.clearCookie(CHALLENGE_COOKIE, { path: challengeCookie(config.cookieSecure).path });
    const rejected = () => reply.code(400).send({ error: 'passkey_rejected' });

    // Used up first, whatever happens next, even a malformed body; only this user's own registration challenge will do.
    const owner = challenge ? await takeChallenge(db, challenge, 'register', at) : null;
    const body = RegistrationBody.parse(req.body);
    if (!challenge || owner?.userId !== userId) return rejected();

    let verified;
    try {
      verified = await verifyRegistrationResponse({
        response: body.response as RegistrationResponseJSON,
        expectedChallenge: challenge,
        expectedOrigin: passkeys.origins,
        expectedRPID: passkeys.rpId,
        requireUserVerification: true,
      });
    } catch {
      return rejected();
    }
    if (!verified.verified) return rejected();
    const { credential, credentialBackedUp } = verified.registrationInfo;
    // Each known one once: all seven fit the column, however many times a client repeats them.
    const transports = [...new Set(credential.transports ?? [])].filter((transport) => KNOWN_TRANSPORTS.has(transport));

    let passkeyId: number | null;
    try {
      passkeyId = await withTransaction(db, async (conn) => {
        // Locking the user row makes two verifies at once take turns, so they can't both pass the limit. Keep it the
        // first read: under REPEATABLE READ the COUNT's snapshot starts at the first plain read, after the lock.
        await conn.query('SELECT 1 FROM users WHERE user_id = ? FOR UPDATE', [userId]);
        const [counted] = await conn.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM passkeys WHERE user_id = ?', [
          userId,
        ]);
        if (Number(counted[0]!.n) >= MAX_PASSKEYS) return null;
        const [res] = await conn.query<ResultSetHeader>(
          `INSERT INTO passkeys (user_id, credential_id, public_key, sign_count, transports, backed_up, name, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'Passkey', ?)`,
          [
            userId,
            Buffer.from(isoBase64URL.toBuffer(credential.id)),
            Buffer.from(credential.publicKey),
            credential.counter,
            transports.join(','),
            credentialBackedUp,
            at,
          ],
        );
        return res.insertId;
      });
    } catch (err) {
      if (isDuplicate(err)) return reply.code(409).send({ error: 'passkey_exists' });
      throw err;
    }
    if (passkeyId === null) return reply.code(409).send({ error: 'passkey_limit' });

    req.log.info({ userId, passkeyId }, 'passkey added');
    return reply.code(201).send({ passkeyId, name: 'Passkey', createdAt: at.toISOString(), lastUsedAt: null });
  });

  app.patch('/api/passkeys/:passkeyId', { preHandler: app.requireAuth }, async (req, reply) => {
    const { passkeyId } = PasskeyParams.parse(req.params);
    const { name } = RenameBody.parse(req.body);
    const [res] = await db.query<ResultSetHeader>('UPDATE passkeys SET name = ? WHERE passkey_id = ? AND user_id = ?', [
      name,
      passkeyId,
      req.auth!.userId,
    ]);
    // A rename to the same name changes no row but still matched one, so count matches, not changes.
    if (res.affectedRows === 0) return reply.code(404).send({ error: 'not_found' });
    return reply.code(204).send();
  });

  app.delete('/api/passkeys/:passkeyId', { preHandler: app.requireAuth }, async (req, reply) => {
    const { passkeyId } = PasskeyParams.parse(req.params);
    const body = StepUpBody.parse(req.body);
    const { userId } = req.auth!;
    // Someone else's or a missing passkey is answered before the code is spent.
    const [own] = await db.query<RowDataPacket[]>('SELECT 1 FROM passkeys WHERE passkey_id = ? AND user_id = ?', [
      passkeyId,
      userId,
    ]);
    if (own.length === 0) return reply.code(404).send({ error: 'not_found' });
    if (!(await stepUp(req, reply, body.code, body.deviceId))) return reply;

    await db.query('DELETE FROM passkeys WHERE passkey_id = ? AND user_id = ?', [passkeyId, userId]);
    req.log.info({ userId, passkeyId }, 'passkey deleted');
    return reply.code(204).send();
  });
}
