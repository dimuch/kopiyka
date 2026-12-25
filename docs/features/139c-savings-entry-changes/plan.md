# Plan: Savings, part 3: change, delete and restore an entry, in the API

Status: approved <!-- draft → skeptic-approved → approved (by the user) -->
Brief: ./brief.md
Branch: feat/savings-entry-changes
Base: origin/main (322f21fa, version 1.34.0)

## Approach

The entry routes first move to their own file, with no change in behaviour. Then three routes on
`/savings/entries/:entryId`: `DELETE`, `PUT` and `POST …/restore`. No migration, and the app doesn't change.

**Order of refusals**, the same as for an expense without its category check: 400, then 404, then `month_ended`, then (edit
only) `date_in_future` and `rate_unavailable`. An edit checks both the stored date's month and the new one.

**The lock.** Every write takes `lockLedger`, as a goal's deletion does.

- `DELETE` and restore need no rate, so all their checks and the write are in one transaction under the lock.
- `PUT` fetches the rate before the lock. It looks the entry up before the fetch, so a 404 or 409 costs no NBU call, and
  again under the lock: the entry must still be live, in a live goal. That covers an entry or goal deleted meanwhile; one
  deleted and restored meanwhile is simply edited. The month isn't checked again: another edit can only have moved the entry
  to an open month, so only midnight on the 1st could change the answer. Adding an entry and editing an expense have the same
  gap.

**A restore always brings its goal back**, whatever the balance. If it did so only for a balance other than €0, a €0.00 entry
(₴0.01) would be restored into a goal nobody can see, where it can be neither edited, deleted nor restored again, and
Undo wouldn't bring back what was there. 139f needs the other form, "deleted goals whose balance isn't €0", because
deleting an expense also returns money. It adds that to the expense writes, probably in `savings/goals.ts`; this route stays
as it is. Nothing is built for it now.

**`PUT` takes the whole entry**, as for an expense and unlike a goal's edit. The price depends on date, amount and currency
together. With fields left out it would depend on stored values that another member can change during the fetch, and would
have to be worked out again under the lock. 139e's form holds all four fields and sends them all. A `note` left out is
saved as empty, as an expense's name is.

**Size: about 660 changed lines, measured; I suggest one PR.** 244 of them are the move, which
`git show --color-moved=dimmed-zebra --color-moved-ws=ignore-all-space` lets a reviewer skim. The other 416 are about 110 of
code and 305 of tests. I built and ran all of it in a scratch copy with a private MySQL: the full API suite, `tsc`, ESLint and
Prettier pass. If you want smaller PRs, slice 1 can ship first as a patch (1.34.1), leaving about 416 lines here.

Alternative considered: no split, which saves the 244 lines. `routes.ts` would end at about 320 lines, the longest route
file in the API (`expenses` has 281), and 139f changes the goal queries in it.

## Contracts

**DB:** none.

**API:** all with `preHandler: [app.requireAuth, app.requireLedger]`: 401 without a session, 404 `ledger_not_found` for a
non-member. A malformed id or body is 400 `invalid_request`.

| Route                                                    | Answers               | Errors, in order                                                                                                       |
| -------------------------------------------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `PUT /api/ledgers/:id/savings/entries/:entryId`          | 200 `SavingsEntryDto` | 404 `not_found`, 409 `month_ended`, 400 `date_in_future`, 503 `rate_unavailable`; 404 again if deleted during the rate |
| `DELETE /api/ledgers/:id/savings/entries/:entryId`       | 204                   | 404 `not_found`, 409 `month_ended`                                                                                     |
| `POST /api/ledgers/:id/savings/entries/:entryId/restore` | 200 `SavingsEntryDto` | 404 `not_found`, 409 `month_ended`                                                                                     |

- `PUT`'s body is 139b's `EntryBody`, unchanged: `{ entryDate, note?, amount, currency }`. `SavingsEntryDto` doesn't change.
- `not_found`: for `PUT` and `DELETE`, an entry that is unknown, another ledger's, deleted, or in a deleted goal. For a
  restore: unknown, another ledger's, or live. The 404 comes before `month_ended`, so another ledger's entry stays hidden.
- `PUT` writes the date, note, both amounts, rate and currency; never `goal_id`, `created_by` or `created_at`.

**Files after slice 1** (no module here imports from a `routes.ts`, so the shared parts get their own file):

| File                     | Holds                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------- |
| `savings/goals.ts`       | `SavingsGoalDto`, `SavingsGoalBalanceDto`, `GoalParams`, `toBalanceDto`, `loadGoal`, all exported       |
| `savings/entryRoutes.ts` | `SavingsEntryDto`, `EntryBody`, `toEntryDto` (exported), `savingsEntryRoutes` with 139b's `POST`        |
| `savings/routes.ts`      | the month list and the goal routes, `GET …/goals/:goalId` included; imports `loadGoal` and `toEntryDto` |

**New in `entryRoutes.ts`:**

