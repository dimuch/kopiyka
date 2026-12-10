import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';
import { Platform } from 'react-native';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import { passkeySignIn, passkeysOn } from '@/data/passkeys';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('@simplewebauthn/browser', () => ({ browserSupportsWebAuthn: vi.fn(), startAuthentication: vi.fn() }));
vi.mock('@/api/client', () => ({ api: vi.fn(), deviceId: async () => 'device-1234' }));

beforeEach(() => {
  vi.resetAllMocks();
  Platform.OS = 'web';
  vi.mocked(browserSupportsWebAuthn).mockReturnValue(true);
});

describe('passkeysOn', () => {
  it('is true when the API says they are on', async () => {
    vi.mocked(api).mockResolvedValue(undefined);
    expect(await passkeysOn()).toBe(true);
    expect(api).toHaveBeenCalledExactlyOnceWith('/api/passkeys/status');
  });

  it('is false when the API answers 404 or not at all', async () => {
    vi.mocked(api).mockRejectedValue(new Error('not_found'));
    expect(await passkeysOn()).toBe(false);
  });

  it('is false in the native app, without asking', async () => {
    Platform.OS = 'ios';
    expect(await passkeysOn()).toBe(false);
    expect(api).not.toHaveBeenCalled();
  });

  it('is false in a browser without passkeys, without asking', async () => {
    vi.mocked(browserSupportsWebAuthn).mockReturnValue(false);
    expect(await passkeysOn()).toBe(false);
    expect(api).not.toHaveBeenCalled();
  });
});

describe('passkeySignIn', () => {
  const options = { challenge: 'abc', rpId: 'localhost' };
  const answer = { id: 'passkey-1' } as Awaited<ReturnType<typeof startAuthentication>>;

  it('hands the API’s options to the browser and its answer back, with the device id', async () => {
    vi.mocked(api).mockResolvedValueOnce(options).mockResolvedValueOnce({});
    vi.mocked(startAuthentication).mockResolvedValue(answer);

    await passkeySignIn();

    expect(startAuthentication).toHaveBeenCalledExactlyOnceWith({ optionsJSON: options });
    expect(vi.mocked(api).mock.calls).toEqual([
      ['/api/passkeys/sign-in/options', { method: 'POST' }],
      ['/api/passkeys/sign-in/verify', { method: 'POST', body: { response: answer, deviceId: 'device-1234' } }],
    ]);
  });

  it('sends nothing when the prompt is cancelled, so a cancel never counts as a failed sign-in', async () => {
    const cancelled = new Error('cancelled');
    vi.mocked(api).mockResolvedValueOnce(options);
    vi.mocked(startAuthentication).mockRejectedValue(cancelled);

    await expect(passkeySignIn()).rejects.toBe(cancelled);
    expect(api).toHaveBeenCalledTimes(1);
  });
});
