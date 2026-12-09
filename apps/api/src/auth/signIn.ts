import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppDeps } from '../app.js';
import { createSession } from './sessions.js';
import { pruneThrottle } from './throttle.js';

export const SESSION_COOKIE = 'kopiyka_session';

/** Ends a good sign-in, with a code or a passkey (brief 137): a new session and its cookie. */
export async function finishSignIn(
  { db, config }: Pick<AppDeps, 'db' | 'config'>,
  req: FastifyRequest,
  reply: FastifyReply,
  userId: number,
  at: Date,
): Promise<{ token: string; expiresAt: Date }> {
  const session = await createSession(db, userId, at, config.sessionTtlMinutes);
  // Old throttle rows go here, as createSession clears expired sessions: a good login is rare enough to be cheap. It's
  // best-effort and comes after the session: the code is already used, so failing the login here would cost the user
  // a 30 s wait and a counted failure, while a row left behind acts like a missing one anyway.
  try {
    await pruneThrottle(db, at);
  } catch (err) {
    req.log.warn({ err }, 'throttle prune failed');
  }
  reply.setCookie(SESSION_COOKIE, session.token, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'strict',
    path: '/api',
    expires: session.expiresAt,
  });
  return session;
}
