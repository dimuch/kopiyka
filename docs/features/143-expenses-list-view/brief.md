# Expenses: Categories / List switch, with a plain list of the month's expenses

Type: feature

## Why

The Expenses tab shows the month only by category. To see what was bought lately, or to find one expense without
remembering its category, you have to open the categories one by one.

## What

- At the right of the section heading, just above the rows, sit two icon buttons, like Chart / Table on Statistics:
  **Categories** and **List**. The active one is purple (`colors.accent`), the other grey (`colors.muted`). Tapping the
  inactive one switches the view; tapping the active one does nothing. The small caption ("spent of planned") moves
  under the heading. The top of the page (Home, month switcher, card) stays as it is, and the buttons scroll with the
  page.
- **Categories** is today's page, otherwise unchanged. The tab opens on it. The choice holds while the app is open, also
  when the month changes, and a fresh start is back on Categories.
- **List** shows the same Spent · Budgeted · Remaining card, then every expense of the month in one flat list, newest
  first, with no day headings or day totals. The heading over it reads "All expenses", with the count under it
  ("23 expenses").
- Each row shows the category's round tile (its icon or letter, in its colour), the expense's name, the category's name
  and the day under it ("Groceries · 25 Dec"), and the € amount on the right. An expense without a name shows its
  category's name instead, and only the day under it.
- Tapping a row opens that expense, as on a category's page: to edit it, or only to view it in an ended month.
- Deleting an expense opened from the list returns to the list, with the usual Undo bar.

## Acceptance criteria

- [ ] Expenses opens on Categories, which looks and works as today (order by drag, "+" on each row, progress bars),
      with the two icon buttons at the right of the "Categories" heading.
- [ ] Given a month with N expenses, when I tap List, then I see N rows, newest first, in the same order as the API
      sends them, and their amounts add up to the card's Spent.
- [ ] Each row has its category's tile, the name, "category · day" and the € amount; an unnamed expense shows the
      category's name once.
- [ ] Changing the month in List shows that month's expenses and stays in List.
- [ ] Tapping a row opens that expense; Back returns to the list, and an edit shows there at once.
- [ ] After deleting an expense from the list, the Undo bar shows on the list and Undo brings the row back.
- [ ] A month with a budget but no expenses says "No expenses in December." in List; a month with no budget shows
      the same empty state as Categories. Loading and errors look the same in both views.
- [ ] Screen reader: the buttons read "Categories view" and "List view" with which one is selected; each row is one
      stop with its name, category, day and amount.
- [ ] The heading, its caption and both buttons fit at 320pt width without overlapping, in both views.
- [ ] Works on the web at phone width, on iPhone, and in the demo.

## Out of scope

- Periods other than one month: the list follows the tab's month switcher.
- Search, filters, sorting, and grouping by day.
- Adding an expense from the list: "+" stays on the category rows.
- The UAH amount and who added the expense on a row; both views keep € only.
- Remembering the view between app starts.
- Any API change: the tab already loads the month's expenses and categories.

## Notes

- Screen: `apps/mobile/src/app/(tabs)/expenses.tsx`; the data comes from `useMonth`.
- The switch follows brief 134 (`statistics.tsx`); the row can follow `TileRow`.
- The Expenses tab has no Undo bar today; Budget, Savings and Home do (`useUndoOffer`).
- User's choices, 2026-12-27: a flat list, icon buttons, always opening on Categories. The buttons sit in the section heading,
  not beside the month: Home, the month and both buttons don't fit on one row at 320pt.

## Open questions

- None.
