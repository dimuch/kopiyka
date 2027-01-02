# Plan: Group the login screen: sign in above, try the app below

Status: approved
Brief: ./brief.md
Branch: feat/login-groups
Base: origin/main (36f0cc0e)

## Approach

Only `apps/mobile/src/app/login.tsx` changes. First the body becomes scrollable, then "Try it now", "Request access" and
the price move into one `Card` under the sign-in buttons. The sign-in state, handlers and fields aren't touched.

**The body has to scroll.** Heights from the tokens, in pt:

| Case                                        | Content   | Room                                 |
| ------------------------------------------- | --------- | ------------------------------------ |
| Web, passkeys on, new layout                | 546       | 568                                  |
| The same with a one-line / three-line error | 580 / 616 | 568                                  |
| iOS (no passkey, no price), new layout      | 476       | about 390 on a 667pt phone, keyboard |

Today's web layout is 556, so an error already pushes it past 568, and a centred body that doesn't scroll is cut off at
both ends. iOS grows by 66.

The shape is `expense.tsx`'s: `KeyboardAvoidingView` (kept, `flex: 1`) around a `ScrollView` with
`keyboardShouldPersistTaps="handled"`. Its content style is `no-ledger.tsx`'s: today's `body` with `flexGrow: 1` in place
of `flex: 1`, so it stays centred when it fits.

Alternative considered: a `ScrollView` with `automaticallyAdjustKeyboardInsets` and no `KeyboardAvoidingView`, as in
`goal-form.tsx`. It's one level flatter, but the content stays centred in the full height, so the keyboard would cover
"Sign in" on a 667pt phone. Today it's centred above the keyboard. With the chosen shape "Sign in" ends 334pt down, in
view without scrolling.

## Contracts

- DB: none
- API: none
- App: no new props, types or routes
- Reuses: `Card` (`padding="padded"`), `Text`, `Pressable`, `Link`, the `space` and `size` tokens
- New dependencies: none

## Version

Bump: patch — 1.51.0 → 1.51.1
Why: "Production changes, with no new capability": layout and styling, plus a fix for content that can't be reached on
small screens. Both links and both ways to sign in exist today.

## Slices

- [x] 0. Bump version to 1.51.1
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.51.1
- [x] 1. Let the login screen scroll when it doesn't fit
  - Files: apps/mobile/src/app/login.tsx
  - Change: `KeyboardAvoidingView` gets `{ flex: 1 }`; inside it, a `ScrollView` with `contentContainerStyle={styles.body}`
    and `keyboardShouldPersistTaps="handled"` (without it, the first tap on "Sign in" would only close the keyboard).
    `body`: `flex: 1` → `flexGrow: 1`. About 10 real lines; the rest is indentation (`git diff -w`).
  - Verify: web at 320 × 568 with an error showing: the title and the price can both be scrolled to. At 402 × 874 the
    screen looks as before, centred, with no scrollbar.
- [x] 2. Group "Try it now" and "Request access" in a card on the login screen
  - Files: apps/mobile/src/app/login.tsx
  - Change:
    - `actions` keeps only the two sign-in buttons.
    - Below it, `<Card padding="padded">` holds: "New to Kopiyka?" (`label`, `muted`, centred); a row with the two links
      (`flexDirection: 'row'`, `flexWrap: 'wrap'`, `justifyContent: 'center'`); the price, as it is now.
    - "Request access" and the price render on web only. Both read one module constant, which takes over the brief 087
      comment about store payment rules.
    - Both links keep their `href`, `accessibilityRole`, `accessibilityLabel` and 44pt minimum size.
    - Styles: `demoLink` → `link`, without `alignSelf`; `price` → `centred`, used by both lines; `access` goes; the
      comment on `actions` no longer mentions the demo link.
    - No gaps inside the card: the links' 44pt boxes already space the lines, and their side padding keeps the two
      labels 32pt apart.
  - Verify: the checks in the table below.

Size: slice 1 about 170 changed lines (about 10 without indentation), slice 2 about 65, slice 0 is 4.

## AC → evidence

No unit tests: nothing here is pure logic (conventions §6). "Web" is the `web` launch config with `api`.

| AC                            | Evidence                                                                                                                                                                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1 Web card holds all four     | Web at 402: the card holds the line, both links and the price; the fields, error and sign-in buttons are above it                                                                                                              |
| 2 iOS card holds two          | iPhone: only "New to Kopiyka?" and "Try it now"                                                                                                                                                                                |
| 3 Passkeys off                | Web with `WEBAUTHN_*` unset: the gap from "Sign in" to the card is 32, the same as from the passkey button when it's on                                                                                                        |
| 4 Links unchanged             | Web DOM: each link's `href`, role and name equal `main`'s, and its box is at least 44 × 44. Don't click "Request access": it can open a mail draft. iPhone: "Try it now" opens the demo in Safari                              |
| 5 Sign-in works as before     | `git diff -w origin/main` shows no change to `submit`, `submitPasskey` or the fields. Web: a password sign-in with its spinner; one wrong password (not more: the API blocks repeats for 24 hours); a cancelled passkey prompt |
| 6 Light, dark, 402, 320 × 568 | Web, both themes, both sizes, no error and the longest one (a stubbed `blocked` answer to the passkey sign-in, three lines): everything can be scrolled to, nothing is cut off                                                 |
| 6 The links wrap              | Web at 300 wide: "Request access" goes under "Try it now", both centred. At 320 they should just fit                                                                                                                           |
| 6 Open keyboard               | iPhone: with the keyboard up, "Sign in" is in view and works on the first tap, and the card can be scrolled to                                                                                                                 |

## Not doing (YAGNI)

- A shared form-screen wrapper for `KeyboardAvoidingView` and `ScrollView`: two callers, with different margins.
- A component for the two links: both are in this file.
- Less padding on the links to make them fit narrower screens: the brief accepts wrapping.

## Risks

- At 320 wide the links need about 246 of the card's 248pt (measured from the Inter files), so a browser's rounding can
  wrap them there, and a permanent scrollbar will. That's allowed, and it adds 44pt that scrolls. Seen in slice 2 at 320.
- The iOS keyboard heights above are estimates. The `ScrollView` covers any height; slice 1's layout is checked on the
  iPhone with slice 2, before the merge.

## Open questions

None.

## Follow-ups

None.

## Deviations

- After slice 2: the price line is removed, at the user's request on seeing the card. "Request access" is then the only
  web-only part, so its check is inline again instead of a constant. Web heights above drop by 18,
  and by 12 more as the links reach into the card's bottom padding, which left them sitting high.

## Consolidate

Skipped: the branch adds no function, hook, component, route or query.
