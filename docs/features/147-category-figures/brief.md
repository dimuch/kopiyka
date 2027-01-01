# Category page: Spent, Budgeted and Remaining

Type: feature

## Why

A category's page shows only what was spent. To see the category's plan and what is left of it, you have to go back to
Expenses and find its row.

## What

- The card on a category's page shows three figures for that category in that month: Spent at the left, Budgeted in the
  centre, Remaining at the right. It looks the same as the card on Expenses.
- Remaining is Budgeted − Spent. When more was spent than planned it is negative and red, as on Expenses.
- The "≈ ₴… at entry-day rates" line is removed from the card. Each expense keeps its own ₴ amount.
- Everything else on the page stays: the title row, the expenses by day, "+", the ⋯ menu, Undo, and the name and spent
  amount that appear in the top bar on scroll.

## Acceptance criteria

- [ ] Given a category with €650 planned and €650 spent, the card shows Spent €650, Budgeted €650, Remaining €0.
- [ ] Given more spent than planned, Remaining is negative and in the danger colour.
- [ ] Given a €0 plan, Budgeted shows €0 and Remaining is €0 minus what was spent.
- [ ] Given a category with no expenses in the month, Spent is €0 and Remaining equals Budgeted.
- [ ] An ended month shows the same card, with that month's plan.
- [ ] After an expense is added, edited, deleted or restored with Undo, Spent and Remaining follow.
- [ ] The card has no ₴ line; the expense rows still show their ₴ amounts.
- [ ] The card looks the same as on Expenses, in light and dark, and fits at 320pt width.
- [ ] Screen reader: the card is one stop that reads all three figures with their names.
- [ ] Works on the web at phone width, on iPhone, and in the demo.

## Out of scope

- A progress bar on the category page.
- Editing the plan from this page.
- Showing the plan in the top bar on scroll.
- Changes to the Expenses tab, the API or the database.

## Notes

- The user chose to remove the ₴ line (2027-01-01).
- The page already loads the category's `plannedEur`. `FigureRow` and `spendingFigures` already do this for the Expenses
  card.

## Open questions

- None.
