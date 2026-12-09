import {
  type AuthenticationResponseJSON,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { decodeClientDataJSON, isoBase64URL } from '@simplewebauthn/server/helpers';
import type { FastifyInstance } from 'fastify';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import type { AppDeps } from '../app.js';
import { DeviceIdField } from '../auth/codes.js';
import { ipKey } from '../auth/ipKey.js';
import { finishSignIn } from '../auth/signIn.js';
import { throttledAttempt, throttleKeys } from '../auth/throttle.js';
import type { Config } from '../config.js';
import { CHALLENGE_COOKIE, challengeCookie, issueChallenge, takeChallenge } from './challenges.js';

const Base64Url = z.string().regex(/^[A-Za-z0-9_-]*$/);
/**
 * The browser's answer to the sign-in options, as `@simplewebauthn/browser` sends it. Only the shape is checked here,
 * loosely, so a new browser field can't break anything; the library checks what's inside. The handle is missing when the
 * authenticator didn't send one.
 */
const SignInBody = z.object({
  response: z.looseObject({
    id: Base64Url,
    rawId: Base64Url,
    type: z.literal('public-key'),
    response: z.looseObject({
      clientDataJSON: Base64Url,
      authenticatorData: Base64Url,
      signature: Base64Url,
      userHandle: Base64Url.nullish(),
    }),
    clientExtensionResults: z.looseObject({}),
  }),
  deviceId: DeviceIdField,
});

/** Why a sign-in was refused, for the log: the passkey's own id once it's known, so a cloned one can be traced. */
interface Refusal {
  reason: string;
  passkeyId?: number;
}
type Checked = { user: { userId: number; username: string } } | { user: null; refusal: Refusal };
const refused = (reason: string, passkeyId?: number): Checked => ({ user: null, refusal: { reason, passkeyId } });

/**
 * Checks a passkey's answer to `challenge` and, when it's good, records the new counter, the backed-up flag and the
 * time. The reason of a refusal is for the log only (the caller answers every refusal the same), so it must never hold
 * a key, a signature, a credential id or a challenge. That is why the challenge is compared here first: the library's
 * own error for it quotes both.
 */
async function checkPasskey(
  conn: PoolConnection,
  passkeys: NonNullable<Config['passkeys']>,
  response: AuthenticationResponseJSON,
  challenge: string,
  at: Date,
): Promise<Checked> {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT p.passkey_id, p.user_id, p.public_key, p.sign_count, u.username, u.passkey_user_id
       FROM passkeys p JOIN users u ON u.user_id = p.user_id
      WHERE p.credential_id = ?
        FOR UPDATE OF p`,
    [Buffer.from(isoBase64URL.toBuffer(response.id))],
  );
  const passkey = rows[0];
  if (!passkey) return refused('unknown_credential');
  const passkeyId = passkey.passkey_id as number;
  const handle = (passkey.passkey_user_id as Buffer).toString('base64url');
  if (response.response.userHandle !== handle) return refused('user_handle', passkeyId);

  let answered: string;
  try {
    answered = decodeClientDataJSON(response.response.clientDataJSON).challenge;
  } catch {
    return refused('client_data', passkeyId); // not the parser's message, which can quote the input
  }
  if (answered !== challenge) return refused('challenge_mismatch', passkeyId);

  let result;
  try {
    result = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: passkeys.origins,
      expectedRPID: passkeys.rpId,
      credential: {
        id: response.id,
        publicKey: new Uint8Array(passkey.public_key as Buffer),
        counter: Number(passkey.sign_count),
      },
      requireUserVerification: true,
    });
  } catch (err) {
    // The library's other messages name counters, types and origins, some of them sent by the client: keep them short.
    return refused(err instanceof Error ? err.message.slice(0, 200) : 'verify_threw', passkeyId);
  }
  // Since v14 the library answers a bad signature with `verified: false` instead of throwing.
  if (!result.verified) return refused('bad_signature', passkeyId);

  await conn.query('UPDATE passkeys SET sign_count = ?, backed_up = ?, last_used_at = ? WHERE passkey_id = ?', [
    result.authenticationInfo.newCounter,
    result.authenticationInfo.credentialBackedUp,
    at,
    passkeyId,
  ]);
  return { user: { userId: passkey.user_id as number, username: passkey.username as string } };
}

/**
 * Signing in with a passkey (brief 137): public, and not registered while passkeys are off, so every route answers the
 * global 404. These are the only passkey routes: passkeys are added and deleted with scripts/passkeys.ts, never over HTTP.
 */
export async function passkeySignInRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  const { db, config, now } = deps;
  const { passkeys } = config;
  if (!passkeys) return;

  // The web asks this before it shows any passkey button; a 404 means off.
  app.get('/api/passkeys/status', async (_req, reply) => reply.code(204).send());

  app.post('/api/passkeys/sign-in/options', async (_req, reply) => {
    const challenge = await issueChallenge(db, now());
    // No username and no allowCredentials: the browser offers the passkeys it has, so nothing here says who has one.
    const options = await generateAuthenticationOptions({
      rpID: passkeys.rpId,
      challenge: isoBase64URL.toBuffer(challenge),
      userVerification: 'required',
    });
    reply.setCookie(CHALLENGE_COOKIE, challenge, challengeCookie(config.cookieSecure));
    return options;
  });

  app.post('/api/passkeys/sign-in/verify', async (req, reply) => {
    const at = now();
    const challenge = req.cookies[CHALLENGE_COOKIE];
    reply.clearCookie(CHALLENGE_COOKIE, { path: challengeCookie(config.cookieSecure).path });
    // Used up first, whatever happens next, even a malformed body.
    const taken = challenge ? await takeChallenge(db, challenge, at) : false;
    const { response, deviceId } = SignInBody.parse(req.body);

    // Counted like a wrong code, per address and device (there is no username), and an answer without a challenge counts
    // too, so dropping the cookie gives no free tries. Lock order: throttle rows, then the passkey row, then
    // known_devices, the order throttledAttempt keeps for the code login.
    const keys = throttleKeys({ username: '', ip: ipKey(req.ip), deviceId: deviceId ?? '' });
    let refusal: Refusal | undefined;
    const attempt = await throttledAttempt(db, keys, at, async (conn) => {
      const checked =
        challenge && taken
          ? await checkPasskey(conn, passkeys, response as AuthenticationResponseJSON, challenge, at)
          : refused('no_challenge');
      if (checked.user) return checked.user;
      refusal = checked.refusal;
      return null;
    });
    if (attempt.outcome === 'blocked') return reply.code(429).send({ error: 'blocked' });
    if (attempt.outcome === 'rejected') {
      req.log.warn({ ...refusal }, 'passkey sign-in failed');
      // The same answer as a wrong code, whatever went wrong, so it doesn't say which passkeys exist.
      return reply.code(401).send({ error: 'invalid_credentials' });
    }

    const user = attempt.value;
    const session = await finishSignIn(deps, req, reply, user.userId, at);
    return { expiresAt: session.expiresAt.toISOString(), user };
  });
}
