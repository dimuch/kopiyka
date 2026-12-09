import { createHash } from 'node:crypto';
import { z } from 'zod';

/** The transports WebAuthn names; all seven, each once, fit the `transports` column. */
export const TRANSPORTS = ['ble', 'cable', 'hybrid', 'internal', 'nfc', 'smart-card', 'usb'] as const;

/** Base64url of `min` to `max` bytes. */
const bytesField = (min: number, max: number) =>
  z
    .string()
    .regex(/^[A-Za-z0-9_-]+$/)
    .refine((text) => {
      const { length } = Buffer.from(text, 'base64url');
      return length >= min && length <= max;
    });

/**
 * A passkey on its way from the owner's laptop to the server (brief 137). Nothing in it is secret: the private key never
 * leaves the device. The sizes are those of the `passkeys` and `users` columns.
 */
const PasskeyFile = z.strictObject({
  format: z.literal('kopiyka-passkey-1'),
  rpId: z.string().min(1),
  username: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(100),
  userHandle: bytesField(32, 32),
  credentialId: bytesField(1, 1023),
  publicKey: bytesField(1, 65_535),
  signCount: z
    .number()
    .int()
    .min(0)
    .max(2 ** 32 - 1),
  transports: z.array(z.enum(TRANSPORTS)).refine((transports) => new Set(transports).size === transports.length),
  backedUp: z.boolean(),
});
export type PasskeyFile = z.infer<typeof PasskeyFile>;

export type PasskeyFileError = 'checksum' | 'damaged' | 'other_site';

/**
 * Reads a passkey file. `sha256` is the checksum the owner saw when the file was made: a swapped file would let someone
 * else in as that user, so the bytes are checked before anything in them is read.
 */
export function readPasskeyFile(
  bytes: Buffer,
  expected: { sha256: string; rpId: string },
): PasskeyFile | { error: PasskeyFileError } {
  if (createHash('sha256').update(bytes).digest('hex') !== expected.sha256.toLowerCase()) return { error: 'checksum' };
  let content: unknown;
  try {
    content = JSON.parse(bytes.toString('utf8'));
  } catch {
    return { error: 'damaged' };
  }
  const file = PasskeyFile.safeParse(content);
  if (!file.success) return { error: 'damaged' };
  return file.data.rpId === expected.rpId ? file.data : { error: 'other_site' };
}
