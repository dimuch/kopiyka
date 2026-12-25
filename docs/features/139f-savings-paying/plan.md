# Plan: Savings, part 6: pay an expense from savings, in the API

Status: approved <!-- draft → skeptic-approved → approved (by the user) -->
Brief: ./brief.md
Branch: feat/savings-paying
Base: origin/main (0199b095, version 1.37.0)

## Approach

Expenses get a nullable `savings_goal_id`. A goal's balance becomes starting amount + entries − expenses, worked out by one
shared piece of SQL that the month's list, the goal itself and "bring deleted goals back" all use. That SQL stacks entries and
expenses with `UNION ALL` and joins the result once, so neither can be counted twice.

**A deleted goal comes back** through one function, `restoreGoalsWithMoney`, which clears `deleted_at` on the ledger's deleted
goals whose balance isn't €0. It runs in the same transaction after each write that can move a deleted goal's balance.

| Write                                     | Lock today      | Lock after | Brings goals back                                             |
| ----------------------------------------- | --------------- | ---------- | ------------------------------------------------------------- |
| `POST /expenses`                          | API tokens only | always     | no: it can only name a live goal                              |
| `PUT /expenses/:id`                       | none            | yes        | yes: amount, or a goal left behind                            |
| `DELETE /expenses/:id`, `POST …/restore`  | none            | yes        | yes                                                           |
| `removeFromMonth`, `restoreToMonth`       | yes             | same       | yes                                                           |
| `addToMonth`, `copyPreviousMonth`         | yes             | same       | no: neither changes an expense; removed ones stay deleted     |
| A savings entry's `POST`, `PUT`, `DELETE` | yes             | same       | no: 404 unless the goal is live, so it can't be a deleted one |
| A savings entry's restore                 | yes             | same       | already does, at €0.00 too (139c)                             |

- **Lock order.** The ledger's lock comes first in every transaction, as conventions and `lock.ts` ask, and the NBU rate is
  still fetched before it. `PUT` therefore reads the expense twice, like a savings entry's: before the rate, so a refusal costs
  no NBU call, and again under the lock, where the stored goal and the named goal are what count.
- **`restoreGoalsWithMoney` reads, then updates by id.** A single `UPDATE … JOIN` would lock the entries and expenses of
  other ledgers too, since InnoDB locks every row such an update reads.

**Deleted goals come in their own array, `deletedGoals`, not flagged inside `goals`.** I checked what a flagged one would do to
the apps that don't know the flag:

- 1.36.0 and 1.37.0: a goal used and then deleted this month would stay on the Savings tab as a normal row, as if the deletion
  hadn't worked. The empty state would never show, nor "Not set" on 1.37.0's Home card.
- 1.36.0's goal form finds its goal in this list, so it would open on the deleted goal and only fail on Save.

With a separate array both versions behave exactly as today. What they miss: a past month's row for a deleted goal, and its
part of that month's total. 139g shows them. Nothing with savings is deployed yet (last deploy 1.32.2), so this matters only
for an app that lags behind.

**Size: about 700 changed lines, measured: 291 of code and SQL, 406 of tests.** I suggest one PR, as you chose for 139c at
about the same size. If you want two, cut after slice 4: slices 1–4 (about 320 lines: balances count expenses, deleted goals
come back) and slices 5–8 (about 415). The first half would ship with nothing using it.

All of it is drafted in a scratch copy, one commit per slice, on a private MySQL. Each slice passes Prettier, `tsc`, ESLint and
the savings, expense, category and token tests alone; the last one passes the full API and connector suites.

Alternative considered: a second correlated sum for expenses beside the entries' join. Fewer lines in one query, but the same
two sums and date limits would be written out three times. Storing the balance lost in 139 already.

## Contracts

**DB:** `apps/api/migrations/023_expense_savings_goal.sql`. No branch has a 023.

```sql
ALTER TABLE expenses
  ADD COLUMN savings_goal_id INT UNSIGNED NULL, -- NULL: not paid from savings
  ADD CONSTRAINT fk_expenses_savings_goal FOREIGN KEY (savings_goal_id) REFERENCES savings_goals (goal_id);
```

