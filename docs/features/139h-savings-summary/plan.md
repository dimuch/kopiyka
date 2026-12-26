# Plan: Savings, part 8: savings in the period summary, in the API

Status: approved <!-- draft → skeptic-approved → approved (by the user) -->
Brief: ./brief.md
Branch: feat/savings-summary
Base: origin/main at 67506c3d (v1.38.0, 139f merged)

## Approach

`GET /summary` gets `savedEur` in its totals and in each month, plus `goals` and `deletedGoals` for the period.

- **The month's list and the summary share one query.** The query behind `GET /savings` already gives added, used, the balance at
  the end and the split into live and deleted goals. It moves to `savings/goals.ts` as `goalsInPeriod(first, last)`. The list calls
  it with one month, the summary with its period, so for one month they can't disagree.
- **Saved per month is one more query,** `savedRows`, on 139f's `GOAL_MOVES`. Its rows look like `incomeRows`' rows, so the existing
  `addRows` sums them for the total and for each month, and a month without rows is `'0.00'`. It lives in `savings/goals.ts`;
  `periodRows.ts` isn't touched, so the month balances aren't either.
- **Cost:** the summary goes from 4 queries to 6. The new two read entries and paid expenses once each.

**The month's end is `<= LAST_DAY(last)`, as in `spentRows`, not `< nextMonthStart`.** `nextMonthStart('9999-12')` gives an invalid
date. `GET /savings?month=9999-12` answers 500 because of it (I ran it), and the summary would start to: summary.int.test.ts
asks for 9999-12 and expects 200. Sharing the query as it stands would break that test; with `LAST_DAY` both answer.

**Size: about 285 changed lines, measured on a draft** (85, 139 and 61 by slice), in one PR. Most of slice 1 is the moved query.
Each slice passes Prettier, ESLint, `tsc` and the full API suite alone, on a
private MySQL, and the last one the connector and app suites too.

Alternative considered: one query grouped by goal and month, with totals, months and goals all worked out from it in code. One
query fewer, but the balance and the rule for listing deleted goals would exist twice, in SQL and in TypeScript.

## Contracts

**DB:** none.

**API:** no new route, parameter or error. Guards and the 24-month limit stay as they are.

`GET /api/ledgers/:id/summary?from=&to=` → 200

```ts
{
  totals: { incomeEur, plannedEur, spentEur, leftEur, savedEur },
  months: [{ month, incomeEur, spentEur, leftEur, savedEur }],
  categories: [...],                     // unchanged
  goals: SavingsGoalPeriodDto[],         // the ledger's live goals, oldest first
  deletedGoals: SavingsGoalPeriodDto[],  // the same shape and order
}

// 139f's SavingsGoalMonthDto, moved to savings/goals.ts and renamed, since it now covers any period
interface SavingsGoalPeriodDto {
  goalId: number; name: string; icon: string | null; startingEur: string;
  balanceEur: string;  // at the end of the period's last month; may be negative
  addedEur: string;    // ≥ 0, in the period, without the starting amount
  usedEur: string;     // ≥ 0, in the period
}
```

- `savedEur` is added − used over all of the ledger's goals, deleted ones too: a decimal string, `'-300.00'` when negative. It
  equals the sum of `addedEur − usedEur` over both arrays.
- `leftEur` is still income − spent, and `spentEur` still counts expenses paid from goals.
- `goals` holds every live goal, also one with no money moved in the period, as the month's list does. `deletedGoals` holds a
  deleted goal only when it had a balance at the period's end, or any live entry or expense dated in the period.
- "Marked as deleted" is the separate array, as 139f settled for `GET /savings`: one shape for 139i to read in both places.
- **An old API or a period without savings:** this API always sends all the fields, with `'0.00'` and `[]` when there is nothing. A
  missing `savedEur` therefore means an older API. A period had savings when any goal in either array has `addedEur` or `usedEur`
  above zero; `savedEur` alone isn't enough, since €100 added and €100 used is `'0.00'`.

`GET /api/ledgers/:id/savings?month=` answers the same, except that 9999-12 is 200 instead of 500.

**In `savings/goals.ts`** (`first` and `last` are `'YYYY-MM-01'`, both included, as in `periodRows.ts`):

```ts
goalsInPeriod(db: Db, ledgerId: number, first: string, last: string):
  Promise<{ goals: SavingsGoalPeriodDto[]; deletedGoals: SavingsGoalPeriodDto[] }>
savedRows(db: Db, ledgerId: number, first: string, last: string): Promise<RowDataPacket[]> // { month: 'YYYY-MM', saved_eur }
```

**Who reads the reply today:** Statistics and the Income tab's year total. I checked 1.32.2 (deployed) and 1.37.0: both pick their
fields by name, so new ones are ignored. 139g doesn't touch either. The connector never calls this route; its own `summary.ts`
works from the month's categories, expenses and income.

**App and demo:** no changes. The mirrors in `api/types.ts` come with their first caller, 139i. The demo answers only the months'
income on this route, and has no Statistics.

**Reuses:** `GOAL_MOVES`, `GOAL_BALANCE`, `toBalanceDto`, `addRows`, `centsToString`, `monthStart`.

**New dependencies:** none.

## Version

Bump: minor — 1.38.0 → 1.39.0
Why: §8b's `minor` row, "new optional field": the summary's reply gets new fields, and everything that exists keeps working.

This part merges before 139g, which doesn't depend on it and takes 1.40.0. Before the push and again before the merge, check
`git show origin/main:package.json`.

## Slices

Line counts are added + removed, from the draft.

