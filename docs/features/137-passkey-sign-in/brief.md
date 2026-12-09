# Passkey sign-in

Type: feature

## Why

Signing in on the web takes a username plus a 6-digit code from an authenticator app, and with 30-minute sessions
that happens often. The code can also be phished: a fake page that relays it within 30 seconds gets a session. A
passkey (WebAuthn) signs in with Face ID / Touch ID or the device PIN, works only on Kopiyka's own domain, and leaves only a
public key on the server.

## What

Changed by the owner on 2026-12-09, after parts 1 (#213) and 2 (#215) merged: passkeys are for two chosen users only, and
nobody can add one from the app or from production. The first version had a Settings → Passkeys screen.

- **Setup happens on the owner's laptop, with Touch ID.** A local tool runs under the production address (a passkey works only
  on the domain it was made for, so `localhost` won't do), creates a passkey for one named user in the Mac's iCloud Keychain, and
  writes it to a file. Phones and QR codes were dropped on 2026-12-09: in the trial the QR code didn't work on this Mac.
- **One passkey per user.** To replace one, the owner deletes it and imports a new one.
- **The owner copies the passkeys to production** with a script run on the server, matched by username, the way users are
  made today (`create-user`). Scripts on the server also list passkeys and delete one, e.g. for a lost laptop.
- **Production has no way to add a passkey over the web**: no setup page and no routes for it. The list, add, rename and
  delete routes of part 1 go away.
- **Login page** (web only): a "Sign in with passkey" button by the username + code form. It needs no username: the
  browser offers the passkeys it has for Kopiyka. Anyone can see the button; only a
  user with a passkey in the database gets in. A passkey sign-in gives the same session as the code sign-in.
- Username + authenticator code stays as it is for everyone, and is the way back in when a passkey is lost.
- The iPhone app (Expo, native) doesn't show the button until the App Store release.
- With no `WEBAUTHN_*` config, the endpoints answer 404 and the web shows no passkey button.

## Acceptance criteria

- [ ] Before anything else is built: a trial on the owner's laptop shows that a passkey can be made under the production
      domain there. If it can't, work stops and the owner decides again.
- [ ] Given a username, when the owner runs the local tool and approves in the browser, then a file holds that user's new
      passkey and nothing secret.
- [ ] Given that file, when the owner runs the import script on the server, then the passkey belongs to the user with
      that username there, even if their numeric id differs from the laptop's. An unknown username, a user who already has a passkey, a
      passkey that is already stored, a file made for another domain or a damaged file is refused and changes nothing.
- [ ] The owner can list passkeys (user, name, created, last used) and delete one with scripts on the server; a deleted
      passkey can no longer sign in.
- [ ] No HTTP route of the API can list, add, rename or delete a passkey, with the config set or not, signed in or not.
      The production web build holds no setup page.
- [ ] Given an imported passkey, when its user taps "Sign in with passkey" and approves, then they land in the app without
      typing a username or code. Anyone without a passkey can't sign in with the button and can still use their code.
- [ ] A refused passkey sign-in and a cancelled prompt show clear text, and the code form still works. Five refusals block
      that address and device for 24 hours, the code form included (as built in part 2), and the text says so.
- [ ] A challenge is single-use and expires after 5 minutes; wrong origin, wrong rp id, no user verification, an unknown
      passkey or a counter that went backwards get one generic error and no session; failures are throttled like code
      sign-ins (done in part 2, must stay true).
- [ ] With the passkey config unset, the endpoints answer 404 and the web shows no passkey button.
- [ ] On the native app, the login screen and Settings look as they do today.

## Out of scope

- A Settings → Passkeys screen, or any way for users to manage their own passkeys.
- A one-time setup link (offered, not chosen).
- Setting up phones, by QR code or AirDrop, and more than one passkey per user.
- Passkeys in the native iPhone app (associated domains, `apple-app-site-association`): after the App Store release.
- Dropping the authenticator code, or passkey-only accounts.
- Email or push notices about a new passkey (Kopiyka sends no mail); the list script is the record.
- Recovery flows beyond what exists today (the code sign-in is the recovery).
- Attestation checks of the authenticator's make (attestation stays "none").
- A custom "scan with the Kopiyka app" QR flow.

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
- **Who may have a passkey**: only someone the owner imports. The step-up with an authenticator code went away with the
  routes it protected; access to the server is the protection now, as for `create-user`.
- **The local tool** listens on the laptop only (loopback), never runs in production, and asks for user verification and
  a discoverable key like part 1 did. Its file holds public data only. It changes nothing lasting on the laptop: no hosts entry, no trusted certificate authority.
- **Throttle and logs**: reuse the login throttle; log passkey added / deleted / sign-in failed, without key material.
- Sessions, cookies and their lifetime are the existing ones; a passkey sign-in is just another way to create one.
- The nginx `Permissions-Policy` header doesn't list `publickey-credentials-*`, so WebAuthn stays allowed on the site.
- Library: `@simplewebauthn/server` (API) and `@simplewebauthn/browser` (web). Respect the 24-hour Yarn age gate.

## Open questions

- None. The step-up question of the first version went away with the Settings screen.
