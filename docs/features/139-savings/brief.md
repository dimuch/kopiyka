# Savings: goals on their own tab, spending from them, and Statistics

Type: feature

## Why

Kopiyka shows what came in, what was planned and what was spent, but not what was set aside. Money saved for a vacation
or an emergency fund looks the same as money that is free to spend.

## What

Savings are a label on money the ledger still has. Saving isn't spending: it never changes Spent, Left, or a month's
Start and End.

### Goals and the Savings tab

- A **savings goal** has a name, an icon and, optionally, a starting amount for money saved before it was in the app.
  Goals belong to the ledger, so every member sees and changes them. They are separate from budget categories and
  aren't tied to a month.
- **Adding money** to a goal takes an amount in EUR or UAH, a date and an optional note, like adding an expense.
- A new **Savings** tab has a month switcher. For the chosen month it shows the total saved by the end of that month,
  and each goal with its balance and what was added and used in the month.
- A goal's row reuses the row a category has on the Expenses tab, with the same styles: card, tile, name, amount and "+".
- Opening a goal lists its entries: money added, and the expenses paid from it.
- Home gets a Savings card with the total saved now.

### Paying from savings

- The expense form gets an optional **From savings** choice. The expense keeps its normal category and also names the
  goal: "car", from savings "tyres".
- The expense counts as spent in its category as today, and lowers the goal's balance.
- A goal's balance is worked out, never stored: starting amount + added − expenses paid from it. So editing, deleting
  or restoring an expense always leaves the balance right.

### Statistics

- The totals say how much of Left is saved: "Left €500", "Saved €200", "Free €300". Saved is added − used in the
  period, and Free is Left − Saved. When more was used than added, the line reads "Used from savings €300".
- The Chart view gets a **Spent / Saved** switch. Saved shows what was added per goal, as the same kind of bars.
- The Table view gets a "By goal" section (added, used, balance at the end of the period), and "By month" shows each
  month's saved.

## Rules

- **Ended months are read-only**, as for expenses: no adding, editing, deleting or restoring entries dated in one.
- **A goal can go below zero.** It isn't blocked: the balance shows in red with the words, "€20 short".
- **Deleting a goal** is only possible at a balance of €0. Its past figures stay in Statistics.
- **A starting amount** counts in the balance, but not as saved in any period, so it never makes Free negative.
- **Income isn't a limit** on saving: the rule that a month's plan can't exceed its income stays about budgets.
- **UAH amounts** are converted at the NBU rate of their date and stay fixed, as for expenses.

## Acceptance criteria

Goals and the tab:

- [ ] A member can create a goal with a name and icon, with or without a starting amount; another member of the ledger
      sees it, and someone outside the ledger can't.
- [ ] Adding €100 and then €50 to a goal shows €150, and the balance carries over into the next month.
- [ ] A goal's row on the Savings tab and a category's row on the Expenses tab are one shared component, and the
      Expenses tab looks and works as before.
- [ ] Stepping back a month shows the balances at that month's end, without later entries.
- [ ] An entry can be edited, deleted and brought back with Undo; in an ended month it can only be viewed.
- [ ] A goal with money in it can't be deleted, and the app says why; at €0 it can.
- [ ] Adding savings changes no figure on Income, Budget or Expenses, and no month's Start or End.

Paying from savings:

- [ ] A €300 expense in "car" paid from a goal with €500 shows €300 more spent in "car" and €200 left in the goal.
- [ ] Changing that expense's amount or goal, deleting it and undoing the delete each leave the right balance.
- [ ] Spending more than the goal holds is saved, and the goal shows how much it is short in words as well as red.
- [ ] An expense update that doesn't mention a goal (an older app, the Claude connector) keeps the one it has.
- [ ] Adding an expense without savings takes no more steps than today.

Statistics:

- [ ] With €2,000 income, €1,500 spent and €200 saved, a period shows Left €500, Saved €200 and Free €300.
- [ ] In a period that adds €0 and uses €300, it shows €300 used from savings, and Free is Left + €300.
- [ ] The Saved chart's bars add up to what was added in the period, and the Spent chart is unchanged.
- [ ] A period with savings but no income or spending doesn't show as empty.

Everywhere:

- [ ] The tab bar and Home fit with the extra tab and card on the smallest supported iPhone, with every tab still easy
      to tap, and on web at phone width.
- [ ] VoiceOver reads each goal, entry and bar as one stop with its amounts; light and dark both work.
- [ ] The demo app still builds and works, with no Savings tab and no From savings choice.

## Out of scope

- Target amounts, target dates and progress towards them.
- Planned or repeating savings, and saving what is left of a budget automatically.
- Moving money between goals, and taking money out without an expense (correct or delete an entry instead).
- Savings in the Claude connector and in the demo app.
- Interest, exchange gains, or linking to real bank accounts.

## Notes

- **Expected split, for Gate A.** Too big for one PR; each part ships on its own, in this order:
  1. API: goals and entries.
  2. App: the Savings tab, a goal's page and the Home card.
  3. Paying from savings: the API field, then the expense form.
  4. Statistics: the summary's figures, then the screen.
- An expense needs a category today, and the ledger is found through it in every query. Keeping the category and adding
  an optional goal beside it leaves those queries alone.
- Accepted: an expense paid from savings still counts against its category's plan, so that category can show over plan.
- Seven tabs come to about 48pt each on a 375pt screen, but about 40pt on a 320pt one, under the 44pt minimum. Home's
  cards don't scroll today, and a seventh adds a fourth row.
- The API's summary rows (`apps/api/src/summary/periodRows.ts`) are shared with the month balances, which must not
  change.
- Related: 086 (money flow) could later show savings as part of a month's flow.

## Open questions

- None.
