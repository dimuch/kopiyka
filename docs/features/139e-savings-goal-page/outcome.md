# Outcome: Savings, part 5: a goal's page, adding money, and Home's card

Brief: ./brief.md · Finished 2026-12-25

## PRs

- [#231](https://github.com/dimuch/kopiyka/pull/231) Add money to a savings goal from its own page — v1.37.0

## Decided

- One PR of about 830 changed lines (standing OK for this run).
- One hook, `useGoal`, loads a goal with its entries for its page, the entry form and the goal form; the API has no route for
  a single entry. A goal that's gone is an answer, not an error to retry.
- The entry form is a modal built from the expense form's parts, with its own copy of the amount state.
- The month travels in the links only as the way back. Deleting a goal from its page leaves past the page.
- "+" on the Savings tab adds to today in ended months too: a goal isn't month data.
- Undo shows on the goal's page, and on the Savings tab when the page is gone: "Edit goal" hands a showing bar on.
- Home has six cards, not seven as 139's notes had it, and scrolls, because two invites already hid its last row.

## Left out

- Totals per day on the goal's page, and a shared amount hook with the expense form.
- "€20 short": 139g.

## Follow-ups

- The iPhone checks in #231's test plan — in BACKLOG.md
- For 139g: `savingsTotals`, `savingsCard`'s "Not set", the tab's rows and "No money added yet." have to take deleted goals
  and paid expenses into account — in BACKLOG.md

Full plan: `git show 405fc17e:docs/features/139e-savings-goal-page/plan.md`
