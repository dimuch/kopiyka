# Plan: Copy last month's planned amounts with its categories

Status: approved
Brief: ./brief.md
Branch: feat/copy-planned-amounts
Base: origin/main (`847328ad`)

## Approach

`copyPreviousMonth` already clears the target month and inserts last month's live categories in one transaction. It gets
one more statement, which copies `category_budgets` for exactly the categories it just listed. It never calls
`checkIncome`, so the copy above income needs no flag and no change to `income/limit.ts`. The demo's copy route does the
same, and the button's text changes.

Alternative considered: the app copies the amounts itself, one PATCH per category after the copy. Rejected: not all or
nothing, and the income rule would refuse the PATCHes.

## Contracts

- DB: none. A category without a `category_budgets` row last month gets none in the new month, which reads as `0.00`.
- API: `POST /api/ledgers/:id/months/:month/copy` keeps its path, empty body and 204. Errors are unchanged: 400
  `invalid_request`, 401, 404 non-member, 409 `month_ended` | `budget_exists` | `no_previous_budget`. It never answers
  `over_income`. Only the effect changes: last month's planned amounts come too.
- App: no type, hook or prop changes. Button label: `Copy December’s categories and amounts`.
- Reuses: `copyPreviousMonth`, `plannedKey` (demo); in tests `plan`, `copy`, `storeIncome`, `plannedIn`, `fixtureData`.
- New dependencies: none

## Version

Bump: minor — 1.47.0 → 1.48.0
Why: §8b "a new capability, and everything that exists keeps working": one press now also fills in the amounts. No route
or field changes and there is no migration, so rollback stays possible.

## Slices

