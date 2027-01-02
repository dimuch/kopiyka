# Plan: Undo a category removal even above the month's income

Status: approved
Brief: ./brief.md
Branch: fix/undo-above-income
Base: origin/main (`1c96092e`, v1.48.0)

## Approach

Delete the income check from the two places that restore a category: the API's `restoreToMonth` and the demo's restore
route. The rest of each restore stays as it is, including the ledger lock and the order `month_ended`, `not_found`,
`name_taken`. A removal keeps its `category_budgets` row, so the planned amount comes back with the month's row. Budget
already shows Remaining below zero in the danger colour.

The Undo bar's over-income text goes too, because no server sends that refusal on a restore any more. Lagging versions:

- An old open tab or phone build with the new API never gets `over_income` here, so its text is just unused.
- The new app meets the old API only for the seconds between `deploy.sh` switching `current` and restarting the API. It
  then shows "Couldn’t undo" with Retry, and Retry works after the restart. The old text would have offered no Retry.

Alternative considered: keep the text in case of an old API. It lost because it would be dead code after the deploy, and
it is the worse answer during it.

## Contracts

- DB: none
- API: `POST /api/ledgers/:id/categories/:categoryId/months/:month/restore` → 204. Errors: 400 `invalid_request`, 401,
  404 `not_found`, 409 `month_ended`, 409 `name_taken`. It no longer answers 409 `over_income`. Its only client is the
  app (`data/categories.ts`); the MCP connector doesn't call it.
  `restoreToMonth` returns `'restored' | 'not_found' | 'name_taken'`.
- App: no type, hook or prop changes. `over_income` and `overIncomeText` stay for the category and income forms.
- Reuses: `restoreRefusedText` for the Undo bar; the test helpers `storeIncome`, `storePlan`, `planNovember`,
  `addNovember`, `addSpend`, `removedAt` (API), and `fixtureData`, `refusal`, `expenseIds` (demo)
- New dependencies: none

## Version

Bump: patch — 1.48.0 → 1.48.1
Why: §8b "Production changes, with no new capability": a bug fix. Undo exists today and is wrongly refused; no shipped
client loses anything, and there is no migration, so rollback stays possible.

## Slices

- [x] 0. Bump version to 1.48.1
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.48.1
- [x] 1. Let Undo bring a category back above the month's income (~105 lines)
  - Files: apps/api/src/categories/monthLists.ts, apps/api/src/categories/routes.ts,
    apps/api/test/categories.int.test.ts
  - Change: in `restoreToMonth`, remove the `checkIncome` call, the `category_budgets` join and `planned_eur` that only
    fed it, and `OverIncome` from the return type. Its JSDoc says that income isn't checked, on purpose (brief 151).
    In the route, remove the `overIncomeError` line. Both files still use these imports for edits and adds.
  - Tests, in `over-income rule (brief 060)`; 1 and 2 replace "refuses an Undo that brings a plan back above income,
    writing nothing", and fail before the fix:
    1. `it.each`: "restores a category, its amount and its expenses above income when …" the month has no income /
       another amount was raised / income was lowered since. Rent has €80 planned, a live expense, and one deleted on
       its own before the removal. After the Undo rent is listed, its plan is `80.00`, the live expense is back (200)
       and the other stays deleted (404). Setups: no income; income 100 and groceries raised to 50 after the removal;
       income 100 cut to 50 after it. The clock moves 5 minutes between deleting the single expense and removing rent,
       as in "brings back exactly what that removal took"; with equal stamps the Undo would restore both.
    2. "still refuses going further above income after such an Undo". Income 100, rent 80 and groceries 50, so 130 is
       planned. Each refusal is 409 `over_income`: groceries to 51 → `31.00`; add pets at 10 → `40.00`; income to 90 →
       `40.00`; delete the income → `130.00`. Then groceries to 40 → 204, and adding income 10 → 201. `storeIncome` returns the new
       `incomeId` for this, and income changes go through small `app.inject` calls.
    3. Rename "answers name_taken and month_ended before over_income on an Undo" to "still refuses an Undo above income
       when the name is taken or the month has ended, writing nothing". It also checks that `removedAt(rent)` is
       unchanged and an expense removed with rent stays deleted after each refusal.
