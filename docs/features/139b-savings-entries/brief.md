# Savings, part 2: add money to a goal, in the API

Type: feature

## Why

This is part 2 of brief 139 (savings), which was split into nine parts. 139 (#223, v1.33.0) lets the API list, create,
edit and delete goals, but a goal can only hold its starting amount: nothing can add money to it yet, and its entries
can't be read. The app's Savings tab (139d) and a goal's page (139e) need both.

## What

API only; the app doesn't change. The outline is in `git show d9837432:docs/features/139-savings/plan.md`, under
"Later parts" › 139b.

- **Add money.** Any member of the ledger can add an entry to a goal: an amount in EUR or UAH, a date and an optional
  note. It is priced like an expense: at the NBU rate of its date, with both amounts and the rate stored, so the entry
  never changes when the rate does.
- **Read one goal.** The goal with its balance over all time and all its entries, newest first, each with both
  amounts, the currency it was entered in, and its date and note.
- **The month list** from 139 counts the new entries, with no change to its reply.

## Rules

- **Ended months are read-only:** an entry can't be dated in one. The current month and later dates follow the same
  limit as expenses: tomorrow in Kyiv at the latest.
- **The amount** is more than 0, with 2 decimals at most. The note is 200 characters at most, and may be empty.
- **Adding and deleting at once:** when one member adds money while another deletes the goal, either the entry is saved
  and the goal stays, or the goal goes and the entry is refused. Money never disappears with a goal.
- **Nothing else moves:** income, budgets, expenses, the summary, and a month's Start and End stay as they are.

## Acceptance criteria

- [ ] Adding €100 and then €50 to a goal makes its balance €150, in the month list and in the goal itself, and the next
      month still shows €150.
- [ ] An amount in UAH is saved with its EUR value at the rate of the entry's date, and the balance adds up in EUR.
- [ ] A member can add to a goal the owner made. Someone outside the ledger can neither add to it nor read it.
- [ ] An entry dated in an ended month is refused, and so is one after tomorrow in Kyiv. The same dates are refused with
      the same error codes as for an expense.
- [ ] An amount of 0, a negative one, 3 decimals, an unknown currency, a date that doesn't exist and a note over 200
      characters are each refused, and nothing is saved.
- [ ] When the NBU rate can't be had, the entry is refused with the same error as an expense, and nothing is saved.
- [ ] Adding to an unknown, a deleted or another ledger's goal is refused as not found.
- [ ] Reading a goal gives its all-time balance and its live entries, newest first; deleted entries are left out.
- [ ] A goal with an entry can't be deleted, and adding to a goal while it is being deleted never loses the money.
- [ ] Income, budgets, expenses, the summary and the month balances answer exactly the same before and after money is
      added to a goal.
- [ ] Adding and editing expenses works as before, with its existing tests unchanged.
- [ ] The Claude connector can't add savings.

## Out of scope

- Editing, deleting and restoring an entry (139c).
- Any screen (139d, 139e), paying an expense from savings (139f, 139g) and Statistics (139h, 139i).
- Protection against the same entry being sent twice, which expenses have only for the connector.

## Notes

- 139 already made the `savings_entries` table, so no migration is expected.
- Pricing an amount at a date's rate lives inside `expenses/routes.ts` today. Savings is its second user, so the outline
  moves it to a shared place first, in a commit of its own that changes no behaviour.
- The check that an amount is more than 0 is written out in expenses and income; this would be the third copy.
- Expected size is about 350 changed lines. 139 came to about 580 of code and tests, nearly all of the extra in tests,
  so the plan should measure this one again.
- Version: a minor bump, for the new API routes.

## Open questions

- None. A goal lists all its entries, not one month's, as assumed in 139's plan.
