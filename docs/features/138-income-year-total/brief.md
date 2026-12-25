# Income: the year's total under the list

Type: feature

## Why

The Income tab shows one month's items and that month's total. There is no quick way to see how much has come in since
the start of the year while going through the months.

## What

- The month's total beside the "Income" heading stays exactly as it is now.
- After the month's last item come a divider line and one total row: **"Total 2026"** and the amount.
- The amount is the ledger's income, all members together, from January of the year on screen up to and including the
  month on screen: October shows January–October, December shows January–December.
- Every year starts from 0: January shows January's income only.
- The row is only for reading; tapping it does nothing.

## Acceptance criteria

- [ ] The month's total beside the "Income" heading looks, reads and updates as it does today.
- [ ] A month with items shows, after the last one, a divider and "Total <year>" with the sum of that year's income
      from January through that month.
- [ ] Income in later months of the same year, or in another year, isn't counted.
- [ ] Stepping from December to January starts the total again: it equals January's income.
- [ ] After adding, editing, deleting or copying income, the total is up to date without leaving the tab.
- [ ] A month with no income shows its empty state as today, and under it the divider and total when the year has
      income up to that month; with none, there is no total row.
- [ ] While the total loads, or if it can't load, the month's items still show and no wrong amount appears; a failed
      load can be retried.
- [ ] A screen reader reads the row as one stop that says which months it covers.
- [ ] The demo app shows the same row with its sample data.
- [ ] Works on web at phone width and on iPhone (Expo Go), in light and dark.

## Out of scope

- Any change to the month's total at the top of the tab.
- Changes to Home, Budget or Statistics.
- Totals per member or per income title, and comparing years.

## Notes

- Screen: `apps/mobile/src/app/(tabs)/income.tsx`. `GET /api/ledgers/:id/summary?from=&to=` (brief 089, `useSummary`)
  already returns `totals.incomeEur` for a period, so no API change is expected.
