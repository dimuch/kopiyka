# Plan: Delete a savings goal that still has money

Status: approved
Brief: ./brief.md
Branch: feat/delete-savings-goal
Base: origin/main (009c8cf2, v1.43.1)

## Approach

One flag on the goal, `savings_goals.deleted_with_money`, and nothing else is written. A goal that is deleted **and** flagged
is "gone": every read leaves it out, and expenses answer `savingsGoalId: null` for it. Its entries and the expenses' stored
`savings_goal_id` stay as they are, so Undo only clears `deleted_at` and the flag, and everything that was live before is live
again. Entries deleted earlier keep their own stamp.

`DELETE …/goals/:goalId` still refuses a goal with money (`409 goal_not_empty`) unless the call says `?withMoney=true`, which
only the new warning screen sends. In the app, "Delete goal" makes the plain call first; a 409 opens the warning. So the
server alone decides whether there is money, also when another member has just added some.

Alternative considered: stamp the entries and clear the expenses' links, as `removeFromMonth` does with one `deleted_at`. It
lost: the starting amount has no row to stamp, a cleared link needs somewhere to be kept for Undo (so a migration anyway), and
Undo would have to skip expenses changed meanwhile.

### What the brief left to settle

- **With money or at €0:** the flag, set by the delete from the balance it reads under the lock. At exactly €0 it stays 0, even
  with `?withMoney=true`, so past figures stay.
- **The expenses' link:** hidden on read, never cleared. An expense edited, deleted, restored, or removed with its category
  between the delete and the Undo keeps its stored link, and the Undo counts it as it is by then. Only an edit that names
  another goal, or `null`, overwrites the link; that later choice wins over the Undo.
- **Coming back by itself:** `restoreGoalsWithMoney` skips gone goals, which covers expense writes and category
  removals/restores. Restoring an entry of a gone goal is a 404 too: only the goal's own Undo brings it back.
- **Concurrency:** delete and restore take `lockLedger` first, like every entry, goal and expense write. Whatever waited for
  the delete then finds the goal gone: an added or edited entry answers 404, an expense naming it `unknown_goal`.
- **Ended months:** neither the delete nor its Undo checks `monthEnded`. Entries on their own still do.
- **Old apps:** they never send `withMoney`, so they get today's 409 and its text. An old app shows a gone goal nowhere, since
  the API no longer sends it.

## Contracts

- DB: `024_savings_goal_deleted_with_money.sql` adds
  `savings_goals.deleted_with_money TINYINT(1) NOT NULL DEFAULT 0` after `deleted_at`, commented: 1 means its money left every
  month with it; only read while `deleted_at` is set. Checked in `information_schema` first, as 023 does, so it can run twice.
  - Deploy: additive with a default, and the API only starts after it. Goals deleted so far were at €0, so 0 is right.
  - Rollback: 1.43.1 names its columns and runs on it. It ignores the flag, so there a gone goal counts in past months again
    and comes back at the next expense change, as today. Nothing is lost. A goal that came back so has `deleted_at` NULL and
    a leftover 1, which is why "gone" needs both, and why every delete writes the flag. If 1.43.1 itself deletes
    such a goal at €0, its past figures stay hidden after the next upgrade; accepted.