- [x] 0. Bump version to 1.48.0
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.48.0
- [x] 1. Copy last month's planned amounts with its categories (~65 lines)
  - Files: apps/api/src/categories/monthLists.ts, apps/api/test/categories.int.test.ts
  - Change: after the `category_months` insert, in the same transaction, with params `[first, first, ledgerId, previous]`:

    ```sql
    INSERT INTO category_budgets (category_id, budget_month, planned_eur)
    SELECT b.category_id, ?, b.planned_eur
      FROM category_budgets b
      JOIN category_months m ON m.category_id = b.category_id AND m.list_month = ?
      JOIN categories c ON c.category_id = b.category_id
     WHERE c.ledger_id = ? AND b.budget_month = ?
    ```

    The join on the **new** month's rows is the filter: a category removed last month keeps its budget row there, but
    isn't in the new list. Rewrite the function's JSDoc: amounts come too (brief 149, replacing 036's €0), and the
    income rule is skipped on purpose.

  - Tests (`copy the previous month`; the source month is October, the target November):
    - Rewrite "sets up a month … at €0". October: eating_out planned 30.00 and then removed, rent 120.00. After the copy,
      November's list equals October's, rent is `120.00` and every other category `0.00`. `category_budgets` has one row
      for November (none for eating_out). October's rent is still `120.00`.
    - Change "starts a month whose categories were all removed afresh". October: gym 20.00. November, before the removal:
      income 25.00, gym 15.00, rent 10.00. After the copy gym is `20.00` and rent `0.00`. Replace the "starts at €0"
      comment.
    - New `it.each`, no income and income 100.00. October: rent 120.00, groceries 80.00. The copy answers 204 with both
      amounts. Raising rent to 120.01 is 409 with `overEur` `200.01` / `100.01`; lowering it to 110 is 204. Adding
      income 50 is 201, and raising groceries to 80.01 is still 409. Adding income 200 is 201, then groceries 90 is 204. Income is
      added with `app.inject` on `POST /months/:month/income`, as `storeIncome` writes raw SQL and returns no status.

- [x] 2. Copy planned amounts in the demo too (~35 lines)
  - Files: apps/mobile/src/demo/categoryRoutes.ts, apps/mobile/test/demoCategories.test.ts
  - Change: in the copy route's loop, when last month has an amount under `plannedKey`, set it for the new month.
    Replace the "every amount starts at €0" comment.
  - Tests: rewrite "copies last month’s names at €0" with `'1/2026-10'` set to 12000 (November's own is 10000): rent is
    `120.00`, old `0.00`. New: copying into 2026-12, which has no income, gives rent `100.00` and food `50.00`, and
    raising rent to 101 is refused with `overEur` `151.00`.
- [x] 3. Say that the Budget tab's copy brings the amounts (2 lines)
  - Files: apps/mobile/src/app/(tabs)/budget.tsx, apps/mobile/src/data/categories.ts
  - Change: the button's label, as in Contracts; the JSDoc of the app's `copyPreviousMonth` mentions the amounts
  - Verify: web at 402 and 375 wide, in an empty month after one with amounts:
    - The label reads well on two lines (see Risks).
    - With no income, one press gives every category its amount, and Remaining is below zero in the danger colour.
    - Adding income and lowering an amount save; a raise shows "Planned would exceed income by …".
    - The demo build does the same in next month, the empty one in its sample data. Then the button once on iPhone.
  - Checked 2027-01-02 on web, against a throwaway database: all of the above passes, in the app and (the copy) in the
    demo. January's label takes one line at 402 and two at 375; September's takes two at 375. iPhone is left for the user.

## AC → evidence

| AC                                                      | Evidence                                                             |
| ------------------------------------------------------- | -------------------------------------------------------------------- |
| Same categories, names and amounts; December unchanged  | Slice 1, rewritten "sets up a month"; existing "names the copy as …" |
| No planned amount → €0                                  | Same test: the other categories are `0.00`                           |
| A removed category and its amount aren't copied         | Same test: eating_out isn't listed and has no budget row             |
| Succeeds above income; Remaining below zero             | Slice 1 `it.each`; slice 3 check                                     |
| Afterwards income and lowering work, a raise is refused | Slice 1 `it.each`; slice 3 check                                     |
| All removed → December's amounts, not the old ones      | Slice 1, "starts a month … afresh"                                   |
| The three refusals stay                                 | Existing API tests in the same `describe`; demo `refuses with %s`    |
| Button mentions amounts; the demo copies them           | Slice 3 check; slice 2 tests                                         |

## Not doing (YAGNI)

- A confirmation or warning when the copy lands above income: Remaining already shows it.
- Any change to `income/limit.ts`, to Undo, or to the refusal texts.
- Editing briefs 033 and 036, which state the old €0 rule: they are history, and brief 149 says it replaces it.

## Risks

- **What the income rule does in a month left above income.** Checked by reading every `checkIncome` caller, running
  `overIncomeBy`, and running the demo store on such a month:

  | Action                                               | Result                                       |
  | ---------------------------------------------------- | -------------------------------------------- |
  | Add, raise or copy income                            | Works, even if the month stays above         |
  | Lower an amount, rename, remove a category           | Works                                        |
  | Add a category at €0                                 | Works                                        |
  | Add a category with an amount; raise any amount      | Refused, also when another was lowered first |
  | Lower or delete an income item, e.g. to fix a typo   | Refused until planned fits                   |
  | Undo the removal of a category with a planned amount | Refused (next point)                         |
  | Undo the removal of a €0 category                    | Works                                        |

- **A removal can't be undone while the month is above income.** The Undo bar shows the refusal without a Retry and then
  goes, and no other screen offers the restore. Adding the category again by name works at €0, but its removed expenses
  stay deleted. The confirmation still says "You can undo right after." The rule is 060's and the brief accepts it; the
  copy makes it common, mostly before the month's income is entered. See Open questions.
- The label is about 301pt wide in the app's font, and the button has 298pt at a 402pt screen (271 at 375), so December
  and September wrap. `Button` wraps centred by design, and two 20pt lines fit its 48pt height. Slice 3 checks it.
- Integration tests skip silently without `DATABASE_URL_TEST`, and this worktree has no `.env`. Slice 1 must show them
  run, not skipped.
- Nothing else depends on the €0 start. Savings and month balances never read planned amounts, the connector has no copy
  tool, and its summary only reads them. Home, Expenses, Statistics and the connector show the copied amounts at once.

## Open questions

- Not blocking — Should Undo of a removal be allowed while a month is above its income? Assumed no, as the brief leaves
  the rest of the rule alone. If yes, it is a small brief of its own, best done soon after this one.
- Not blocking — Is a two-line button fine? Assumed yes, since it names both things copied. A shorter
  `Copy December’s planned amounts` (253pt) fits on one line but doesn't mention the categories.

## Follow-ups

- Undo of a category removal above income (first open question), or at least a confirmation that doesn't promise Undo.

## Deviations

## Consolidate

- LEAVE: the copy's `INSERT … SELECT` into `category_budgets`. Its nearest twin, `storePlanned`, writes one category's
  amount; calling it per category would turn one statement into a loop.
- No other new function, hook, component, route or query.
