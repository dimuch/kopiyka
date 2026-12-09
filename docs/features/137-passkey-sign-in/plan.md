# Plan: Passkey sign-in

Status: approved <!-- draft → skeptic-approved → approved (by the user) -->
Brief: ./brief.md
Branch: feat/passkey-sign-in (PR A); PRs B–D stack on it, see "Split" below
Base: origin/main (`c00667b8`, v1.27.1)

## Approach

A new `passkeys` API domain, switched on only when `WEBAUTHN_RP_ID` and `WEBAUTHN_ORIGINS` are both set (the
`apiTokens` pattern: nothing is registered while it's off, so every route answers the global 404). It uses
`@simplewebauthn/server` for the WebAuthn checks and keeps the rest in this repo's shapes. Challenges are random, sit
in a new `passkey_challenges` table as `hashToken(challenge)` for 5 minutes, and reach the browser in an httpOnly
`SameSite=Strict` cookie. A verify route deletes the row before it checks anything. Sign-in runs inside the existing
`throttledAttempt`, keyed by IP and device only (there's no username), and ends in the same session and cookie as the
code login, through a helper both routes share. Add and delete need a fresh code (the step-up). That check is the
login's code check moved into `auth/codes.ts`, run through the same throttle with the session's username. The web app
uses `@simplewebauthn/browser`. All passkey calls live in `data/passkeys.ts`. A `passkeysOn()` probe (web, WebAuthn in
the browser, the API's status route answers 204) decides whether the login button and the Settings → Passkeys row
show, so native and the switched-off web look as they do today.

Alternative considered: our own WebAuthn parsing (CBOR, COSE, signature checks) with no dependency. Lost because it
means hundreds of lines of security code with no reviewed upstream, and the brief names the library. Smaller
alternatives lost too. Keeping challenges in memory breaks the brief's "stored hashed in the DB" rule and a restart.
Using the session age as the step-up was the brief's open question, and the user chose the code.

### Split (the brief is about 1,900 changed lines, so it's four stacked PRs)

| PR  | Branch                     | What ships                                                                  | Slices | ~Lines |
| --- | -------------------------- | --------------------------------------------------------------------------- | ------ | ------ |
| A   | `feat/passkey-sign-in`     | Config, schema, challenge store, step-up, register / list / rename / delete | A0–A8  | 890    |
| B   | `feat/passkey-api-sign-in` | Status probe, sign-in options/verify, nginx limit, deploy notes             | B0–B5  | 450    |
| C   | `feat/passkey-web`         | Web Settings → Passkeys and the "Sign in with passkey" button (C + D)       | C0–D2  | 600    |

Each PR is safe to ship alone. A and B are off until the env is set and have no UI. C without D lets people add
passkeys they can't use yet, so deploy C and D together, or merge them into one app PR (~600 lines, one bump) if the
user prefers. PR A is over the ~400 target: about 70% of it is the integration tests that the security rules need. If it
must shrink, cut it after A6 (~580: config, migration, code check, challenge store, list and registration options,
test authenticator), so that every module it ships has a caller.

## Contracts

- DB: `021_passkeys.sql` (in this order, so a re-run after a crash halfway only meets `IF NOT EXISTS` before the last
  statement; the ALTER is plain, like 019, and the runner's "fix forward" covers a crash after it):
  - `passkeys`: `passkey_id INT UNSIGNED AI PK`, `user_id INT UNSIGNED NOT NULL` (FK users ON DELETE CASCADE,
    INDEX), `credential_id VARBINARY(1023) NOT NULL UNIQUE` (raw bytes; binary so ids that differ only in case don't
    collide under the default collation), `public_key BLOB NOT NULL` (COSE; ML-DSA keys are over 1 KB),
    `sign_count INT UNSIGNED NOT NULL` (uint32; 0 = the authenticator doesn't count, as synced passkeys do),
    `transports VARCHAR(100) NOT NULL DEFAULT ''` (comma-separated, only the known values), `backed_up TINYINT(1)
NOT NULL`, `name VARCHAR(100) NOT NULL`, `created_at DATETIME NOT NULL`, `last_used_at DATETIME NULL` (NULL means
    never used). Times are UTC from the app clock, like `api_tokens`.
  - `passkey_challenges`: `challenge_hash CHAR(64) PK` (`hashToken` of the base64url challenge; the challenge itself
    is only in the browser's cookie and the response), `ceremony ENUM('register','sign_in') NOT NULL`,
    `user_id INT UNSIGNED NULL` (who is adding a passkey; NULL for a sign-in; FK CASCADE), `expires_at DATETIME NOT
NULL` (issued + 5 min, INDEX).
  - `ALTER TABLE users ADD COLUMN passkey_user_id BINARY(32) NULL UNIQUE`: the WebAuthn user handle, 32 random
    bytes, set on the first registration and never the numeric id or the username.
- Config: `WEBAUTHN_RP_ID` (e.g. `kopiyka.englishplus.com.ua`, `localhost`) and `WEBAUTHN_ORIGINS` (comma-separated,
  each must be exactly a URL's `.origin`) → `Config.passkeys?: { rpId: string; origins: string[] }`. Both unset means
  off. Only one set, or a bad origin, throws at start.
- API (all are 404 `not_found` while `config.passkeys` is unset). `PasskeyDto = { passkeyId: number; name: string;
createdAt: string /* ISO */; lastUsedAt: string | null }`.
  - `GET /api/passkeys` (requireAuth) → 200 `{ passkeys: PasskeyDto[] }`, own only, oldest first.
  - `POST /api/passkeys/registration/options` (requireAuth), body `{ code: /^\d{6}$/, deviceId? }` →
    200 `PublicKeyCredentialCreationOptionsJSON` (rp `{ id: rpId, name: 'Kopiyka' }`, user.id = handle,
    `attestation: 'none'`, `authenticatorSelection: { residentKey: 'required', userVerification: 'required' }`,
    `excludeCredentials` = own passkeys) plus `Set-Cookie: kopiyka_passkey=<challenge>; HttpOnly; SameSite=Strict;
Path=/api/passkeys; Max-Age=300` (Secure per `cookieSecure`). Errors: 409 `passkey_limit` (10 already, checked
    before the code is spent), 403 `invalid_code` (a wrong or already-used code; not 401, which signs the app out),
    429 `blocked`, 400 `invalid_request`, 401 `unauthorized`.
  - `POST /api/passkeys/registration/verify` (requireAuth), body `{ response: RegistrationResponseJSON }` →
    201 `PasskeyDto` (name `'Passkey'`), and the cookie is cleared. Errors: 400 `passkey_rejected` (no, used, expired,
    another user's or a sign-in challenge; wrong origin or rp id; no UV; any library refusal), 409 `passkey_exists`
    (UNIQUE credential_id, any user), 409 `passkey_limit`, 400 `invalid_request`, 401.
  - `PATCH /api/passkeys/:passkeyId` (requireAuth), body `{ name: trim, 1–100 }` → 204. 404 `not_found` if it isn't
    the caller's.
  - `DELETE /api/passkeys/:passkeyId` (requireAuth), JSON body `{ code, deviceId? }` (Fastify parses DELETE bodies)
    → 204. Errors: 404 `not_found` (checked before the code is spent), 403 `invalid_code`, 429 `blocked`.
  - `GET /api/passkeys/status` (public) → 204. It's only the on/off probe.
  - `POST /api/passkeys/sign-in/options` (public, no body) → 200 `PublicKeyCredentialRequestOptionsJSON`
    (`rpId`, `userVerification: 'required'`, no `allowCredentials`) plus the challenge cookie.
  - `POST /api/passkeys/sign-in/verify` (public), body `{ response: AuthenticationResponseJSON, deviceId? }` → 200
    `{ expiresAt, user: { userId, username } }`, the `kopiyka_session` cookie exactly as the web code login sets it,
    and the challenge cookie cleared. Any failure is 401 `invalid_credentials`, the same as a wrong code. 429
    `blocked` comes from the throttle.
  - Zod mirrors the two response JSON shapes with `z.looseObject`. Ids are base64url. `transports` is
    `string[]`, and unknown values are dropped, not refused, so a new browser transport can't break registration.
  - Logs: `info` "passkey added" `{ userId, passkeyId }`, `info` "passkey deleted" `{ userId, passkeyId }`, `warn`
    "passkey sign-in failed" `{ reason }` (`no_challenge`, `challenge_mismatch`, `unknown_credential`, `user_handle`,
    `bad_signature`, or the library's error message for the rest, such as the counter or origin case). The route
    compares the response's challenge (`decodeClientDataJSON` from `@simplewebauthn/server/helpers`) with the
    cookie's before it calls the library. A mismatch is logged as the fixed reason `challenge_mismatch`, so the
    library's own challenge error, which quotes both challenges, is never reached or logged. Never a key, a
    signature, a credential id or a challenge.
- App: `types.ts` gets `Passkey` (the DTO mirror). In `data/passkeys.ts`: `passkeysOn(): Promise<boolean>`,
  `addPasskey(code): Promise<Passkey>`, `renamePasskey(id, name)`, `deletePasskey(id, code)`, and in D
  `passkeySignIn(): Promise<void>`. Hooks: `data/usePasskeys.ts` → `{ data, error, reload }` (useFocusLoad's `value` renamed to `data`, as `useMembers` does) and
  `data/usePasskeysOn.ts` → `boolean` (starts false; login and Settings use it). Pure text goes in
  `data/passkeyText.ts`: `passkeyErrorText(err: unknown)`, `passkeyDates(p: Passkey, ...)`, and in D
  `passkeySignInErrorText(err)`. New route `app/passkeys.tsx`. `AuthApi.loginWithPasskey(): Promise<void>`.
  Options and response types come from `@simplewebauthn/browser` (a library contract, not one of our DTOs).
- Reuses: `throttledAttempt`, `throttleKeys` (an empty username drops that key), `ipKey`, `hashToken`,
  `createSession`, `pruneThrottle`, `verifyTotp` and `decryptSecret` (through `redeemCode`), `app.requireAuth`, the
  global Zod → 400 handler; app: `api()`, `ApiError`, `deviceId()`, `useFocusLoad`, `LoadState`, `ScreenHeader`,
  `Card`, `Button`, `TextField`/`fieldStyle`, `ErrorLine`, `useAnnouncedError`, `usePushOnce`, `backOr`,
  `kyivToday` + `shortDate`; tests: `testConfig`, `makeUser`, `authHeader`, `clearData`, the `errForLog.test.ts`
  log-stream pattern. Left alone: `members.tsx`'s local `ConfirmPanel`, which has no input slot. The passkey screen
  keeps a local `CodePanel` (two callers in one file); Consolidate can revisit it.
- New dependencies:
  - `@simplewebauthn/server@^14.1.0` (apps/api): 14.1.0 was published 2026-11-06, so it's past the 24 h gate. Needs Node
    22 or later (the repo runs 24). It does WebAuthn verification (CBOR/COSE, signatures, origin, rp id, UV, counter), which
    nothing in the repo does now. Server only, so bundle size doesn't matter.
  - `@simplewebauthn/browser@^14.0.0` (apps/mobile, through `npx expo install`): 14.0.0 was published 2026-09-02,
    and there is no newer one on npm (the docs' "14.1.x" selector is ahead of npm). Pure JS with no dependencies,
    ~300 KB unpacked, mostly types. No `eval`, `new Function` or `fetch` in its ESM build (checked), so the CSP needs
    no change. `browserSupportsWebAuthn()` reads `globalThis?.PublicKeyCredential`, so the import is safe on Hermes.
  - API used, checked against simplewebauthn.dev (server 14.1.x) and the v14 source:
    `generateRegistrationOptions({ rpName, rpID, userName, userID: Uint8Array, attestationType: 'none',
excludeCredentials, authenticatorSelection, challenge? })`;
    `verifyRegistrationResponse({ response, expectedChallenge, expectedOrigin: string[], expectedRPID,
requireUserVerification: true })` → `registrationInfo.credential { id, publicKey, counter, transports }`,
    `credentialBackedUp`; `generateAuthenticationOptions({ rpID, userVerification: 'required' })`;
    `verifyAuthenticationResponse({ response, expectedChallenge, expectedOrigin, expectedRPID, credential: { id,
publicKey, counter, transports }, requireUserVerification: true })` → `authenticationInfo { newCounter,
credentialBackedUp }`; it returns `verified`, and a `false` (a bad signature, v14) is a refusal like a throw. It throws when `(new > 0 || stored > 0) && new <= stored`, so 0 → 0 passes.
    `@simplewebauthn/server/helpers` exports `isoCBOR` (used by the test authenticator). Browser:
    `startRegistration({ optionsJSON })`, `startAuthentication({ optionsJSON })`, `browserSupportsWebAuthn()`.

## Version

Bump: minor. PR A: 1.27.1 → 1.28.0. PRs B and C are each minor again from `main`'s number when their slice 0 runs
(expected 1.29.0 and 1.30.0; numbers can skip).
Why: §8b `minor`. Every PR adds a capability (new API routes, an additive migration, a new screen, a new sign-in
action) and changes nothing existing. The old `/api/auth/login` and its response are untouched. The migration only
adds tables and a nullable column, so the previous release still runs on it (rollback is kept). The nginx map change
in B is `patch`-level and folds into B's minor.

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

### PR C: `feat/passkey-web`, stacked on `feat/passkey-api-sign-in`

- [ ] C0. Bump version to `main`'s next minor (expected 1.30.0)
  - Files: package.json, apps/mobile/app.json
  - Change: set both to `main`'s next minor
- [ ] C1. Add the app's passkey calls, texts and hooks (~150)
  - Files: apps/mobile/package.json + yarn.lock (`npx expo install @simplewebauthn/browser`, ^14.0.0),
    src/api/types.ts, src/data/passkeys.ts, src/data/usePasskeys.ts, src/data/usePasskeysOn.ts, src/data/passkeyText.ts,
    test/passkeyText.test.ts
  - Change: as in Contracts. `passkeysOn` is false without any request unless `Platform.OS === 'web' &&
browserSupportsWebAuthn()` (this module is the passkey edge). `addPasskey` runs options (code) →
    `startRegistration` → verify. `passkeyErrorText` maps `invalid_code`, `blocked`, `rate_limited`,
    `passkey_limit`, `passkey_exists`, `passkey_rejected`, `not_found`, a browser `NotAllowedError` ("Cancelled or
    timed out. The code is used now, so wait for the next one, up to 30 seconds, and try again.") and `InvalidStateError` (this device already has one), and anything else to the connection line.
    `passkeyDates` gives "Added 6 Oct 2026 · Last used 8 Oct 2026" or "· Not used yet" (Kyiv dates through
    `kyivToday` + `shortDate`).
  - Tests: `passkeyText.test.ts` tables both functions. A Kyiv date across UTC midnight
    (`2026-10-05T21:30:00Z` → 6 Oct).
- [ ] C2. Show passkeys in Settings, with rename (~170)
  - Files: src/app/passkeys.tsx (new), src/app/\_layout.tsx (`Stack.Screen name="passkeys"`, signed-in group),
    src/app/(tabs)/settings.tsx
  - Change: Settings gets a "Passkeys" row (like Members), only when `usePasskeysOn()`. The screen has a header with
    Back, a one-line explainer, `LoadState` (loading, error + Retry, and an empty line: "No passkeys yet.") and a card
    per passkey with name and dates. Rename opens an inline field with Save and Cancel; an empty name keeps Save
    disabled.
  - Verify: web at phone width with passkeys on: the row shows; the list, empty state and a rename made in the API
    tests' shape; the error + Retry with the API stopped. Web with the env unset: no row. iPhone (Expo Go): Settings
    looks as today. `yarn mobile export:web && yarn mobile check-builds` passes with the demo module list unchanged.
- [ ] C3. Add a passkey after a fresh authenticator code (~90)
  - Files: src/app/passkeys.tsx
  - Change: "Add passkey" opens a `CodePanel` (6-digit field, Cancel, Continue) → `addPasskey` → reload. Error line
    from `passkeyErrorText`. With 10 passkeys, Add is disabled and a line says the limit. Continue is guarded by an
    `inFlight` ref as in settings.tsx, so a double tap can't spend the code twice and show "wrong code" while the
    add goes through.
  - Verify: Chrome (desktop, laptop at localhost:8081): adding with a valid code shows "Passkey · Added today · Not
    used yet"; a wrong code shows the code error; cancelling the browser sheet shows the cancelled line; Safari
    (macOS) adds too (Risk 1).
- [ ] C4. Delete a passkey after a fresh authenticator code (~70)
  - Files: src/app/passkeys.tsx
  - Change: Delete (`dangerText`) on a row opens the `CodePanel` for that row, with the action Delete → reload; a 404
    shows "Already deleted" with Close. Delete is guarded by the same `inFlight` ref.
  - Verify: delete with a good code → gone; a wrong code → the line, and the row stays.

### PR C, continued: the sign-in button (same branch; D0 is dropped, C0's bump covers it)

- [ ] D1. Sign in with a passkey from the app's session code (~70)
  - Files: src/data/passkeys.ts (`passkeySignIn`), src/data/passkeyText.ts (`passkeySignInErrorText`),
    src/auth/AuthContext.tsx (`loginWithPasskey`), src/api/client.ts (a 401 from `/api/passkeys/sign-in/verify`
    doesn't call the sign-out handler, like the login's), test/client.test.ts, test/passkeyText.test.ts
  - Tests: client: a 401 from sign-in verify rejects with `ApiError` and doesn't call the handler. Text:
    `invalid_credentials` → "Kopiyka doesn't know this passkey. Sign in with your username and code.", `blocked` /
    `rate_limited` as in `loginErrorText`, `NotAllowedError` → cancelled.
- [ ] D2. Show "Sign in with passkey" on the web login (~50)
  - Files: src/app/login.tsx
  - Change: above the fields, when `usePasskeysOn()`, a `primary` button with `busy`, and an error line.
  - Verify: Chrome and Safari (macOS) sign in with Touch ID / iCloud Keychain and land on Home with no username or
    code; Chrome on the laptop signs in by the QR code with an iPhone nearby; Settings then shows "Last used" today;
    web with the env unset shows no button. iPhone (Expo Go): login looks as today. Production after deploy: sign in
    on kopiyka.englishplus.com.ua in iPhone Safari (Risks 1 and 4).

## Security rules → slice and test

| Brief rule                                                       | Slice          | Enforced by                                                                                            |
| ---------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------ |
| Challenges random, stored hashed, 5-min expiry                   | A4             | `passkeyChallenges.int`: stored hash = `hashToken`, ≠ challenge; expired → null                        |
| Tied to the browser by a short httpOnly `SameSite=Strict` cookie | A5, B2         | options tests assert HttpOnly, Strict, Max-Age 300, Path; verify without the cookie → refused (A7, B3) |
| Deleted on first use whatever the outcome                        | A4, A7, B3     | take twice → null; a failed verify then the same cookie again → refused; row count 0 after a failure   |
| rp id and origins pinned from config                             | A1, A7, B3     | config tests; wrong origin / wrong rp id refused at registration and sign-in                           |
| User verification required                                       | A5, A7, B2, B3 | options say `required`; responses without UV refused at both                                           |
| Resident keys required, attestation "none"                       | A5             | options test: `residentKey: 'required'`, `attestation: 'none'`                                         |
| User handle random, not the id or username                       | A2, A5, B3     | 32 bytes, stable, per user, ≠ id/username; a mismatched or missing userHandle refused                  |
| Store id, key, counter, transports, backed-up, name, dates       | A2, A7         | migration column test; row checked after registration                                                  |
| Counter 0 normal; backwards rejected and logged                  | B3, B4         | 0 → 0 twice OK; 5 → 3 and 5 → 5 refused (B3); the `reason` logged (B4)                                 |
| No user enumeration; every failure answers the same              | B2, B3         | options take no username; `it.each` asserts identical status and body for all 13 failures              |
| Step-up: fresh, unused code for add and delete                   | A3, A5, A8     | the login's code reused → 403; wrong → 403; delete keeps the row on 403                                |
| Throttle: reuse the login throttle                               | A5, A8, B4     | 5 failures → 429 `blocked` (step-up and sign-in)                                                       |
| Logs added / deleted / sign-in failed, no key material           | A7, A8, B4     | log-stream assertions: the line is there and holds none of the response's base64 values                |
| Sessions, cookies and lifetime are the existing ones             | B1, B3         | `auth.int` unchanged; the passkey cookie's flags and TTL equal the login's                             |
| Permissions-Policy leaves `publickey-credentials-*` allowed      | B5             | unchanged header plus a comment; the production sign-in check in D2                                    |
| `@simplewebauthn/*`, 24 h gate                                   | A5, C1         | 14.1.0 (2026-11-06) and 14.0.0 (2026-09-02); install without bypassing the gate                        |

## AC → evidence

| AC                                                                     | Evidence                                                                                   |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Add after a valid code → listed with name, created, no last-used       | `passkeys.int` A5 + A7 happy paths; C3 manual check                                        |
| Sign in with a passkey → session, in the app, no username or code      | `passkeySignIn.int` B3 happy path (the cookie opens `/api/ledgers`); D2 Chrome, Safari, QR |
| Last-used updates on sign-in                                           | B3 `lastUsedAt` assertion; D2 Settings check                                               |
| Rename / delete (delete after a code); a deleted passkey can't sign in | A8 tests; B3 "deleted passkey → 401"; C2 and C4 manual checks                              |
| Challenge single-use, 5-min expiry                                     | A4 unit; A7 and B3 replay and expiry cases                                                 |
| Wrong origin / rp id / no UV / unknown / counter back → same error     | B3 `it.each` (identical 401 body, no session); A7 for registration                         |
| Throttled per IP and device, 429 when blocked                          | B4 five failures → 429; A5 and A8 for the step-up                                          |
| No access to others' passkeys; no double registration                  | A8 cross-user 404s and list scoping; A7 `passkey_exists` (same and other user)             |
| At most 10; an 11th refused with a clear message                       | A5 + A7 `passkey_limit`; C1 text test; C3 disabled Add                                     |
| Config unset → endpoints 404, no web UI                                | A5, A8, B2 and B3 off-tests (every route 404); C2 and D2 env-unset manual checks           |
| Native login and Settings unchanged                                    | C2 and D2 iPhone (Expo Go) checks; `passkeysOn` makes no request off web                   |

## Not doing (YAGNI)

- Conditional UI / autofill (`useBrowserAutofill`), the Signal API (`sendSignal`) and `getClientCapabilities`.
- Provider names from AAGUID metadata (`passkeyProviderMetadata`), attestation checks, `expectedTopOrigin`.
- Asking for a name while adding (it defaults to "Passkey"; Rename covers it). See the open questions.
- Ending sessions that a deleted passkey created.
- Adding passkey modules to `BANNED_IN_DEMO`: they're reached only from screens that are already banned there, and CI's
  module-list check catches a leak.
- A separate passkey throttle or a known-device exemption for passkey failures.
- Opting out of ML-DSA (the library's default algorithm list); `BLOB` holds those keys.

## Risks

- 1 Safari may refuse a WebAuthn call that follows an awaited `fetch` (user activation), with `NotAllowedError`.
  C3 and D2's Safari checks prove or disprove it. If it's true, D2 fetches the sign-in options before the tap (on
  focus, refreshed within 5 min). That can't work for C3, because the registration options need the step-up code
  first: adding then takes two taps, Continue (checks the code and fetches the options) and then a "Create passkey"
  button that calls `startRegistration`. Either way C3 and D2 change.
- 2 `verifyRegistrationResponse` asks `MetadataService` / `ConvenienceMetadataService` for provider metadata. Both
  return undefined while uninitialised (v14 source), so there should be no network call. A6's offline test proves it.
- 3 The hand-built authenticator (CBOR, COSE, DER) could be wrong in a way that hides real bugs. A6 checks it against
  the library itself, and C3/D2 use real authenticators.
- 4 The rp id must be a domain. Local QA works only at `localhost` on the laptop; iPhone web over the LAN IP can't
  use passkeys. iPhone Safari is checked on production after deploy (D2).
- 5 TS 6's `Uint8Array<ArrayBuffer>` vs mysql2's `Buffer`: A5's typecheck finds out. The fix is to copy with
  `new Uint8Array(buf)`.
- 6 `residentKey: 'required'` can't be confirmed server-side (credProps is optional). A non-discoverable credential
  would never sign in and would show "Not used yet". That's accepted; C3's real-device add shows it.
- 7 The passkey module could reach the demo bundle. C2's `check-builds` run disproves it.

## Open questions

- No (assumed yes): Should wrong step-up codes count in the login throttle (username, IP, device), so that 5 wrong
  codes lock code sign-in for that username on unknown devices for 24 h? Leaving the step-up unthrottled would let a
  stolen session brute-force codes.
- No (assumed as the brief says): 5 failed passkey sign-ins from one device lock that IP and device for code sign-in
  too, for 24 h. A passkey deleted in Settings but still on the phone causes exactly that. The sign-in error text
  points to the code sign-in; using `sendSignal` to remove the passkey from the device is a follow-up.
- No (assumed): A new passkey is named "Passkey", and Rename sets anything else.
- No (assumed yes): The nginx login rate limit also covers the two sign-in routes.
- No (assumed four PRs): The split into PRs A–D, with C and D possibly merged, and A possibly cut after A6.

## Follow-ups

- The MCP connector's API tokens may `GET` any route, so they can read `GET /api/passkeys` (names and dates only).
  Worth a decision in a security brief.
- After a delete, `sendSignal` (`unknownCredential`) on the next failed sign-in would make the phone forget a
  removed passkey.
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

## Gate A

Approved by the user on 2026-12-08, as **three** PRs: A (137), B (137b, API sign-in) and C (137c, the web app: the
slices listed as C and D above, on one branch `feat/passkey-web` with one version bump). Each part gets its own outcome
after its merge, as 104–104h did; this plan keeps the slices of all three until the last part merges. The open
questions' assumptions stand as written.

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
