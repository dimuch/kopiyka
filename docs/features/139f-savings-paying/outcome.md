# Outcome: Savings, part 6: pay an expense from savings, in the API

Brief: ./brief.md · Finished 2026-12-25

## PRs

- [#233](https://github.com/dimuch/kopiyka/pull/233) Pay an expense from a savings goal in the API — v1.38.0

## Decided

- One PR of about 710 changed lines, most of them tests (standing OK for this run).
- An edit without `savingsGoalId` keeps the goal, so installed apps and the connector can't clear it; `null` does.
- Deleted goals come in `deletedGoals`, apart from `goals`: apps up to 1.37.0 would show a flagged one as a goal to edit.
- Entries and expenses are stacked with `UNION ALL` and joined once (`GOAL_MOVES`), so neither counts twice.
- Every expense write takes the ledger lock. After each one that can return money, and after a category's removal or restore,
  `restoreGoalsWithMoney` brings back deleted goals whose balance isn't €0, below zero too.
- The demo's store gets the field in 139g, against conventions §2: nothing reads it before.

## Left out

- A page for a deleted goal, and naming a goal through the connector.
- Comparing the goal in the connector's repeat check: its calls never name one.

## Follow-ups

- An expense can land in a category removed from the month while its rate is fetched (older than this brief) — in BACKLOG.md
- Category removals in two ledgers at the same moment can deadlock (older than this brief) — in BACKLOG.md
- For 139g: `goalRefusedText` says a goal that can't be deleted "holds money", wrong below €0 — in BACKLOG.md

Full plan: `git show a5e6728f:docs/features/139f-savings-paying/plan.md`
