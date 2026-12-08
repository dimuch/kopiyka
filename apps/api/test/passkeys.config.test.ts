import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

describe('loadConfig: passkeys', () => {
  const base = { DATABASE_URL: 'mysql://u:p@127.0.0.1/db', TOTP_ENC_KEY: randomBytes(32).toString('base64') };

  it('leaves passkeys off when neither setting is there', () => {
    expect(loadConfig(base).passkeys).toBeUndefined();
  });

  it('reads the rp id and the origins, trimmed and without empty entries', () => {
    const config = loadConfig({
      ...base,
      WEBAUTHN_RP_ID: ' kopiyka.example.com ',
      WEBAUTHN_ORIGINS: ' https://kopiyka.example.com , ,http://localhost:8081,',
    });
    expect(config.passkeys).toEqual({
      rpId: 'kopiyka.example.com',
      origins: ['https://kopiyka.example.com', 'http://localhost:8081'],
    });
  });

  it.each([
    { WEBAUTHN_RP_ID: 'localhost' },
    { WEBAUTHN_ORIGINS: 'http://localhost:8081' },
    { WEBAUTHN_RP_ID: 'localhost', WEBAUTHN_ORIGINS: ' , ' },
  ])('refuses half a setting: %o', (partial) => {
    expect(() => loadConfig({ ...base, ...partial })).toThrow(/WEBAUTHN_RP_ID and WEBAUTHN_ORIGINS/);
  });

  it.each(['https://x.test/path', 'https://x.test/', 'x.test', 'HTTPS://X.test'])(
    'refuses an origin that is not exactly a URL origin: %s',
    (origin) => {
      expect(() => loadConfig({ ...base, WEBAUTHN_RP_ID: 'x.test', WEBAUTHN_ORIGINS: origin })).toThrow(
        /WEBAUTHN_ORIGINS/,
      );
    },
  );
});
