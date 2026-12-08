# Passkey sign-in

Type: feature

## Why

Signing in on the web takes a username plus a 6-digit code from an authenticator app, and with 30-minute sessions
that happens often. The code can also be phished: a fake page that relays it within 30 seconds gets a session. A
passkey (WebAuthn) signs in with Face ID / Touch ID or the device PIN, works only on Kopiyka's own domain, and lets a
laptop sign in by scanning the browser's QR code with a phone, while the server keeps only public keys.

## What

- **Settings → Passkeys** (web only): a list of the user's passkeys with a name, created date and last-used date; an
  "Add passkey" button; rename and delete on each row. Adding or deleting asks for a fresh authenticator code first
  (a step-up), so a stolen or unattended session can't add its own passkey or remove the owner's.
- **Login page** (web only): a "Sign in with passkey" button above the username + code form. It needs no username: the
  browser offers the passkeys it has for Kopiyka, or a QR code to use a phone nearby (the browser's own cross-device
  flow). A passkey sign-in gives the same session as the code sign-in.
- Username + authenticator code stays as it is and is always available; passkeys are optional.
- The iPhone app (Expo, native) shows neither the button nor the Settings section until the App Store release.
- Passkeys are switched on by config: the relying-party id (the domain) and the allowed origins come from the server's
  environment. With no config, the endpoints answer 404 and the web shows no passkey UI.

## Acceptance criteria

- [ ] Given a signed-in web user, when they add a passkey (after entering a valid authenticator code), then it appears
      in Settings with a name, created date and no last-used date.
- [ ] Given a user with a passkey, when they tap "Sign in with passkey" and approve on the device, then they get a
      session and land in the app, without typing a username or code.
- [ ] Given a registered passkey, when a sign-in uses it, then its last-used date updates.
- [ ] Given a user, when they rename or delete a passkey (delete after a valid authenticator code), then the list
      shows the change, and a deleted passkey can no longer sign in.
- [ ] A challenge is single-use and expires after 5 minutes: replaying a finished response, or finishing after expiry,
      is rejected.
- [ ] Responses with the wrong origin, the wrong rp id, no user verification, an unknown credential, or a signature
      counter that went backwards (when it is not 0) are rejected with the same generic error, and none of them
      creates a session.
- [ ] Failed passkey sign-ins are throttled like code sign-ins (per IP and device), and a blocked caller gets 429.
- [ ] One user can't see, rename or delete another user's passkeys, and a credential can't be registered twice.
- [ ] A user has at most 10 passkeys; adding an 11th is refused with a clear message.
- [ ] With the passkey config unset, the passkey endpoints answer 404 and the web shows no passkey UI.
- [ ] On the native app, the login screen and Settings look as they do today.

## Out of scope

- Passkeys in the native iPhone app (associated domains, `apple-app-site-association`): after the App Store release.
- Dropping the authenticator code, or passkey-only accounts.
- Email or push notices about a new passkey (Kopiyka sends no mail); the Settings list with dates is the record.
- Recovery flows beyond what exists today (the code sign-in is the recovery).
- Attestation checks of the authenticator's make (attestation stays "none").
- A custom "scan with the Kopiyka app" QR flow; the browser's own cross-device flow covers QR.

## Notes

Security rules the plan must keep:

- **Server-side challenges**: random, stored hashed in the DB with a 5-minute expiry, tied to the browser by a short
  httpOnly `SameSite=strict` cookie, deleted on first use whatever the outcome.
- **rp id and origins pinned from config** (`WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGINS`), never taken from the request.
- **User verification required** (Face ID / PIN), resident (discoverable) keys required, attestation "none".
- **User handle** is a random per-user id, not the numeric user id or the username.
- **Store per credential**: credential id, public key, signature counter, transports, backed-up flag, name, created
  and last-used dates. Counter 0 is normal for synced passkeys (iCloud); a counter that goes backwards is rejected
  and logged.
- **No user enumeration**: sign-in start needs no username; every failure answers the same.
- **Step-up**: adding and deleting a passkey each need a fresh, unused authenticator code (same replay guard as login).
- **Throttle and logs**: reuse the login throttle; log passkey added / deleted / sign-in failed, without key material.
- Sessions, cookies and their lifetime are the existing ones; a passkey sign-in is just another way to create one.
- The nginx `Permissions-Policy` header doesn't list `publickey-credentials-*`, so WebAuthn stays allowed on the site.
- Library: `@simplewebauthn/server` (API) and `@simplewebauthn/browser` (web). Respect the 24-hour Yarn age gate.

## Open questions

- Is a fresh authenticator code the right step-up for add/delete, or is "session younger than N minutes" enough?
  (The brief assumes the code: stronger, and sessions are only 30 minutes anyway.)