- MySQL has no `ADD COLUMN IF NOT EXISTS`, so the file asks `information_schema` first and runs this through `PREPARE`, or
  `DO 0` when the column is there. One `ALTER` is applied whole or not at all, so a crash before the migration is recorded is
  safe to run again.
- No `ON DELETE`: goals are only ever soft-deleted. The foreign key brings its own index, which the balance uses.
- The previous release names its columns in `INSERT` and `UPDATE`, so it runs on this schema and leaves the goal alone.

**API:** no new route. Guards, and every refusal that exists, stay as they are.

| Route                                       | What changes                                                                                  |
| ------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `POST /api/ledgers/:id/expenses`            | body may have `savingsGoalId`: a positive integer, or null for none; left out is none         |
| `PUT /api/ledgers/:id/expenses/:id`         | the same field; **left out keeps the goal**, null clears it                                   |
| Every reply with an expense                 | `savingsGoalId: number \| null`, also when that goal is deleted                               |
| `GET /api/ledgers/:id/savings?month=`       | each goal has `usedEur`; beside `goals` there is `deletedGoals`, the same shape, oldest first |
| `GET /api/ledgers/:id/savings/goals/:id`    | `expenses: GoalExpenseDto[]`, newest first. A deleted goal is still 404 `not_found`           |
| `DELETE /api/ledgers/:id/savings/goals/:id` | the same 409 `goal_not_empty`, now also below €0                                              |

- New error: 400 `unknown_goal`, for a goal that is unknown, another ledger's or deleted, unless the expense already names it.
  It comes after the category's check and before `date_in_future` and the rate, and again after the rate if the goal was
  deleted meanwhile. A malformed `savingsGoalId` is 400 `invalid_request`.
- `balanceEur` can be negative (`'-100.00'`). `usedEur` is ≥ 0. `addedEur` doesn't change.
- `deletedGoals` holds a deleted goal in a month when it had a balance at the end, or any live entry or expense dated in the
  month. By rows, not sums, so an expense worth €0.00 still finds its goal: every expense's goal is in one of the two arrays for
  the expense's month, which is where 139g's form gets its name.

```ts
interface GoalExpenseDto {
  expenseId: number;
  expenseDate: string;
  name: string;
  categoryId: number;
  categoryName: string; // in the expense's month (brief 037)
  amountEur: string;
  amountUah: string;
  enteredCurrency: Currency;
}
```

**In `savings/goals.ts`:** `GOAL_MOVES` and `GOAL_BALANCE` (SQL), and
`restoreGoalsWithMoney(conn: PoolConnection, ledgerId: number): Promise<void>`.

```sql
-- GOAL_MOVES, joined as m
(SELECT goal_id, entry_date AS moved_on, amount_eur AS added_eur, 0 AS used_eur
   FROM savings_entries WHERE deleted_at IS NULL
  UNION ALL
 SELECT savings_goal_id, expense_date, 0, amount_eur
   FROM expenses WHERE deleted_at IS NULL AND savings_goal_id IS NOT NULL)
-- GOAL_BALANCE
g.starting_eur + COALESCE(SUM(m.added_eur - m.used_eur), 0)
```

**In `expenses/routes.ts`:** `loadExpense` takes the connection first, as `loadGoal` does. A local
`canPayFrom(conn, ledgerId, goalId, already)` is the `unknown_goal` rule. `findRepeat` no longer takes the lock itself, since
the route now always does.

**App, demo and connector:** no code changes. The DTO mirrors come with their first caller (139g), as in 139 to 139c.
Conventions §2 says an expense DTO change also changes the demo's store: I leave that to 139g too, because the demo's replies
are typed by the app's `Expense`, which doesn't have the field until then, and nothing would read it. The connector picks its
own fields from each reply and sends no goal. A raw API reply to its token does include `savingsGoalId`, as `GET /savings`
already does with goals.

