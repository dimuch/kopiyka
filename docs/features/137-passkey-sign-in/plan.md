# Plan: Passkey sign-in

Status: approved <!-- draft → skeptic-approved → approved (by the user) -->
Brief: ./brief.md (changed by the owner on 2026-12-09, see Revisions 3 and 5)
Branch: feat/passkey-scripts (PR C), then feat/passkey-web (PR D); PRs A and B are merged
Base: origin/main (`cbe53cb5`, v1.29.0)

## Approach

PRs A and B are merged: config, schema, challenges, throttled sign-in. The last deployment is v1.27.1, from before
them, so none of it has ever run in production. From here only the owner can give someone a passkey, in three steps:

1. **Laptop:** `yarn api make-passkey` serves one page over HTTPS on loopback and opens it in a separate, throwaway Chrome.
   Two Chrome flags make the production name lead to that page, in that Chrome only. The passkey is made there, checked with
   `@simplewebauthn/server`, and written to a small JSON file. No database, no Expo screen, no API.
2. **Server:** `passkeys import | list | delete` runs like `create-user`, from `dist/scripts` through `systemd-run`.
3. **Web:** a "Sign in with passkey" button on the login page, using PR B's routes as they are.

The five signed-in routes of PR A and everything only they used are deleted.

Alternatives considered:

- **The whole app run locally under the production name**: needs the setup routes and a screen kept somewhere, a local
  database and a proxy. The page needs none of them.
- **A hosts entry plus a local certificate authority**: needs sudo twice, cuts every browser on the laptop off from the real
  site, and leaves a root key that could impersonate any site. With the flags there's no system setting to undo.
- **Safari for the setup**: it follows the system's hosts file and certificate trust, so it needs those changes. Firefox wasn't
  examined further, because Chrome needs none.

### What was checked (2026-12-09, macOS 26.7, Chrome 158, Node 24)

Run in headless Chrome with a throwaway profile, a mock keychain and virtual authenticators; sources are Chromium's `main`
and the WebAuthn Level 3 spec.

- **Port.** The rp id is a domain with no port, so a high port works. `--host-resolver-rules="MAP <host> 127.0.0.1:<port>"`
  also rewrites the port, so the page's origin is exactly `https://kopiyka.englishplus.com.ua`. No sudo.
- **Certificate.** Chrome refuses WebAuthn unless the page's security level is `SECURE` (`IsSecurityLevelAcceptableForWebAuthn`),
  and HSTS takes away the "proceed anyway" link. `--ignore-certificate-errors-spki-list=<hash>` accepts one self-signed key
  and only works with `--user-data-dir`. With it the page was `secure`; without it, `ERR_CERT_AUTHORITY_INVALID`.
- **Starting Chrome.** With `open -W -n -a`, which waits for that Chrome to quit. T0 ran it this way.
- **Where a passkey lands.**

  | Made with                         | Kept in                                                         | Use                                                                                                |
  | --------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
  | Chrome, "iCloud Keychain" / Apple | iCloud Keychain, synced to the owner's devices                  | Wanted. The default when iCloud is set up                                                          |
  | Chrome, "Your Chrome profile"     | The Mac's keychain, usable only from that profile, never synced | Refused. Delete it at chrome://settings/passkeys before quitting, or its key stays in the keychain |
  | Safari, Firefox                   | macOS's passkey store, normally iCloud Keychain                 | Signing in only, not the setup                                                                     |

  Chrome's profile passkeys have no "can sync" flag, so the tool refuses anything `singleDevice`.

- **Key type.** On this laptop the library prefers ML-DSA-44 (a 1,322-byte key) because this Node supports it. The droplet's
  Node might not, and then that passkey could never sign in. The tool pins ES256 and RS256, which every Node verifies.
- **Same handle twice.** An authenticator keeps one passkey per site and handle, so the tool makes a new random handle each time.

Touch ID, the real iCloud Keychain and a second, fresh Chrome were checked by the owner in T0.

### Split

