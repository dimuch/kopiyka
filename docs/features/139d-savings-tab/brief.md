# Savings, part 4: the Savings tab and the goal form

Type: feature

## Why

This is part 4 of brief 139 (savings), and the first people can see. The API can list, create, edit and delete savings
goals and the money added to them (139, 139b, 139c; v1.35.0), but the app shows none of it.

## What

The app only; the API doesn't change. The outline is in `git show d9837432:docs/features/139-savings/plan.md`, under "Later
parts" › 139d.

- **A Savings tab** between Expenses and Statistics, with its own icon, in the tab bar of every page.
- **A month switcher**, like Budget's. For the chosen month, a card shows the total saved by its end and what was added in
  it. Below, each goal has a row with its tile, name and balance, and what was added in the month when that isn't €0.
- **A goal's row is the row a category has on the Expenses tab** (the user's decision): one shared component with the same
  styles. A goal has no plan, so its row has no progress bar and no "of €…".
- **Add and edit a goal** in a form like the category form: name, starting amount and icon, with one Save. "Add" is in the
  tab's header, and in the empty state when the ledger has no goals. In this part a tap on a goal's row opens the form;
  139e puts the goal's own page there, and the row's "+".
- **Delete a goal** from its edit form. A goal that holds money can't be deleted, and the form says so in words.

## Rules

- Goals aren't month data, so they can be added, edited and deleted whichever month is shown, ended ones included.
- The starting amount is in euros, 0 or more, and counts in every month. The form says so in a short line.
- An edit sends only what changed, so it can't write back a starting amount another member just changed.
- A goal's tile keeps its colour when it is renamed.

## Acceptance criteria

- [ ] The tab bar shows Savings between Expenses and Statistics on every page with a tab bar, and marks it when open.
- [ ] The tab lists the ledger's goals with their balances at the end of the chosen month, and the total saved. Stepping
      back a month shows that month's figures, and what was added in it.
- [ ] A goal's row on the Savings tab and a category's row on the Expenses tab are one shared component, and the Expenses
      tab looks and works as before.
- [ ] A ledger without goals shows an empty state with a way to add the first one.
- [ ] A new goal, with or without a starting amount and an icon, is in the list after saving. Another member sees it too.
- [ ] Editing a goal's name, starting amount or icon shows in the list, and the tile keeps its colour.
- [ ] A goal at €0 can be deleted. For one that holds money, the form says why it can't, and nothing changes.
- [ ] A blank or too long name and a bad amount are refused in words before anything is sent. A failed save keeps what was
      typed, and a goal deleted meanwhile is said to be gone.
- [ ] Loading, a failed load with Retry, and a failed refresh behave as on the other tabs.
- [ ] Each tab is at least 44pt wide on a 375pt iPhone and at 320pt, and the bar fits at both.
- [ ] VoiceOver reads each goal's row, and each figure of the card, as one stop with its amounts. Light and dark both work.
- [ ] The demo still builds with its four tabs and no savings.

## Out of scope

- Adding money, a goal's page and the row's "+", and Home's Savings card (139e).
- Paying an expense from savings (139f, 139g) and Statistics (139h, 139i).
- Ordering goals by hand, target amounts, and Undo for a deleted goal.

## Notes

- Nothing here is deployed on its own: the whole savings feature goes live together, after 139i.
- The API's contracts are in `apps/api/src/savings/`. The app needs its own copy of the types it reads
  (`apps/mobile/src/api/types.ts`).
- The demo has its own tab list and shares several components and screens with the app; `yarn mobile check-builds` guards
  what reaches it.
- Expected size is about 450 changed lines. If it comes out well over, split the shared row off as its own commit or PR.
- Version: a minor bump, for a new tab.

## Open questions

- None.
