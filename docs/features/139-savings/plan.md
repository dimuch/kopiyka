# Plan: Savings, part 1: goals in the API

Status: approved <!-- draft → skeptic-approved → approved (by the user) -->
Brief: ./brief.md
Branch: feat/savings
Base: origin/main (748d4450, version 1.32.2)

## Approach

**Size: the whole brief is about 3,000 changed lines, so it splits into nine PRs.** The brief expected four. Its part
"API: goals and entries" alone comes to about 1,000 lines with tests, over twice the limit, so each of the four parts
splits again along the same seams, in the same order.

| Part              | Brief's part | What ships                                                                              | ≈ lines        |
| ----------------- | ------------ | --------------------------------------------------------------------------------------- | -------------- |
| **139 (this PR)** | 1            | API: both tables; list a month's goals with their balances; create, edit, delete a goal | 414 (measured) |
| 139b              | 1            | API: add money to a goal; read one goal with its entries                                | ~350           |
| 139c              | 1            | API: edit, delete and restore an entry                                                  | ~260           |
| 139d              | 2            | App: the Savings tab, the goal form (create, edit, delete), a tab bar that fits seven   | ~450           |
| 139e              | 2            | App: a goal's page, the entry form with Undo, Home's Savings card                       | ~450           |
| 139f              | 3            | API: an expense can name a goal; balances count it                                      | ~350           |
| 139g              | 3            | App: From savings on the expense form; "€20 short"                                      | ~200           |
| 139h              | 4            | API: savings in the summary                                                             | ~210           |
| 139i              | 4            | App: Saved and Free, the Spent / Saved switch, "By goal"                                | ~300           |

- Each part is a brief and PR of its own, branched from `origin/main` after the previous one merges. The later briefs
  are written then, from "Later parts" below. Deploys are manual, so 139d and 139e can go live together.
- I drafted 139, and 139b's add route, in a scratch copy outside the repo and ran them on a private throwaway MySQL.
  Prettier, `tsc` and ESLint are clean. 139's draft passes its own tests and the token and migration ones; the add
  route's draft passed the whole API suite. The other estimates aren't drafted, and each part is measured in its plan.

**This part.** A new API domain, `apps/api/src/savings/routes.ts`, with two new tables. A goal's balance is worked out
in SQL, starting amount + live entries, and never stored. The entries table arrives now, before its write routes,
because the balance and "only delete at €0" depend on it: this part's two queries are then already right for 139b's
data, also if a later release is rolled back to this one. Tests store entries with SQL until then.

**Shipping unused routes is fine here.** It is the repo's usual order (114's #182, 089's #130). Installed app builds can
be newer than the API, so the API has to be live first. The routes sit behind the session and ledger guards, write
tokens are refused them by default (`WRITE_TOKEN_ROUTES` is an allowlist, tested over every route), and no existing
route reads the tables. The cost is two empty tables if the feature is dropped.

Alternative considered: the brief's four parts as they are. Lost on size: 1,000 lines of API in one review. Storing the
balance on the goal lost too: every expense write, a category's removal and each Undo would have to keep it right.

## Contracts

**DB:** `apps/api/migrations/022_savings.sql`. 022 is the next free number: `main` ends at 021 and no local branch has
a 022. Two `CREATE TABLE IF NOT EXISTS`, parent first, so a re-run after a crash between them ends the same. Nothing
existing changes, so the previous release runs on the new schema.

