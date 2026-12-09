import { createHash, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { type PasskeyFile, readPasskeyFile } from '../src/passkeys/passkeyFile.js';

const RP_ID = 'kopiyka.example.com';
const good: PasskeyFile = {
  format: 'kopiyka-passkey-1',
  rpId: RP_ID,
  username: 'ann',
  name: 'MacBook',
  userHandle: randomBytes(32).toString('base64url'),
  credentialId: randomBytes(20).toString('base64url'),
  publicKey: randomBytes(77).toString('base64url'),
  signCount: 0,
  transports: ['hybrid', 'internal'],
  backedUp: true,
};
const bytesOf = (content: unknown) => Buffer.from(JSON.stringify(content));
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
/** Reads `bytes` with the checksum that belongs to them. */
const read = (bytes: Buffer, rpId = RP_ID) => readPasskeyFile(bytes, { sha256: sha256(bytes), rpId });

describe('readPasskeyFile', () => {
  it('reads a good file, with the checksum in either case', () => {
    const bytes = bytesOf(good);
    expect(read(bytes)).toEqual(good);
    expect(readPasskeyFile(bytes, { sha256: sha256(bytes).toUpperCase(), rpId: RP_ID })).toEqual(good);
  });

  it('refuses a file that changed after its checksum was printed, even into another good one', () => {
    const swapped = bytesOf({ ...good, credentialId: randomBytes(20).toString('base64url') });
    expect(readPasskeyFile(swapped, { sha256: sha256(bytesOf(good)), rpId: RP_ID })).toEqual({ error: 'checksum' });
  });

  it('checks the checksum before it reads anything', () => {
    expect(readPasskeyFile(Buffer.from('not json'), { sha256: sha256(bytesOf(good)), rpId: RP_ID })).toEqual({
      error: 'checksum',
    });
  });

  it.each<[string, Buffer]>([
    ['not JSON', Buffer.from('{"format":')],
    ['another format', bytesOf({ ...good, format: 'kopiyka-passkey-2' })],
    ['a missing field', bytesOf({ ...good, publicKey: undefined })],
    ['an extra field', bytesOf({ ...good, userId: 1 })],
    ['a 31-byte handle', bytesOf({ ...good, userHandle: randomBytes(31).toString('base64url') })],
    ['an empty credential id', bytesOf({ ...good, credentialId: '' })],
    ['a credential id too long to store', bytesOf({ ...good, credentialId: randomBytes(1024).toString('base64url') })],
    ['a key that is not base64url', bytesOf({ ...good, publicKey: 'a+b/' })],
    ['an unknown transport', bytesOf({ ...good, transports: ['teleport'] })],
    ['a transport twice', bytesOf({ ...good, transports: ['internal', 'internal'] })],
    ['a counter out of range', bytesOf({ ...good, signCount: 2 ** 32 })],
  ])('refuses %s', (_case, bytes) => {
    expect(read(bytes)).toEqual({ error: 'damaged' });
  });

  it('refuses a passkey made for another site', () => {
    expect(read(bytesOf({ ...good, rpId: 'localhost' }))).toEqual({ error: 'other_site' });
  });
});
