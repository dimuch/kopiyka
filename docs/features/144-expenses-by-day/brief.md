# Expenses list: group the expenses by day

Type: feature

## Why

The List view on Expenses (brief 143) is one flat list, and every row repeats its date. With several expenses a day it's
hard to see where one day ends and the next begins, or what a day cost.

## What

- In List, the month's expenses are grouped by day, newest day first. Each day has a small heading with the day at the
  left and that day's total in € at the right, exactly as on a category's page ("FRI 25 DEC" … "€55.22").
- A row no longer shows its date. Under the name it has the category and the ₴ amount ("Groceries · ₴1,450"); an expense
  without a name shows its category's name, with only the ₴ amount under it.
- Everything else stays: the tile, the € amount, the order within a day, the "All expenses" heading with its count, the
  Categories view, opening an expense, and Undo.

## Acceptance criteria

- [ ] Given a month with expenses on N days, List shows N day headings, newest first, each with the total of its rows,
      and the totals add up to the card's Spent.
- [ ] Within a day the rows keep the order the API sends.
- [ ] A named row shows "category · ₴ amount" under the name; an unnamed one shows the category's name and the ₴ amount.
- [ ] After an edit, a delete or an Undo, the day's total follows, and a day with no expenses left has no heading.
- [ ] Day headings look the same as on a category's page, in light and dark, and fit at 320pt width.
- [ ] Screen reader: the day and its total are read before its rows, and each row is one stop with its name, category and
      both amounts.
- [ ] Works on the web at phone width, on iPhone, and in the demo.

## Out of scope

- A choice between the flat and the grouped list: grouping replaces it.
- Headings that stick to the top while scrolling, or fold their day.
- Changes to the category page or the API.

## Notes

- This is the "Grouped by day" option from brief 143's planning. The user first chose the flat list, then this one
  (2026-12-29).
- `groupByDay` and `dayLabel` already do this for the category page.

## Open questions

- None.