```sql
CREATE TABLE IF NOT EXISTS savings_goals (
  goal_id       INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ledger_id     INT UNSIGNED  NOT NULL,
  name          VARCHAR(40)   NOT NULL,            -- 'Vacation'; the API trims it, 1–40 characters
  icon          VARCHAR(40)   NULL,                -- a key from categories/icons.ts; NULL: the letter
  starting_eur  DECIMAL(12,2) NOT NULL DEFAULT 0,  -- saved before the app, >= 0; in every month's balance, never "added"
  created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at    DATETIME      NULL,                -- soft delete: the row and its entries stay for past figures
  INDEX (ledger_id),
  CONSTRAINT fk_savings_goals_ledger FOREIGN KEY (ledger_id) REFERENCES ledgers (ledger_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS savings_entries (       -- money added to a goal, priced like an expense
  entry_id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  goal_id           INT UNSIGNED  NOT NULL,
  entry_date        DATE          NOT NULL,
  note              VARCHAR(200)  NOT NULL DEFAULT '',
  amount_eur        DECIMAL(12,2) NOT NULL,        -- > 0, checked by the API; used for every balance
  amount_uah        DECIMAL(14,2) NOT NULL,
  eur_uah_rate      DECIMAL(10,4) NOT NULL,        -- NBU rate for entry_date
  entered_currency  ENUM('EUR','UAH') NOT NULL,
  created_by        INT UNSIGNED  NOT NULL,        -- the member who added it
  created_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at        DATETIME      NULL,            -- soft delete, enables Undo
  INDEX (goal_id, entry_date),
  CONSTRAINT fk_savings_entries_goal    FOREIGN KEY (goal_id)    REFERENCES savings_goals (goal_id) ON DELETE CASCADE,
  CONSTRAINT fk_savings_entries_creator FOREIGN KEY (created_by) REFERENCES users (user_id)
);
```

**API:** all with `preHandler: [app.requireAuth, app.requireLedger]`, so 401 without a session and 404
`ledger_not_found` for a non-member. A malformed body, id or month is 400 `invalid_request`.

| Route                                           | Answers                                              | Errors                                |
| ----------------------------------------------- | ---------------------------------------------------- | ------------------------------------- |
| `GET /api/ledgers/:id/savings?month=YYYY-MM`    | 200 `{ goals: SavingsGoalMonthDto[] }`, oldest first | —                                     |
| `POST /api/ledgers/:id/savings/goals`           | 201 `SavingsGoalDto`                                 | —                                     |
| `PUT /api/ledgers/:id/savings/goals/:goalId`    | 204                                                  | 404 `not_found`                       |
| `DELETE /api/ledgers/:id/savings/goals/:goalId` | 204                                                  | 404 `not_found`, 409 `goal_not_empty` |

```ts
interface SavingsGoalDto {
  goalId: number;
  name: string;
  icon: string | null;
  startingEur: string;
}
interface SavingsGoalMonthDto extends SavingsGoalDto {
  balanceEur: string;
  addedEur: string;
}
// POST body. PUT takes the same fields, each optional with at least one given: a field left out stays as it is, so a
// rename can't write back an old starting amount (as categories' EditBody).
{
  name: string; /* trimmed, 1–40 */
  icon: CategoryIconKey | null;
  starting: string; /* EUR, AMOUNT_RE, ≥ 0 */
}
```

- `balanceEur`: starting amount + live entries dated up to the month's last day. `addedEur`: those dated in the month,
  without the starting amount. The app adds up the total itself, as Budget and Income do.
- `GET` uses one `LEFT JOIN savings_entries` with `entry_date < nextMonthStart(month)`, and
  `SUM(CASE WHEN entry_date >= monthStart(month) …)` for the month.
- `DELETE` counts every live entry whatever its date, so one dated tomorrow in the next month blocks it too. It sets
  `deleted_at`; the goal's row and entries stay.
- **Lock.** `PUT` and `DELETE` run in `withTransaction` with `lockLedger` as the first statement. Without it, an edit
  that sets a starting amount can land between the deletion's check and its write, and the money disappears with the
  goal; the drafted race test failed in 3 of 3 runs with `PUT`'s lock removed. 139b's add takes the same lock.
- A goal isn't month data, so no route here answers `month_ended`.

**App:** none. No app code changes, so there is no DTO mirror yet (139d adds it with its first caller).

