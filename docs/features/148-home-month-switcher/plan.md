# Plan: Home: a month switcher and full-width cards

Status: approved
Brief: ./brief.md
Branch: feat/home-month-switcher
Base: origin/main (2016b76e)

## Approach

- **Home's month is `useState`, starting on the current Kyiv month.** The tab bar and the Home button both keep it, and a
  fresh start or web reload opens on the current month.
- **Expenses moves its month into the route**, as Budget, Income and Savings have it. Then one
  `router.navigate({ pathname, params: { month } })` in `HomeCards` opens any card's tab on Home's month.
- **Home reuses `MonthSwitcher` unchanged**, captioned with Home's own tab title ("HOME ’27" over "January").

Checked in Expo Router 58.0.30 (`TabRouter.js`, `createBottomTabNavigator.js`):

- `navigate` replaces the tab's params, so a card's month wins over the one the tab was left on.
- The tab bar passes the tab's current params (`navigateToTab`, and `readTabs` on pushed pages), so Expenses opened from
  the bar keeps its month as today.
- `setParams` refreshes the browser's entry rather than adding one, so the arrows add no Back steps.

Alternatives considered:

- Home's month in the route: rejected. `HomeButton` calls `navigate('/')`, which empties params, so the Home button would
  reset the month while the Home tab kept it.
- Expenses keeps its state and copies a route param into it: rejected. That gives two sources for one month, and tapping
  the same card twice sends the same param, so an effect on it wouldn't run.

## Contracts

- DB: none
- API: none (`categories`, `expenses`, `income` and `savings` already take a month)
- App:
  - Route `/expenses?month=YYYY-MM`; a missing or malformed month opens the current one.
  - `HomeCards({ cards, month }: { cards: readonly HomeCard[]; month: string })`; `HomeCard.href` goes from `Href` to
    `string`, the tab's path. `moneyCards` and `savingsCard` keep their signatures, so no card can miss the month.
