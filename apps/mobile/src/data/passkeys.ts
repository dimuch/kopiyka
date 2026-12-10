import {
  browserSupportsWebAuthn,
  type PublicKeyCredentialRequestOptionsJSON,
  startAuthentication,
} from '@simplewebauthn/browser';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { api, deviceId } from '@/api/client';

/**
 * Whether to offer signing in with a passkey (brief 137): on the web only, in a browser that can, while the API has them
 * switched on. No answer counts as off; the password form is always there.
 */
export async function passkeysOn(): Promise<boolean> {
  if (Platform.OS !== 'web' || !browserSupportsWebAuthn()) return false;
  try {
    await api('/api/passkeys/status');
    return true;
  } catch {
    return false;
  }
}

/** `passkeysOn`, false until it's known. */
export function usePasskeysOn(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    void passkeysOn().then((answer) => {
      if (live) setOn(answer);
    });
    return () => {
      live = false;
    };
  }, []);
  return on;
}

/** Asks the browser for a passkey and signs in with it; the session is the same cookie as after a password. */
export async function passkeySignIn(): Promise<void> {
  const optionsJSON = await api<PublicKeyCredentialRequestOptionsJSON>('/api/passkeys/sign-in/options', {
    method: 'POST',
  });
  const response = await startAuthentication({ optionsJSON });
  await api('/api/passkeys/sign-in/verify', { method: 'POST', body: { response, deviceId: await deviceId() } });
}
