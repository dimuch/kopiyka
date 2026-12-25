# Savings, part 5: a goal's page, adding money, and Home's card

Type: feature

## Why

This is part 5 of brief 139 (savings). Since 139d the app shows savings goals on their own tab, but money can't be added
to one, and what makes up a balance can't be seen. The API has had both since 139b and 139c.

## What

The app only; the API doesn't change. The outline is in `git show d9837432:docs/features/139-savings/plan.md`, under "Later
parts" › 139e.

- **A goal's page**, opened by tapping its row on the Savings tab, like a category's page: its tile and name, its balance
  over all time, its starting amount when it has one, and all its entries by day, newest first. "Edit" opens the goal form
  from 139d; "+" adds money.
- **"+" on a goal's row** on the Savings tab, like the one on a category's row on the Expenses tab, adds money to that goal.
- **The entry form**, like the expense form without its category: an amount in EUR or UAH with the other side worked out at
  the date's rate, the date, and an optional note. It adds, edits and deletes an entry.
- **Undo** after deleting an entry, with the same bar as for an expense. It brings back the entry, and its goal if that was
  deleted meanwhile.
- **Home gets a Savings card** with the total saved now.

## Rules

- An entry dated in an ended month can be viewed but not changed, and none can be moved into one, as for an expense.
- "+" is there whichever month the tab shows: it adds to today, since a goal isn't month data.
- Back from a goal's page, and closing a form, return to the Savings tab on the month it showed.

## Acceptance criteria

- [ ] Tapping a goal's row opens its page with the balance, the starting amount if there is one, and all its entries grouped
      by day, newest first, each with its amount in both currencies and its note.
- [ ] "+" on a row and on the goal's page opens the entry form for that goal; after saving, the page, the tab and Home show
      the new figures.
- [ ] The form takes EUR or UAH and shows the other side at the date's rate. Adding €100 needs only the amount and Save.
- [ ] An entry can be edited and deleted from its form; after a deletion the Undo bar brings it back with the same figures.
- [ ] Undo also works when the goal was deleted in between: the goal is back with its entry.
- [ ] An entry in an ended month opens read-only and says why. A date in an ended month or after tomorrow is refused in words.
- [ ] A missing rate, a failed save, an entry or goal deleted meanwhile, and a bad link are each said in words; what was
      typed stays where trying again can help.
- [ ] The goal's page has the tab bar with Savings marked. Back returns to the tab on the month it was on.
- [ ] Home shows the total saved now beside its other cards, and "Not set" when the ledger has no goals. All of Home can be
      reached on a 375×667 screen.
- [ ] The goal form still opens from the goal's page, and deleting the goal there returns to the Savings tab.
- [ ] VoiceOver reads each entry, the balance and the "+" buttons with what they are for. Light and dark both work.
- [ ] The expense form, the category page and the Expenses tab look and work as before.
- [ ] The demo still builds with its four tabs, the Home cards it has today, and no savings.

## Out of scope

- Paying an expense from savings, "€20 short", and deleted goals in past months (139f, 139g).
- Statistics (139h, 139i).
- Moving money between goals, and note suggestions.

## Notes

- Nothing here is deployed on its own: the whole savings feature goes live together, after 139i.
- The API's contracts are in `apps/api/src/savings/entryRoutes.ts` and `goals.ts`. `PUT` takes the whole entry. A restore
  answers with the entry.
- 139f will list on a goal's page the expenses paid from it, beside its entries; leave room for that, but don't build it.
- 139d's follow-ups: the row's tap and its hint ("Edits the goal") change here, and the page needs
  `PageTabBar fallback="savings"`.
- Home's cards don't scroll today. Savings is the sixth, so it completes the third row; two pending invites already push
  the last row under the tab bar.
- Version: a minor bump, for a new screen.

## Open questions

- None.