```ts
// Shared with GET …/goals/:goalId, which has the same list written out today.
export const ENTRY_COLUMNS = 'entry_id, entry_date, note, amount_eur, amount_uah, entered_currency';

// Live, in a live goal; or with `deleted`, a soft-deleted one whatever became of its goal. Scoped by g.ledger_id.
async function loadEntry(
  db: Db | PoolConnection,
  ledgerId: number,
  entryId: number,
  deleted = false, // added in slice 4, as loadExpense has it
): Promise<SavingsEntryDto | null>;
```

```sql
-- Restore, after the lock and both checks
UPDATE savings_entries s JOIN savings_goals g ON g.goal_id = s.goal_id
   SET s.deleted_at = NULL, g.deleted_at = NULL
 WHERE s.entry_id = ?
```

**App:** none; the DTO mirror comes with its first caller (139e).

**Reuses:** `lockLedger`, `withTransaction`, `checkMonthOpen`, `monthEnded`, `monthOf`, `priceAtDate`, `EntryBody`; in tests
`storeGoal`, `storeEntry`, `makeUser`, `addMember`, `authHeader`.

**New dependencies:** none.

## Version

Bump: minor — 1.34.0 → 1.35.0
Why: §8b's `minor` row, "new API route". Everything that exists keeps working. 1.34.0 already leaves deleted entries out and
shows a goal whose `deleted_at` is cleared, so rollback is safe.

## Slices

Line counts are added + removed, from the draft.

- [x] 0. Bump version to 1.35.0
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.35.0
- [x] 1. Move the savings entry routes into their own file (244 lines, all moved but the imports and wiring)
  - Files: apps/api/src/savings/goals.ts, apps/api/src/savings/entryRoutes.ts, apps/api/src/savings/routes.ts,
    apps/api/src/app.ts
  - Change: the table above; `app.ts` registers `savingsEntryRoutes` after `savingsRoutes`. No SQL, message or order changes.
  - Tests: savings.int.test.ts and apiTokens.auth.int.test.ts pass unmodified.
- [x] 2. Delete a savings entry (119 lines: 44 of code)
  - Files: apps/api/src/savings/entryRoutes.ts, apps/api/src/savings/routes.ts, apps/api/test/savings.int.test.ts
  - Change: `EntryParams`, `ENTRY_COLUMNS`, `loadEntry` and the `DELETE` route, which sets `deleted_at` to `now()`.
  - Test helpers: `storedEntries()` (`SELECT *`, to show that a refusal changed nothing) and `whileGoalIsDeleted`, which
    takes a goal id and a function that sends a request. It holds the ledger lock on its own connection, sends the
    request, expects it still unanswered after 300 ms, marks the goal deleted and commits. That is the moment between a goal deletion's balance check and its write.
  - Tests:
    - A member deletes the owner's €100: the month list and the goal drop to `'7.00'`, the goal lists only the other
      entry, and the row stays with `deleted_at` set.
    - 404 for unknown, already deleted, a deleted goal's and another ledger's (dated in October, so a wrong order shows as
      409); 409 for 31 October; nothing changed; malformed id 400.
    - "waits for the deletion of its goal, and is then refused", with a €0.00 entry.
    - The five-reply test (nothing else moves) goes on through a deletion.
    - 401; non-member 404.
- [x] 3. Edit a savings entry (182 lines: 30 of code)
  - Files: apps/api/src/savings/entryRoutes.ts, apps/api/test/savings.int.test.ts
  - Change: the `PUT` route. In the tests, the add's table of bad bodies becomes `BAD_ENTRIES`, used by both.
  - Over 150 lines because the route can't land without its refusals, lock and second lookup, and their tests.
  - Tests:
    - A member lowers the owner's €100 to €60 beside a €7 entry: `'67.00'` in the list and in the goal, ₴ `'3028.98'`,
      the note trimmed, `goal_id` and `created_by` as before. Saving it unchanged is 200; a note left out is empty.
    - An entry of 1 December edited to 20 November and ₴1,000 at 50.6: `'19.76'`, added in November and no longer in
      December, rate stored as `'50.6000'`.
    - With a `fetchRate` that throws: an October entry kept in October or moved out of it, and a November one moved into it,
      are 409; 23 November is 400 `date_in_future`; 22 November is 503. Nothing changed.
    - `BAD_ENTRIES` are 400, with nothing changed; so are a missing amount and a missing date, since `PUT` takes the
      whole entry. The five-reply test goes on through an edit.
    - The same four 404s as in slice 2, with a `fetchRate` that throws, so no rate was asked for; malformed id 400.
    - "answers 404 when the entry is deleted while its rate is being fetched": the `fetchRate` stub deletes it.
    - "waits for the deletion of its goal, and is then refused", with a €0.00 entry. 401; non-member 404.
