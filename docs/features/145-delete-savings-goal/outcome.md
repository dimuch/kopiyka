# Outcome: Delete a savings goal that still has money

Brief: ./brief.md · Finished 2027-01-01

## PRs

- [#249](https://github.com/dimuch/kopiyka/pull/249) Delete a savings goal that still has money — v1.44.0

## Decided

- Deleting a goal with money takes it out of every month, ended ones too (user): members manage their own savings. It
  replaces 139's "only at €0", and is the one exception to ended months being read-only. Spent, Left, Start and End never change.
- One flag, `savings_goals.deleted_with_money` (migration 024), and nothing else is written: reads leave the goal out, while its
  entries and its expenses' stored links stay. So Undo is exact, and counts an expense changed meanwhile as it is by then.
- The server alone decides whether there is money. The app's first call is the old one, and its `409 goal_not_empty` opens the
  warning; only the warning sends `withMoney=true`. Installed apps, which have no warning, stay refused.
- Only the goal's own Undo brings it back: no expense change does, nor another member's Undo of one of its entries.
- At exactly €0 a goal is deleted as before, and its past figures stay: it was used up, not a mistake.
- One PR of about 840 added lines, 300 of them tests and 270 the brief and plan (Gate A).

## Left out

- Changing or deleting a single entry of an ended month: offered with the brief, not asked for.
- Undo after the bar is gone, and a list of deleted goals.
- Comparing the balance in the warning with the one deleted: money added in between goes too, and Undo brings it back.

## Follow-ups

- The iPhone check in #249's test plan: the two modals close together, and Undo — in BACKLOG.md

Full plan: `git show 0ce26719:docs/features/145-delete-savings-goal/plan.md`
