# Plan: Savings, part 2: add money to a goal, in the API

Status: approved <!-- draft → skeptic-approved → approved (by the user) -->
Brief: ./brief.md
Branch: feat/savings-entries
Base: origin/main (c04fa373, version 1.33.0)

## Approach

Two small moves that change no behaviour, then two routes in `savings/routes.ts`. Pricing an amount at a date's rate
leaves `expenses/routes.ts` for `rates/pricing.ts`, and the "more than 0" check goes to `money.ts`. Then
`GET …/goals/:goalId` reads one goal with its entries, and `POST …/goals/:goalId/entries` adds money. No migration: 139
made `savings_entries`, and its month list already counts entries.

**Balance queries stay at two.** The all-time balance a goal's page needs is the one its deletion already works out, so
that query becomes `loadGoal`, used by the read, the deletion and both of the add's lookups. The month list keeps its own:
it stops at the month's end and covers every goal.

**Order of refusals for an add:** body or id (400), unknown goal (404), ended month (409 `month_ended`), after tomorrow (400
`date_in_future`), no rate (503). This differs from 139's outline, which found an unknown goal only after pricing. The
goal is part of the path, like the expense in `PUT /expenses/:expenseId`, and conventions §3 puts that 404 first. An
unknown goal then never costs an NBU call, and never answers 503 when it should be 404.

**The lock.** The rate is fetched before the transaction. The transaction takes `lockLedger`, looks the goal up again and
inserts. The deletion takes the same lock, so either it sees the entry or the add sees the deletion.

**Size: 458 changed lines, measured, a little over the 400 limit; I suggest one PR.** I built and ran it in a scratch copy
with a private MySQL: the full API suite, `tsc`, ESLint and Prettier pass. About 240 of the lines are tests and 69 are
the pricing move. If you want it under 400, slices 1 and 2 can ship first as a patch PR of about 105 lines.

Alternative considered: `savings/entryRoutes.ts` for the entry routes. `routes.ts` ends at 220 lines, below `expenses`
(299), and a second file would need `loadGoal` in a third. 139c adds three more entry routes, so it is the place to split.

## Contracts

**DB:** none.

**API:** both routes have `preHandler: [app.requireAuth, app.requireLedger]`: 401 without a session, 404
`ledger_not_found` for a non-member. A malformed id or body is 400 `invalid_request`.

| Route                                                 | Answers                                                      | Errors, in order                                                                                                     |
| ----------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `GET /api/ledgers/:id/savings/goals/:goalId`          | 200 `SavingsGoalBalanceDto & { entries: SavingsEntryDto[] }` | 404 `not_found`                                                                                                      |
| `POST /api/ledgers/:id/savings/goals/:goalId/entries` | 201 `SavingsEntryDto`                                        | 404 `not_found`, 409 `month_ended`, 400 `date_in_future`, 503 `rate_unavailable`; 404 again if deleted while pricing |

```ts
interface SavingsGoalBalanceDto extends SavingsGoalDto {
  balanceEur: string; // starting amount + every live entry, whatever its date
}
interface SavingsEntryDto {
  entryId: number;
  entryDate: string;
  note: string;
  amountEur: string;
  amountUah: string;
  enteredCurrency: Currency;
}
// POST body
const EntryBody = z.object({
  entryDate: RateDate,
  note: z.string().trim().max(200).default(''),
  amount: z.string().refine(isPositiveAmount, 'expected an amount > 0, 2 decimals at most'),
  currency: z.enum(['EUR', 'UAH']),
});
```

- `entries`: live ones only, `ORDER BY entry_date DESC, entry_id DESC`.
- `amount` is a string only, as in income and a goal's starting amount. Expenses also take a number; that stays theirs.
- `GET /savings?month=`: its reply doesn't change.

**Shared functions:**

```ts
// rates/pricing.ts: expenses' `price` closure, moved. `what` keeps expenses' log line word for word.
export interface PricedAmount {
  amountEur: string;
  amountUah: string;
  rate: string;
}
export async function priceAtDate(
  { db, fetchRate, now }: AppDeps,
  req: FastifyRequest,
  reply: FastifyReply,
  { date, amount, currency }: { date: string; amount: string; currency: Currency },
  what: 'expense' | 'savings entry',
): Promise<PricedAmount | null>;

// money.ts
export function isPositiveAmount(amount: string): boolean; // AMOUNT_RE.test(amount) && toCents(amount) > 0n

// savings/routes.ts, private. Given the transaction's connection, it reads under the ledger's lock.
async function loadGoal(
  db: Db | PoolConnection,
  ledgerId: number,
  goalId: number,
): Promise<SavingsGoalBalanceDto | null>;
```