**Reuses:** `lockLedger`, `withTransaction`, `MonthParams`, `monthStart`, `nextMonthStart`, `AMOUNT_RE`, `toCents`,
`centsToString`, `CATEGORY_ICONS`; in tests `makeUser`, `addMember`, `authHeader`, `badMonthReply`, `clearData`.

**New dependencies:** none.

## Version

Bump: minor — 1.32.2 → 1.33.0
Why: §8b's `minor` row, "new API route" and "additive migration". Nothing existing changes, and rollback keeps working.

138 and two patches merged first, up to 1.32.2. Before the push and again before the merge, check that both version files are above
`git show origin/main:package.json`, and that 022 is still free with
`git ls-tree --name-only origin/main apps/api/migrations/`.

## Slices

Line counts are from the draft. The test file grows slice by slice.

- [x] 0. Bump version to 1.33.0
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.33.0
- [x] 1. Add tables for savings goals and their entries (≈ 83 lines)
  - Files: apps/api/migrations/022_savings.sql, apps/api/test/helpers.ts, apps/api/test/savings.migration.int.test.ts
  - Change: the migration above, with a header comment saying that no total reads these tables; `savings_entries` and
    `savings_goals` join `DATA_TABLES`.
  - Tests: savings.migration.int.test.ts → both tables' columns, types and nullability; running the migrations again
    changes nothing; with `savings_entries` dropped and 022 unrecorded (what a crash halfway leaves), a re-run ends in
    the same columns.
- [x] 2. List a ledger's savings goals with their balances for a month (≈ 145 lines)
  - Files: apps/api/src/savings/routes.ts, apps/api/src/app.ts, apps/api/test/savings.int.test.ts
  - Change: `savingsRoutes` with the DTOs and `GET /savings?month=`, registered after `summaryRoutes`.
  - Tests: savings.int.test.ts, goals and entries stored with SQL → "adds up entries, carries them over, and leaves
    later and deleted ones out": €100 on 1 Oct, €50 on 31 Oct, €7 on 1 Nov and a deleted €900 read €0 in September,
    €150 (added €150) in October, €157 (added €7) in November, beside a goal that is only a €20 starting amount;
    missing and malformed month 400; another ledger's goals never listed; 401 and non-member 404.
- [x] 3. Create a savings goal (≈ 65 lines)
  - Files: apps/api/src/savings/routes.ts, apps/api/test/savings.int.test.ts
  - Change: `GoalBody` and `POST /savings/goals`.
  - Tests: the name is trimmed, `'500.5'` becomes `'500.50'`, and another member then lists it with that balance and
    €0.00 added; no icon and €0 work; missing or bad name, icon and starting amount are 400 and write nothing; 401;
    non-member 404.
- [x] 4. Edit a savings goal (≈ 50 lines)
  - Files: apps/api/src/savings/routes.ts, apps/api/src/ledgers/lock.ts (its comment), apps/api/test/savings.int.test.ts
  - Change: `PUT /savings/goals/:goalId`, under the ledger lock; `lockLedger`'s comment lists savings goals too.
  - Tests: a member edits the owner's goal and its balance follows the new starting amount; a
    name alone leaves the icon and starting amount; saving unchanged values is 204; the same bad bodies and `{}` 400;
    unknown, deleted and other ledger's goal 404 `not_found`; malformed id 400; 401; non-member 404.
- [x] 5. Delete a savings goal that holds no money (≈ 70 lines)
  - Files: apps/api/src/savings/routes.ts, apps/api/test/savings.int.test.ts
  - Change: `DELETE /savings/goals/:goalId`, the balance check and the soft delete under the ledger lock.
  - Tests: 409 `goal_not_empty` with a starting amount, and again with only a future entry; 204 at €0, then gone from
    the list, a second delete 404, and its row and entries still stored; "never deletes a goal that gets a starting
    amount at the same time": 10 rounds of `PUT` and `DELETE` at once end as 204 + 409 or 404 + 204, never both 204;
    unknown and other ledger's goal 404; 401; non-member 404.

