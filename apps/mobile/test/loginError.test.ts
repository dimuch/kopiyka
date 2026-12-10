import { describe, expect, it } from 'vitest';
import { ApiError } from '@/api/apiError';
import { loginErrorText, passkeyErrorText } from '@/data/loginError';

describe('loginErrorText', () => {
  it.each([
    ['rate_limited', 'Too many attempts. Wait a minute and try again.'],
    ['blocked', 'Too many wrong passwords. Sign-in is blocked for 24 hours.'],
    ['invalid_credentials', 'Wrong username or password.'],
    ['invalid_request', 'Wrong username or password.'],
    ['internal', 'Can’t reach the server. Check your connection and try again.'],
    [null, 'Can’t reach the server. Check your connection and try again.'],
  ])('says the right thing for %s', (code, text) => {
    expect(loginErrorText(code)).toBe(text);
  });
});

describe('passkeyErrorText', () => {
  const refusedBy = (status: number, code: string) => new ApiError(status, code, {});
  const thrownAs = (name: string) => Object.assign(new Error('from the browser'), { name });

  it.each<[string, unknown, string]>([
    [
      'a refused passkey',
      refusedBy(401, 'invalid_credentials'),
      'That passkey didn’t work. Sign in with your username and password.',
    ],
    [
      'a block',
      refusedBy(429, 'blocked'),
      'Too many failed sign-ins. Signing in, with a passkey or a password, is blocked here for 24 hours.',
    ],
    ['nginx’s limit', refusedBy(429, 'rate_limited'), 'Too many attempts. Wait a minute and try again.'],
    ['a server error', refusedBy(500, 'internal'), 'Can’t reach the server. Check your connection and try again.'],
    ['no connection', new TypeError('Failed to fetch'), 'Can’t reach the server. Check your connection and try again.'],
    [
      'a cancelled prompt',
      thrownAs('NotAllowedError'),
      'Passkey sign-in was cancelled or timed out. Try again, or use your password.',
    ],
    [
      'any other browser error',
      thrownAs('SecurityError'),
      'This browser couldn’t use a passkey. Sign in with your username and password.',
    ],
  ])('says the right thing for %s', (_case, err, text) => {
    expect(passkeyErrorText(err)).toBe(text);
  });
});
