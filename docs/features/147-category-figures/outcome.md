# Outcome: Category page: Spent, Budgeted and Remaining

Brief: ./brief.md · Finished 2027-01-01

## PRs

- [#253](https://github.com/dimuch/kopiyka/pull/253) Category page: Spent, Budgeted and Remaining — v1.46.0

## Decided

- The card's "≈ ₴… at entry-day rates" line is gone, so it matches Expenses exactly (user). Each expense keeps its ₴ amount.
- Both cards use one `SpendingFigures` component, fed by the existing `spendingFigures`; the category page passes its one category.
- `sumCents` is EUR only now: the ₴ line was the only caller that summed UAH.

## Left out

- A progress bar, editing the plan from this page, and the plan in the top bar on scroll: not asked for.
- Budget's card keeps its own row: it starts with Income and is its own accessible card.

## Follow-ups

- iPhone and VoiceOver checks from #253's test plan — in BACKLOG.md
- At 320pt, three five-digit amounts with cents run about 10pt past the card's edge — in BACKLOG.md
- The `card` style on Expenses has no effect — in BACKLOG.md

Full plan: `git show 21716bfe:docs/features/147-category-figures/plan.md`
