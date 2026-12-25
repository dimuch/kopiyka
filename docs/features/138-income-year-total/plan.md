# Plan: Income: the year's total under the list

Status: approved <!-- draft → skeptic-approved → approved (by the user) -->
Brief: ./brief.md
Branch: feat/income-year-total
Base: origin/main (9b02baca)

## Approach

The Income tab also loads the existing summary for January through the month on screen (`useSummary`). The row's amount is
the summary's **earlier** months plus the month's items already on screen. So an add, edit, delete or copy moves the month's
total and the year's total in the same render, with no extra reload after a copy and no moment where the two disagree. A
pure function in `data/monthSummary.ts` does the sum and the texts. The row has its own `LoadState` under the month's
content, so its loading or failure never hides the items. The demo store has no summary route, so it gets a small one.

Alternative considered: show `totals.incomeEur` and reload it after a copy. The
old total stays under the new items until the reload lands, or for good if it fails.

## Contracts

- DB: none
- API: none. `GET /api/ledgers/:id/summary?from=YYYY-MM&to=YYYY-MM` already returns `months: [{ month, incomeEur, … }]`,
  one per month and `'0.00'` when empty, all members together, at most 24 months. This asks for 1 to 12.
- App, `data/monthSummary.ts`:

  ```ts
  /** The Income tab's year row: January through `month`. Null when nothing came in. */
  export function incomeYearTotal(
    month: string, // 'YYYY-MM'
    yearMonths: Pick<SummaryMonth, 'month' | 'incomeEur'>[], // January…month
    items: IncomeItem[], // the month's own, so its entry in yearMonths is ignored
  ): { title: string; amount: string; label: string } | null;
  // { title: 'Total 2026', amount: '€1,800.75', label: 'Total 2026, January to November, €1,800.75' }
  // January's label: 'Total 2027, January, €2,500'
  ```

- Demo: `GET /api/ledgers/:id/summary?from&to` → `{ months: { month, incomeEur }[] }`. Only what the Income tab reads: the
  demo has no Statistics, the one screen that uses the rest of `PeriodSummary`. A comment says so.
- Reuses: `useSummary`, `incomeCents`, `eur`, `toCents`, `monthName`, `LoadState`, the `hairline` colour; in the demo
  `monthIncomeCents`, `shiftMonth`, `centsToInput`. No shared divider or total-row component exists (`HeaderDivider` is
  private to the collapsing header), so the row is two styles in the screen.
- New dependencies: none

## Version

Bump: minor — 1.31.0 → 1.32.0
Why: "a new capability, and everything that exists keeps working": people can read the year's income so far (slice 3).

## Slices

- [x] 0. Bump version to 1.32.0
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.32.0
- [x] 1. Add up a year's income through a month (~55 lines)
  - Files: apps/mobile/src/data/monthSummary.ts, apps/mobile/test/monthSummary.test.ts
  - Change: `incomeYearTotal` as in Contracts. Cents = `yearMonths` with `month` before this one + `incomeCents(items)`;
    null when that is 0.
  - Tests: monthSummary.test.ts, `incomeYearTotal` →
    - November with Sep 1000.00, Oct 500.50, Nov 999.00 (out of date) and items 300.00 + 0.25: €1,800.75, title and
      label as above
    - January 2027 with Jan 10.00 and one item of 2500.00: €2,500, label names January alone
    - no items, earlier income 500.50: €500.50
    - no items, earlier months all 0.00: null
- [x] 2. Answer the income summary in the demo store (~45 lines)
  - Files: apps/mobile/src/demo/incomeRoutes.ts, apps/mobile/test/demoIncome.test.ts
  - Change: the demo route from Contracts, stepping `from…to` with `shiftMonth`. No range checks: the app always sends
    January to a month of the same year.
  - Tests: demoIncome.test.ts → with 10.00 added in 2026-10 and 99.00 in 2025-12, 2026-09…2026-11 answers 0.00, 10.00,
    200.00; after a POST of 35.5 to November, it answers 235.50