| PR  | Branch                     | What ships                                                      | Slices | ~Lines           |
| --- | -------------------------- | --------------------------------------------------------------- | ------ | ---------------- |
| A   | `feat/passkey-sign-in`     | Merged (#213): config, schema, challenges, the signed-in routes | A0–A8  | done             |
| B   | `feat/passkey-api-sign-in` | Merged (#215): sign-in routes, throttle, nginx, deploy notes    | B0–B5  | done             |
| —   | none                       | T0: the owner's trial, outside the repo. Must pass first        | T0     | 0                |
| C   | `feat/passkey-scripts`     | Server scripts replace the signed-in routes                     | C0–C6  | 490 new, 850 out |
| D   | `feat/passkey-web`         | The laptop tool and the login button                            | D0–D5  | 450              |

One PR would be about 940 new lines. Each step is safe: after C there are fewer routes than now and passkeys are still off;
after D they stay off until the owner sets `WEBAUTHN_*`. If D must shrink, cut it after D2.

## Trial (T0)

**Result (2026-12-09): passed for the Mac, failed for phones, so phones are out of scope.** See Deviations. The steps as they were run:

Before any product code. It needs no sudo and changes no certificate trust, hosts entry or database, and it never contacts the
real site (the QR code does use the browser's and phone's own relay servers). The owner does one step at a time and says what they see. **Any FAIL stops the work and the owner decides again.** Steps 6, 8 and 9 are still done after a FAIL.

1. Turn Bluetooth on, on the Mac and on an iPhone. Ready when both show it on.
2. Paste the block under "The trial script" below into a terminal. Ready when it returns to the prompt with no message.
3. Run `node ~/kopiyka-passkey-trial/trial.mjs`. **Pass:** a new Chrome window shows "Passkey trial (this laptop, not the real
   site)" at `https://kopiyka.englishplus.com.ua`. A bar at the top about an unsupported command-line flag is
   expected and is not a fail. **Fail:** a full-page "Your connection is not private", or the real login page.
4. Click **1. Make on this Mac**. If Chrome offers places, pick iCloud Keychain (Apple Passwords), then use Touch ID. If macOS
   asks whether Chrome may use passkeys, allow it. **Pass:** a line `PASS made (platform), verified: true, syncs: true`.
   `syncs: false` means it went into the Chrome profile: in that same window open chrome://settings/passkeys, delete
   `trial-client-device`, then try once more with iCloud Keychain.
5. Click **2. Make on a phone (QR)** and scan the code with the iPhone's camera. If macOS asks, allow Chrome to use Bluetooth.
   **Pass:** `PASS made (cross-platform), verified: true, syncs: true`.
6. Quit that Chrome with Cmd-Q. **Pass:** the terminal says the temporary files are deleted. Don't stop the script with
   Ctrl-C: that leaves Chrome open and a `kopiyka-trial-…` folder (key, certificate, profile) in $TMPDIR.
7. Run the script again and click **3. Sign in**, choosing `trial-client-device`. This is a new profile, so it proves the passkey
   isn't tied to the old one. **Pass:** `PASS signed in`. Then Cmd-Q.
8. Undo: in the Passwords app on the Mac, and on the iPhone if it uses another Apple account, delete `trial-client-device` and
   `trial-hybrid` for `kopiyka.englishplus.com.ua`. Left there, the real login page would offer them.
9. Undo: `rm -r ~/kopiyka-passkey-trial`. Chrome's two permissions can stay. To take them back: System Settings → Privacy &
   Security → Bluetooth, and Passkeys Access for Web Browsers.

The script was run as written here against headless Chrome with virtual authenticators. It gave PASS for passkeys that sync and
FAIL for ones that don't, and left no temporary files.

### The trial script

```bash
mkdir -p ~/kopiyka-passkey-trial && cat > ~/kopiyka-passkey-trial/trial.mjs <<'EOF'
// Throwaway trial for brief 137: can this Mac make a passkey for the production domain, with nothing installed or trusted?
import { execFileSync, spawn } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const HOST = 'kopiyka.englishplus.com.ua';
const page = `<!doctype html><meta charset="utf-8"><title>Passkey trial</title>
<body style="font:18px system-ui;max-width:40em;margin:3em auto"><h1>Passkey trial (this laptop, not the real site)</h1>
<p><button id="mac">1. Make on this Mac</button> <button id="phone">2. Make on a phone (QR)</button>
<button id="use">3. Sign in</button></p><pre id="log"></pre><script>
const log = (text) => { document.getElementById('log').textContent += text + '\\n'; };
const random = () => crypto.getRandomValues(new Uint8Array(32));
// Flags byte: 4 = verified (Touch ID, Face ID, PIN), 8 = can sync to other devices.
const flags = (data) => new Uint8Array(data)[32];
const run = (id, what) => { document.getElementById(id).onclick = () =>
  what().then(log, (err) => log('FAIL ' + id + ': ' + err.name + ': ' + err.message)); };
const make = (attachment, hint) => async () => {
  const made = await navigator.credentials.create({ publicKey: {
    rp: { id: '${HOST}', name: 'Kopiyka trial' }, user: { id: random(), name: 'trial-' + hint, displayName: '' },
    challenge: random(), pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: attachment, residentKey: 'required', userVerification: 'required' },
    hints: [hint] } });
  const bits = flags(made.response.getAuthenticatorData());
  const good = (bits & 4) && (bits & 8) && made.authenticatorAttachment === attachment;
  return (good ? 'PASS' : 'FAIL') + ' made (' + made.authenticatorAttachment + '), verified: ' + !!(bits & 4) +
    ', syncs: ' + !!(bits & 8) + ', origin: ' + JSON.parse(new TextDecoder().decode(made.response.clientDataJSON)).origin;
};
run('mac', make('platform', 'client-device'));
run('phone', make('cross-platform', 'hybrid'));
run('use', async () => {
  const used = await navigator.credentials.get({ publicKey: { rpId: '${HOST}', challenge: random(), userVerification: 'required' } });
  return (used.response.userHandle ? 'PASS' : 'FAIL') + ' signed in (' + used.authenticatorAttachment + ')';
});
</script>`;

const dir = mkdtempSync(join(tmpdir(), 'kopiyka-trial-'));
const [key, cert] = [join(dir, 'key.pem'), join(dir, 'cert.pem')];
execFileSync('/usr/bin/openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', `/CN=${HOST}`,
  '-addext', `subjectAltName=DNS:${HOST}`, '-keyout', key, '-out', cert], { stdio: 'ignore' });
const spki = new X509Certificate(readFileSync(cert)).publicKey.export({ type: 'spki', format: 'der' });
const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (_req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8').end(page);
});
server.listen(0, '127.0.0.1', () => {
  console.log('A separate Chrome opens. Quit it with Cmd-Q when you are done.');
  // `open`, not the Chrome binary: started by a terminal, Chrome may not use Bluetooth, which the QR code needs.
  const chrome = spawn('open', ['-W', '-n', '-a', 'Google Chrome', '--args', `--user-data-dir=${join(dir, 'profile')}`,
    '--no-first-run', '--no-default-browser-check', `--host-resolver-rules=MAP ${HOST} 127.0.0.1:${server.address().port}`,
    `--ignore-certificate-errors-spki-list=${createHash('sha256').update(spki).digest('base64')}`, `https://${HOST}/`]);
  chrome.on('exit', () => {
    server.close();
    server.closeAllConnections();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    console.log('Closed; the temporary key, certificate and Chrome profile are deleted.');
  });
});
EOF
```

## Contracts

- DB: no migration. `021_passkeys.sql` is merged and stays as it is. `ceremony`'s `'register'` value and
  `passkey_challenges.user_id` are no longer written. They cost nothing, and dropping them would break a rollback to v1.29.0,
  which writes both.
- Config: unchanged (`WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGINS` → `Config.passkeys?`).
- API, removed: `GET /api/passkeys`, `POST /api/passkeys/registration/options`, `POST /api/passkeys/registration/verify`,
  `PATCH /api/passkeys/:passkeyId` and `DELETE /api/passkeys/:passkeyId`. They answer the global 404 `not_found`, on or off.
- API, unchanged from PR B (all 404 while off): `GET /api/passkeys/status` → 204; `POST /api/passkeys/sign-in/options` → 200
  options plus the challenge cookie; `POST /api/passkeys/sign-in/verify` → 200 `{ expiresAt, user }` plus the session cookie,
  401 `invalid_credentials`, 429 `blocked`, 400 `invalid_request`.
- `src/passkeys/challenges.ts`: `issueChallenge(db, at): Promise<string>` and
  `takeChallenge(db, challenge, at): Promise<boolean>`. The ceremony and user parameters go.
- The passkey file (`src/passkeys/passkeyFile.ts`, used by the tool and the import), JSON, a strict Zod object:
  - `format: 'kopiyka-passkey-1'`, `rpId`, `username` (1–64), `name` (1–100)
  - `userHandle` (base64url, exactly 32 bytes), `credentialId` (base64url, 1–1023 bytes), `publicKey` (base64url COSE)
  - `signCount` (0 to 2³²−1), `transports` (the seven known values), `backedUp`
  - No user id, no challenge, no private key: the private key never leaves the device.
  - `readPasskeyFile(bytes, { sha256, rpId }): PasskeyFile | { error: 'checksum' | 'damaged' | 'other_site' }`
- `src/passkeys/admin.ts`, next to the domain it serves, as `src/admin.ts` is for users:
  - `importPasskey(db, file, at): Promise<{ passkeyId } | { error: ImportError }>`, in one `withTransaction`. It locks the user row
    by username first, then refuses, writing nothing: `no_such_user`, `already_stored` (by anyone), `has_passkey` (one per user),
    `handle_taken` (another user has it; the user's own old handle is fine).
  - `listPasskeys(db)`: user, id, name, created, last used.
  - `deletePasskey(db, passkeyId): Promise<{ username, name } | null>`.
- **The user handle.** Sign-in requires the answer's handle to equal `users.passkey_user_id`, so the file carries it. A user has one
  passkey at most, so the import sets the handle from the file and no other passkey can depend on the old one. To replace a passkey:
  `delete`, make a new one, `import`. A new Mac on the same Apple account needs nothing: iCloud Keychain brings the passkey along.
- **The right file.** Nothing in it is secret, but a swapped one would let someone else in as that user. The tool prints the file's
  SHA-256 in the owner's own terminal, and `import` requires it as `--sha256`. It hashes the bytes it then parses, so a file
  changed on the way or in `/tmp` is refused before anything is read from it. No encryption is needed.
- Server script `scripts/passkeys.ts` (built to `dist/scripts/passkeys.js`; locally `yarn api passkeys …`):
  `import --file <path> --sha256 <hex>`, `list`, `delete --id <n>`. Exit 1 with one clear line on a refusal. `import` needs
  `WEBAUTHN_*` set, for the rp id check. It prints "Added passkey #3 …" and "Deleted passkey #3 …", never key material.
  With `--pty` those lines go to the terminal, not the journal. The journal's record is the unit's description, which `systemd-run`
  sets to the command: which script ran, when, and with which arguments.
- Laptop tool, in `apps/api/tools/`, which `tsconfig.build.json` doesn't include, so it's never in `dist`. It also refuses to run
  anywhere but macOS:
  `yarn api make-passkey --username <name> --name <label> [--rp-id <domain>]`
  - It asks for a passkey on this Mac (the library's `preferredAuthenticatorType: 'localDevice'`). `--rp-id` defaults to the
    production domain; `localhost` is for D4's check.
  - It writes `~/kopiyka-passkey-<username>.json`, outside the repo, mode 0644 so that the `kopiyka` user can read it after `scp`.
    It refuses at the start if that file exists.
- App: `data/passkeys.ts` with `passkeysOn(): Promise<boolean>`, `usePasskeysOn(): boolean` and `passkeySignIn(): Promise<void>`;
  `data/loginError.ts` gains `passkeyErrorText(err: unknown)`; `AuthApi.loginWithPasskey(): Promise<void>`. No new DTO.
- Reuses: `withTransaction`, `createDb`, `loadConfig`, `hashToken`, the `create-user` script's shape, `TestAuthenticator`; app:
  `api()`, `ApiError`, `deviceId()`, `fetchMe`, `Button`, `ErrorLine`.
- New dependencies: `@simplewebauthn/browser@^14.0.0` (apps/mobile), which the brief names, for the button only. 14.0.0 is from
  2026-09-02. 14.2.0 came out on 2026-12-08 at 20:54 UTC, so the 24-hour gate may still hold it back; either one works and
  the gate is never bypassed. The tool's page uses Chrome's own JSON calls (`parseCreationOptionsFromJSON`, `toJSON`) and
  needs no package. `@simplewebauthn/server` stays at 14.1.0.

## Version

Bump: minor, twice. PR C: 1.29.0 → 1.30.0. PR D: `main`'s next minor (expected 1.31.0).
Why: §8b `minor`. C adds the owner's import, list and delete; D adds a new way to sign in.
Removing five routes isn't `major`, because no real client loses anything: no app build ever called them, they answer 404 without
`WEBAUTHN_*`, and the last deployment is `c00667b8` (v1.27.1), from before they existed. There's no migration, so rollback is kept.
PRs A and B took 1.28.0 and 1.29.0.

## Slices

### PR A: `feat/passkey-sign-in`, Base `origin/main`

- [x] A0. Bump version to 1.28.0
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.28.0
- [x] A1. Read the passkey settings from the environment (~60)
  - Files: apps/api/src/config.ts, apps/api/.env.example, apps/api/test/passkeys.config.test.ts
  - Change: `WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGINS` → `Config.passkeys?`. Off when both are unset. Throws when only one
    is set or an origin isn't its own `new URL(o).origin`. `.env.example` gets the two lines, commented, with the dev
    values `localhost` / `http://localhost:8081`.
  - Tests: unset → undefined; both → `{ rpId, origins }` (trimmed, empty entries dropped); only one → throws;
    `https://x.test/path` → throws.