## AC → evidence

Every AC and the part that finishes it. "API here" means this part proves the server's half.

| AC                                                          | Part                     | Evidence                                                                                                 |
| ----------------------------------------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------- |
| G1 create a goal; members see it, outsiders can't           | **139 API**, 139d        | slice 3's create test; slices 2–5's 401 and non-member 404 cases. 139d: the form, on web and iPhone      |
| G2 €100 + €50 is €150 and carries over                      | **139 API**, 139b, 139e  | slice 2's figures test, on stored entries. 139b: the same through the add route. 139e: on screen         |
| G7 one row component for goals and categories               | 139d                     | both tabs render it; Expenses' layout snapshot is the same before and after                              |
| G3 stepping back shows that month's end                     | **139 API**, 139d        | slice 2's figures test. 139d: the month switcher                                                         |
| G4 edit, delete, Undo an entry; an ended month is view-only | 139b, 139c, 139e         | 139b: add refused `month_ended`. 139c: edit, delete, restore. 139e: Undo, the read-only form             |
| G5 a goal with money can't be deleted, and the app says why | **139 API**, 139d        | slice 5's delete and race tests. 139d: the message                                                       |
| G6 savings change no figure elsewhere                       | 139b, 139e               | 139b (drafted, passes): income, categories, expenses, summary and balance replies equal before and after |
| P1 €300 "car" expense from a goal with €500                 | 139f, 139g               | 139f: integration test on both figures. 139g: on screen                                                  |
| P2 edit, delete, Undo leave the right balance               | 139f                     | integration tests per write, a category's removal and its restore included                               |
| P3 overspending is saved and shown short in words           | 139f, 139g               | 139f: a negative balance. 139g: "€20 short", with a unit test                                            |
| P4 an update without a goal keeps it                        | 139f                     | `PUT` without the field, from a session and from a write token                                           |
| P5 no extra steps without savings                           | 139g                     | manual: the form's steps compared with today's                                                           |
| S1 Left €500, Saved €200, Free €300                         | 139h, 139i               | 139h: summary test. 139i: unit test for Free                                                             |
| S2 "€300 used from savings"                                 | 139h, 139i               | the same, with €0 added and €300 used                                                                    |
| S3 Saved bars add up; Spent chart unchanged                 | 139h, 139i               | 139i: unit test for the bars, `spentBars`' tests untouched                                               |
| S4 savings alone isn't an empty period                      | 139i                     | `isEmptySummary` test                                                                                    |
| E1 seven tabs and Home fit                                  | 139d (tabs), 139e (Home) | screenshots at 375×667 and phone width; tab widths measured                                              |
| E2 VoiceOver, light and dark                                | 139d, 139e, 139g, 139i   | checked on iPhone in each                                                                                |
| E3 the demo builds, with no savings in it                   | 139d, 139e, 139g, 139i   | `check-builds`; manual in the demo                                                                       |

## Not doing (YAGNI)

- `usedEur`, and any rule for listing deleted goals: until 139f a goal is only at €0 when it holds nothing in any
  month, so a deleted one has no past figures yet.
- A total in the reply, `GET` for one goal (139b, with its entries), who created a goal, `updated_at`.
- Refusing two goals with the same name, an order of goals, Undo for a deleted goal: the brief asks for none.
- Any change to `expenses`, `summary`, `balances` or the connector.

## Risks

- Decimal text from worked-out columns (`starting_eur + COALESCE(SUM(…), 0)`) might not keep two decimals.
  Disproven in the draft; slice 2 asserts exact strings.
- A check and its write could be split by another request. Slice 5's race test covers it; it failed when I took the
  lock out.
- another branch merges first and takes 1.33.0 or 022: see Version. The number check runs before push and merge.
- Integration tests share one database and are skipped when `DATABASE_URL_TEST` isn't set, and this worktree has no
  `.env`. Export it first, and check that the run reports no skipped savings tests.

