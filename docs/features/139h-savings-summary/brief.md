# Savings, part 8: savings in the period summary, in the API

Type: feature

## Why

This is part 8 of brief 139 (savings). Statistics shows income, planned, spent and left for a period, but not how much of what is
left was saved, nor what each goal did. The summary has to say so before the screen can (139i).

## What

API only; the app follows in 139i. The outline is in `git show d9837432:docs/features/139-savings/plan.md`, under "Later
parts" › 139h.

- **The period's totals and each of its months** say what was saved: money added to goals − expenses paid from them. It can be
  negative, when more was used than added.
- **Each goal's figures over the period:** added, used, and its balance at the period's end.
- Goals deleted since are included when they moved money in the period or held any at its end, and are marked as deleted.

## Rules

- **Left doesn't change:** it stays income − spent. The API doesn't send "free": it is left − saved, worked out by the app.
- **A starting amount isn't saved in any period.** It counts only in balances.
- Everything else in the summary, and the month balances that share its queries, answer exactly as before.
- The figures agree with the month's list of goals: a one-month period gives the same added, used and balance.

## Acceptance criteria

- [ ] With €2,000 income, €1,500 spent and €200 added to goals, the period's left is €500 and saved is €200.
- [ ] With nothing added and a €300 expense paid from a goal, saved is −€300, and left counts the €300 as spent, as today.
- [ ] Over several months, each month's saved adds up to the total's, and months without savings say €0.
- [ ] Each goal has its added, used and end balance for the period; for one month they equal the month's list.
- [ ] A starting amount shows in a goal's balance and in no saved figure.
- [ ] A deleted goal is listed when it moved or held money, marked as deleted, and not otherwise. Another ledger's goals never
      are.
- [ ] Deleted entries and expenses count nowhere.
- [ ] The existing summary and month balance tests pass unchanged, apart from the new fields in exact replies.
- [ ] The Claude connector's answers don't change.

## Out of scope

- Any screen (139i), and savings in the connector.
- Targets, planned savings, and figures per category paid from savings.

## Notes

- Each period query should read the ledger once per figure, as today; the shared SQL for what moved in and out of goals is in
  `savings/goals.ts` since 139f.
- `summary/periodRows.ts`'s two functions are shared with the month balances and must not change.
- No migration is expected.
- Version: a minor bump, for new fields.

## Open questions

- None.
