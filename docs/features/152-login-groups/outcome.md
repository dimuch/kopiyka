# Outcome: Group the login screen: sign in above, try the app below

Brief: ./brief.md · Finished 2027-01-02

## PRs

- [#265](https://github.com/dimuch/kopiyka/pull/265) Group the login screen: sign in above, try the app below — v1.51.1

## Decided

- A card for trying the app, over a thin line between the two groups (user).
- The price line "Full access: €5 a month" is gone (user, on seeing the card). It had come with brief 087.
- "Request access" stays web-only, as full access is paid and the store builds may not point to paying elsewhere.
- The screen scrolls when it doesn't fit: an error already cut it off at 320 × 568, and the card makes iOS taller. It
  keeps its `KeyboardAvoidingView`, so the content stays centred above the keyboard and "Sign in" in view.
- The links reach into the card's bottom padding, so the space under their text equals the space above the heading.

## Left out

- A shared wrapper for `KeyboardAvoidingView` and `ScrollView`: two callers, with different margins.
- Less padding on the links for narrow screens: they wrap instead.
- New wording for the links, and a sign-up form: not asked for.

## Follow-ups

None. The iPhone checks passed before the merge.

Full plan: `git show 80513727:docs/features/152-login-groups/plan.md`