- Reuses: `MonthSwitcher`, `tabTitle('index')` (the demo's `tabItems` has it too), `parseMonthParam`, `useMonth`,
  `useIncome`, `useSavings` (all keyed by month, so another month reads as loading)
- New dependencies: none

## Version

Bump: minor — 1.46.0 → 1.47.0
Why: "a new capability, and everything that exists keeps working": Home can switch months (slice 5). The two removed cards
only linked to pages that stay in the tab bar.

## Slices

- [x] 0. Bump version to 1.47.0
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.47.0
- [x] 1. Keep the Expenses tab's month in its route
  - Files: apps/mobile/src/app/(tabs)/expenses.tsx, apps/mobile/src/components/TabBar.tsx and
    apps/mobile/src/tabRoutes.ts (comments only)
  - Change: `month = parseMonthParam(params.month) ?? thisMonth`, as in Budget. `changeMonth` keeps its `dragging` guard
    and calls `router.setParams({ month: next })`. The scroll to the top moves from `changeMonth` into a
    `useLayoutEffect` on `[month]`, so it also runs when Home changes the month; its comment about the iOS fling moves
    along. The two comments that say Budget and Income keep their month now say the month tabs do.
  - Tests: `linkParams.test.ts` and `tabs.test.ts` ("carries each tab's string params", which has Expenses) already cover
    the parsing and the tab bar | Verify: on web, the arrows change `?month=` and scroll a long month to the top; leaving
    and coming back by the tab bar, also from a category's page, keeps the month; `/expenses?month=abc` opens this month;
    the arrows do nothing while a row is dragged
- [x] 2. Remove the Statistics and Settings cards from Home
  - Files: apps/mobile/src/app/(tabs)/index.tsx
  - Change: delete both cards, `count`, `user`, and the `expenseCount` and `HomeCard` imports; pass
    `[...moneyCards(…), savingsCard(savings)]` straight to `HomeCards`. `expenseCount` keeps its other callers, so nothing
    else is left unused.
  - Verify: Home shows four cards; both pages open from the tab bar
- [x] 3. Show Home's cards one per row
  - Files: apps/mobile/src/components/HomeCards.tsx
  - Change: the grid becomes a column with the design system's 8pt card gap (`space.sm`). Each card is a row: icon, name,
    then the figure with `flex: 1`, right-aligned, still on one line. The name keeps its full width and an overlong figure
    is cut with "…". Update the JSDoc ("grid").
  - Verify: web at 390 and 320pt, light and dark, in the app and the demo, with `€123,456.78` and "€1,234.56 short"
- [x] 4. Show savings held by since-deleted goals on Home's card
  - Files: apps/mobile/src/data/savingsFigures.ts, apps/mobile/test/savingsFigures.test.ts
  - Change: `savingsCard` says "Not set" only when there are no live goals **and** the total is €0. Today it ignores
    `deletedGoals`, so a past month whose only goal was emptied and deleted later would read "Not set" on Home and €300 on
    the Savings tab. The JSDoc says "by the month's end", not "now".
  - Tests: `savingsCard` gains "only a goal deleted since that still held money": `month([], [goal('300.00', '0.00')])` →
    `€300` (fails before the change); "only a goal deleted this month" stays "Not set"
- [x] 5. Switch months on Home and open its cards on that month
  - Files: apps/mobile/src/app/(tabs)/index.tsx, apps/mobile/src/demo-app/(tabs)/index.tsx,
    apps/mobile/src/components/HomeCards.tsx, apps/mobile/src/app/(tabs)/statistics.tsx (comment only)
  - Change: both Homes get `[month, setMonth]`, and
    `<MonthSwitcher title={tabTitle('index')} month={month} onChange={setMonth} />` replaces the month line (and the
    `monthLabel` import). The name stays above it, up to two lines in the app, and both are centred (`alignItems`, and
    `textAlign` on the name). `HomeCards` takes `month` and navigates with `{ pathname: card.href, params: { month } }`.
    Reword the comments that say Home shows the current month (app Home's income and savings lines, the demo Home's JSDoc,
    `statistics.tsx`).
  - Tests: `homeCards.test.ts` and `savingsFigures.test.ts` pass unmodified | Verify: the table below. After
    `yarn mobile export:web`, `yarn mobile check-builds` passes with `demo-modules.txt` unchanged

About 140 changed lines in all.

## AC → evidence

Manual checks run on the web at 390pt with the local API, unless the row says otherwise.

| AC                                     | Evidence                                                                                                                     |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Opens on the current month, two arrows | Load `/`: this month with both arrows (`kyivMonth` tests cover the Kyiv boundary)                                            |
| Arrows change the month and figures    | Go back one month and on one: each figure matches its tab on that month, Savings its "Saved by the end of …"; slice 4's test |
| "—" while loading or failed            | Throttle the network and switch: "—" at once. Stop the API and switch: "—", read as "not available"                          |
| A card opens its tab on Home's month   | Leave each of the four tabs on another month, set Home to October, tap each card: October every time                         |
| …and Expenses opens at its top         | Scroll a long month down on Expenses, open another from Home: top of the page, card not faded, no divider. Also iPhone       |
| No Statistics or Settings card         | Seen on Home; both open from the tab bar                                                                                     |
| Full rows, a long figure fits          | Slice 3's checks                                                                                                             |
| Screen reader                          | In the web accessibility tree each card is one button "Expenses, €…", the arrows "Previous month" / "Next month"; VoiceOver  |
| Demo                                   | In the demo build: the same header and rows, three cards, each opening its tab on the chosen month                           |
| Out of scope stays as it is            | Switch the month inside Budget, go Home: Home's month is unchanged; open Expenses from the tab bar: its own month            |

## Not doing (YAGNI)

- A month shared by all tabs, a "back to this month" button, or a stop at future months.
- A caption option on `MonthSwitcher`, or `ScreenHeader` on Home (it would put a Home button there).
- An error block with Retry on Home: the figures stay "—", as today.
- A scroll reset on Budget, Income and Savings: they have none today.

## Risks

- The scroll reset now runs after the new month renders, not before. On iOS a fling might still carry on — slice 1, on
  iPhone: fling a long month and tap an arrow. If it does, also scroll in `changeMonth`, as now.
- On web a hidden tab is `display: none`, where scrolling does nothing. The tab is shown in the same commit as its new
  month, so the layout effect should find it visible — slice 5, by the "opens at its top" row.

## Open questions

- Blocking? no — What does Home show when I come back to it? — It keeps the month I chose, by the Home tab or the Home
  button, until the app restarts or the page reloads; the brief only says it opens on the current month.
- Blocking? no — Is the ledger's name centred? — Yes, above the centred switcher, as titles are on other pages. Today it's
  on the left.
- Blocking? no — Is the caption "HOME ’27" right? — Yes: the other tabs show their own title and the year there.

Side effect: on the web, Expenses now keeps its month on a page reload, as Budget, Income and Savings do. Today it goes
back to the current month.

## Follow-ups

- Back on a category page opened from a link goes to `/expenses`; it could now pass the page's month.

## Deviations

- Slice 1: also reworded the title of the tab params test in `tabs.test.ts`, which named only Budget and Income.
- Slice 5: Expenses' scroll reset waits for focus (`useFocusEffect`) instead of a layout effect, and only runs when the
  month changed. The listed risk came true on web: opened from Home on another month, the page stayed scrolled to 558,
  because the reset ran while the tab was still hidden.

## Consolidate

CONSOLIDATE: reused 0 · extracted 1 · left 2

- EXTRACT `data/useRouteMonth.ts`: the month in a tab's route was written out in Budget, Income, Savings and now Expenses.
  It reaches the demo, so `demo-modules.txt` gains it.
- LEAVE the two Homes' month state: one line each, and the demo's Home is its own screen by convention.
- LEAVE "Not set" in `savedText` and `moneyCards`: the same word for different rules (no goals left and €0, no items).