**Reuses:** `lockLedger`, `withTransaction`, `loadGoal`, `inMonthList`, `ROW_NAME` (exported from `categories/monthLists.ts`),
`monthStart`, `nextMonthStart`; in tests `storeGoal`, `storeEntry`, `whileGoalIsDeleted`, `storeMonthList`. `ENTRY_COLUMNS` and
`toEntryDto` have no new caller, so they stay where they are.

**New dependencies:** none.

## Version

Bump: minor — 1.37.0 → 1.38.0
Why: §8b's `minor` row, "new optional field" and "additive migration". Nothing that exists stops working, and rollback works.

Before the push and again before the merge, check `git show origin/main:package.json`, and that 023 is still free with
`git ls-tree --name-only origin/main apps/api/migrations/`.

## Slices

Line counts are added + removed, from the draft. Balances and the way back come before anything can name a goal, so no slice can
leave money in a deleted goal. Routes' tests are in savings.int.test.ts unless said.

- [x] 0. Bump version to 1.38.0
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.38.0
- [x] 1. Let an expense hold the savings goal it was paid from (42 lines)
  - Files: apps/api/migrations/023_expense_savings_goal.sql, apps/api/test/expenseSavingsGoal.migration.int.test.ts
  - Change: the migration above.
  - Tests: the column's type, nullability and default, and its foreign key; with 023 unrecorded (what a crash after the `ALTER`
    leaves), a re-run ends the same; another run does nothing.
- [x] 2. Take expenses paid from savings off a goal's balance (132 lines)
  - Files: apps/api/src/savings/goals.ts, apps/api/src/savings/routes.ts, apps/api/test/savings.int.test.ts
  - Change: `GOAL_MOVES`, `GOAL_BALANCE`, both queries on them, `usedEur`.
  - Tests, with expenses stored as SQL (`storeExpense`):
    - Starting €20; entries €100 and €50 in October, €7 in November; expenses €30 in October, €40 and €0.55 in November, a
      deleted €900. September reads 20.00; October 140.00, added 150.00, used 30.00; November 106.45, added 7.00, used 40.55;
      December 106.45. The goal itself says 106.45.
    - €300 with a €300.01 expense is `'-0.01'` and can't be deleted; at exactly €0 it can, and its rows stay.
    - Four exact replies get `usedEur`.
    - `storedGoals()` works balances out from the rows without the API's SQL; the later slices compare against it.
- [x] 3. Bring a deleted goal back when a category's removal returns its money (84 lines)
  - Files: apps/api/src/savings/goals.ts, apps/api/src/categories/monthLists.ts, apps/api/test/savings.int.test.ts
  - Change: `restoreGoalsWithMoney`, called at the end of `removeFromMonth` and `restoreToMonth`.
  - Tests: a removal gives €300 back to a deleted goal, which returns, and €100 to a live one; the restore takes both again,
    and a goal emptied and deleted in between returns at −€300. A deleted goal at €0 stays deleted.
- [x] 4. Bring a deleted goal back when its expense is deleted or restored (61 lines)
  - Files: apps/api/src/expenses/routes.ts, apps/api/src/ledgers/lock.ts (its comment), apps/api/test/savings.int.test.ts
  - Change: `setDeleted` runs in a transaction: lock, the same `UPDATE`, `restoreGoalsWithMoney`.
  - Tests: both directions, with another ledger's deleted goal left alone; "waits for the deletion of its goal, and then brings
    it back". expenses.int.test.ts passes unmodified.
