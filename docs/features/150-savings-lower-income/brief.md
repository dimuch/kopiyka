# Money put into savings lowers the month's income and its End

Type: feature

## Why

Adding €4,400 to a savings goal changes no figure on Income, Budget or Home: January still says €14,599 came in and
€10,809 is left to plan, as if the €4,400 were free to spend. Only Statistics takes it off, as "Free". The Claude
connector doesn't know about savings at all, so it gives the same wrong answer.

Brief 139 decided that saving never changes Left, or a month's Start and End. This brief replaces that rule (the user's
decision, 2027-01-02). Saving still isn't spending: it never counts in Spent.

## What

Money in the app is in one of two places: **free**, or **in a savings goal**. Adding to a goal moves it from free to
saved. Paying an expense from a goal uses saved money, not free money.

### The figures

| Figure             | Worked out as                                                      |
| ------------------ | ------------------------------------------------------------------ |
| Earned             | the month's income items, as entered                               |
| Income (the total) | Earned − added to savings in the month                             |
| Left to plan       | Income − planned                                                   |
| Left (Statistics)  | Income − spent + used from savings                                 |
| End                | Start + Income − spent + used from savings; the next month's Start |
| A goal's balance   | starting amount + added − used, as today                           |

January 2027 as the example, with no expense paid from savings:

| Figure       | Today   | After   |
| ------------ | ------- | ------- |
| Income       | €14,599 | €10,199 |
| Planned      | €3,790  | €3,790  |
| Left to plan | €10,809 | €6,409  |
| Spent        | €3,595  | €3,595  |
| Left         | €11,004 | €6,604  |
| School       | €4,400  | €4,400  |

### Where it shows

- **Income tab, Budget's card and Home's Income card** show the lowered total. In a month with savings, the Income tab
  and Budget also say why: "€14,599 earned − €4,400 to savings". Each income item keeps its own amount. The Income tab's
  year total is lowered the same way.
- **Budget's Start → End** is free money only.
- **Statistics** uses the same Income and Left, in the totals and by month. Left is now what "Free" was, so the Free line
  goes. Saved, or Used from savings, stays.
- **The Claude connector** gives earned, saved, income and left to plan, matching the app.

## Rules

- **Only money added in the month counts.** A goal's starting amount was saved before the app, so it lowers no month.
- **Editing, deleting or restoring** an entry, or a goal with its money, moves the figures with it.
- **A month's plan can't exceed its lowered income**, for the same changes that are refused today.
- **Saving is never blocked**, also when it takes the month below its plan: left to plan then shows below €0, in red.
- **An expense paid from savings** still counts as spent in its category and against that category's plan.
- **Imported months and Ends set by hand keep their numbers.** Other past months with savings are worked out again.

## Acceptance criteria

- [ ] With €14,599 earned, €3,790 planned and €4,400 added to a goal in the month, Income, Budget and Home show €10,199,
      and Budget shows €6,409 left to plan.
- [ ] The Income tab and Budget then show the €14,599 earned and the €4,400 to savings; a month without savings looks as
      it does today.
- [ ] Adding, editing, deleting and undoing a savings entry each leave those figures right, without a manual refresh.
- [ ] Adding €4,400 to a goal lowers that month's End, and the next month's Start, by €4,400.
- [ ] A €1,000 expense paid from a goal leaves End and Left where they were; its category shows €1,000 more spent, and
      the goal €1,000 less.
- [ ] An expense not paid from savings lowers End and Left as today.
- [ ] A starting amount changes no month's Income, Left or End.
- [ ] With €10,199 income after savings, a plan raised above it is refused, and the message names the lowered income.
- [ ] Savings above what is left to plan are saved, and the shortfall shows in words or sign as well as red.
- [ ] An imported month, and a month with its End set by hand, keep their numbers.
- [ ] For any one month, Statistics, Budget and Income show the same income, and Statistics has no Free line.
- [ ] Asked about January, the connector gives €14,599 earned, €4,400 saved, €10,199 income and €6,409 left to plan.
- [ ] An app installed before this change doesn't take savings off twice in Statistics.
- [ ] The demo app, which has no savings, still builds and looks the same.

## Out of scope

- Bank, cash or Pluxee accounts and transfers between them.
- Taking money out of a goal without an expense, and moving it between goals.
- Planned or repeating savings.
- A money-flow chart (086).
- Adding or changing savings through the connector.

## Notes

- Expected split, for Gate A: the API's figures and End; the app's screens; the connector.
- `savedRows` (`apps/api/src/savings/goals.ts`) already gives added − used per month. `monthBalance` leaves it out today.
- The plan limit is `checkIncome` (`apps/api/src/income/limit.ts`).
- Statistics in installed apps works Free out as `leftEur` − saved, so those fields need to keep their meaning, with new
  ones beside them.
- An End set by hand while a goal held money may have included that money. It should now be the free money only.
- Undo of removing a category is already refused while a month is planned above its income (149's follow-up). Savings make
  that state more common, so it may need fixing with this.

## Open questions

- None.
