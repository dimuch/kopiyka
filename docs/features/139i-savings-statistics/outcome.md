# Outcome: Savings, part 9: savings in Statistics

Brief: ./brief.md · Finished 2026-12-26

## PRs

- [#239](https://github.com/dimuch/kopiyka/pull/239) Show savings in Statistics — v1.41.0

## Decided

- `periodSavings` alone decides whether a period had savings: something added or used in any goal, deleted ones too. The new rows,
  the switch, "By goal" and each month's saved all depend on it, so a period without savings looks as before.
- The card's Saved is added less used, while the chart shows only what was added, so the chart is headed "Added by goal".
- A period in which goals only hold money counts as one without savings; the balances are on the Savings tab.
- The Spent / Saved switch is Settings' pill row, now `PillRadios`: `Chip`s don't tell a browser's screen reader which one is chosen.
- The chart's bars moved into `BarChart`, as brief 134 suggested for a second chart.
- The whole of 139 (v1.33.0–v1.41.0, migrations 022 and 023) was deployed once, on 2026-12-26.

## Left out

- A chart of what was used, Free per month, and links from Statistics to a goal's page.

## Follow-ups

- In a browser, the Chart / Table buttons and the `Chip`s don't say which one is chosen — in BACKLOG.md
- "By category", "By goal" and "By month" aren't headings for screen readers — in BACKLOG.md
- `statistics.tsx` is about 530 lines; its period menu could move out — in BACKLOG.md
- The iPhone and VoiceOver checks in #239's test plan — in BACKLOG.md

Full plan: `git show 115f2818:docs/features/139i-savings-statistics/plan.md`
