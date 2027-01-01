# Home: a month switcher and full-width cards

Type: feature

## Why

Home only shows the current month, so checking another month's income, budget and expenses means opening each tab and
switching its month there. Its Statistics and Settings cards repeat what the tab bar already offers, and two cards per
row leave little room for each figure.

## What

- **Month switcher.** The month under the ledger's name gets previous and next arrows, like the Income, Budget, Expenses
  and Savings tabs. Home opens on the current month. Switching reloads every card's figure for the chosen month.
- **Cards open their tab on the month Home shows.** With October on Home, tapping Expenses opens October's expenses.
- **Four cards.** Income, Budget, Expenses and Savings. The Statistics and Settings cards go; both pages stay in the
  tab bar.
- **One card per row.** Each card takes the full width: its icon and name on the left, its figure on the right.

## Acceptance criteria

- [ ] Given Home has just opened, then it shows the current month (Kyiv time) with a previous and a next arrow.
- [ ] Given Home, when I tap previous or next, then the month's name changes and Income, Budget and Expenses show that
      month's figures, and Savings shows what was saved by that month's end.
- [ ] Given the new month is still loading or failed to load, then its cards show "—", never the other month's figures.
- [ ] Given Home shows a month other than the current one, when I tap any card, then its tab opens on that month, even
      if that tab was last left on another month.
- [ ] Given Home, then there is no Statistics or Settings card, and both still open from the tab bar.
- [ ] Given a phone-width screen, then each card fills its own row, and a long figure doesn't push out the card's name.
- [ ] Given a screen reader, then each card still reads its name and figure as one button, and the arrows read
      "Previous month" and "Next month".
- [ ] Given the demo, then its Home has the same switcher and full-width cards, with its three cards.

## Out of scope

- Any change to the Statistics or Settings pages, or to the tab bar.
- One month shared by all tabs: switching the month inside a tab doesn't change Home's, and a tab opened from the tab
  bar keeps its own month as today.
- New cards or new figures on the cards.
- API changes.

## Notes

- `MonthSwitcher` exists and the four month tabs use it; its arrows go to future months too, so Home's do as well.
- Budget, Income and Savings read their month from the route (`?month=`). Expenses keeps its month in its own state, so
  it needs a way to open on a given month.
- The comment in `statistics.tsx` saying "Home stays on the current month" stops being true.