## Open questions

None is blocking: each has an assumption I planned with. The first three shape what this part builds.

- Not blocking — Does a starting amount count in months before the goal was created? — Assumed yes: it was saved
  before, and every month then reads "last month's balance + added − used" with no unexplained jump. The other choice
  (from the month of creation) needs a start column, so it is cheapest to decide now.
- Not blocking — Can a goal's name, icon and starting amount be changed later? The brief only says members "change"
  goals. — Assumed yes, at any time. A new starting amount moves the balance in ended months too.
- Not blocking — Is a starting amount EUR only, and may a goal have no icon? — Assumed yes to both: it has no date to
  take a rate from, and no icon shows the letter, as for categories.
- Not blocking, for 139b — Does a goal's page list all its entries, or the chosen month's? — Assumed all, newest
  first, as the brief reads.
- Not blocking, for 139f — What happens when a goal was deleted at €0 and an expense paid from it is then deleted or
  made smaller? — Assumed the goal comes back, holding that money. Refusing the change would also block a category's
  removal, for a reason that is hard to see.

## Later parts (outline; each brief is written after the previous part merges)

Each: base `main` after the previous part, its own minor bump, the next free migration number checked again.

**What 139's schema and contracts already allow for**

- `deleted_at` on both tables from the start, and every read filters it, so a release rolled back to this one never
  shows a deleted goal or counts a deleted entry.
- Balances are worked out at read time, so a new source of money out (139f) changes two queries and no stored data.
- `addedEur` never includes the starting amount, so Statistics can use the same rule.
- Later fields (`usedEur`, a deleted flag) are additions; an app newer than its API must cope without them.

**139b, API: add money and read a goal (~350 lines; the add route is drafted)**

- First a behaviour-preserving slice: `expenses/routes.ts`'s `price` closure moves to `rates/pricing.ts` as
  `priceAtDate(deps, req, reply, { date, amount, currency })`, since savings is its second domain; and
  `isPositiveAmount` goes to `money.ts`, for expenses, income and savings (the third copy of that check).
- `POST /savings/goals/:goalId/entries` `{ entryDate, note?, amount, currency }` → 201 entry. Order: body, ended month
  (409), price (400 `date_in_future`, 503 `rate_unavailable`), then one transaction: `lockLedger`, the goal is live
  (404), insert. The NBU call stays outside the lock. As the deletion takes the same lock, an entry either lands first
  and the deletion answers `goal_not_empty`, or the entry gets 404. Its race test copies slice 5's.
- `GET /savings/goals/:goalId` → the goal, its all-time `balanceEur` (the figure the deletion checks) and its entries.
- G6's test: five other reads equal before and after savings are added.

**139c, API: change entries (~260 lines)**

- `PUT` and `DELETE /savings/entries/:entryId`, `POST …/restore`, scoped through the goal's `ledger_id`. The entry's 404
  comes before `month_ended`, which checks both the old and the new date, as `PUT /expenses` does. An entry stays in its
  goal: moving money between goals is out of scope.
- Every write takes `lockLedger`. Restoring an entry whose goal was deleted meanwhile is 404 `not_found`.

**139d, App: the Savings tab and goals (~450 lines; may split at its own Gate A)**

- `TABS` gets `savings` between Expenses and Statistics, with a new icon in `Icon.tsx`. The demo has its own tab list,
  so it stays at four; `HomeCards` and `moneyCards` are shared with the demo and stay as they are.
- **Tab width.** The pill has 20pt margins: seven tabs get 47.9pt each at 375pt, and 40pt at 320pt. Expo SDK 58 needs iOS
  16.4, so the smallest iPhone is 375pt wide; 320pt remains only with Display Zoom and in a narrow browser. There the
  margins drop to 6pt, which gives exactly 44pt.
