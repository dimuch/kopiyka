# Outcome: Passkey sign-in

Brief: ./brief.md · Finished 2026-12-10, live in production the same day

## PRs

- [#213](https://github.com/dimuch/kopiyka/pull/213) Passkeys, part 1: add and manage passkeys in the API — v1.28.0
- [#215](https://github.com/dimuch/kopiyka/pull/215) Passkeys, part 2: sign in with a passkey in the API — v1.29.0
- [#216](https://github.com/dimuch/kopiyka/pull/216) Passkeys, part 3: the owner adds them with a server script — v1.30.0
- [#217](https://github.com/dimuch/kopiyka/pull/217) Passkeys, part 4: sign in with a passkey on the web — v1.31.0

## Decided

- The owner changed the brief after part 2: passkeys only for users the owner picks, one each, imported with `scripts/passkeys.ts` on the
  server. Part 3 removed part 1's signed-in routes, and a test lists the passkey routes that are left.
- The tool that makes a passkey is the owner's own and isn't in this repo (2026-12-10).
- Sign-in needs no username and gives the same session as a code. Challenges are stored hashed, last 5 minutes and work once. Every refusal
  gets the same answer.
- Five refused passkey sign-ins from an address or device block it for 24 hours, the code sign-in included. A cancelled prompt doesn't count.
- The import takes the file's checksum, so a swapped file is refused. A passkey belongs to the site's domain, so changing the domain orphans it.
- Off without `WEBAUTHN_*` in `api.env`: every passkey route answers 404 and the web shows no button (`deploy/README.md`, "Passkeys").

## Left out

- A Settings screen and any way for users to manage passkeys: the owner's choice.
- Phones, and a second passkey per user: signing in by QR code didn't work on the owner's Mac, so the owner dropped both.
- Dropping the unused `register` value and `user_id` of `passkey_challenges`: harmless, and it would cost a rollback to v1.29.0.

## Follow-ups

- After a refused sign-in, tell the device to forget a deleted passkey (the browser's Signal API) — in BACKLOG.md
- Passkeys in the native app, after the App Store release — in BACKLOG.md
- API tokens could read the list of passkeys — done in 137, #216 (the route is gone)

The plan isn't linked here on purpose.
