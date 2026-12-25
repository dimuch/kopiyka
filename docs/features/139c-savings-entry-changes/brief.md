# Savings, part 3: change, delete and restore an entry, in the API

Type: feature

## Why

This is part 3 of brief 139 (savings). Since 139b (#225, v1.34.0) the API can add money to a goal, but a mistake can't be
corrected: an entry can't be changed or deleted, and there is nothing for an Undo to call. The app's entry form (139e)
needs all three.

## What

API only; the app doesn't change. The outline is in `git show d9837432:docs/features/139-savings/plan.md`, under
"Later parts" › 139c.

- **Edit an entry.** Any member of the ledger can change an entry's amount, currency, date and note. It is priced again
  at the rate of its date, as an edited expense is. An entry stays in its goal.
- **Delete an entry.** The goal's balance drops by it at once. The entry is kept in the database, so it can come back.
- **Restore a deleted entry**, for the app's Undo. It comes back as it was, with its old amounts and rate.

## Rules

- **Ended months are read-only:** an entry dated in one can't be edited, deleted or restored, and an entry can't be moved
  into one.
- **A deleted goal comes back when money returns to it.** A goal can only be deleted at €0, so this happens when someone
  deletes an entry, the goal is then deleted, and the entry is restored: the goal returns with that money. Refusing
  would make Undo fail and the money vanish. 139f follows the same rule for expenses paid from a goal.
- **An entry of a deleted goal** can't be edited or deleted, only restored.
- **Two members at once:** a change to an entry and the deletion of its goal happen one after the other, so money never
  disappears with a goal.
- **Nothing else moves:** income, budgets, expenses, the summary, and a month's Start and End stay as they are.

## Acceptance criteria

- [ ] Changing an entry from €100 to €60 lowers the goal's balance by €40, in the month list and in the goal itself.
- [ ] Moving an entry to another open date moves it to that date's month, and a UAH amount takes that date's rate.
- [ ] A member can edit, delete and restore an entry another member added; who added it doesn't change. Someone outside
      the ledger can do none of these.
- [ ] A deleted entry leaves the balance and the goal's list at once; restoring it brings both back exactly as they were,
      also when the rate can't be had.
- [ ] An entry in an ended month can't be edited, deleted or restored, and none can be moved into an ended month. The
      error is the same as for an expense.
- [ ] An edit refuses the same bad amounts, currencies, dates and notes as adding does, and a missing rate; the entry
      then stays as it was.
- [ ] An unknown entry, one of another ledger, a deleted one (to edit or delete) and a live one (to restore) are refused as
      not found.
- [ ] A goal whose only entry was deleted can be deleted; restoring the entry then brings the goal back, listed with that
      money.
- [ ] Changing, deleting or restoring an entry while its goal is being deleted never leaves money in a deleted goal.
- [ ] Income, budgets, expenses, the summary and the month balances answer exactly the same before and after each of the
      three.
- [ ] The Claude connector can't change savings.

## Out of scope

- Moving an entry to another goal.
- Bringing back a deleted goal in any other way: deleting one still has no Undo of its own.
- Any screen (139d, 139e), paying an expense from savings (139f, 139g) and Statistics (139h, 139i).

## Notes

- No migration is expected: `savings_entries` and `savings_goals` already have what this needs. Entries have no
  "changed at" time, and nothing here asks for one.
- `apps/api/src/savings/routes.ts` is 222 lines, past the usual ~200. 139b left splitting out the entry routes to this
  part; if the plan does so, it goes first, in a commit of its own that changes no behaviour.
- Expenses already have the three routes to copy from, but take no ledger lock there; these need it.
- 139's outline said about 260 lines and refused to restore an entry of a deleted goal. The rule above replaces that, and
  parts so far came out about 40% and 5% over their plans, nearly all in tests.
- Version: a minor bump, for the new API routes.

## Open questions

- None. The user confirmed on 2026-12-25 that a deleted goal comes back when its money does.
