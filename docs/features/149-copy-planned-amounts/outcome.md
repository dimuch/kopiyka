# Outcome: Budget: copy last month's planned amounts with its categories

Brief: ./brief.md · Finished 2027-01-02

## PRs

- [#257](https://github.com/dimuch/kopiyka/pull/257) Budget: copy last month's planned amounts with its categories — v1.48.0

## Decided

- One button copies the categories and their amounts; there is no "categories only" copy (user).
- The copy works even above the new month's income: an exception to 060's rule, for the copy only (user). Raising an amount
  afterwards is still refused.
- Only a month without categories can be copied into, as before (user).
- This replaces 036's rule that a copy starts every amount at €0.
- The amounts are copied in the same transaction as the categories, so a copy is all or nothing.

## Left out

- A warning when the copy lands above income: Remaining already shows it, below zero and in red.
- Any change to Undo or to the rest of the income rule: the brief left them alone.

## Follow-ups

- iPhone check from #257's test plan (the button and its label in an empty month) — in BACKLOG.md
- Undo of removing a category with a planned amount is refused while the month is above its income — in BACKLOG.md

Full plan: `git show 957dae1b:docs/features/149-copy-planned-amounts/plan.md`