- [x] 3. Show the year's income so far under the Income list (~50 lines)
  - Files: apps/mobile/src/app/(tabs)/income.tsx, apps/mobile/demo-modules.txt
  - Change:
    - ``const year = useSummary(ledger.ledgerId, { from: `${month.slice(0, 4)}-01`, to: month })``.
    - Inside the items' `LoadState`, after the empty-or-list block, a second `LoadState` with
      `data={year.error ? null : year.summary}`, so a failed refetch shows the error, not an old amount.
      `onRetry={year.reload}`, message "Couldn’t load the total for 2026. Check your connection and try again." (the
      year on screen), `spinnerStyle={null}`.
    - Its child renders nothing for null, else one `View` with `accessible` and the label: 1pt `hairline` top border,
      title in `bodyMedium`, value in `amount`, side padding `space.md` so the amount lines up with the cards'.
    - The items' own Retry also calls `year.reload`, so opening the tab offline needs one Retry, not two.
    - `reloadPrevious` also calls `year.reload`: a refused copy means the previous month changed elsewhere.
    - Update the screen's JSDoc. The month heading's code isn't touched.
    - `yarn mobile export:web && yarn mobile check-builds --accept`: the list gains `src/data/useSummary.ts` only.
  - Verify: the manual checks below, on web at phone width, then iPhone.

## AC → evidence

| AC                                    | Evidence                                                                                                                                                                |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Month's total unchanged               | Slice 3's diff leaves `sectionHead` alone; before and after screenshots at phone width                                                                                  |
| Divider and "Total \<year\>"          | `incomeYearTotal` November case; manual: the amount equals the sum of the months' headings since January                                                                |
| Later months and other years left out | The request ends at the month on screen; demoIncome summary test; existing `summary.int.test.ts`; manual: income in December doesn't change November's row              |
| December → January starts again       | `incomeYearTotal` January case; manual: step from December to January                                                                                                   |
| Up to date after each change          | Manual: add, edit, delete, then copy into an empty month; both totals move together without leaving the tab                                                             |
| Empty month                           | `incomeYearTotal` empty cases; manual: an empty month with earlier income, and January of a year with none                                                              |
| Loading and failure                   | Manual, browser devtools: delay, then block, only `/summary`: items show, spinner then error, no amount; unblock and Retry. Also block it after a good load and refocus |
| One screen reader stop                | `incomeYearTotal` label; manual: one element with that label in the web accessibility tree; VoiceOver on iPhone                                                         |
| Demo                                  | demoIncome summary test; `check-builds`; manual in the demo build: last month + this month (in January, January alone), and after a copy into next month                |
| Web and iPhone, light and dark        | Manual: both themes on both; the last row clears the tab bar with a long list                                                                                           |

## Not doing (YAGNI)

- An API change or a route for income only.
- A shared divider or total-row component: one caller.
- The demo's planned, spent and category summary figures: no demo screen reads them.
- A placeholder row while the total loads: an empty month doesn't know yet whether it will have a row.

## Risks

- `useSummary` could pull something banned into the demo bundle (`data/period.ts` is imported as a type only) —
  proven/disproven by slice 3 via `check-builds`.
- `hairline` is 6% of the text colour, so the line may be hard to see on the page background — slice 3's checks in both
  themes. If so, use the existing `faint` colour and note it under Deviations.

## Open questions

- Blocking? no — how should the total read for a month still to come? — it follows the brief's rule: December, opened in
  November, shows January–December with whatever is entered so far.
- Blocking? no — if another member changes an earlier month while the tab is open, the total catches up when the tab
  is next opened or the month changes, as the month's items do today.

- Blocking? no — pressing Retry after a failed refetch briefly shows the last loaded total while it reloads, as every
  screen on `useFocusLoad` does. Accepted.

## Follow-ups

None.

## Deviations

- None. The divider risk: `hairline` shows in both themes on web, faintly in dark, so it stays.

## Consolidate

- `incomeYearTotal`: LEAVE. It already calls `incomeCents` for the month's items; the earlier months are another type
  (`SummaryMonth`), so folding both sums into one helper belongs to the existing 059/061 backlog item.
- Demo summary route: LEAVE. It reuses `monthIncomeCents`, `shiftMonth` and `centsToInput`; `balanceRoutes`
  also steps months, but carries a balance rather than building a list.
- `yearTotal` style: LEAVE. The one total row under a divider in the app.