- API:
  - `DELETE /api/ledgers/:id/savings/goals/:goalId?withMoney=true` → 204. `withMoney` is `z.stringbool().default(false)`.
    Errors: bad id or `withMoney` → 400; no session → 401; non-member → 404 `ledger_not_found`; unknown, deleted or another
    ledger's goal → 404 `not_found`; balance ≠ €0 without `withMoney` → 409 `goal_not_empty`.
  - `POST /api/ledgers/:id/savings/goals/:goalId/restore` → 204. Errors: 400, 401, 404 as above; a live goal → 404
    `not_found`. It takes any deleted goal, also one at €0: between the warning and the press, the balance can reach €0, and
    its Undo must still work.
  - No shape changes. `savingsGoalId` in an expense is null for a gone goal; `goals`, `deletedGoals` and `savedEur` leave gone
    goals out (`GET /savings`, `GET /summary`).
  - `PUT /expenses/:expenseId` without `savingsGoalId` keeps the **stored** link, now in SQL
    (`savings_goal_id = IF(?, ?, savings_goal_id)`, as the goal's icon does). Going through the DTO would write the hidden
    link away as null.
- App:
  - `data/savings.ts`: `deleteGoal(ledgerId, goalId, withMoney = false)`, `restoreGoal(ledgerId, goalId)`.
  - `data/goalForm.ts`: `deleteGoalWarning(goal)`, which takes the goal's `name` and `balanceEur` and returns
    `{ title: string; body: string }`.
  - `data/monthEnded.ts`: `NOTHING_TO_UNDO`, the text `restoreRefusedText` already has for `not_found`, as a constant.
  - Route `/delete-goal?goalId=4&month=2026-12`, a modal; `month` is only the way back.
  - `api/types.ts`: comments only (`savingsGoalId`, both `deletedGoals`).
- Reuses: `lockLedger`, `withTransaction`, `loadGoal`, `GOAL_MOVES`, `GoalParams`; `ModalFormScreen`, `GoalLoad`, `useGoal`,
  `Button`, `ErrorLine`, `useAnnouncedError`, `balanceText`, `goalRefusedText`, `setPendingUndo`, `usePushOnce`, `savingsTab`,
  `backOr`. The Savings tab already shows a pending Undo and reloads after it.
- New dependencies: none

## Version

Bump: minor — 1.43.1 → 1.44.0
Why: §8b "a new capability, and everything that exists keeps working": a new user action, a new route, an optional query
parameter and an additive migration. Old apps are refused as before, and the previous release runs on the schema.

## Slices

About 500 changed lines, half of them tests: over the 400 limit, see the first open question.

- [x] 0. Bump version to 1.44.0
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.44.0
- [x] 1. Record whether a savings goal was deleted with its money (~50 lines)
  - Files: apps/api/migrations/024_savings_goal_deleted_with_money.sql,
    apps/api/test/savingsGoalDeletedWithMoney.migration.int.test.ts
  - Change: the column above, with 023's `information_schema` check.
  - Tests: the new file, like 023's → column type, NOT NULL and default 0; a goal inserted without it gets 0; run again after
    its `schema_migrations` row is removed, the shape is the same and nothing fails.
- [x] 2. Leave a goal deleted with its money out of every figure (~140 lines)
  - Files: apps/api/src/savings/goals.ts, apps/api/src/savings/entryRoutes.ts, apps/api/src/expenses/routes.ts,
    apps/api/test/savings.int.test.ts
  - Change:
    - goals.ts: `export const GOAL_IS_GONE = '(g.deleted_at IS NOT NULL AND g.deleted_with_money)'`; `AND NOT ${GOAL_IS_GONE}`
      in `goalsInPeriod`, `savedRows` and `restoreGoalsWithMoney`. `loadGoal` already wants a live goal.
    - entryRoutes.ts: the same condition in `loadEntry`'s `deleted` branch.
    - expenses/routes.ts: `EXPENSE_COLUMNS` reads the goal through a subquery on `savings_goals g` by primary key with
      `NOT ${GOAL_IS_GONE}`, still named `savings_goal_id`, which covers all its readers. `PUT`
      passes `input.savingsGoalId ?? null` to both `canPayFrom` calls and keeps the stored link in SQL when it's left out.
      Update the `savingsGoalId` comment.
    - Comments that go stale with it: on `loadEntry`, the entry's restore route, `savedRows` and `restoreGoalsWithMoney` (and,
      in slice 4, on the app's `restoreEntry`).
  - Tests (savings.int.test.ts, with the flag set by SQL; `whileGoalIsDeleted` gets a `withMoney` option):
    - a gone goal with a starting amount, an October entry and an October expense is in neither list and not in `savedEur`, in
      October, November and a period over both; a €0-deleted goal beside it still is;
    - its expense answers `savingsGoalId: null` in the list, alone, and after an edit, with the same amount, category and date;
    - the goal stays deleted after its expense is edited, deleted, restored, and removed and restored with its category, and the
      stored `savings_goal_id` is still there after each;
    - an edit naming the gone goal → 400 `unknown_goal`; one sending `null` clears the stored link;
    - restoring an earlier deleted entry of it → 404, and the goal stays deleted;
    - an expense deletion that waited for the goal's deletion doesn't bring it back;
    - a live goal with a leftover flag is listed as usual.
- [x] 3. Delete a savings goal with its money, and bring it back, in the API (~135 lines)
  - Files: apps/api/src/savings/routes.ts, apps/api/test/savings.int.test.ts
  - Change: `withMoney` on the delete, which writes `deleted_at` and `deleted_with_money = <balance ≠ 0>`; the restore route,
    one
    `UPDATE … SET deleted_at = NULL, deleted_with_money = 0 WHERE goal_id = ? AND ledger_id = ? AND deleted_at IS NOT NULL`
    under the lock, 404 unless one row matched. Correct the comments on `savingsRoutes` and on the delete: an ended month locks
    its entries, and deleting a whole goal is the exception.
  - Tests: today's `DELETE` tests stay as they are (the old app's call). New ones:
    - €100 added in October, deleted in November by the other member with `withMoney`: no month lists it, its page is a 404;
      restore gives back the same `GET /savings` answers for September–December, the same page and the expense's link, and an
      entry deleted earlier stays deleted;
    - the same for a goal with only a starting amount, and for one at −€0.01;
    - at €0 with `withMoney`: October still shows it in `deletedGoals`; its restore works;
    - an expense edited to €260 between the delete and the restore counts as €260 after it;
    - extend "changes no figure of income, budgets, expenses, the summary or the month balances" with a delete and a restore;
    - `withMoney=true` racing an added entry: 204 with 201 or 404, and the goal is deleted either way;
    - errors: `withMoney=maybe` 400; restore's 400, 401, non-member 404, and 404 for an unknown, a live and another ledger's
      goal;
      the delete's 404s also with `withMoney`, writing nothing.
