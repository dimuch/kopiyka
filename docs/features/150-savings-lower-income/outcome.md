# Outcome: Money put into savings lowers the month's income and its End

Brief: ./brief.md · Finished 2027-01-02

## PRs

- [#260](https://github.com/dimuch/kopiyka/pull/260) Take money put into savings off a month's income and End — v1.49.0
- [#262](https://github.com/dimuch/kopiyka/pull/262) Show income after savings on Home, Income, Budget and Statistics — v1.50.0
- [#263](https://github.com/dimuch/kopiyka/pull/263) Hold a month's plan to its income after savings — v1.51.0

## Decided

- Income is what was earned less what was added to savings that month; Start → End is free money only (user). This replaces
  139's rule that saving never changes Left or End.
- An expense paid from savings counts as Spent but lowers neither End nor Left. A starting amount counts in no month.
- `savedRows` is the one definition of what was saved, and the API works out every figure; the app adds up none of them.
- `incomeEur`, `leftEur` and `savedEur` in the summary keep their meaning, because installed apps work out Free from them.
  The lowered figures have names of their own.
- Saving is never refused, even past the plan or before anything is earned: income then shows below zero (user).
- The plan limit compares with income after savings, and the refusal names that income.
- Statistics lost its Free line: Left is now the same figure.
- Undo of a removed category, planned for part 3, shipped first as brief 151 (#259).
- Imported months and Ends set by hand keep their numbers. An End set by hand that included savings has to be entered again.

## Left out

- What was earned in Statistics, and an explanation under Home's card or the year total.
- A "because of savings" reason in the refusal: the income it names is the one on screen.
- Changing or listing the Ends already set by hand.

## Follow-ups

- The iPhone and after-deploy checks in the test plans of #260, #262 and #263 — in BACKLOG.md
- Statistics' totals card shows only the net saved, so its figures don't add up at a glance — in BACKLOG.md

Full plan: `git show 691b245a:docs/features/150-savings-lower-income/plan.md`
