# Delete savings from past months, and a delete button on the goal's page

Type: feature

## Why

Two things still get in the way of managing savings yourself:

- Money added to a goal in a month that has ended can't be taken out on its own. Since brief 145 the whole goal can be
  deleted, but one wrong entry from December stays for good.
- Deleting a goal is hard to find: open the goal, then the pencil, then the red text under Save.

## What

- **Money from a past month can be deleted.** Opening such an entry still shows it read-only, now with **Delete entry**. It
  goes at once, with Undo for a few seconds, like an entry of this month. The goal's balance, and Saved and Free from that
  month on, change with it.
- **A goal's page gets a bin button** beside the pencil. It does what Delete goal in the edit form does: a warning when the
  goal isn't at €0, at once when it is. Delete goal stays in the form too.
- **A goal deleted at €0 gets Undo** as well, from the bin and from the form: with the bin it takes a single tap. Added by the
  user when approving the plan.

## Acceptance criteria

- [ ] An entry dated in an ended month can be deleted by any member. It's gone from the goal's page, and that month and every
      later one count without it on the Savings tab, Home and in Statistics.
- [ ] Undo brings the same entry back, with the same figures in every month.
- [ ] Its amount, date and note still can't be changed, and no money can be added to, or moved into or out of, an ended month.
- [ ] Deleting it changes no month's Spent, Left, Start or End.
- [ ] If the goal goes below €0 that way, it shows as short, as today.
- [ ] The bin on a goal's page opens the warning for a goal that isn't at €0, and deletes one at €0 at once.
- [ ] After a goal at €0 is deleted, from the bin or the form, the Savings tab offers Undo, which brings it back with the same
      figures in every month.
- [ ] The bin is as easy to press as the buttons beside it, and a screen reader calls it "Delete goal".
- [ ] Another ledger's entry can't be deleted or brought back.

## Out of scope

- Editing entries of ended months, or adding money to them.
- Deleting expenses, income or budget categories of ended months.
- A delete button on the rows of the Savings tab: too easy to press by mistake beside "+".

## Notes

- A second exception to "ended months are read-only" (conventions §3), after brief 145's. It too only touches savings figures.
- The app has no bin icon yet.
- Installed apps hide the button in an ended month, so nothing changes for them.

## Open questions

- None.
