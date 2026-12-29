# Plan: Expenses list: group the expenses by day

Status: approved
Brief: ./brief.md
Branch: feat/expenses-by-day
Base: origin/main (0d85ee43)

## Approach

The pure `expenseRows` becomes `expenseDays`: it drops the expenses of unlisted categories as today, groups the rest with
the existing `groupByDay`, and turns each day's items into rows. `ExpenseList` draws a heading per day over its
`TileRow`s. No other caller uses `expenseRows`.

Alternative considered: grouping the finished rows in the screen. `groupByDay` works on expenses, so that would need a
second grouping function.

## Contracts

- DB, API, demo store: none
- `data/monthSummary.ts`: `expenseRows` is replaced by
  `expenseDays(expenses: Expense[], categories: Category[]): ExpenseDay[]`, with
  `ExpenseDay = { date: string; totalCents: number; rows: ExpenseRow[] }`. `ExpenseRow` keeps its fields; two texts change:

  |          | named expense                       | unnamed expense             |
  | -------- | ----------------------------------- | --------------------------- |
  | `detail` | `Groceries · ₴1,450`                | `₴1,450`                    |
  | `label`  | `Market, Groceries, €28.72, ₴1,450` | `Groceries, €28.72, ₴1,450` |

- Reuses: `groupByDay`, `dayLabel`, `uah`, `eur`, `expenseCount`, `TileRow`.
- New dependencies: none

## Version

Bump: patch — 1.43.0 → 1.43.1
Why: §8b "production changes, with no new capability": the same list, laid out differently.

## Slices

- [x] 0. Bump version to 1.43.1
  - Files: package.json, apps/mobile/app.json
- [x] 1. Group the Expenses list by day (~110 lines, tests included)
  - Files: apps/mobile/src/data/monthSummary.ts, apps/mobile/src/app/(tabs)/expenses.tsx,
    apps/mobile/test/monthSummary.test.ts
  - Change:
    - `expenseDays` as above. One slice with the screen, because the old function's only caller changes with it.
    - `ExpenseList` takes the days: per day a heading row (`dayLabel` in `caption`, the total in `labelRegular` with `tabular`,
      both muted, the category page's styles), then its rows. Gaps as there: `lg` between days, `sm` within one. The 8pt under
      the last card stays on the list's container.
    - Comments that go stale: `ExpenseRow` and its `detail`, `ExpensesView`, `ExpenseList`.
    - The count under "All expenses" adds up the days' rows.
  - Tests: the `expenseRows` tests move to `expenseDays` with the new texts: named, unnamed, order across and within days,
    `[]` → `[]`, each day's total, and an unlisted category left out, also when it was the day's only expense (no
    heading). The totals equal `spentByCategory` over the listed categories.
  - Verify: the checks below, on web at 320 and 390pt (a long category name wraps, no overlap) and in the demo.

## AC → evidence

| AC                                    | Evidence                                                                                              |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| A heading per day, totals equal Spent | `expenseDays` tests; web: headings and totals against the API's answer                                |
| Order within a day                    | `expenseDays` order test                                                                              |
| Row texts                             | `expenseDays` named and unnamed tests                                                                 |
| Edit, delete, Undo move the total     | Web: edit an amount; delete a day's only expense (the heading goes), then Undo (it returns)           |
| Looks like the category page          | Web: compare computed styles of both headings, light and dark; 320pt without overlap                  |
| Screen reader                         | `label` tests; web: the heading comes before its rows in the page's order. VoiceOver: user, on iPhone |
| Web, iPhone, demo                     | The checks above; both web builds pass `check-builds`; iPhone: user                                   |

## Not doing (YAGNI)

- A shared day-heading component with the category page: two copies of a few lines, not three (conventions §1).
- `SectionList`, sticky or folding headings.

## Risks

- **A long month.** Every row is still drawn at once, now with up to 31 headings more. Checked in slice 1 with 200
  expenses on the web; still to be seen on an iPhone.
- **The date is no longer in a row's label.** VoiceOver says it in the heading before the rows, as on the category page.

## Open questions

- None.

## Follow-ups

- None.

## Deviations

- slice 1: `expenseDays` groups first, then drops the expenses of unlisted categories and any day left empty, instead of
  dropping first. That way each category is looked up once; the result is the same, and tested.

## Checks done (2026-12-29)

Web, against a throwaway API and database, at 390×844 unless said otherwise:

- December, 18 expenses on 9 days: headings, day totals and rows match the API's answer in order; the totals add up to
  Spent (€1,440.03).
- Editing €28.72 to €38.72 moves the day from €55.22 to €65.22 and Spent with it. Deleting a day's only expense removes
  its heading; Undo brings both back.
- The headings' font, size, colour, padding and gaps equal the category page's (computed styles, dark). Light uses the same
  text variants; seen on screen.
- 320pt: no heading overlaps its total, no sideways scroll; a long category name wraps in its row.
- 200 expenses on 29 days: about 0.35 s to switch to the list in the development build on a Mac. "No expenses in
  January." still shows.
- Demo build: the grouped list. Both web builds pass `check-builds`.

Not done, for the user on an iPhone: scrolling a long month, and VoiceOver.

## Consolidate

CONSOLIDATE: reused 1 · extracted 0 · left 1

- REUSE: `groupByDay` does the grouping (in slice 1, no extra commit).
- LEAVE: the day heading's few lines of layout, now on the category page and here. Two copies, not three:
  the goal page's heading has the year and no total.

Skeptic: APPROVE, no blockers. Its three suggestions are in slice 1.
