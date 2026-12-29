# Outcome: Expenses list: group the expenses by day

Brief: ./brief.md · Finished 2026-12-29

## PRs

- [#247](https://github.com/dimuch/kopiyka/pull/247) Group the Expenses list by day — v1.43.1

## Decided

- The list is grouped by day, with each day's total, and the rows show the ₴ amount instead of the date. It replaces 143's
  flat list, with no choice between the two (user, 2026-12-29).
- The headings look the same as on a category's page.
- `expenseDays` replaces `expenseRows`. It groups with `groupByDay`, then drops the expenses of unlisted categories and
  any day left empty, so the day totals always add up to Spent.
- Patch, not minor: the same list, laid out differently.

## Left out

- A shared day-heading component: two copies of a few lines. The goal page's heading has the year and no total.
- `SectionList`, and headings that stick or fold: not asked for.

## Follow-ups

- The iPhone checks in #247's test plan — in BACKLOG.md

Full plan: `git show 135d9394:docs/features/144-expenses-by-day/plan.md`
