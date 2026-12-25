# Outcome: Savings, part 3: change, delete and restore an entry, in the API

Brief: ./brief.md · Finished 2026-12-25

## PRs

- [#227](https://github.com/dimuch/kopiyka/pull/227) Change, delete and restore savings entries in the API — v1.35.0

## Decided

- A deleted goal comes back when a deleted entry of it is restored (user, Gate A), at €0.00 too: nobody could reach the
  entry in a deleted goal. 139f follows the rule for expenses, by balance.
- One PR of about 685 changed lines, about 250 of them the entry routes' move to `savings/entryRoutes.ts` (Gate A).
- An edit takes the whole entry, as for an expense, because its price depends on date, amount and currency together. The
  last save wins.
- All three writes take the ledger lock a goal's deletion takes. An edit looks the entry up again under it, but not its
  month: only midnight on the 1st could change that answer.

## Left out

- Moving an entry to another goal, `GET` for one entry, and who changed an entry or when.
- A function that brings goals back: 139f has the second caller.

## Follow-ups

- Conventions §3's list of what an ended month locks names neither income nor savings entries — in BACKLOG.md
- For 139f: a goal can then be deleted at €0 with live entries, which can't be changed until the goal is back; and
  `ENTRY_COLUMNS` and `toEntryDto` move to a file without routes if it needs them too — in BACKLOG.md

Full plan: `git show 358bfaae:docs/features/139c-savings-entry-changes/plan.md`
