import { randomBytes } from 'node:crypto';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { hashToken } from '../auth/sessions.js';
import type { Db } from '../db.js';

/** Long enough to read the browser's prompt and approve; after that a challenge is useless. */
const CHALLENGE_TTL_MS = 5 * 60 * 1000;

/** The challenge rides in this cookie between the options and the verify call; the DB has only its hash. */
export const CHALLENGE_COOKIE = 'kopiyka_passkey';

export function challengeCookie(cookieSecure: boolean) {
  return {
    httpOnly: true,
    secure: cookieSecure,
    sameSite: 'strict' as const,
    path: '/api/passkeys',
    maxAge: CHALLENGE_TTL_MS / 1000,
  };
}

/**
 * Makes a random challenge (32 bytes, base64url) and stores its hash for 5 minutes, clearing expired ones first. Pass
 * it to the library as bytes (`isoBase64URL.toBuffer`) so the options carry this same string back.
 */
export async function issueChallenge(db: Db, at: Date): Promise<string> {
  await db.query('DELETE FROM passkey_challenges WHERE expires_at < ?', [at]);
  const challenge = randomBytes(32).toString('base64url');
  // Only sign-ins use challenges here. The table's 'register' and user_id are from adding passkeys over the web, which
  // v1.30.0 removed.
  await db.query("INSERT INTO passkey_challenges (challenge_hash, ceremony, expires_at) VALUES (?, 'sign_in', ?)", [
    hashToken(challenge),
    new Date(at.getTime() + CHALLENGE_TTL_MS),
  ]);
  return challenge;
}

/**
 * Uses a challenge up and says whether it was good: it's deleted on the first try, whatever the outcome, and only a caller
 * whose DELETE removed the row may go on, so two requests racing with the same challenge can't both pass. False when it's
 * unknown, already used or expired.
 */
export async function takeChallenge(db: Db, challenge: string, at: Date): Promise<boolean> {
  const hash = hashToken(challenge);
  const [rows] = await db.query<RowDataPacket[]>('SELECT expires_at FROM passkey_challenges WHERE challenge_hash = ?', [
    hash,
  ]);
  if (!rows[0]) return false;
  const [res] = await db.query<ResultSetHeader>('DELETE FROM passkey_challenges WHERE challenge_hash = ?', [hash]);
  return res.affectedRows === 1 && (rows[0].expires_at as Date).getTime() >= at.getTime();
}
