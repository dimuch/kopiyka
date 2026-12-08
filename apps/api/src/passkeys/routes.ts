import { randomBytes } from 'node:crypto';
import { generateRegistrationOptions } from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import type { AppDeps } from '../app.js';
import { redeemCode } from '../auth/codes.js';
import { ipKey } from '../auth/ipKey.js';
import { throttledAttempt, throttleKeys } from '../auth/throttle.js';
import { CHALLENGE_COOKIE, challengeCookie, issueChallenge } from './challenges.js';

/** More would only mean forgotten ones; the brief's limit. */
const MAX_PASSKEYS = 10;

const DeviceId = z
  .string()
  .regex(/^[A-Za-z0-9_-]{8,64}$/)
  .optional();
const StepUpBody = z.object({ code: z.string().regex(/^\d{6}$/), deviceId: DeviceId });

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
}