- [x] A2. Add the passkeys, passkey_challenges and user handle schema (~75)
  - Files: apps/api/migrations/021_passkeys.sql, apps/api/test/passkeys.migration.int.test.ts, apps/api/test/helpers.ts
    (DATA_TABLES += `passkey_challenges`, `passkeys`)
  - Change: as in Contracts, with a comment on every column.
  - Tests: `SHOW COLUMNS` of both tables and `users.passkey_user_id` (type, null); `runMigrations` again → `[]`.
- [x] A3. Move the login's one-time code check into auth/codes.ts (~45, behaviour-preserving)
  - Files: apps/api/src/auth/codes.ts (new), apps/api/src/auth/routes.ts
  - Change: `redeemCode(conn, totpKey, username, code, at): Promise<{ userId; username } | null>` is the login
    `check` body, moved as is: same-time check for unknown usernames, `last_totp_step` guard. The login route calls
    it.
  - Tests: `auth.int.test.ts` and `throttle.int.test.ts` pass unchanged.
- [x] A4. Store passkey challenges hashed, single-use, for 5 minutes (~110)
  - Files: apps/api/src/passkeys/challenges.ts (new), apps/api/test/passkeyChallenges.int.test.ts
  - Change: `issueChallenge(db, { ceremony, userId }, at): Promise<string>` deletes expired rows, then stores
    `hashToken` of 32 random bytes as base64url, expiring 5 min later. A5/B2 pass it to the library as bytes,
    `challenge: isoBase64URL.toBuffer(challenge)` (so `options.challenge === challenge`), and A7/B3 pass
    `expectedChallenge: challenge`; the library would base64url-encode a string challenge's UTF-8 bytes again.
    `takeChallenge(db, challenge, ceremony, at):
Promise<{ userId: number | null } | null>` reads the row, then `DELETE` and requires `affectedRows === 1` (a race
    gets null), and only after that checks expiry and ceremony. `CHALLENGE_COOKIE = 'kopiyka_passkey'` and
    `challengeCookie(cookieSecure)` hold the cookie options.
  - Tests: the stored hash ≠ the challenge and = `hashToken(challenge)`; take → `{ userId }` once, then null; at
    expiry +1 s → null and the row is gone; the wrong ceremony → null and the row is gone; issue prunes expired rows.
