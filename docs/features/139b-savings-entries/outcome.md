# Outcome: Savings, part 2: add money to a goal, in the API

Brief: ./brief.md · Finished 2026-12-25

## PRs

- [#225](https://github.com/dimuch/kopiyka/pull/225) Add money to a savings goal in the API — v1.34.0

## Decided

- One PR of about 485 changed lines, a little over the limit (Gate A); the extra is mostly tests.
- A UAH amount worth under half a cent is saved as €0.00, as for an expense. A goal holding only such entries counts as
  empty and can be deleted (Gate A).
- An unknown goal is refused before the ended month and the NBU call, as `PUT /expenses/:expenseId` does; 139's outline
  had it last. The goal is looked up again under the ledger lock, which its deletion takes too.
- Pricing at a date's rate moved to `rates/pricing.ts`, and `isPositiveAmount` to `money.ts`; expenses behave as before.
- `loadGoal` gives the all-time balance to a goal's page, the deletion and the add. The month list keeps its own query.

## Left out

- The rate and who added an entry in the replies: stored, but nothing shows them yet.
- One month's entries, paging, and `GET` for one entry: no criterion asks for them.
- A second file for the entry routes: `savings/routes.ts` is 222 lines; 139c adds more routes and is the place to split.

## Follow-ups

- Conventions §3's list of what an ended month locks names neither income nor savings entries — in BACKLOG.md

Full plan: `git show 239b6571:docs/features/139b-savings-entries/plan.md`
