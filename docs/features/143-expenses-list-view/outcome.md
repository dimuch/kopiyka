# Outcome: Expenses: Categories / List switch, with a plain list of the month's expenses

Brief: ./brief.md · Finished 2026-12-27

## PRs

- [#245](https://github.com/dimuch/kopiyka/pull/245) Add a plain list of the month's expenses to the Expenses tab — v1.43.0

## Decided

- One flat list, newest first, without day headings. The tab always opens on Categories; the choice isn't remembered
  (user, 2026-12-27).
- The view buttons sit in the section heading, not beside the month: with Home they need a screen about 371pt wide. The
  category rows start about 22pt lower for it.
- An expense whose category isn't in the loaded month list is left out, as the category rows do, so the list always adds
  up to Spent.
- A view switch keeps the scroll position; a month change goes to the top.
- On the web `IconButton` sends `aria-pressed`, because `aria-selected` isn't valid on a button. Statistics' Chart / Table
  got it too, and the layout snapshot script records it.
- View and month taps are ignored while a category row is dragged: the page could stay unscrollable. The month arrows had
  this before; found in review.

## Left out

- A `FlatList`: it can't sit inside the page's scroll view. 200 rows switch in about 0.3 s in a browser on a Mac; not yet
  tried on an iPhone.
- A view-switch component shared with Statistics: two uses.
- Search, filters, "+" in the list and UAH on the rows: not asked for.

## Follow-ups

- The iPhone checks in #245's test plan — in BACKLOG.md
- `Chip` still sends `aria-selected` on the web — in BACKLOG.md
- `PillRadios` can't be pressed with Space in a browser — in BACKLOG.md
- "September" may be too wide for the month tabs' header at 320pt — in BACKLOG.md

Full plan: `git show f66829f8:docs/features/143-expenses-list-view/plan.md`
