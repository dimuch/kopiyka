# Savings, part 7: pay an expense from savings, in the app

Type: feature

## Why

This is part 7 of brief 139 (savings). Since 139f (v1.38.0) the API lets an expense name the savings goal it was paid from,
but the app can't say so, doesn't show what was used, and hides goals that were deleted in months where they held money.

## What

The app only; the API doesn't change. The outline is in `git show d9837432:docs/features/139-savings/plan.md`, under "Later
parts" › 139g.

- **"From savings" on the expense form:** an optional choice of one goal, starting on none, when adding and editing. The
  expense keeps its category. It shows only when the ledger has a goal, or when the expense already names one.
- **What was used**, on the Savings tab: the card and each goal's row say what was added and used in the month.
- **A goal's page** lists the expenses paid from it among its entries, by day, told apart from money added. Tapping one opens
  that expense.
- **"€20 short"** in words and in red, wherever a goal's balance is below €0.
- **Past months show goals deleted since**, when they held or moved money then: named as deleted, without a link or "+", and
  counted in that month's total.

## Rules

- Adding an expense without savings takes no more steps than today, and sends nothing new when nothing was chosen.
- An expense paid from a goal that was deleted since still names it, and can keep it, or be changed to another or none.
- Choosing a goal that holds less than the amount isn't blocked. The goal's balance is shown beside its name, so it can be seen.
- The choice isn't remembered for the next expense.

## Acceptance criteria

- [ ] A €300 expense in "car" paid from a goal with €500: the Expenses tab shows €300 more in "car", and the goal shows €200 on
      the tab, on its page and in Home's total.
- [ ] Editing the expense can change the goal, or set it to none; the balances follow. Deleting it and Undo do too.
- [ ] Adding an expense without choosing a goal takes the same taps as today, and the form looks as before in a ledger without
      goals.
- [ ] The form names the goal an expense was paid from, also when that goal is deleted, and in an ended month, read-only.
- [ ] A goal deleted while the form is open is said in words, and the choice can be corrected without losing what was typed.
- [ ] The Savings tab says what was used in the month, on the card and on each row that used any; with nothing used it looks as
      before.
- [ ] A goal below €0 reads "€20 short" in red on the tab and its page; the words alone carry the meaning.
- [ ] A goal's page lists entries and paid expenses together by day, newest first. An expense shows its name, its category and
      a minus amount, and opens the expense; Back returns to the page.
- [ ] A month before a goal's deletion still shows it, marked as deleted, and that month's total counts it. The current month
      doesn't show a goal deleted with nothing left and nothing moved in it.
- [ ] VoiceOver reads the choice with the goal's name and balance, and each used, short and deleted figure in words. Light and
      dark both work.
- [ ] The expense form's other behaviour (quick categories, names, dates, currencies, "Added…") is unchanged.
- [ ] The demo builds and works as before, with no From savings choice.

## Out of scope

- Statistics (139h, 139i), and the Claude connector.
- Remembering or suggesting a goal for a category, and splitting an expense between goals.
- Showing on the category page or the Expenses tab which expenses were paid from savings.

## Notes

- Nothing here is deployed on its own: the whole savings feature goes live together, after 139i.
- The API's contract is in 139f's plan and code: `savingsGoalId` on expenses, `usedEur` and `deletedGoals` in the month's list,
  `expenses` on a goal, and 400 `unknown_goal`. A `PUT` without the field keeps the goal; `null` clears it.
- The expense form and its data functions are shared with the demo, whose store answers in the API's place.
- From 139e's outcome: the total, Home's "Not set", the tab's rows and "No money added yet." take paid expenses and deleted goals
  into account.
- Version: a minor bump, for a new user action.

## Open questions

- None.
