# Savings, part 9: savings in Statistics

Type: feature

## Why

This is the last part of brief 139 (savings). Statistics should show savings the way it shows spending: how much of what is left
was put aside, and how each goal did.

## What

The app only; the API doesn't change. The outline is in `git show d9837432:docs/features/139-savings/plan.md`, under "Later
parts" › 139i.

- **The totals card** gets two rows under Left when the period has savings: "Saved" and "Free" (left − saved). When more was used
  than added, the first reads "Used from savings".
- **The Chart view** gets a Spent / Saved switch. Saved shows what was added to each goal in the period, as the same bars in the
  goals' tile colours.
- **The Table view** gets a "By goal" section (added, used, balance at the period's end), and "By month" says each month's saved.

## Rules

- Left stays as it is. A period without savings looks exactly as today, without the switch or the new rows.
- The switch starts on Spent each time the screen opens, like the Chart / Table choice.
- Goals deleted since are listed, named as deleted.

## Acceptance criteria

- [ ] With €2,000 income, €1,500 spent and €200 saved, the card shows Left €500, Saved €200 and Free €300.
- [ ] With nothing added and €300 used, it shows "Used from savings €300", and Free is Left + €300.
- [ ] The Saved chart's bars add up to what was added in the period, the largest first; the Spent chart is unchanged. When money
      was only used, Saved says so in words.
- [ ] The table lists each goal with added, used and its balance, "€20 short" when below €0, and each month's saved.
- [ ] A period with savings but no income or spending isn't shown as empty.
- [ ] A period without savings, and an API that doesn't send the new figures yet, look as today.
- [ ] VoiceOver reads each figure, bar and goal as one stop with its amounts, and the switch with what is chosen. Light and dark
      both work, at 320 and 375pt too.

## Out of scope

- Savings per category, trends over time, targets, and a money-flow chart (brief 086).
- The demo app, which has no Statistics.

## Notes

- After this part merges, the whole savings feature is deployed together. Production is at v1.32.2, so that deploy also runs
  migrations 022 and 023.
- `statistics.tsx` is about 480 lines; the backlog suggests moving the chart sections to `components/` when a second chart type
  lands (134).
- Version: a minor bump, for new figures and an action on the screen.

## Open questions

- None.
