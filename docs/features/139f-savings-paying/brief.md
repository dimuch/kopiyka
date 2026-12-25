# Savings, part 6: pay an expense from savings, in the API

Type: feature

## Why

This is part 6 of brief 139 (savings). Money can be saved for a goal, but not used: when the tyres are bought, the expense
goes in under "car" and the goal still says €300. The expense has to be able to name the goal it was paid from.

## What

API only; the app follows in 139g. The outline is in `git show d9837432:docs/features/139-savings/plan.md`, under "Later
parts" › 139f.

- **An expense can name a savings goal**, when it is added or edited. It keeps its category and counts as spent there as
  today.
- **A goal's balance goes down by it:** starting amount + money added − expenses paid from it. It is still worked out when
  read, never stored, so editing, deleting and restoring an expense always leaves it right.
- **The month's list of goals** also says what was used from each in the month, and **a goal's page** also lists the expenses
  paid from it.
- **Deleted goals keep their past:** a month's list still shows a deleted goal in months where it held or moved money, marked
  as deleted.

## Rules

- **A goal can go below zero.** Spending more than it holds is saved, and the balance is negative.
- **A goal can be deleted only at exactly €0**, over all months, as before; one below zero can't be.
- **A deleted goal comes back when money returns to it** (the user's decision in 139c): when an expense paid from it is
  deleted, made smaller, moved to another goal or restored, and its balance is no longer €0. The same goes for removing a
  category from a month, and bringing it back, with their expenses.
- **An update that doesn't mention a goal keeps the one the expense has**, so an older app and the Claude connector can't
  clear it without knowing. Clearing it is said outright.
- **Ended months are read-only**, as they are: their expenses can't change, so their goals can't either.
- **Nothing else moves:** Spent, budgets, income, the summary, and a month's Start and End are the same with and without a
  goal on an expense.

## Acceptance criteria

- [ ] A €300 expense in "car" paid from a goal with €500 shows €300 more spent in "car" and €200 left in the goal, in the
      month's list and in the goal itself.
- [ ] The month's list says €300 used in that month, and what was added is unchanged. The next month carries €200 over.
- [ ] Changing the expense's amount, date or goal, clearing its goal, deleting it and restoring it each leave the right
      balance in every goal involved.
- [ ] Removing a category from a month, and restoring it, moves the balance of the goals its expenses were paid from.
- [ ] An expense for more than the goal holds is saved, and the balance is negative.
- [ ] An expense can't name an unknown goal, one of another ledger or a deleted one. An expense that already names a goal
      deleted since can still be edited.
- [ ] An update without the field keeps the goal, from the app and from the connector's token; an explicit "none" clears it.
- [ ] A goal at €0 with expenses in it can be deleted, and past months still show it, marked as deleted. When one of its
      expenses is then deleted, the goal is back with that money.
- [ ] A goal below €0 can't be deleted.
- [ ] Changing an expense while its goal is being deleted never leaves a deleted goal with a balance other than €0.
- [ ] A goal's page lists the expenses paid from it, with their date, name, category and amounts.
- [ ] The summary, the month balances, budgets and the expense list's figures answer the same as for an expense without a
      goal.
- [ ] Existing expense, category and savings tests pass unchanged, apart from new fields in exact replies.

## Out of scope

- Any screen (139g), and savings in Statistics (139h, 139i).
- Naming a goal through the Claude connector: it keeps one, but can't set or see it.
- Splitting one expense between two goals, and moving money between goals.

## Notes

- An additive migration, the next free number. The previous release has to keep running on it.
- The expense writes take no ledger lock today; a goal's deletion does.
- An expense's amounts and its goal's entries are different rows: adding both up in one join would count them twice.
- `ENTRY_COLUMNS` and `toEntryDto` sit in a file with routes; move them if this part needs them too (139c's follow-up).
- An entry of a deleted goal can only be restored (139c); a goal deleted at €0 can now have live entries.
- The app's goal form finds its goal in the month's list, so a deleted goal there needs its mark from the start.
- Version: a minor bump, for a new field and an additive migration.

## Open questions

- None.