- [x] 2. Let the demo's Undo ignore income too, and drop the Undo bar's income text (~60 lines)
  - Files: apps/mobile/src/demo/categoryRoutes.ts, apps/mobile/src/app/delete-category.tsx,
    apps/mobile/test/demoCategories.test.ts
  - Change: remove `refuseOverIncome` from the restore route, with a short comment why (brief 151). In
    `delete-category.tsx`, `refusedText` uses only `restoreRefusedText`; remove the `overIncomeText` import and the
    comment's second sentence. One commit, because the demo could still reach that text until its refusal goes.
  - Tests, replacing "refuses a restore that brings planned back above income":
    1. `it.each`: restores rent at `100.00` with expense 10 when the month has no income (`data.income = []`) / income
       was cut to 120 after the removal / food was raised to 120 after it (fixture income is 200).
    2. After the cut to 120 and the Undo, 150 is planned. 409 `over_income`: food to 51 → `31.00`; add Gym at 10 →
       `40.00`; income to 110 → `40.00`; delete the income → `150.00`. Food to 40 and adding income still work.
  - Verify: web at 390×844, against a throwaway database, then the demo build. In an open month planned above its
    income (copy last month's amounts into an empty month with no income):
    - Add an expense to a category with a planned amount, remove the category from Budget's form and press Undo within
      10 seconds. The bar closes with no refusal; the category, its amount and its expense are back.
    - Budget's Remaining is below zero in the danger colour.
    - Raising an amount still shows "Planned would exceed income by …".
    - The same Undo works after a removal that returns to Home.
  - Checked 2027-01-02 on web at 390×844, against a throwaway database: all of the above passes. In the demo, Undo above
    income was checked on a category without expenses. iPhone is left for the user.
- [x] 3. Update the backlog for Undo above income (~8 lines)
  - Files: docs/features/BACKLOG.md
  - Change: remove the follow-up "While a month is planned above its income, Undo of removing a category…" (149), and add
    151 with its version and folder under "In progress".
  - Verify: `yarn format:check`

## AC → evidence

| AC                                               | Evidence                                                                                                                        |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| 1. Undo with no income, or above it              | Slice 1 test 1 (no income); slice 2 web check (no refusal shows)                                                                |
| 2. Something changed before Undo                 | Slice 1 test 1 (amount raised, income lowered)                                                                                  |
| 3. Budget shows left to plan below zero          | Slice 2 web check, Remaining                                                                                                    |
| 4. An expense deleted on its own stays deleted   | Slice 1 test 1; existing "brings back exactly what that removal took" (API) and "restores exactly those…" (demo)                |
| 5. The rule holds for everything else afterwards | Slice 1 test 2; slice 2 test 2                                                                                                  |
| 6. Ended month or taken name: refused, no writes | Slice 1 test 3; existing "refuses a month that has ended in Kyiv, changing nothing"; existing demo `month_ended` / `name_taken` |
| 7. The demo does the same                        | Slice 2 tests 1 and 2; slice 2 demo check                                                                                       |

## Not doing (YAGNI)

- No edit to `income/limit.ts` or the demo's `incomeLimit.ts`. Their comments describe changes that ask the rule, and
  Undo stops asking. The exception is written at `restoreToMonth`, as 149 did at `copyPreviousMonth`.
- No edit to brief 060 or the outcomes of 060 and 149: they record what was decided then.
- No change to the confirmation text, or to how long the Undo bar stays.

## Risks

- Brief 150 is being drafted on the same income rule and may touch the same tests, demo route, BACKLOG and version.
  Whichever merges second rebases, keeps Undo free of any income check, and bumps the version again.

## Open questions

- Blocking: no — the brief says a taken name is refused "with its own message", but today the Undo bar shows the generic
  "Couldn’t undo" with Retry for `name_taken`. Assumption: that stays as it is, since Retry works once the name is free
  (brief 037) and no criterion asks for a new text.

## Follow-ups

- The Undo bar could say that another category now has the name, instead of "Couldn’t undo".

## Deviations

## Consolidate

Skipped: the branch adds no function, hook, component, route or query outside tests.
