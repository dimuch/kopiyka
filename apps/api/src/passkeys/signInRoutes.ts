import { generateAuthenticationOptions } from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app.js';
import { CHALLENGE_COOKIE, challengeCookie, issueChallenge } from './challenges.js';

/** Signing in with a passkey (brief 137): public, and like the other passkey routes not registered while off. */
export async function passkeySignInRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  const { db, config, now } = deps;
  const { passkeys } = config;
  if (!passkeys) return;

  // The web asks this before it shows any passkey button; a 404 means off.
  app.get('/api/passkeys/status', async (_req, reply) => reply.code(204).send());

  app.post('/api/passkeys/sign-in/options', async (_req, reply) => {
    const challenge = await issueChallenge(db, { ceremony: 'sign_in', userId: null }, now());
    // No username and no allowCredentials: the browser offers the passkeys it has, so nothing here says who has one.
    const options = await generateAuthenticationOptions({
      rpID: passkeys.rpId,
      challenge: isoBase64URL.toBuffer(challenge),
      userVerification: 'required',
    });
    reply.setCookie(CHALLENGE_COOKIE, challenge, challengeCookie(config.cookieSecure));
    return options;
  });
}