- [x] A5. List passkeys and start adding one after a fresh code (~160)
  - Files: apps/api/package.json + yarn.lock (`@simplewebauthn/server@^14.1.0`), apps/api/src/passkeys/routes.ts
    (new), apps/api/src/app.ts, apps/api/test/passkeys.int.test.ts (new)
  - Change: `passkeyRoutes` returns early when `!config.passkeys`. Routes `GET /api/passkeys` and
    `POST /api/passkeys/registration/options`. In order: limit check, then step-up, then the handle (`UPDATE users SET
passkey_user_id = ? WHERE user_id = ? AND passkey_user_id IS NULL`, then read it back), then options, challenge
    and cookie. The local `stepUp(req, reply, code, deviceId)` runs `throttledAttempt(throttleKeys({ username:
req.auth.username, ip: ipKey(req.ip), deviceId }), … redeemCode …)` and answers 429/403 or returns true. Bytes go
    to the library as `new Uint8Array(buf)` (TS 6's `Uint8Array<ArrayBuffer>`).
  - Tests: with no config, both routes → 404; 401 without a session; an empty list; the options happy path (rp id,
    `userVerification` / `residentKey: 'required'`, `attestation: 'none'`, cookie HttpOnly + Strict + Max-Age 300);
    `user.id` is 32 bytes, the same across two calls, different for another user, and neither the user id nor the
    username; the login's own code reused → 403 `invalid_code` (the replay guard); a wrong code → 403; 5 wrong → 429
    `blocked`; 10 seeded rows → 409 `passkey_limit`; a 5-digit code → 400. Step-up codes come from
    `hotp(secret, step + 1)`, because `authHeader` spends the current step. verifyTotp's ±1 window means a fixed
    clock has no third code. So a test that needs a second step-up (A7 "same authenticator again", A8 add then
    delete) either moves the injected clock forward 30 s before it or seeds the passkey row directly.
- [x] A6. Add a software authenticator for the passkey tests (~130)
  - Files: apps/api/test/passkeyAuthenticator.ts (new), apps/api/test/passkeyAuthenticator.test.ts (new)
  - Change: a P-256 key from `node:crypto` builds `RegistrationResponseJSON` (fmt `none`, `isoCBOR.encode` for the
    attestation object and the COSE key) and `AuthenticationResponseJSON` (DER ECDSA over authData ‖
    sha256(clientDataJSON)). Knobs: `origin`, `rpId`, `uv`, `counter`, `userHandle`, `backedUp`, `signWith` (sign
    with a different P-256 key).
  - Tests: the library's verify functions accept its registration and its sign-in output, offline. This proves the
    helper and that verification makes no network call (Risk 2).
- [x] A7. Finish adding a passkey and log it (~170)
  - Files: apps/api/src/passkeys/routes.ts, apps/api/test/passkeys.int.test.ts
  - Change: `POST /api/passkeys/registration/verify` takes the challenge from the cookie (it's deleted whatever the
    outcome) and clears the cookie. It requires ceremony `register` and the caller's `userId`, then
    `verifyRegistrationResponse(..., requireUserVerification: true)`, which must return `verified: true`. Then, in one
    transaction: `SELECT 1 FROM users WHERE user_id = ? FOR UPDATE` (two verifies at once can't both pass the
    count), the count < 10, the INSERT. ER_DUP_ENTRY → 409. Logs "passkey added".
  - Tests: the happy path → 201 DTO, and the list shows it with name `Passkey`, `createdAt` = clock and `lastUsedAt`
    null; the row has counter, transports, `backed_up`. Each of these → 400 `passkey_rejected` with no row: wrong
    origin, wrong rp id, no UV, no cookie, the same response replayed, finished after 5 min + 1 s, another user's
    challenge cookie. The same authenticator again (this user, then another) → 409 `passkey_exists`; with 10 rows →
    409 `passkey_limit`; the log stream has "passkey added" and none of the response's base64 strings.
- [x] A8. Rename and delete passkeys, delete after a fresh code (~140)
  - Files: apps/api/src/passkeys/routes.ts, apps/api/test/passkeys.int.test.ts
  - Change: PATCH (`UPDATE … WHERE passkey_id = ? AND user_id = ?`, 0 rows → 404). DELETE: `SELECT` own → 404 first,
    then `stepUp`, then `DELETE … AND user_id = ?`. Logs "passkey deleted".
  - Tests: rename → in the list; an empty name → 400; another user's id → 404 for both PATCH and DELETE, and that row
    is unchanged; another user's list doesn't show it; DELETE with a wrong code → 403 and the row stays; 5 wrong →
    429; a good code → 204 and gone; "passkey deleted" logged with no key material. With no config,
    `POST /api/passkeys/registration/verify`, `PATCH` and `DELETE /api/passkeys/1` → 404 `not_found`.

### PR B: `feat/passkey-api-sign-in`, stacked on `feat/passkey-sign-in`

- [x] B0. Bump version to `main`'s next minor (expected 1.29.0)
  - Files: package.json, apps/mobile/app.json
  - Change: set both to `main`'s next minor
- [x] B1. Share the session start between the code login and other sign-ins (~50, behaviour-preserving)
  - Files: apps/api/src/auth/signIn.ts (new), apps/api/src/auth/routes.ts
  - Change: `finishSignIn(deps, req, reply, userId, at): Promise<{ token; expiresAt }>` holds `createSession`, the
    best-effort `pruneThrottle` (with its comment) and the `kopiyka_session` cookie. `SESSION_COOKIE` moves with it.
  - Tests: `auth.int.test.ts` passes unchanged (cookie flags, TTL, native token).
- [x] B2. Let the web ask whether passkeys are on and start a passkey sign-in (~90)
  - Files: apps/api/src/passkeys/signInRoutes.ts (new), apps/api/src/app.ts, apps/api/test/passkeySignIn.int.test.ts
    (new)
  - Change: `GET /api/passkeys/status` → 204. `POST /api/passkeys/sign-in/options` issues a `sign_in` challenge and
    sets the cookie. Both are registered only when on.
  - Tests: off → both 404; status → 204; options take no username, have no `allowCredentials`,
    `userVerification: 'required'`, the rp id, and set the cookie; a row with ceremony `sign_in` and `user_id` NULL.
- [x] B3. Sign in with a passkey, with one generic refusal (~150)
  - Files: apps/api/src/passkeys/signInRoutes.ts, apps/api/test/passkeySignIn.int.test.ts
  - Change: `POST /api/passkeys/sign-in/verify` takes the challenge first (deleted whatever the outcome) and clears
    the cookie. Then, in a plain transaction on one connection, a `check(conn)`: find the passkey by credential id
    (`FOR UPDATE OF p`); require `userHandle` = `users.passkey_user_id`; require the response's
    challenge (`decodeClientDataJSON`) = the cookie's (else reason `challenge_mismatch`); then `verifyAuthenticationResponse(...,
expectedChallenge: challenge)`, which must return `verified: true` (`false` → null, reason `bad_signature`); then
    store `newCounter`, `backed_up` and `last_used_at`. A missing or expired challenge makes `check` return null at
    once (reason `no_challenge`), so it is a failure like any other. Every failure → null → 401
    `invalid_credentials`, and "passkey sign-in failed" `{ reason }` is logged. A success calls `finishSignIn` (web:
    cookie only).
  - Tests: the happy path sets a `kopiyka_session` cookie (HttpOnly, Strict, `expiresAt` = clock + 30 min), and that
    cookie opens `GET /api/ledgers`. `lastUsedAt` updates and the counter is stored; counter 0 → 0 signs in twice.
    `it.each` over wrong origin, wrong rp id, no UV, unknown credential, signed by another key, `userHandle` of
    another user, no userHandle, counter 5 then 3, counter 5 then 5, replayed response, after 5 min + 1 s, no cookie,
    and a register-ceremony cookie (13 cases): each gets the identical 401 body, no session cookie, and the
    `sessions` count unchanged. A passkey deleted through A8 → 401. With no config, `POST /api/passkeys/sign-in/verify`
    → 404.
- [x] B4. Throttle failed passkey sign-ins like code sign-ins (~90)
  - Files: apps/api/src/passkeys/signInRoutes.ts, apps/api/test/passkeySignIn.int.test.ts
  - Change: the transaction becomes `throttledAttempt(db, throttleKeys({ username: '', ip: ipKey(req.ip), deviceId }),
at, check)`, so `no_challenge` failures count too (a client that drops the cookie can't try for free). Blocked →
    429 `blocked`. A comment gives the lock order: throttle rows → passkey row → known_devices.
  - Tests: five failures from one IP → the sixth, even a valid response, gets 429 `blocked`; the same for one device
    id from two IPs; "passkey sign-in failed" is logged with a `reason` for the counter case and for
    `bad_signature`, and the logs hold none of the response's base64 values.
- [x] B5. Rate-limit passkey sign-ins in nginx, document switching passkeys on, update the auth convention (~50)
  - Files: deploy/kopiyka.englishplus.com.ua.conf, deploy/README.md, .claude/skills/kopiyka-conventions/SKILL.md,
    .github/skills/kopiyka-conventions/SKILL.md (generated by `yarn skills:build`)
  - Change: the §3 Auth line becomes "TOTP, plus passkeys (WebAuthn) on web when WEBAUTHN\_\* is set (brief 137); no
    signup; web uses an httpOnly cookie, native a bearer token" (the "Never log …" sentence stays).
    `$kopiyka_login_key` also maps `/api/passkeys/sign-in/options` and `/api/passkeys/sign-in/verify`, so
    they share the login's 20 r/m. A comment by `Permissions-Policy` says why `publickey-credentials-*` stay unlisted
    (default `'self'`) and that the CSP needs nothing for WebAuthn. deploy/README gets a short "Passkeys (brief 137)"
    section: the two `api.env` lines, restart, nginx copy and reload, and how to switch off (remove both lines; stored
    passkeys stay and every route answers 404).
  - Verify: `yarn skills:check` passes; `nginx -t` on the droplet when deploying, recorded in the PR test plan; the
    security headers unchanged (`curl -sI`).

### T0: the owner's trial

- [x] T0. Run the trial above. No commit. Record the date and the result of steps 3–7 under Deviations. C0 starts only after a pass.

### PR C: `feat/passkey-scripts`, Base `origin/main`

- [x] C0. Bump version to 1.30.0
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.30.0
- [x] C1. Define the passkey file and refuse a changed or foreign one (~95)
  - Files: apps/api/src/passkeys/passkeyFile.ts (new), apps/api/test/passkeyFile.test.ts (new)
  - Change: the schema and `readPasskeyFile`, as in Contracts. The checksum comes first, then JSON and shape, then the rp id.
  - Tests: a good file; one changed byte → `checksum`; with a matching checksum: not JSON, a missing field, an extra field, a
    31-byte handle, an unknown transport → `damaged`; another rp id → `other_site`.
- [x] C2. Import a passkey by username, all or nothing (~120)
  - Files: apps/api/src/passkeys/admin.ts (new), apps/api/test/passkeyAdmin.int.test.ts (new),
    apps/api/test/passkeyAuthenticator.ts (a `passkeyFileOf(authenticator, fields)` helper, through the library's verify)
  - Change: `importPasskey`, as in Contracts. The user row's lock is the first read, so two imports take turns (the reason is in
    today's registration route; keep the comment). Every check comes before the first write,
    because `withTransaction` commits when its callback returns, even with `{ error }`. A duplicate-key error is thrown, so it rolls
    back, and is mapped to `already_stored` outside.
  - Tests: stored for the username whose id differs from any in the file, with every column; the handle is set. Each refusal leaves
    `users` and `passkeys` unchanged: unknown username, the same file twice, a credential another user has (imported for a user with
    no passkeys, whose handle must stay NULL), another passkey for a user who has one, another user's handle. After a delete, the same file is accepted
    again, and so is a new passkey with a new handle. Two different files for one user imported at once: one is stored, the other gets
    `has_passkey`, and the handle belongs to the stored one.
- [x] C3. Import, list and delete passkeys with a script on the server (~100)
  - Files: apps/api/src/passkeys/admin.ts, apps/api/scripts/passkeys.ts (new), apps/api/package.json (`passkeys`),
    apps/api/test/passkeyAdmin.int.test.ts
  - Change: `listPasskeys`, `deletePasskey` and the script, with a readable line per error. `has_passkey` says to delete the stored one
    first, by its id.
  - Tests: the list has both users' passkeys with name, created and last used; delete removes one row, returns whose it was and leaves
    the others; an unknown id → null.
  - Verify: on the local database, `yarn api passkeys list`, then `import` with a wrong `--sha256` → one line, exit 1.
- [x] C4. Store the sign-in tests' passkeys through the import (~70, tests only)
  - Files: apps/api/test/passkeySignIn.int.test.ts
  - Change: `addPasskey` uses `TestAuthenticator`, `passkeyFileOf` and `importPasskey`; "deleted" uses `deletePasskey`; last-used reads
    the row. No test here uses PR A's routes any more.
  - Tests: every case keeps its assertions.
- [x] C5. Remove the routes that add and manage passkeys (~55 new, ~850 out)
  - Files: delete apps/api/src/passkeys/routes.ts, apps/api/src/passkeys/credentialBody.ts and apps/api/test/passkeys.int.test.ts;
    change src/app.ts, src/passkeys/challenges.ts, src/passkeys/signInRoutes.ts, src/auth/codes.ts (comment), and the tests
    passkeyChallenges.int and passkeySignIn.int
  - Change: the sign-in body's shape moves into `signInRoutes.ts`, its only user now. Challenges lose the ceremony and the user: the
    insert writes `'sign_in'` and NULL. The "made for adding a passkey" refusal case goes with the ceremony (12 cases stay).
    `redeemCode`, `CodeField` and `DeviceIdField` stay where they are; the login uses all three.
  - Tests: the five old routes → 404 `not_found`, on and off, signed in and not. With passkeys on, the app's only routes containing
    `passkey` are status, sign-in options and sign-in verify, read from `app.printRoutes({ commonPrefix: false })`, so a new one fails the test. Five
    refused passkey sign-ins → a good code from that address gets 429 `blocked` too (no test covers the two together today).
- [x] C6. Document the passkey scripts (~50)
  - Files: deploy/README.md, docs/features/BACKLOG.md
  - Change: "Passkeys" gets import, list and delete as `systemd-run` commands like step 10's, the order (config, restart, import), and
    what to do for a lost laptop: delete, and the code sign-in still works. BACKLOG's entry for 137 drops Settings and lists C and D.
  - Verify: after C's deploy, run `list` once as documented, then `journalctl --since -5min | grep passkeys.js` shows the command. If it
    doesn't, correct the README's line about the record.

### PR D: `feat/passkey-web`, Base `origin/main` after C

- [x] D0. Bump version to `main`'s next minor (expected 1.31.0)
  - Files: package.json, apps/mobile/app.json
  - Change: set both to `main`'s next minor
- [ ] D1. Make a passkey on a local page and turn it into a file (~130)
  - Files: apps/api/tools/passkeySetup.ts (new), apps/api/tsconfig.json (include `tools`), apps/api/test/passkeySetup.test.ts (new),
    apps/api/test/passkeyAuthenticator.ts (a `synced` knob)
  - Change: a request listener. `GET /` gives the page with fresh options: `residentKey` and `userVerification` `required`,
    attestation `none`, `supportedAlgorithmIDs: [-7, -257]`, a 5-minute timeout, `localDevice` and a random 32-byte handle. `POST /passkey` checks the answer with `verifyRegistrationResponse`, refuses `singleDevice`, and
    hands over the file's content once. It keeps only the known transports, each once, as routes.ts does today: the strict schema
    would otherwise call the file damaged when the passkey is already on the device. The page shows each refusal and lets the owner
    try again. For `singleDevice` it says to delete the passkey at chrome://settings/passkeys in that window before quitting.
  - Tests (plain HTTP on loopback, no database): the options above, with a new handle each time; a good answer
    → content that `readPasskeyFile` accepts and that holds none of the challenge; wrong origin, wrong rp id, no user
    verification, an old challenge, not synced → refused and nothing handed over; a second answer after a good one → refused.
- [ ] D2. Add the make-passkey command for the owner's Mac (~110)
  - Files: apps/api/tools/make-passkey.ts (new), apps/api/package.json (`make-passkey`)
  - Change: arguments, the macOS-only refusal, a one-day key and certificate from `/usr/bin/openssl` in a temporary folder, HTTPS on
    `127.0.0.1` and a free port, Chrome through `open -W -n -a` with T0's flags, then the file and its SHA-256. The temporary
    folder goes when Chrome quits, and on Ctrl-C. The passkey file is written before the cleanup; a failed delete is caught, and the
    tool checks that the folder is gone and prints its path if it isn't, because T0 left one behind. Once the file is written the tool
    quits its own Chrome, found by its profile folder: in T0 closing the window left Chrome running and the script waiting. Quitting without a passkey → exit 1 and no file. The terminal says that Chrome's bar
    about an unsupported command-line flag is expected.
  - Verify: no `kopiyka-passkey-…` folder is left in `$TMPDIR` after a run that ends with Cmd-Q and one that ends with Ctrl-C;
    `lsof -nP -iTCP -sTCP:LISTEN` shows the tool on 127.0.0.1 only; after `yarn api build`, `ls apps/api/dist`
    has no `tools`; the owner makes a `--rp-id localhost` passkey for D4.
- [x] D3. Sign in with a passkey from the app's session code (~120)
  - Files: apps/mobile/package.json and yarn.lock (`npx expo install @simplewebauthn/browser@^14.0.0`), src/data/passkeys.ts (new),
    src/data/loginError.ts, src/auth/AuthContext.tsx, src/api/client.ts, test/passkeys.test.ts (new), test/client.test.ts,
    test/loginError.test.ts
  - Change: `passkeysOn` makes no request unless it's the web and `browserSupportsWebAuthn()`. `passkeySignIn` runs options →
    `startAuthentication` → verify with `deviceId()`; `loginWithPasskey` then loads the ledgers, as `login` does. In `client.ts` a 401
    from `/api/passkeys/sign-in/verify` doesn't call the sign-out handler, like the login's.
  - Tests: `passkeysOn` on native and without WebAuthn → false and no request; 204 → true; 404 or no network → false. A 401 from
    verify rejects with `ApiError` and leaves the handler alone. Texts, in the form's own words ("password"): refused → "That
    passkey didn’t work. Sign in with your username and password."; `NotAllowedError` → "Passkey sign-in was cancelled or timed
    out. Try again, or use your password."; `blocked` → "Too many failed sign-ins. Signing in, with a passkey or a
    password, is blocked here for 24 hours.";
    `rate_limited` and no connection as the login's; any
    other browser error (`SecurityError`, `UnknownError`) → "This browser couldn’t use a passkey. Sign in with your username and
    password.", not "Can’t reach the server".
- [x] D4. Show "Sign in with passkey" on the web login (~40)
  - Files: apps/mobile/src/app/login.tsx
  - Change: the button, when `usePasskeysOn()`, by the form, with its own spinner. Only one sign-in runs at a time; a failure shows in
    the form's `ErrorLine` and keeps what was typed.
  - Verify, on the laptop with `WEBAUTHN_*` set to `localhost` and D2's file imported into the local database: Chrome and Safari sign in
    with Touch ID and land on Home; cancelling shows its text and the form still signs in; after `passkeys delete` the refusal
    shows and the page stays; without `WEBAUTHN_*` there's no button. iPhone (Expo Go): login and Settings as today.
    `yarn mobile export:web && yarn mobile check-builds` passes with the demo's list unchanged. Then delete the `localhost` passkey
    from the Passwords app.
- [ ] D5. Document making a passkey on the laptop (~50)
  - Files: deploy/README.md, docs/features/BACKLOG.md
  - Change: "Passkeys" starts with the laptop part: the command, choosing iCloud Keychain, `scp` to the server, import with the printed
    SHA-256, and deleting both copies of the file. Also how to replace a passkey (delete it on the server and in the Passwords app,
    then make and import a new one), that a passkey made here, the second user's too, can be used by anyone who can unlock this Mac account or another
    device whose iCloud Keychain syncs with it, that
    Chrome's bar about an unsupported command-line flag is expected, and that nothing needs undoing, except a passkey the tool refused:
    delete it where it was made.

After D is deployed, the owner switches it on (one step at a time, from deploy/README.md): install the vhost if it's older than B5, add
the two `api.env` lines, restart, make and import the passkeys, then sign in on the Mac in Chrome and Safari. `passkeys list` then shows
"last used".

## Security rules → slice and test

| Brief rule                                                    | Slice          | Enforced by                                                                                               |
| ------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------- |
| Challenges random, stored hashed, 5 minutes, single use       | A4, B3, C5     | `passkeyChallenges.int` and the replay, expiry and use-up cases of `passkeySignIn.int`                    |
| Tied to the browser by an httpOnly `SameSite=Strict` cookie   | B2, B3         | the cookie's flags in the options test; no cookie → refused                                               |
| rp id and origins pinned from config                          | A1, B3, C1, D1 | config tests; wrong origin and rp id refused at sign-in and in the tool; `other_site` at import           |
| User verification and a discoverable key, attestation "none"  | B2, B3, D1     | both sets of options; an answer without verification refused in both places                               |
| User handle random, not the id or the username                | B3, C2, D1     | 32 random bytes in the tool; a wrong or missing handle refused at sign-in; `handle_taken`                 |
| Store id, key, counter, transports, backed-up, name, dates    | A2, C2         | every column checked after an import                                                                      |
| Counter 0 is normal; one that went back is refused and logged | B3, B4         | unchanged cases in `passkeySignIn.int`                                                                    |
| No user enumeration; every failure answers the same           | B2, B3         | options name nobody; 12 refusals with one status and body                                                 |
| Only someone the owner imports has a passkey                  | C2, C5         | the route list and the five 404s; `importPasskey` is called by the server script only                     |
| The right file reaches production                             | C1             | a changed byte → `checksum`, before anything is parsed                                                    |
| The tool is loopback only and never in production             | D1, D2         | bound to 127.0.0.1 (`lsof`); not in `dist` (`ls`); refuses anything but macOS                             |
| The file holds public data only                               | C1, D1         | the strict schema; no challenge in the file                                                               |
| Throttle as for code sign-ins                                 | B4             | five failures → 429, per address and per device                                                           |
| Added, deleted and failed are recorded, without key material  | B4, C3         | the sign-in log tests; the script's lines in the terminal; the command in the journal, checked once in C6 |
| Sessions, cookies and lifetime are the existing ones          | B1, B3         | the cookie's flags and lifetime in `passkeySignIn.int`                                                    |
| `Permissions-Policy` leaves `publickey-credentials-*` allowed | B5             | the header's comment; the sign-in on production after D                                                   |

## AC → evidence

| AC                                                                                                                     | Evidence                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| A trial on the laptop comes first                                                                                      | T0, recorded under Deviations before C0                                                                                             |
| The local tool writes a file with the passkey and nothing secret                                                       | `passkeySetup.test` (D1); D2's run by the owner                                                                                     |
| Import by username; every bad case refused, nothing changed                                                            | `passkeyFile.test` (C1) for damaged and other domain; `passkeyAdmin.int` (C2) for the rest                                          |
| List and delete on the server; a deleted passkey can't sign in                                                         | `passkeyAdmin.int` (C3); "refuses a deleted passkey" in `passkeySignIn.int` (C4)                                                    |
| No HTTP route lists, adds, renames or deletes; no setup page                                                           | C5's 404s and route list; the page is only in `apps/api/tools`, which no web build reads                                            |
| An imported passkey signs in with nothing typed; others use a code                                                     | `passkeySignIn.int` through the import (C4); D4 in Chrome and Safari; production after D                                            |
| Refused and cancelled show clear text and the form still works; five refusals block the form too, and the text says so | `loginError.test` (D3) for every text; D4's cancelled and deleted checks; the shared throttle (B4) and C5's case for the code login |
| Part 2's rules stay true                                                                                               | `passkeySignIn.int` and `passkeyChallenges.int` after C4 and C5                                                                     |
| Config unset → 404 and no button                                                                                       | the off cases in `passkeySignIn.int`; `passkeysOn` on a 404 (D3); D4's check                                                        |
| Native looks as today                                                                                                  | `passkeysOn` on native (D3); D4's iPhone check                                                                                      |

## Not doing (YAGNI)

- A Settings screen, a setup link, or any route to manage passkeys (the brief).
- A migration to drop the `register` value and the challenge's `user_id`: harmless, and it would cost rollback.
- Phones (QR code, AirDrop) and a second passkey per user: the owner dropped them after T0.
- Renaming a passkey: its name is given when it's made.
- Signing or encrypting the file: the SHA-256 already ties it to the owner's terminal.
- Windows or Linux for the tool, or another browser than Chrome.
- Ending the sessions of a deleted passkey: they last 30 minutes at most.
- Conditional UI (autofill) and the Signal API.
- Adding passkey modules to `BANNED_IN_DEMO`: only screens already banned there reach them.

## Risks

- 1 (Closed by T0: Touch ID and iCloud Keychain work in the throwaway Chrome.)
- 2 A Chrome update could drop one of the two flags. The tool then shows a certificate warning or the real site, and makes nothing.
  Passkeys already imported keep working.
- 3 Safari wants a tap before WebAuthn. WebKit passes the tap through one `fetch` for 10 seconds, so options → prompt should work. D4's
  Safari check proves it. If not, the login page fetches the options before the tap and refreshes them within 5 minutes.
- 4 iCloud Keychain may refuse `localhost`, which only D4's local check needs. Then that check uses Chrome's virtual authenticator, and
  Safari is checked on production before anyone is told about the button.
- 5 A passkey could be made and its file never imported. It shows on the device and is refused at sign-in. The docs say to delete it.

## Open questions

- Confirmed by the owner at Gate A: five refused passkey sign-ins block the password form too, for that address and device, for 24 hours,
  and the text says so. Cancelling the prompt never counts. The likely cause is a passkey deleted on the server but not in the Passwords app,
  so the docs say to delete both.
- Settled at Gate A: two PRs, C, then D.

## Follow-ups

- The conventions' §3 Auth line could add "passkeys are added only by the owner's import script, never over HTTP". A proposal, since the
  line isn't wrong today.
- After a refused sign-in, the browser's Signal API could tell the Mac to forget a deleted passkey.
- Passkeys in the native app (associated domains), as the brief's out-of-scope list says.

## Revision 1

Skeptic round 1. The old B3 (~260 lines) is split into B3 (the verify route in a plain transaction, the 13-case
refusal table, the off-config 404) and B4 (`throttledAttempt` around it, the lock-order comment, the 429 and log
tests). The old B4 is now B5. B5 also updates the conventions §3 Auth line and its generated copy, which this feature
makes stale. Other changes:

- v14 returns `verified: false` on a bad signature, so A7 and B3 require `verified: true` (B3's reason is
  `bad_signature`). A6 gets a `signWith` knob, and B3's table gets "signed by another key".
- A4 says how the challenge reaches the library: as bytes through `isoBase64URL.toBuffer`, and as
  `expectedChallenge: challenge`.
- Off-config 404 tests for registration verify, PATCH and DELETE (A8) and sign-in verify (B3).
- Suggestions taken:
  - Risk 1 now gives C3's own fallback (two taps).
  - C1's cancelled text mentions waiting for the next code.
  - C3 and C4 guard with an `inFlight` ref.
  - B3/B4 say `no_challenge` counts as a throttle failure.
  - B0, C0 and D0 have Files and Change lines.

The version is unchanged.

## Revision 2

The skeptic approved with edits.

- The Permissions-Policy row in the security table points at B5, the old B4's new number.
- Suggestions taken (none reshapes a slice):
  - Sign-in compares the challenge itself and logs the fixed reason `challenge_mismatch`, so the library's message,
    which quotes both challenges, is never logged.
  - A7 locks the user row around the count and the INSERT.
  - Tests that need a second step-up move the clock forward 30 s or seed rows.
  - `usePasskeys` renames useFocusLoad's `value` to `data`.
  - PR A's fallback cut moves from after A4 to after A6.

## Revision 3

2026-12-09. The owner changed the requirement after A (#213) and B (#215) merged: passkeys for two chosen users, made on the owner's
laptop and copied to production, with no Settings screen. A0–B5, Revisions 1 and 2, Gate A, and the notes on A and B are history
and unchanged. Where they mention Settings, the step-up or the signed-in routes, this revision replaces them.

- The old C0–C4 (the Settings screen) are gone. The old D1 and D2 (the button) are now D3 and D4, without the Settings parts.
- New: the trial (T0), the server scripts and the removal of PR A's routes (C), and the laptop tool (D1, D2).
- Approach, Split, Contracts, Version, the two tables, Not doing, Risks, Open questions and Follow-ups are rewritten for the new brief.
- The follow-up about the MCP connector reading `GET /api/passkeys` is gone with the route.
- Gate A's "one PR for the web" is now two PRs, C and D, and needs the owner's approval again.

## Revision 4

2026-12-09. The skeptic approved Revision 3 with four edits, all applied:

- A passkey in the Chrome profile keeps its key in the Mac's keychain after the profile is gone, so T0, D1 and D5 say to delete it first.
- Chrome's bar about an unsupported flag is expected (T0, D2, D5).
- T0's undo steps are done after a FAIL too. Ctrl-C leaves files in the trial; D2's tool cleans up on it.
- `--existing=…` always has the `=`, and `passkeys list` prints it whole.

All five suggestions are taken: checks before writes in C2, known transports in D1, a text for other browser errors in D3, what the
journal really records (checked in C6), and C's line count. The brief now says that five refusals block the code form too, so the AC
table, the open question and the `blocked` text follow it, and C5 tests it. The version is unchanged.

## Revision 5

After T0 the owner chose Touch ID on the laptop only (2026-12-09). This revision only removes: the phone and QR path (`--on`), a second
passkey per user (`--existing`, `excludeCredentials`, `other_handle`, the limit of 10). `has_passkey` replaces the last two. D2 also checks
that its temporary folder is gone, because T0 left one behind. The slices keep their numbers and order.

The skeptic approved it with two edits (D5's note on who can use a passkey made on the Mac; whose handle `handle_taken` means), both applied,
as are its suggestions for C2 and D2.

## Gate A

Approved by the user on 2026-12-08, as **three** PRs: A (137), B (137b, API sign-in) and C (137c, the web app: the
slices listed as C and D above, on one branch `feat/passkey-web` with one version bump). Each part gets its own outcome
after its merge, as 104–104h did; this plan keeps the slices of all three until the last part merges. The open
questions' assumptions stand as written.

Approved again by the user on 2026-12-09 for the changed brief: T0, then **two** PRs, C (`feat/passkey-scripts`) and D
(`feat/passkey-web`), in place of the one web PR above. The user accepted that five refused passkey sign-ins also block the code
form for that address and device for 24 hours.

Approved once more by the user on 2026-12-09, after T0, for Revision 5: Touch ID on the laptop only.

## Deviations

PR A: none from the slices. Review round 1 added, as their own commits: tests that a refused or malformed
registration uses its challenge up, the missing no-session and body cases, de-duplicated transports (capped at 20), and
a start-time check that each origin's host is the rp id or under it.

PR B: branched from `main`, not stacked, because #213 had merged. The browser credential's Zod shape went into
`passkeys/credentialBody.ts` in B3, shared by both verify routes. Unreadable client data is refused with the fixed log
reason `client_data` (Node's JSON error can quote the input), and the library's messages are cut to 200 characters. B5
also lists the brief in BACKLOG.md. Review round 1 added tests for a mismatched challenge and for using the challenge up after a
refusal or a malformed body, and `passkeyId` beside `reason` in the "passkey sign-in failed" log once the passkey is
known.

T0 (2026-12-09, by the owner). Passed on the Mac: the page opened under `https://kopiyka.englishplus.com.ua`, Touch ID made a passkey
(`verified: true, syncs: true`), and a second, fresh Chrome signed in with it. Failed for phones: the iPhone stayed on "Connecting…". The same
happened on webauthn.io in the owner's normal Chrome and with a second phone, so the tool isn't the cause; restarting Bluetooth didn't help and
the reason wasn't found. The first run left its temporary folder behind, for a reason that wasn't found; it was deleted by hand. After the second run everything
was removed, the script too (step 9). Step 8 was done by the owner.

