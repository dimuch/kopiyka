# Outcome: Home: a month switcher and full-width cards

Brief: ./brief.md · Finished 2027-01-01

## PRs

- [#255](https://github.com/dimuch/kopiyka/pull/255) Home: a month switcher and full-width cards — v1.47.0

## Decided

- A card opens its tab on the month Home shows; a tab opened from the tab bar keeps its own month (user).
- Home keeps the chosen month until the app restarts or the page reloads. It is state, not a route param: the Home button
  empties the route's params, so it would have reset the month while the Home tab kept it.
- The ledger's name is centred above the switcher, whose caption reads "HOME ’27" (user).
- Expenses keeps its month in its route, like the other month tabs. The four share `data/useRouteMonth.ts`.
- Expenses' scroll to the top waits until the tab is shown: on web, scrolling a hidden tab does nothing, so the planned layout
  effect left the page where it was.
- The Savings card counts goals deleted since that still held money in the month shown; it could have said "Not set".

## Left out

- One month shared by all tabs, a "back to this month" button and a stop at future months: not asked for.
- An error block with Retry on Home: the figures stay "—", as before.

## Follow-ups

- iPhone, VoiceOver and held-row checks from #255's test plan — in BACKLOG.md
- Back on a category page opened from a link could pass its month to Expenses — in BACKLOG.md
- At 320pt, a Savings figure like "€1,234.56 short" is cut with "…" — in BACKLOG.md

Full plan: `git show 8b260949:docs/features/148-home-month-switcher/plan.md`