- [x] 4. Say what deleting a savings goal with money removes (~60 lines)
  - Files: apps/mobile/src/data/savings.ts, apps/mobile/src/data/goalForm.ts, apps/mobile/src/data/monthEnded.ts,
    apps/mobile/src/api/types.ts, apps/mobile/test/goalForm.test.ts
  - Change: the functions, constant and comments in Contracts. Warning: title `Delete “Vacation”?`; body `It holds €100.` (or
    `It’s €20 short.`), then "The goal and the money added to it disappear from every month, ended ones too.
    Expenses paid from it stay, but no longer name it. You can undo right after." `goalRefusedText` keeps its 409 text: an
    older API still answers it.
  - Tests: goalForm.test.ts → `deleteGoalWarning` at €100, €100.50, −€20 and €0.
- [x] 5. Delete a savings goal that still has money (~105 lines)
  - Files: apps/mobile/src/app/delete-goal.tsx (new), apps/mobile/src/app/goal-form.tsx, apps/mobile/src/app/_layout.tsx,
    apps/mobile/src/app/(tabs)/savings.tsx (comment), apps/mobile/scripts/buildCheck.mts, apps/mobile/test/buildCheck.test.ts
  - Change:
    - delete-goal.tsx: `ModalFormScreen` titled "Delete goal", `useGoal` and `GoalLoad`, then the warning and one `danger`
      button, "Delete goal". On success: `setPendingUndo` with "Deleted “Vacation”", `restoreGoal`, and `NOTHING_TO_UNDO` for a
      `not_found`, then `router.dismissTo(savingsTab(month))`. On failure: `goalRefusedText(code)`, else "Couldn’t delete.
      Check your connection and try again."; `not_found` takes the button away. In-flight guard as in `delete-category.tsx`.
    - goal-form.tsx: pass `month` down; in `run`'s `catch`, `goal_not_empty` pushes `/delete-goal` with `usePushOnce` and
      unlocks the form, instead of showing an error. Only a delete gets that code. Update `remove`'s comment.
    - `_layout.tsx`: the modal, beside `goal-form`. buildCheck: add the screen to `BANNED_IN_DEMO`, beside `goal-form`.
  - Tests: buildCheck.test.ts → the new path is banned. | Verify: web at 390px, then iPhone, with the local API:
    1. a goal with €100 in an ended month → Delete goal → the warning names it and €100; Back, and Back again: nothing changed;
    2. confirm → Savings tab with the Undo bar; the goal is gone from that month, the ended month, Home's card and Statistics;
    3. its expense has the same amount, category and date, and "From savings" says None;
    4. Undo → goal, balance and the expense's goal are back; let the bar time out after another delete: it stays gone;
    5. a goal at €0 → goes at once, no warning, no Undo bar; a goal below €0 → "It’s €20 short.";
    6. offline → an error in words, and a second press works once online; on iPhone, the two modals close together.
    - Done on web at 390px on 2027-01-01: 1–6, with the link's return after Undo (4) checked by the API tests. Not done: iPhone.