- [x] 5. Edit the savings goal an expense is paid from (202 lines: 95 of code)
  - Files: apps/api/src/expenses/routes.ts, apps/api/test/savings.int.test.ts, apps/api/test/apiTokens.auth.int.test.ts,
    apps/mcp/test/tools.test.ts
  - Change: `savingsGoalId` in the DTO and the body; `canPayFrom`; `PUT` in a transaction with its second read.
  - Over 150 lines because the edit can't land without its refusals, lock and second read, and their tests.
  - Tests:
    - One expense goes through a goal, a smaller amount, another date and category without the field, another goal, null, and
      no field: every goal's balance after each.
    - An unknown, a deleted and another ledger's goal are 400 `unknown_goal` with a `fetchRate` that throws; `'1'`, `0` and `1.5`
      are `invalid_request`.
    - An expense whose goal was deleted since: a new name leaves the goal deleted, €260 instead of €300 brings it back with €40,
      and clearing the goal brings it back with €300.
    - While the rate is fetched: the goal is deleted → `unknown_goal`; another member gives the expense a goal → an edit without
      the field keeps it.
    - "waits for the deletion of its goal, and brings it back when made smaller".
    - A write token's edit keeps the goal. The connector's list fixture gets `savingsGoalId`, and its exact reply doesn't change.
    - The five-reply test (income, categories, expenses, summary, month balance): giving the expense a goal changes only that
      field. Set `updated_at = updated_at` in its SQL, or `ON UPDATE` makes it fail now and then.
- [x] 6. Pay a new expense from a savings goal (77 lines)
  - Files: apps/api/src/expenses/routes.ts, apps/api/src/expenses/repeatCall.ts, apps/api/test/savings.int.test.ts
  - Change: `POST` stores the goal, checks it before the rate and under the lock, and always takes the lock.
  - Tests: €300 in "car" from a goal with €500: the category says 300.00, the goal 200.00 with 500.00 added and 300.00 used,
    December 200.00 with nothing used; €200.01 more is saved and leaves `'-0.01'`. Slice 5's refusal and rate-fetch tests also send `POST`; a
    new expense waits for its goal's deletion and is then refused. expenses.repeat.int.test.ts passes unmodified.
- [x] 7. List deleted goals in the months they held or moved money (57 lines)
  - Files: apps/api/src/savings/routes.ts, apps/api/test/savings.int.test.ts
  - Change: `deletedGoals`.
  - Tests: €300 added in August and used in October: nothing in July, listed August to October with each month's figures, nothing
    in November; a goal with only a €0.00 expense is listed in its month; `goals` never has either.
- [x] 8. List the expenses paid from a goal on its page (78 lines)
  - Files: apps/api/src/savings/routes.ts, apps/api/src/categories/monthLists.ts, apps/api/test/savings.int.test.ts
  - Change: `GoalExpenseDto` and its query.
  - Tests: newest first, each with its category's name in its own month (renamed in November only); a deleted expense and another
    goal's are left out.

## AC → evidence

| AC                                                         | Evidence                                                                                                  |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| €300 "car" from €500: €300 more spent, €200 left           | slice 6's first test: the category, the list and the goal                                                 |
| €300 used, added unchanged, €200 carried over              | the same test; slice 2's figures over four months                                                         |
| Amount, date, goal, cleared, deleted, restored             | slice 5's first test; slice 4's first test                                                                |
| A category's removal and restore                           | slice 3's test                                                                                            |
| More than the goal holds is saved                          | slice 6's first test, `'-0.01'`                                                                           |
| Unknown, foreign, deleted goal; one deleted since          | slice 5's refusal and "deleted since" tests, both also for `POST` where they apply                        |
| Without the field it stays; "none" clears it               | slice 5: the first test (session), the write-token test                                                   |
| Deleted at €0 with expenses; past months; back with money  | slice 2's delete test; slice 7's test; slice 4's first test                                               |
| Below €0 can't be deleted                                  | slice 2's delete test                                                                                     |
| Never a deleted goal with money                            | the "waits for the deletion of its goal" tests in slices 4, 5 and 6; slice 5's test during the rate fetch |
| The goal's page lists its expenses                         | slice 8's test                                                                                            |
| Summary, month balances, budgets, expense list unchanged   | slice 5's five-reply test; `summary/`, `balances/` and `income/` aren't touched                           |
| Existing tests pass apart from new fields in exact replies | expense, repeat and category tests unmodified; only savings.int.test.ts's exact replies get fields        |

## Not doing (YAGNI)

