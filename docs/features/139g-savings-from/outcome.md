# Outcome: Savings, part 7: pay an expense from savings, in the app

Brief: ./brief.md · Finished 2026-12-26

## PRs

- [#237](https://github.com/dimuch/kopiyka/pull/237) Pay an expense from savings in the app — v1.40.0

## Decided

- One PR of about 900 changed lines, as the user decided for each part of 139.
- "From savings" is one field between the amounts and Add, opening a sheet with the goals and their balances. Chips would have
  taken several rows. The sheet's frame is `BottomSheet`, moved out of the category sheet.
- Only a changed choice is sent (`changedGoal`), so an edit keeps a goal that was deleted since, or that another member set.
- On a 375×667 phone, in a ledger with goals, Add needs a short scroll. Below Add, the field would have been easy to miss.
- `useSavings` returns the whole month, so each screen decides what to do with deleted goals: totals count them, Home's "Not set"
  doesn't. A deleted goal's row has no link and no "+".
- From review: only the goal's name gives way on a narrow line, Home reloads savings after Undo, and a failed reload of the goals
  is said in words.

## Left out

- A page for a deleted goal, and red on Home's card: its words say "short".
- A warning when a goal holds less than the amount: the balance is beside its name.

## Follow-ups

- The iPhone and VoiceOver checks in #237's test plan — in BACKLOG.md

Full plan: `git show 2ff1796d:docs/features/139g-savings-from/plan.md`