- [x] 6. Name savings in the ended-month rule (~12 lines)
  - Files: .claude/skills/kopiyka-conventions/SKILL.md, .github/skills/kopiyka-conventions/SKILL.md (by `yarn skills:build`),
    docs/features/BACKLOG.md
  - Change: §3 "An ended month is read-only" gains: a savings entry dated there refuses changes too (brief 139c); the one
    exception is deleting a whole goal, and its Undo, which move Saved and Free in ended months but never Spent, Left, Start or
    End (brief 145). Drop BACKLOG's 139b line that asks for the first half.
  - Verify: `yarn skills:check`, `yarn format:check`.

## AC → evidence

| AC                                               | Evidence                                                                                    |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| €100 in an ended month goes from every month     | Slice 3 "€100 added in October…"; slice 2 lists and `savedEur`; slice 5 checks 1–2          |
| The warning shows name and balance; Back is safe | goalForm.test.ts `deleteGoalWarning`; today's 409 tests (nothing written); slice 5 check 1  |
| Only a starting amount, and below €0             | Slice 3 "the same for a goal with only a starting amount, and for one at −€0.01"            |
| The expense stays, without "From savings"        | Slice 2 `savingsGoalId: null` in the list, alone and after an edit; slice 5 check 3         |
| Undo brings it all back                          | Slice 3 restore tests (four months, page, link, earlier-deleted entry); slice 5 check 4     |
| Later expense changes never bring it back        | Slice 2 edit, delete, restore, category removal and restore, and the waiting deletion       |
| No change to Spent, Left, Start, End             | Slice 3, the extended "changes no figure…" test; Saved changes in slice 2's `savedEur` test |
| A goal at €0 is deleted as before                | Today's €0 tests, unchanged; slice 3 "at €0 with `withMoney`"; slice 5 check 5              |
| An older app is still refused                    | Today's "refuses a goal…" tests, which send no `withMoney`, pass unchanged                  |
| Another ledger's goal is safe                    | Today's delete 404 test, also with `withMoney`; slice 3 restore 404s                        |

## Not doing (YAGNI)

- A list of deleted goals, or an Undo after the bar is gone.
- Undo for a goal deleted at €0 in the app: the brief keeps it as today.
- Comparing the balance the warning showed with the one deleted: if a member adds money in between, it goes too, and Undo
  brings it back. Removing a category works the same.
- Showing that an expense was once paid from a deleted goal.
- The demo: it has no savings.

## Risks

- An expense read that skips `EXPENSE_COLUMNS` would still show the link — disproven by slice 2: a search for
  `savings_goal_id` in `apps/api/src` finds only `GOAL_MOVES`, the goal's own page (a 404 once gone), and the expense writes.
- An edit could lose the hidden link, so Undo would bring back a wrong balance — slice 2 checks the stored column after each
  kind of change.
- On iPhone, a modal over a modal might not close in one step — `category-form` → `delete-category` already does it; slice 5
  check 6.

## Open questions

- Blocking? no — About 500 lines is over the 400 limit: one PR or two? — Assumed one: the API half alone gives users nothing. If
  two, cut after slice 3: API 1.44.0, then app and docs 1.45.0.
- Blocking? no — Another member deleted one entry, still sees its Undo bar, and the goal is then deleted with its money. Does
  that
  entry's Undo bring the goal back, as it does for a goal deleted at €0? — Assumed no: it says "Already restored or deleted —
  nothing to undo.", and only the goal's own Undo brings it back.

## Follow-ups

- None.

## Deviations

- Slice 1: `savings.migration.int.test.ts` lists the goals table's columns exactly, so it gains the new one.

## Consolidate

- `delete-goal.tsx` — LEAVE. Its twin `delete-category.tsx` shares the in-flight guard, but the warning, the API call, the
  refusals, the Undo text and the way back all differ; the frame, loading and error line are already shared components.
- `deleteGoalWarning` — LEAVE. `removeWarning` is about a month and a count of expenses; no sentence but the last is shared.
- `GOAL_IS_GONE` and the goal's restore route — no twin: an entry's restore also checks its month and returns the entry.
