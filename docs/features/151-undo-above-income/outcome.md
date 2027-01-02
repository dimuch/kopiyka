# Outcome: Undo a category removal even above the month's income

Brief: ./brief.md · Finished 2027-01-02

## PRs

- [#259](https://github.com/dimuch/kopiyka/pull/259) Undo a category removal even above the month's income — v1.48.1

## Decided

- Undo of a category removal never looks at income (user). This replaces one line of 060's rule; the rule stays for
  everything else.
- Accepted: removing a category, planning its money elsewhere and then pressing Undo leaves the month above its income.
- The Undo bar's "Planned would exceed income" text is gone, as no restore is refused over income any more.

## Left out

- Undo in an ended month, or when another category has the name: both stay refused.
- Undo for income items, and a longer Undo bar: not asked for.

## Follow-ups

- iPhone check from #259's test plan (Undo in a month above its income) — in BACKLOG.md
- Undo says only "Couldn’t undo" when another category has taken the name — in BACKLOG.md

Full plan: `git show 134e3149:docs/features/151-undo-above-income/plan.md`
