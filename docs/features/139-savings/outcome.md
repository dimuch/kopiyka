# Outcome: Savings: goals on their own tab, spending from them, and Statistics

Brief: ./brief.md · Finished 2026-12-25 (part 1 of 9: goals in the API)

## PRs

- [#223](https://github.com/dimuch/kopiyka/pull/223) Savings goals in the API — v1.33.0

## Decided

- At Gate A the brief (about 3,000 lines) was split into nine parts, each its own brief, PR and minor bump: 139 (goals),
  139b (add money) and 139c (change entries) in the API, 139d and 139e in the app, 139f and 139g for paying from
  savings, 139h and 139i for Statistics. Their outlines are in the plan's "Later parts" (last line).
- A goal's row on the Savings tab is one shared component with a category's row on Expenses, with the same styles
  (user, for 139d).
- Balances are worked out when read, never stored. A deleted goal keeps its row and entries for past figures.
- A starting amount is EUR only and counts in every month, also before the goal was made; changing it moves past months.
- An edit leaves out what it doesn't change, so a rename can't write back an old starting amount.
- Editing and deleting a goal take the ledger lock, so a goal can't be deleted while it gets a starting amount.

## Left out

- Goals with the same name are allowed, goals have no order of their own, and deleting one has no Undo: the brief asks
  for none.
- The amount used and listing deleted goals: nothing can be used before 139f.

## Follow-ups

- Parts 139b–139i — in BACKLOG.md
- In 139c, settle one rule for bringing back an entry whose goal was deleted meanwhile, and for a deleted goal whose
  expense changes (139f): the outline refuses the first and brings the goal back in the second — in BACKLOG.md

Full plan: `git show d9837432:docs/features/139-savings/plan.md`