- **One row for both tabs (user, Gate A).** First a behaviour-preserving slice: the row inside `(tabs)/expenses.tsx`
  (card, `CategoryTile`, name, amount, optional bar and note, "+") becomes a shared component, and Expenses uses it
  unchanged. The goal row is its second caller, with the same styles and no progress bar, since a goal has no target.
- The goal form reuses `CategoryIconPicker`, `ModalFormScreen` and `TextField`. A goal's tile uses `CategoryTile` with
  a colour key from its id, so a rename keeps its colour. `goal_not_empty` becomes a sentence on the form.

**139e, App: a goal's page, the entry form and Home (~450 lines; may split)**

- The entry form reuses `DateChips`, `AmountFields`, `useRate`, `expenseLocked` and `setPendingUndo`.
- Home's cards don't scroll, and a seventh adds a fourth row, so Home gets a `ScrollView` that ends above the tab bar.
  The card is added in `(tabs)/index.tsx`, not in `moneyCards`, so the demo doesn't get it.

**139f, API: paying from savings (~350 lines)**

- Migration: a nullable `expenses.savings_goal_id` with a foreign key. The previous release names its columns in
  `INSERT` and `UPDATE`, so it keeps working and leaves the field alone.
- `savingsGoalId` on `ExpenseDto`; optional and nullable in the body. `PUT` without it keeps the goal, `null` clears it.
  A goal that isn't live is 400 `unknown_goal`, unless the expense already names it. The connector picks its own fields
  from the reply and sends no goal, so it needs no change.
- **Used** is summed in its own subquery. Joining expenses beside entries would multiply both sums.
- **Deleted goals.** Their past figures now exist: `GET /savings` also lists a deleted goal in a month where it had a
  balance, or in an ended month where money moved, with a flag so the app doesn't link it.
- **A deleted goal's balance can move again** through five writes: an expense's `PUT`, `DELETE` and restore, and a
  category's removal from a month and its restore (`removeFromMonth`, `restoreToMonth`), which delete and bring back
  that month's expenses in bulk. After each, in the same transaction, one statement clears `deleted_at` on this ledger's
  deleted goals whose balance isn't €0. The last two already hold the ledger lock; the expense writes have to take it.
- Rolled back past this part, a goal reads too high until the next deploy, because expenses aren't counted. No data is
  lost.

**139g, App: From savings (~200 lines)**

- One optional field, shown only when the ledger has a goal, starting on none, so adding an expense is unchanged.
- The demo renders the same expense form, and app code may not read the flavour. Its store answers an empty goal list,
  so the field never shows; new modules go through `check-builds --accept`.
- A negative balance reads "€20 short" in `danger`, on the tab, the goal's page and the field.

**139h, API: savings in the summary (~210 lines)**

- `savedEur` (added − used) in `totals` and in each month; `goals[]` with added, used and the balance at the period's
  end, deleted goals included. The queries live in `savings/`; `periodRows.ts`'s two functions, which the month balances
  share, don't change. The server sends no Free: it is Left − Saved, worked out in the app.

**139i, App: Statistics (~300 lines)**

- Saved or "Used from savings €300", and Free, in `TotalsCard`; the Spent / Saved switch; "By goal"; saved in "By month".
  `isEmptySummary` also looks at the goals. An API without these fields shows today's screen.

## Follow-ups

- None found.

## Deviations

- Slices 2–5: more test lines than drafted (the test file is 347 lines in all), mostly for bad bodies and access.
  The route file is 132, as planned.

## Consolidate

CONSOLIDATE: reused 0 · extracted 0 · left 3

- LEFT the name rule (1–40 characters, trimmed), also in categories and income: a one-line rule per domain, and each
  may change on its own.
- LEFT the amount ≥ 0 and nullable icon schemas, also private to `categories/routes.ts`: two copies in two domains,
  one line each, built on the shared `AMOUNT_RE` and `CATEGORY_ICONS`.
- LEFT the two balance queries in `savings/routes.ts`: the list's stops at the month's end, the deletion's counts every
  entry. 139b's all-time balance would be the third.
