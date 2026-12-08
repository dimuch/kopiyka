import { randomBytes } from 'node:crypto';
import { verifyAuthenticationResponse, verifyRegistrationResponse } from '@simplewebauthn/server';
import { describe, expect, it } from 'vitest';
import { newKey, TestAuthenticator } from './passkeyAuthenticator.js';

const RP_ID = 'localhost';
const ORIGIN = 'http://localhost:8081';
const challenge = () => randomBytes(32).toString('base64url');
const user = { id: randomBytes(32).toString('base64url') };

// Checks the test helper against the library itself, offline: if these pass, the route tests built on it test the
// routes, not a broken helper (plan Risk 3), and verification makes no network call (Risk 2).
describe('the test authenticator', () => {
  async function registered(authenticator: TestAuthenticator) {
    const expectedChallenge = challenge();
    const result = await verifyRegistrationResponse({
      response: authenticator.register({ challenge: expectedChallenge, user }),
      expectedChallenge,
      expectedOrigin: ORIGIN,
      expectedRPID: RP_ID,
      requireUserVerification: true,
    });
    if (!result.verified) throw new Error('registration not verified');
    return result.registrationInfo;
  }

  it('registers a user-verified, backed-up passkey the library accepts', async () => {
    const authenticator = new TestAuthenticator({ origin: ORIGIN, rpId: RP_ID });
    const info = await registered(authenticator);

    expect(info.credential.id).toBe(authenticator.credentialId.toString('base64url'));
    expect(info.credential.counter).toBe(0);
    expect(info.credential.transports).toEqual(['hybrid', 'internal']);
    expect([info.userVerified, info.credentialBackedUp, info.fmt]).toEqual([true, true, 'none']);
  });

  it('signs in with that passkey, and a signature by another key is not verified', async () => {
    const authenticator = new TestAuthenticator({ origin: ORIGIN, rpId: RP_ID });
    const { credential } = await registered(authenticator);
    const verify = (options: { counter?: number; signWith?: ReturnType<typeof newKey> }) => {
      const expectedChallenge = challenge();
      return verifyAuthenticationResponse({
        response: authenticator.signIn({ challenge: expectedChallenge }, options),
        expectedChallenge,
        expectedOrigin: ORIGIN,
        expectedRPID: RP_ID,
        credential,
        requireUserVerification: true,
      });
    };

    const good = await verify({ counter: 7 });
    expect([good.verified, good.authenticationInfo.newCounter]).toEqual([true, 7]);
    expect((await verify({ signWith: newKey() })).verified).toBe(false);
  });
});
