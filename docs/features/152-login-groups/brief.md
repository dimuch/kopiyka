# Group the login screen: sign in above, try the app below

Type: feature

## Why

The login screen mixes two things: signing in, and trying the app without an account. "Try it now" sits in the same
group as the sign-in buttons, while "Request access" and its price stand alone below with a gap of their own. Someone
with an account and someone new to the app both have to read every line to find theirs.

## What

Two groups, in this order:

1. **Sign in**, on the page as today: username, password, the error line, "Sign in", "Sign in with passkey".
2. **Try the app**, in one card below: a muted, centred line "New to Kopiyka?", then "Try it now" and "Request access"
   side by side. The price line "Full access: €5 a month" goes (the user's call on 2027-01-02, after seeing the card).

The card uses the app's existing card look and design tokens. The user picked this layout (B, a card) on 2027-01-02 over
a thin line between the groups.

## Acceptance criteria

- [ ] On web, the card holds "New to Kopiyka?", "Try it now" and "Request access", and nothing about trying the app is
      outside it. Everything about signing in is above it. The price isn't shown anywhere.
- [ ] On iOS, the card holds only "New to Kopiyka?" and "Try it now"; "Request access" stays web-only (brief 087:
      store payment rules).
- [ ] With passkeys off, the sign-in group ends at "Sign in", with no empty space left for the passkey button.
- [ ] Both links keep their address, link role, name and 44pt touch target.
- [ ] Signing in by password and by passkey, the busy state and the errors work as before.
- [ ] In light and dark, at 402pt wide and on a small phone (320 × 568), every control can be reached and no text is cut
      off, also with an error showing. Where the two links don't fit side by side, they wrap.

## Out of scope

- New wording for the existing links.
- A sign-up form, or any change to how sign-in works.
- The missing VoiceOver announcement of the sign-in error (a follow-up in BACKLOG.md, from 127).

## Notes

- Everything is in `apps/mobile/src/app/login.tsx`. Brief 087 and its outcome explain the web-only part.
- The card makes the screen taller, and the body is centred and doesn't scroll today, so the small phone and the open
  keyboard need checking.
