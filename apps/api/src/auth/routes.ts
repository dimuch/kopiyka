import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { API_TOKEN_PREFIX, apiTokenAuth } from '../apiTokens/auth.js';
import type { AppDeps } from '../app.js';
import { redeemCode } from './codes.js';
import { ipKey } from './ipKey.js';
import { createSession, deleteSession, findSession } from './sessions.js';
import { pruneThrottle, throttledAttempt, throttleKeys } from './throttle.js';

const SESSION_COOKIE = 'kopiyka_session';

const LoginBody = z.object({
  username: z.string().trim().min(1).max(64),
  code: z.string().regex(/^\d{6}$/),
  // Random id the app generates once and keeps (SecureStore / localStorage).
  deviceId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,64}$/)
    .optional(),
  // 'web' gets only the httpOnly cookie; 'native' (iPhone) also gets the token to keep in SecureStore.
  client: z.enum(['web', 'native']).default('web'),
});

function bearerOrCookie(req: FastifyRequest): string | null {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice('Bearer '.length).trim() || null;
  return req.cookies[SESSION_COOKIE] ?? null;
}

export async function authRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  const { db, config, now } = deps;

  app.decorate('requireAuth', async (req: FastifyRequest, reply: FastifyReply) => {
    const token = bearerOrCookie(req);
    // The MCP connector's tokens (brief 063), only while it's switched on; otherwise they're unknown sessions.
    if (config.apiTokens && token?.startsWith(API_TOKEN_PREFIX)) return apiTokenAuth(db, req, reply, token, now());
    const session = token ? await findSession(db, token, now()) : null;
    if (!session) return reply.code(401).send({ error: 'unauthorized' });
    req.auth = session;
  });

  app.post('/api/auth/login', async (req, reply) => {
    const body = LoginBody.parse(req.body);
    const at = now();
    const keys = throttleKeys({ username: body.username, ip: ipKey(req.ip), deviceId: body.deviceId ?? '' });

    const attempt = await throttledAttempt(db, keys, at, (conn) =>
      redeemCode(conn, config.totpKey, body.username, body.code, at),
    );
    if (attempt.outcome === 'blocked') return reply.code(429).send({ error: 'blocked' });
    if (attempt.outcome === 'rejected') return reply.code(401).send({ error: 'invalid_credentials' });

    const user = attempt.value;
    const session = await createSession(db, user.userId, at, config.sessionTtlMinutes);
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
    return {
      ...(body.client === 'native' ? { token: session.token } : {}),
      expiresAt: session.expiresAt.toISOString(),
      user,
    };
  });

  app.post('/api/auth/logout', { preHandler: app.requireAuth }, async (req, reply) => {
    await deleteSession(db, req.auth!.tokenHash);
    reply.clearCookie(SESSION_COOKIE, { path: '/api' });
    return reply.code(204).send();
  });
}