- Only the check is shared, not a Zod schema: expenses take a string or a number, and the two 400 messages differ. Both
  stay as they are. It is worth sharing because the obvious other way to write it is a bug: with
  `.regex(AMOUNT_RE).refine((a) => toCents(a) > 0n)`, Zod still runs the second check on `'abc'` and `toCents` throws, a
  500 (tried).

**App:** none; the DTO mirror comes with its first caller (139d, 139e).

**Reuses:** `lockLedger`, `withTransaction`, `checkMonthOpen`, `monthOf`, `RateDate`, `getEurUahRate`, `convert`; in tests
`storeGoal`, `storeEntry`, `storeMonthList`, `makeUser`, `addMember`, `authHeader`.

**New dependencies:** none.

## Version

Bump: minor — 1.33.0 → 1.34.0
Why: §8b's `minor` row, "new API route". Everything that exists keeps working, and 1.33.0 already counts entries, so
rollback is safe.

## Slices

Line counts are added + removed, from the draft.

- [x] 0. Bump version to 1.34.0
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.34.0
- [x] 1. Move pricing at a date's rate out of the expense routes (69 lines)
  - Files: apps/api/src/rates/pricing.ts, apps/api/src/expenses/routes.ts
  - Change: `priceAtDate` as above. Expenses keep a two-line `price` that maps `expenseDate` and passes `'expense'`, so
    both call sites and the order of refusals stay. `insertExpense` takes `PricedAmount`.
  - Tests: expenses.int.test.ts and expenses.repeat.int.test.ts pass unmodified. They don't read the log, so compare
    the warning by eye: `{ err, date }` and "EUR rate unavailable for expense" (the same before and after in the draft).
- [x] 2. Share the check that an amount is more than zero (34 lines)
  - Files: apps/api/src/money.ts, apps/api/src/expenses/routes.ts, apps/api/src/income/routes.ts, apps/api/test/money.test.ts
  - Change: `isPositiveAmount`, used by both schemas with their messages unchanged.
  - Tests: money.test.ts → `'0.01'`, `'12.5'`, `'99999999.99'` pass; `'0'`, `'0.00'`, `'-1'`, `'1.234'`, `'abc'`, `''`
    don't. Expense and income tests unmodified.
- [x] 3. Read a savings goal with its entries (144 lines)
  - Files: apps/api/src/savings/routes.ts, apps/api/test/savings.int.test.ts
  - Change: `loadGoal`, taken from the deletion, which now calls it; `GET /savings/goals/:goalId`; `toBalanceDto` replaces
    `toMonthDto`, and the list adds `addedEur` to it.
  - Tests, entries stored with SQL: a member reads €20 + 100 + 50 + 7 + 5 = `'182.00'`, one entry dated next month,
    newest first with two on one day, without a deleted entry or another goal's; a goal with no entries; unknown, deleted
    and other ledger's goal 404; malformed id 400; 401; non-member 404. 139's list and deletion tests pass unmodified.