- [x] 0. Bump version to 1.39.0
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.39.0
- [x] 1. Read savings goals over any period of months (85 lines)
  - Files: apps/api/src/savings/goals.ts, apps/api/src/savings/routes.ts, apps/api/test/savings.int.test.ts
  - Change: the month's list query and its DTO move to `goalsInPeriod`, ending at `LAST_DAY(last)`; the route calls it with its
    month twice.
  - Tests: every existing savings test unmodified; new: an entry on 9999-12-31 is in that month's list (500 before).
- [x] 2. Say what was saved in the period summary (139 lines: 38 of code)
  - Files: apps/api/src/savings/goals.ts, apps/api/src/summary/routes.ts, apps/api/test/summary.int.test.ts,
    apps/api/test/savings.int.test.ts
  - Change: `savedRows`; `savedEur` in the totals and each month.
  - Tests, in summary.int.test.ts:
    - €2,000 income, €1,500 spent, €200 added on the 31st: left 500.00, saved 200.00.
    - €1,000 income and a €300 expense from a goal that started with €500: spent 300.00, left 700.00, saved `'-300.00'`, in the
      totals and the month.
    - September to November with a live goal (starting €20) and two deleted since; money moved in August and December, a deleted
      entry and a deleted expense of €900 each, and another ledger's goal, none of which count: 149.95, 0.00, `'-30.05'`, total
      119.90.
    - Three existing tests with exact replies (five objects) get `savedEur: '0.00'`.
  - savings.int.test.ts's "changes no figure of income, budgets, expenses, the summary…" compares whole summaries before and after
    saving, so it now leaves `savedEur` out of the comparison (and in slice 3 the two arrays). Everything else must still match.
- [x] 3. List each savings goal's figures in the period summary (61 lines)
  - Files: apps/api/src/summary/routes.ts, apps/api/test/summary.int.test.ts, apps/api/test/savings.int.test.ts
  - Change: `goals` and `deletedGoals` from `goalsInPeriod`.
  - Tests, on slice 2's data:
    - Added, used and balance for four periods, with a deleted goal that ends at €0 but moved money, one that only holds money,
      and one emptied before the period, which isn't listed. In each period, both arrays' added − used is `totals.savedEur`.
    - For each month from June to December, `goals` and `deletedGoals` equal `GET /savings?month=`, deleted goals included.
    - A ledger without goals answers two empty arrays.

## AC → evidence

| AC                                                        | Evidence                                                                                   |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| €2,000, €1,500, €200: left €500, saved €200               | slice 2's first test                                                                       |
| Only €300 used: saved −€300, still counted as spent       | slice 2's second test                                                                      |
| Months add up to the total; €0 without savings            | slice 2's three-month test                                                                 |
| Added, used, end balance; one month equals the list       | slice 3's first and second tests                                                           |
| A starting amount only in the balance                     | slice 2's second and three-month tests; slice 3's balances (20 + 1000 + 150 − 30.10)       |
| Deleted goals listed only when they moved or held money   | slice 3's first test                                                                       |
| Never another ledger's goals                              | the same data has another ledger's goal with money in October                              |
| Deleted entries and expenses count nowhere                | the same data has a deleted €900 entry and expense in September                            |
| Existing summary and balance tests, apart from new fields | balances.int.test.ts unmodified; three exact replies in summary.int.test.ts get `savedEur` |
| The connector's answers don't change                      | `apps/mcp` isn't touched and never calls `/summary`; its tests pass unmodified             |

## Not doing (YAGNI)

- "Free" in the reply, saved per goal and month, or saved per category.
- A flag that says whether the period had savings: the goals' figures say it.
- App types for the new fields, before 139i reads them.
- One transaction around the summary's reads. A write landing between two of them can make a single reply disagree with itself, as
  income and spent already can today; the next load is right.

## Risks

- **The one-month test compares two callers of the same query,** so it can't find a mistake inside it. The exact figures beside it
  do: I put 16 deliberate mistakes into the draft, one at a time (another ledger's goals, a period that ends too early, deleted rows
  counted, used ignored, saved taken off left, and so on), and each one failed a test.
- **Speed.** `GOAL_MOVES` reads every ledger's entries and paid expenses. Measured with 20 ledgers, 20,000 expenses (2,000 paid from
  goals) and 4,000 entries, for 24 months: 10 ms and 13 ms for the new queries, beside 4 ms for the spent one. The Income tab's
  year total calls this route too, and pays the same.
- **Integration tests are skipped without `DATABASE_URL_TEST`,** and this worktree has no `.env`. Export it, and check that no summary
  or savings test is skipped. The shared `kopiyka_test` can be in use by another session.

## Open questions

None blocking.

- no — Does the summary list a live goal with nothing moved in the period? — Yes, since the brief asks for each goal and for the same
  figures as the month's list, which has it. 139i can leave such rows out.

## Follow-ups

- `GET /expenses?month=9999-12` answers 500 on `main`, for the same `nextMonthStart` reason. Harmless: it takes a
  hand-written request.
- For 139i: mirror the new fields as optional; the rule for "this period had savings" is under Contracts; `isEmptySummary` has to
  use it too.

## Deviations

- slice 1: the comment on `balanceEur` now says "the end of the period asked for" — it said "a month's list" (skeptic's note).

## Consolidate

`reused 0 · extracted 0 · left 2`, over the two new functions:

- `goalsInPeriod` — LEFT: it is the month's list query, moved out of the route rather than copied, with both callers on it.
- `savedRows` — LEFT: shaped like `incomeRows` and `spentRows` on purpose, so `addRows` sums all three. The three read different
  tables and conditions; one shared query builder would be harder to read than three short queries.
