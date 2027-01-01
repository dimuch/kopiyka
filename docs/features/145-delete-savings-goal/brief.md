# Delete a savings goal that still has money

Type: feature

## Why

A savings goal can only be deleted at a balance of €0 (brief 139). Money added in a month that has ended is read-only, so
it can't be taken out again. A goal added by mistake or as a test is then stuck for good: on 1 January, a goal with money
added in December can be neither emptied nor deleted.

## What

Any member can delete any goal at any time, whatever it holds and whenever the money was added.

- **Delete goal** on a goal whose balance isn't €0 opens a warning first. It names the goal, its balance, and says that
  the goal and the money added to it disappear from every month, ended ones too.
- After confirming, the goal and its money are gone from the Savings tab, Home and Statistics, in every month.
- Expenses paid from the goal stay as normal expenses, in their category and month. They no longer name a goal.
- **Undo** shows for a few seconds and brings back the goal, its money and the expenses' link to it.
- A goal at exactly €0 is deleted as today: at once, and its past figures stay. It's a goal that was used up, not a
  mistake.

## Acceptance criteria

- [ ] A goal with €100 added in an ended month can be deleted after the warning, and no month lists it or counts its
      money, on the Savings tab, Home and in Statistics.
- [ ] The warning shows the goal's name and balance. Going back from it changes nothing.
- [ ] A goal with only a starting amount, and one below €0, can be deleted the same way.
- [ ] An expense paid from the goal keeps its amount, category and date, and no longer shows "From savings".
- [ ] Undo brings back the goal, the same entries and the same expenses' link, with the same balance in every month.
      Entries deleted earlier on their own stay deleted.
- [ ] Later changes to expenses never bring the deleted goal back.
- [ ] Deleting a goal changes no month's Spent, Left, Start or End. Saved and Free do change, in ended months too.
- [ ] A goal at €0 is deleted as before, and its past figures stay.
- [ ] An installed app older than this can't delete a goal with money without a warning: it's still refused.
- [ ] Another ledger's goal can't be deleted or brought back.

## Out of scope

- Changing or deleting a single entry in an ended month: those stay read-only.
- Taking money out of a goal without an expense, and moving money between goals.
- Deleting budget categories from ended months.

## Notes

- This replaces brief 139's rule "Deleting a goal is only possible at a balance of €0", and is an exception to "ended
  months are read-only". It only touches savings figures, which are a label on money the ledger still has.
- Today a deleted goal comes back when its balance stops being €0 (`restoreGoalsWithMoney`), and stays listed in months
  where it held money (`goalsInPeriod`). Neither may happen to a goal deleted with its money.

## Open questions

- None.
