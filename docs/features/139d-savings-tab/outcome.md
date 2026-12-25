# Outcome: Savings, part 4: the Savings tab and the goal form

Brief: ./brief.md · Finished 2026-12-25

## PRs

- [#229](https://github.com/dimuch/kopiyka/pull/229) Show savings goals on their own tab — v1.36.0

## Decided

- A goal's row and a category's row on Expenses are one component, `TileRow` (user). It takes finished text and slots, so
  a goal needs no fake plan. The category form's icon field moved beside its picker, for both forms.
- One PR of about 970 changed lines, twice the brief's estimate; 330 are those two reshapes (standing OK for this run).
- The month lives in the route, as on Budget, so a goal's page can come back to it.
- A tile's colour comes from `<goalId>-goal`: with the id last, neighbouring goals would look the same.
- Deleting a goal asks nothing first: only one at €0 can go. The tab's icon is the piggy bank.
- At 320pt the tab bar's side margins shrink from 20pt to 6pt, so seven tabs stay 44pt wide.
- Review: Return on a goal's name moves to the amount; it used to save the goal at once with €0.

## Left out

- A goal's page, the row's "+" and Home's card: 139e.
- Saying up front that a goal can't be deleted: the server decides, over all months.

## Follow-ups

- The iPhone checks in #229's test plan — in BACKLOG.md
- For 139f: `EditLoader` finds a goal in the month's list, so once that lists deleted goals it must treat one as gone — in
  BACKLOG.md

Full plan: `git show a812df02:docs/features/139d-savings-tab/plan.md`