PR C: C3's script was run from `dist` against the test database, through every command and refusal, not on the owner's local database, which has
no passkeys tables yet. `deletePasskey` finds the passkey through `listPasskeys`. C6's `journalctl` check waits for the deploy. The review's nits were fixed as their own commits: two race
tests, the cleared cookie's path, no passkey data in the script's unexpected errors, and how to end open sessions after a lost laptop.

PR D holds D0, D3 and D4. By the owner's choice (2026-12-10) the laptop tool and its guide (D1, D2, D5) are kept on the owner's Mac, not in this
repo. The button is the text look (`accentLabel`), like the links below it, and that look has no spinner; it dims while the browser's own prompt is
up. D4 was run in headless Chrome with a virtual authenticator: sign-in, cancel, then a code, a deleted passkey, the block, and passkeys off.
`export:web` and `check-builds` pass. The owner signed in with Touch ID on `localhost` in Safari (also after a cancel, on the same page, so Risk 3 is
closed) and in Chrome, and checked the native login in Expo Go: as before, no button.

## Consolidate

PR A (2026-12-08): reused 0 · extracted 0 · left 5.

- `redeemCode` is already the shared code check (A3); the login and the step-up both call it.
- LEAVE `DeviceId` and the 6-digit code regex in `passkeys/routes.ts`: they repeat the login body's fields, two copies
  in two domains. B3's sign-in body adds a third `deviceId`, so PR B extracts both next to `redeemCode` then.
