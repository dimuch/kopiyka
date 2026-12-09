import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';
import {
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { isoCBOR } from '@simplewebauthn/server/helpers';
import type { PasskeyFile } from '../src/passkeys/passkeyFile.js';

/** What a real browser and authenticator would vary; the defaults make a valid passkey for localhost. */
export interface Knobs {
  origin?: string;
  rpId?: string;
  /** User verification (Face ID, PIN) done. */
  uv?: boolean;
  counter?: number;
  /** Synced, like an iCloud Keychain passkey. */
  backedUp?: boolean;
  /** The handle the sign-in reports; the registered one by default. */
  userHandle?: string;
  /** Sign with another key than the registered one, as a forger would. */
  signWith?: KeyObject;
}

const FLAG_UP = 0x01;
const FLAG_UV = 0x04;
const FLAG_BE = 0x08;
const FLAG_BS = 0x10;
const FLAG_AT = 0x40;

const b64url = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');
const sha256 = (data: Uint8Array | string) => createHash('sha256').update(data).digest();

export function newKey(): KeyObject {
  return generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
}

/**
 * A software passkey (P-256, attestation "none") for the API tests: it answers the options the API gives, as a
 * browser's `navigator.credentials` would, with nothing on the network.
 */
export class TestAuthenticator {
  readonly credentialId = randomBytes(16);
  readonly key = newKey();
  userHandle = '';

  constructor(readonly defaults: Required<Pick<Knobs, 'origin' | 'rpId'>>) {}

  register(options: { challenge: string; user: { id: string } }, knobs: Knobs = {}): RegistrationResponseJSON {
    const { origin, rpId } = { ...this.defaults, ...knobs };
    this.userHandle = options.user.id;
    const jwk = this.key.export({ format: 'jwk' });
    const coseKey = new Map<number, number | Uint8Array>([
      [1, 2], // kty: EC2
      [3, -7], // alg: ES256
      [-1, 1], // crv: P-256
      [-2, Buffer.from(jwk.x!, 'base64url')],
      [-3, Buffer.from(jwk.y!, 'base64url')],
    ]);
    const idLength = Buffer.alloc(2);
    idLength.writeUInt16BE(this.credentialId.length);
    const authData = Buffer.concat([
      this.authDataHead(rpId, knobs, FLAG_AT),
      Buffer.alloc(16), // aaguid: none
      idLength,
      this.credentialId,
      Buffer.from(isoCBOR.encode(coseKey)),
    ]);
    const attestationObject = isoCBOR.encode(
      new Map<string, string | Map<string, string> | Uint8Array>([
        ['fmt', 'none'],
        ['attStmt', new Map<string, string>()],
        ['authData', authData],
      ]),
    );
    return {
      id: b64url(this.credentialId),
      rawId: b64url(this.credentialId),
      type: 'public-key',
      response: {
        clientDataJSON: this.clientData('webauthn.create', options.challenge, origin),
        attestationObject: b64url(attestationObject),
        transports: ['hybrid', 'internal'],
      },
      clientExtensionResults: {},
      authenticatorAttachment: 'platform',
    };
  }

  signIn(options: { challenge: string }, knobs: Knobs = {}): AuthenticationResponseJSON {
    const { origin, rpId } = { ...this.defaults, ...knobs };
    const authData = this.authDataHead(rpId, knobs, 0);
    const clientDataJSON = this.clientData('webauthn.get', options.challenge, origin);
    const signed = Buffer.concat([authData, sha256(Buffer.from(clientDataJSON, 'base64url'))]);
    return {
      id: b64url(this.credentialId),
      rawId: b64url(this.credentialId),
      type: 'public-key',
      response: {
        clientDataJSON,
        authenticatorData: b64url(authData),
        signature: b64url(sign('sha256', signed, knobs.signWith ?? this.key)), // DER, as WebAuthn wants
        userHandle: knobs.userHandle ?? this.userHandle,
      },
      clientExtensionResults: {},
      authenticatorAttachment: 'platform',
    };
  }

  private authDataHead(rpId: string, knobs: Knobs, extraFlags: number): Buffer {
    const backedUp = knobs.backedUp ?? true;
    const flags = FLAG_UP | (knobs.uv === false ? 0 : FLAG_UV) | FLAG_BE | (backedUp ? FLAG_BS : 0) | extraFlags;
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(knobs.counter ?? 0);
    return Buffer.concat([sha256(rpId), Buffer.from([flags]), counter]);
  }

  private clientData(type: string, challenge: string, origin: string): string {
    return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false })).toString('base64url');
  }
}

/** Makes `authenticator`'s passkey with a new user handle and returns its file, read out by the library's own check. */
export async function passkeyFileOf(
  authenticator: TestAuthenticator,
  fields: Pick<PasskeyFile, 'username'> & Partial<PasskeyFile>,
): Promise<PasskeyFile> {
  const { origin, rpId } = authenticator.defaults;
  const challenge = randomBytes(32).toString('base64url');
  const userHandle = fields.userHandle ?? randomBytes(32).toString('base64url');
  const result = await verifyRegistrationResponse({
    response: authenticator.register({ challenge, user: { id: userHandle } }),
    expectedChallenge: challenge,
    expectedOrigin: origin,
    expectedRPID: rpId,
  });
  if (!result.verified) throw new Error('registration not verified');
  const { credential, credentialBackedUp } = result.registrationInfo;
  return {
    format: 'kopiyka-passkey-1',
    rpId,
    name: 'MacBook',
    userHandle,
    credentialId: credential.id,
    publicKey: b64url(credential.publicKey),
    signCount: credential.counter,
    transports: ['hybrid', 'internal'],
    backedUp: credentialBackedUp,
    ...fields,
  };
}
