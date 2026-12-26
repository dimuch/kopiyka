# Outcome: Savings, part 8: savings in the period summary, in the API

Brief: ./brief.md · Finished 2026-12-26

## PRs

- [#235](https://github.com/dimuch/kopiyka/pull/235) Say what was saved in the period summary — v1.39.0

## Decided

- It shipped before 139g, which it doesn't depend on.
- The month's list and the summary read goals with one query, `goalsInPeriod`, so a one-month period can't disagree with
  `GET /savings`. It ends at the last day of the last month, which also fixed a 500 for `GET /savings?month=9999-12`.
- `goals` holds every live goal, also one with nothing moved. Deleted goals come apart in `deletedGoals`, as in 139f.
- `savedEur` is added − used, over deleted goals too, and may be negative. Left stays income − spent.

## Left out

- "Free" in the reply: it is left − saved, worked out by the app.
- Saved per goal and month, and per category: no screen asks for them.
- One transaction around the summary's reads: a write between two of them can make one reply disagree with itself, as income and
  spent already can.

## Follow-ups

- For 139i: a period had savings when a goal in either list has something added or used; `savedEur` alone can be `0.00` — in
  BACKLOG.md

Full plan: `git show 5d22b0ad:docs/features/139h-savings-summary/plan.md`