- LEAVE `PasskeyParams`: each domain keeps its own `<Thing>Params`, as the other routes do.
- LEAVE `challengeCookie` beside the login's inline session-cookie options: different path, lifetime and name.
- LEAVE the `PasskeyDto` built in the list and in registration/verify: two copies of three lines in one file.
- LEAVE `isDuplicate`: the only `ER_DUP_ENTRY` check in `apps/api/src`.

PR B (2026-12-09): reused 0 · extracted 1 · left 2.

- EXTRACT `CodeField` and `DeviceIdField` (`auth/codes.ts`): the third copy came with the sign-in body.
- B1's `finishSignIn` and B3's `credentialBody` were already the shared versions.
- LEAVE issue-challenge-and-set-cookie in the two options routes, and read-clear-take in the two verify routes: two
  copies of three lines each, with different ceremonies and owners.

PR C (2026-12-09): reused 0 · extracted 0 · left 2.

- C5 already removed the twin of the import's limit check, the second passkey DTO and `credentialBody`.
- LEAVE the `ER_DUP_ENTRY` check in `passkeys/admin.ts` and in `scripts/create-user.ts`: one line each, with different meanings.
- LEAVE the two admin scripts' shape (arguments, db, `finally`): two copies, and create-user also prints a QR code.

PR D (2026-12-10): reused 0 · extracted 0 · left 1.

- LEAVE `submit` and `submitPasskey` in the login screen: they differ in the text and in what a failure clears.