- [x] 4. Restore a deleted savings entry, and its goal with it (115 lines: 37 of code)
  - Files: apps/api/src/savings/entryRoutes.ts, apps/api/test/savings.int.test.ts
  - Change: `loadEntry`'s `deleted` and the restore route. The five-reply test goes on through a restore.
  - Tests:
    - ₴1,000 added, deleted by one member and restored by another: the reply, month list, goal and stored rows equal those
      from before, with `exchange_rates` emptied and a `fetchRate` that throws.
    - "brings back a goal deleted since", with €5.00 and with €0.00: the entry and then the goal are deleted through their
      routes; after the restore the list equals the one before, and another deleted goal stays deleted.
    - 404 for unknown, live and another ledger's; 409 for 31 October, and its deleted goal stays deleted; malformed id 400.
    - "waits for the deletion of its goal, and then brings it back". 401; non-member 404.

## AC → evidence

| AC                                                          | Evidence                                                                                                           |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| €100 to €60 lowers both balances by €40                     | slice 3's first test                                                                                               |
| Another open date: its month, its rate                      | slice 3's second test                                                                                              |
| Any member can, who added it stays; an outsider can't       | the first test of slices 2, 3 and 4 (each by another member); each slice's access test                             |
| Deleted leaves at once; restored exactly, without a rate    | slice 2's first test; slice 4's first test                                                                         |
| Ended month: none of the three, nor a move into it          | the 409 cases in slices 2, 3 and 4; the expense tests assert the same code                                         |
| An edit's bad input and missing rate leave the entry        | slice 3's `BAD_ENTRIES` and refusal tests                                                                          |
| Unknown, other ledger's, deleted, live (restore): not found | the 404 tests in slices 2, 3 and 4                                                                                 |
| A restore brings a deleted goal back with its money         | slice 4, "brings back a goal deleted since"                                                                        |
| Never money in a deleted goal                               | the three "waits for the deletion of its goal" tests, with 139's and 139b's race tests for the deletion's own lock |
| Nothing else moves                                          | the five-reply test, extended in slices 2, 3 and 4                                                                 |
| The connector can't change savings                          | apiTokens.auth.int.test.ts, unmodified: its read- and write-token tests go over every route the app registers      |

## Not doing (YAGNI)

- A shared "bring goals back" function, or the by-balance rule: 139f brings its second caller.
- `GET` for one entry, `updated_at`, who changed an entry, a goal id in the entry's reply.
- Refusing an edit when another member changed the entry first: the last one saved wins, as for an expense.
- Telling the caller that a restore brought the goal back: the app reloads the list and sees it.

## Risks

- **A lock test that passes without the lock.** Disproven in the draft: with one route's `lockLedger` removed, exactly that
  route's "waits" test failed, in 3 of 3 runs for each. With the lock it can't fail by timing, since the request can't
  answer while the test holds the lock.
  - The usual ten rounds of two requests at once are weaker here. Over 40 rounds the goal's deletion always came before the
    edit, so the other order was never tried.
  - An edit can only strand money through a €0.00 entry, since any other keeps the goal from being deleted. Hence the
    €0.00 entries. In a throwaway run of 40 rounds each through the real routes, no money was left in a deleted goal
    with the locks, and 77 to 79 goals had some without them.
  - `DELETE`'s lock protects no money yet: taking money out can't fill a deleted goal. It is there because the brief wants
    these changes one after the other, and 139f, where a balance can be €0 with an expense in it, needs it.
- **Other checks a test might not notice missing.** Each made a test fail when taken out of the draft: `PUT`'s second
  lookup, its check of the old month, and clearing the goal's `deleted_at`. Adding the `PUT` to the write-token allowlist
  fails the token test.
- Integration tests are skipped when `DATABASE_URL_TEST` isn't set, and this worktree has no `.env`. Export it, and check that
  no savings test is skipped. The shared `kopiyka_test` can be in use by another session.
- Another PR takes 1.35.0 first: compare with `git show origin/main:package.json` before the push and the merge.

## Open questions

- Settled at Gate A (user): one PR of about 660 lines (244 moved), not slice 1 first as its own patch PR: a second
  one costs another CI run and merge, and leaves this one over 400 anyway.

## Follow-ups

- Conventions §3's list of what an ended month locks still names neither income nor savings entries (already in the backlog).
- For 139f: a goal may then be deleted at €0 with live entries and expenses in it. By this brief's rule those entries can't be
  edited or deleted until an expense brings the goal back.

- For 139f: `routes.ts` takes `ENTRY_COLUMNS` and `toEntryDto` from `entryRoutes.ts`. If 139f needs them too, move them to a
  file that holds no routes.

## Deviations

- About 685 changed lines, against 660 drafted; the extra is tests.

## Consolidate

CONSOLIDATE: reused 0 · extracted 0 · left 3 (the plan's own slices already share `ENTRY_COLUMNS`, `loadEntry` and
`EntryBody`)

- LEFT "lock, look the entry up, check its month" in the deletion and the restore: two copies of three lines, one of a live
  entry and one of a deleted one. The edit's is different: it checks before the lock, and two dates.
- LEFT the one line that turns a refusal into 404 or 409, in both of those and a goal's deletion: each has its own codes, and
  a helper would be no shorter than the line.
- LEFT the insert's and the update's column lists: different statements with different columns.
