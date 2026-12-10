import { ApiError } from '@/api/apiError';

/** What the login screen says for a refused sign-in, by the API's error code; null when there was no answer. */
export function loginErrorText(code: string | null): string {
  if (code === 'invalid_credentials' || code === 'invalid_request') return 'Wrong username or password.';
  if (code === 'blocked') return 'Too many wrong passwords. Sign-in is blocked for 24 hours.';
  // nginx's limit, which clears in a minute, unlike the API's 24-hour `blocked`.
  if (code === 'rate_limited') return 'Too many attempts. Wait a minute and try again.';
  return 'Can’t reach the server. Check your connection and try again.';
}

/** The same for a passkey sign-in, which can also fail in the browser before anything is sent. */
export function passkeyErrorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'invalid_credentials' || err.code === 'invalid_request') {
      return 'That passkey didn’t work. Sign in with your username and password.';
    }
    if (err.code === 'blocked') {
      return 'Too many failed sign-ins. Signing in, with a passkey or a password, is blocked here for 24 hours.';
    }
    return loginErrorText(err.code);
  }
  const name = err instanceof Error ? err.name : null;
  // The browser gives this one name to a cancel, a timeout and having no passkey, so a page can't tell them apart.
  if (name === 'NotAllowedError') return 'Passkey sign-in was cancelled or timed out. Try again, or use your password.';
  // What fetch throws without a connection.
  if (name === 'TypeError') return loginErrorText(null);
  return 'This browser couldn’t use a passkey. Sign in with your username and password.';
}
