import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { decryptSecret } from './secretBox.js';
import { generateSecret, verifyTotp } from './totp.js';

/**
 * Checks a user's one-time code and spends it, for the login and for the passkey step-up (brief 137). Run it inside
 * `throttledAttempt`, which counts a null as a failure.
 */
export async function redeemCode(
  conn: PoolConnection,
  totpKey: Buffer,
  username: string,
  code: string,
  at: Date,
): Promise<{ userId: number; username: string } | null> {
  const [rows] = await conn.query<RowDataPacket[]>(
    'SELECT user_id, username, totp_secret_enc, last_totp_step FROM users WHERE username = ?',
    [username],
  );
  const user = rows[0];
  // Unknown usernames still run a check, so both cases take about as long and answer the same.
  const secret = user ? decryptSecret(user.totp_secret_enc, totpKey) : generateSecret();
  const step = verifyTotp(secret, code, at.getTime(), user ? Number(user.last_totp_step) : 0);
  if (!user || step === null) return null;
  // Guard against the same code racing in twice.
  const [res] = await conn.query<ResultSetHeader>(
    'UPDATE users SET last_totp_step = ? WHERE user_id = ? AND last_totp_step < ?',
    [step, user.user_id, step],
  );
  return res.affectedRows === 1 ? { userId: user.user_id as number, username: user.username as string } : null;
}
