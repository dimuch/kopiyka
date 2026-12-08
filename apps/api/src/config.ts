import { z } from 'zod';
import { parseKey } from './auth/secretBox.js';

const Env = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.string().default('info'),
  DATABASE_URL: z.string().min(1),
  TOTP_ENC_KEY: z.string().min(1),
  SESSION_TTL_MINUTES: z.coerce.number().int().positive().default(30),
  // Unset → Secure in production only.
  COOKIE_SECURE: z.stringbool().optional(),
  // Comma-separated browser origins allowed to call the API, e.g. the Expo web dev server.
  CORS_ORIGINS: z.string().default(''),
  // MCP connector (brief 063): off unless true; its tokens end this long after they're issued.
  MCP_ENABLED: z.stringbool().default(false),
  API_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().default(60),
  // Passkeys (brief 137): off unless both are set. The rp id is the site's domain; the origins are where the web app
  // runs, comma-separated, each exactly a URL's origin. Both are pinned here, never taken from a request.
  WEBAUTHN_RP_ID: z.string().default(''),
  WEBAUTHN_ORIGINS: z.string().default(''),
});

export interface Config {
  env: 'development' | 'test' | 'production';
  host: string;
  port: number;
  logLevel: string;
  databaseUrl: string;
  totpKey: Buffer;
  sessionTtlMinutes: number;
  cookieSecure: boolean;
  corsOrigins: string[];
  /** Set only when the MCP connector is on (brief 063). */
  apiTokens?: { ttlMinutes: number };
  /** Set only when passkeys are on (brief 137). */
  passkeys?: { rpId: string; origins: string[] };
}

function passkeysConfig(rpIdSetting: string, originsSetting: string): Config['passkeys'] {
  const rpId = rpIdSetting.trim();
  const origins = originsSetting
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (!rpId && origins.length === 0) return undefined;
  if (!rpId || origins.length === 0) throw new Error('Set both WEBAUTHN_RP_ID and WEBAUTHN_ORIGINS, or neither');
  for (const origin of origins) {
    // A path, a trailing slash or upper case would never equal the origin a browser reports, so passkeys would fail.
    if (!URL.canParse(origin) || new URL(origin).origin !== origin) {
      throw new Error(`WEBAUTHN_ORIGINS: "${origin}" is not exactly a URL origin, like https://example.com`);
    }
    // Browsers only use a passkey whose rp id is the page's host or a domain it belongs to; a typo would refuse
    // every passkey with no clue why, so it stops the start instead.
    const host = new URL(origin).hostname;
    if (host !== rpId && !host.endsWith(`.${rpId}`)) {
      throw new Error(`WEBAUTHN_RP_ID: "${rpId}" is neither the host of ${origin} nor a domain it belongs to`);
    }
  }
  return { rpId, origins };
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  const env = Env.parse(source);
  const passkeys = passkeysConfig(env.WEBAUTHN_RP_ID, env.WEBAUTHN_ORIGINS);
  return {
    env: env.NODE_ENV,
    host: env.HOST,
    port: env.PORT,
    logLevel: env.LOG_LEVEL,
    databaseUrl: env.DATABASE_URL,
    totpKey: parseKey(env.TOTP_ENC_KEY),
    sessionTtlMinutes: env.SESSION_TTL_MINUTES,
    cookieSecure: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
    corsOrigins: env.CORS_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    ...(env.MCP_ENABLED ? { apiTokens: { ttlMinutes: env.API_TOKEN_TTL_MINUTES } } : {}),
    ...(passkeys ? { passkeys } : {}),
  };
}