- A route or page for a deleted goal: it stays 404 until it comes back. 139g lists it without a link.
- Refusing `savingsGoalId` from an API token: the connector's tools can't send it.
- Comparing the goal in the connector's repeat check: its calls never name one, so an identical expense typed in the app stays a
  repeat, whatever its goal.
- Telling the caller that a goal came back; an index on goal and date; new rules for entries of a deleted goal.

## Risks

- **A lock nobody tests.** Disproven: 16 mutants of the draft, among them each lock, each `restoreGoalsWithMoney` call, each check
  under the lock and the second read. 15 failed a test at once. The last, keeping the goal from the first read, passed, so I added
  the test for it.
- **Deadlocks, now that expense writes take the lock.** Four runs of 500 rounds, ten random changes at once in two
  ledgers, through the real routes: never a deleted goal with money. In one run a category's removal answered 500: two removals,
  in two ledgers, deadlocked on `removeFromMonth`'s own `UPDATE`, which this plan doesn't change. I got the same deadlock from
  `main`'s code, in a race with mostly removals (see Follow-ups). The race also found nothing with the new locks taken out, so it
  doesn't prove them: the "waits" tests do.
- **The `ALTER` copies the table**, because it adds a foreign key. Measured on a laptop: about 0.7 s for 2,000 expenses and
  6 s for 20,000. A re-run takes milliseconds. Writes would wait meanwhile, but the migration runs while the service is stopped for its restart.
- **Rollback.** Checked: `main`'s savings, expense, category, token, summary, balance and income tests pass on the new schema.
  Rolled back, goals read too high, and one below €0 can be deleted when its entries come to €0. After the next deploy, the first
  change to an expense or a category's removal in that ledger brings it back.
- **1.37.0 beside this API.** Its goal page shows the right balance but only the entries, so they don't add up to it once an
  expense is paid from the goal; that needs 139g's app to happen at all. A negative balance reads "−€100".
- Integration tests are skipped without `DATABASE_URL_TEST`, and this worktree has no `.env`. Export it, and check that no savings
  test is skipped. The shared `kopiyka_test` can be in use by another session.

## Open questions

Settled at Gate A, under the user's standing OK for this run:

- One PR of about 700 lines, as for 139c.
- `deletedGoals` is the brief's "marked as deleted": a separate array, for the reasons in Approach.
- An expense restored into a goal that was emptied and deleted meanwhile brings the goal back below €0: it follows from the
  brief's two rules, and refusing would break Undo.
- The demo's store gets the new field in 139g, not here, against conventions §2: nothing reads it until then.

## Follow-ups

- Category removals or restores at the same moment in two ledgers can deadlock, and one answers 500, already on `main`: on a small table
  MySQL scans all of `expenses` for the `UPDATE`s in `removeFromMonth` and `restoreToMonth`. Rare with a few households; reading the ids first, then
  updating by id, would avoid it.
- Already on `main`: an expense added or edited while its rate is fetched can land in a category removed from the month meanwhile, since the
  category is checked only before the fetch. Both now have a locked transaction where a second check would fit.
- For 139g: the mirrors `savingsGoalId`, `usedEur`, `deletedGoals` and `expenses`; the demo's store then answers
  `savingsGoalId: null`; past months' totals add up both arrays; "No money added yet." on the goal's page must also look at
  `expenses`.
- For 139g: `goalRefusedText` says a goal that can't be deleted "holds money", which is wrong for one below €0.
- For 139h: `GOAL_MOVES` can be summed per month for the summary's added and used.

## Deviations

## Consolidate

CONSOLIDATE: reused 0 · extracted 0 · left 3 (`GOAL_MOVES`, `GOAL_BALANCE` and `ROW_NAME` already serve every query that needs
them)

- LEFT `canPayFrom` in `expenses/routes.ts`: both its callers are there.
- LEFT `GoalExpenseDto` beside `ExpenseDto`: a goal's page needs the category's name and not the rate, author or times.
- LEFT the "read, price, then read again under the lock" shape in an expense's edit beside a savings entry's: other checks at each
  step, and only the pricing is common, which `priceAtDate` already is.