- [x] 4. Add money to a savings goal (211 lines: 50 of code, 161 of tests)
  - Files: apps/api/src/savings/routes.ts, apps/api/test/savings.int.test.ts
  - Change: `EntryBody` and the `POST` route; the comment above `savingsRoutes` says an ended month locks entries. In the
    tests, `fetchRate` can be swapped per test, and `beforeEach` resets it. `created_at` is left to the column's default,
    as for a goal.
  - Over 150 lines because the route can't land without its lock, or the lock without its race test.
  - Tests:
    - "adds €100 and then €50…": the owner's and a member's adds give `'150.00'` in November, in December (added
      `'0.00'`) and in the goal itself; the note is trimmed or empty; `created_by` is who added it; deleting the goal then
      answers `goal_not_empty`.
    - ₴1,000 at 50.6 is `'19.76'` with the rate stored as `'50.6000'`, when other dates have another rate.
    - 31 October is 409 `month_ended`, 23 November is 400 `date_in_future`, and 22 November (tomorrow) is saved.
    - 0, negative, three decimals, `'abc'`, USD, 31 November and a 201-character note are 400, with nothing saved.
    - No rate is 503 `rate_unavailable`, with nothing saved.
    - Unknown, deleted and other ledger's goal are 404 with a `fetchRate` that throws, so no rate was asked for;
      malformed id 400; 401; non-member 404.
    - "answers 404 when the goal is deleted while its rate is being fetched": the `fetchRate` stub deletes it.
    - "never loses money added while the goal is being deleted": 10 rounds of both at once end as 201 + 409 or 404 + 204.
    - "changes no figure of income, budgets, expenses, the summary or the month balances": five replies equal before and
      after, with €2,000 income and a €30 expense stored, so the balance they compare is a real one (`'1970.00'`).

## AC → evidence

| AC                                                    | Evidence                                                                                                        |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| €100 + €50 is €150, next month too                    | slice 4, "adds €100 and then €50…"                                                                              |
| UAH saved at its date's rate, balance in EUR          | slice 4, the ₴1,000 test                                                                                        |
| A member can add; an outsider can't add or read       | slice 4's first test and access test; slice 3's member read and access test                                     |
| Ended month and after tomorrow, same codes            | slice 4's date test; the expense tests assert the same two codes                                                |
| Bad amount, currency, date, note                      | slice 4's 400 table; slice 2's unit test                                                                        |
| No rate: same error, nothing saved                    | slice 4's 503 test                                                                                              |
| Unknown, deleted, other ledger's goal                 | slice 4's 404 test                                                                                              |
| Reading: all-time balance, live entries, newest first | slice 3's first test                                                                                            |
| A goal with an entry can't be deleted; no lost money  | 139's delete tests; slice 4's first, "deleted while its rate is being fetched" and race tests                   |
| Nothing else moves                                    | slice 4's five-reply test                                                                                       |
| Expenses as before                                    | slices 1 and 2: `git diff origin/main -- apps/api/test/expenses*` is empty and the tests pass                   |
| The connector can't add savings                       | apiTokens.auth.int.test.ts, unmodified: "refuses a write token, except on its own routes" goes over every route |

## Not doing (YAGNI)

- The rate and who added an entry in the replies: both are stored, no AC shows them, and adding a field later is safe.
- One month's entries, paging, `GET` for one entry, `updated_at`.
- One query for both balances, with an optional end date: two callers with different scopes and columns.
- Reading the goal and its entries in one transaction: an add between the two queries can show an entry the balance
  lacks until the next load.

## Risks

- A race test can pass by luck. Disproven in the draft: with the add's lock removed it failed in 3 of 3 runs. Without the
  second lookup, it and the "while its rate is being fetched" test fail; without the first, the 404 test fails.
- Integration tests are skipped when `DATABASE_URL_TEST` isn't set, and this worktree has no `.env`. Export it, and check
  that no savings test is skipped.
- Another PR takes 1.34.0 first: compare with `git show origin/main:package.json` before the push and the merge.
- 139's outcome merged as #224 (docs only), so BACKLOG.md already lists 139b as next; it changes once this part merges.

## Open questions

- Settled at Gate A (user): saved as €0.00, as assumed. — What about a UAH amount worth less than half a cent, such as ₴0.25 at 50.483? — It is more than 0, so I
  assumed it is saved, as for an expense, with €0.00. A goal holding only such entries is at €0 and can be deleted, which
  bends "a goal with an entry can't be deleted". Refusing it would need one more check and a rule expenses don't have.

## Follow-ups

- Conventions §3's list of what an ended month locks names neither income nor, after this, savings entries.

## Deviations

- Slices 3 and 4: about 157 and 224 changed lines, against 144 and 211 drafted, so about 485 in all. The extra is mostly
  tests.

## Consolidate

CONSOLIDATE: reused 0 · extracted 0 · left 2 (the plan's own slices already shared pricing, the > 0 check and the
all-time balance)

- LEFT the currency and note rules, also in expenses: one line each, two copies in two domains.
- LEFT the month list's balance query beside `loadGoal`: it stops at the month's end and covers every goal.
