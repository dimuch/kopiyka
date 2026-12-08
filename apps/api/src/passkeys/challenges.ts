import { randomBytes } from 'node:crypto';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { hashToken } from '../auth/sessions.js';
import type { Db } from '../db.js';

export type Ceremony = 'register' | 'sign_in';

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
export async function issueChallenge(
  db: Db,
  owner: { ceremony: Ceremony; userId: number | null },
  at: Date,
): Promise<string> {
  await db.query('DELETE FROM passkey_challenges WHERE expires_at < ?', [at]);
  const challenge = randomBytes(32).toString('base64url');
  await db.query('INSERT INTO passkey_challenges (challenge_hash, ceremony, user_id, expires_at) VALUES (?, ?, ?, ?)', [
    hashToken(challenge),
    owner.ceremony,
    owner.userId,
    new Date(at.getTime() + CHALLENGE_TTL_MS),
  ]);
  return challenge;
}

/**
 * Uses a challenge up: it's deleted on the first try, whatever the outcome, and only a caller whose DELETE removed the
 * row gets it, so two requests racing with the same challenge can't both pass. Null when it's unknown, already used,
 * expired or made for the other ceremony.
 */
export async function takeChallenge(
  db: Db,
  challenge: string,
  ceremony: Ceremony,
  at: Date,
): Promise<{ userId: number | null } | null> {
  const hash = hashToken(challenge);
  const [rows] = await db.query<RowDataPacket[]>(
    'SELECT ceremony, user_id, expires_at FROM passkey_challenges WHERE challenge_hash = ?',
    [hash],
  );
  const row = rows[0];
  if (!row) return null;
  const [res] = await db.query<ResultSetHeader>('DELETE FROM passkey_challenges WHERE challenge_hash = ?', [hash]);
  if (res.affectedRows !== 1) return null;
  if ((row.expires_at as Date).getTime() < at.getTime() || row.ceremony !== ceremony) return null;
  return { userId: row.user_id === null ? null : Number(row.user_id) };
}
