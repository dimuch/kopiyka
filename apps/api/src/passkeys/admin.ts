import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { type Db, withTransaction } from '../db.js';
import type { PasskeyFile } from './passkeyFile.js';

// The only way to give someone a passkey or take it away (brief 137). Only the admin script calls these, on the server;
// no route does.

export type ImportError = 'no_such_user' | 'already_stored' | 'has_passkey' | 'handle_taken';

/**
 * Stores a passkey for the user with the file's username, and makes its handle theirs: sign-in requires the two to match.
 * A user has one passkey at most, so no other passkey can depend on the handle this replaces. A refusal writes nothing.
 */
export async function importPasskey(
  db: Db,
  file: PasskeyFile,
  at: Date,
): Promise<{ passkeyId: number } | { error: ImportError }> {
  const credentialId = Buffer.from(file.credentialId, 'base64url');
  const userHandle = Buffer.from(file.userHandle, 'base64url');
  try {
    // Every check comes before the first write: returning an error commits.
    return await withTransaction(db, async (conn) => {
      // Locking the user row makes two imports at once take turns, so a user can't get two passkeys. Keep it the first
      // read: under REPEATABLE READ the snapshot starts at the first plain read, after the lock.
      const [users] = await conn.query<RowDataPacket[]>('SELECT user_id FROM users WHERE username = ? FOR UPDATE', [
        file.username,
      ]);
      if (!users[0]) return { error: 'no_such_user' as const };
      const userId = users[0].user_id as number;

      const [same] = await conn.query<RowDataPacket[]>('SELECT 1 FROM passkeys WHERE credential_id = ?', [
        credentialId,
      ]);
      if (same.length) return { error: 'already_stored' as const };
      const [own] = await conn.query<RowDataPacket[]>('SELECT 1 FROM passkeys WHERE user_id = ?', [userId]);
      if (own.length) return { error: 'has_passkey' as const };
      const [others] = await conn.query<RowDataPacket[]>(
        'SELECT 1 FROM users WHERE passkey_user_id = ? AND user_id <> ?',
        [userHandle, userId],
      );
      if (others.length) return { error: 'handle_taken' as const };

      await conn.query('UPDATE users SET passkey_user_id = ? WHERE user_id = ?', [userHandle, userId]);
      const [res] = await conn.query<ResultSetHeader>(
        `INSERT INTO passkeys (user_id, credential_id, public_key, sign_count, transports, backed_up, name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          userId,
          credentialId,
          Buffer.from(file.publicKey, 'base64url'),
          file.signCount,
          file.transports.join(','),
          file.backedUp,
          file.name,
          at,
        ],
      );
      return { passkeyId: res.insertId };
    });
  } catch (err) {
    // Two users' imports of one passkey at the same moment: the unique keys stop the second, and it's rolled back.
    if ((err as { code?: string }).code === 'ER_DUP_ENTRY') return { error: 'already_stored' };
    throw err;
  }
}

export interface StoredPasskey {
  passkeyId: number;
  username: string;
  name: string;
  createdAt: Date;
  /** Null until the first sign-in with it. */
  lastUsedAt: Date | null;
}

export async function listPasskeys(db: Db): Promise<StoredPasskey[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT p.passkey_id, u.username, p.name, p.created_at, p.last_used_at
       FROM passkeys p JOIN users u ON u.user_id = p.user_id
      ORDER BY u.username, p.passkey_id`,
  );
  return rows.map((row) => ({
    passkeyId: row.passkey_id as number,
    username: row.username as string,
    name: row.name as string,
    createdAt: row.created_at as Date,
    lastUsedAt: row.last_used_at as Date | null,
  }));
}

/** Deletes a passkey, so it can't sign in any more, and says whose it was; null when there's none with that id. */
export async function deletePasskey(db: Db, passkeyId: number): Promise<{ username: string; name: string } | null> {
  const passkey = (await listPasskeys(db)).find((stored) => stored.passkeyId === passkeyId);
  if (!passkey) return null;
  await db.query('DELETE FROM passkeys WHERE passkey_id = ?', [passkeyId]);
  return { username: passkey.username, name: passkey.name };
}
