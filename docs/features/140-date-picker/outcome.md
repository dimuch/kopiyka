# Outcome: Date picker in the app's own style

Brief: ./brief.md · Finished 2026-12-26

## PRs

- [#240](https://github.com/dimuch/kopiyka/pull/240) Date picker in the app's own style — v1.41.1

## Decided

- The date field shrinks to the 32pt chips beside it, rather than the chips growing. It is a `Chip` itself, so the three can't
  differ in height.
- One calendar on web and iPhone: `CalendarSheet` in a `BottomSheet`. The browser's own calendar can't be styled.
  `@react-native-community/datetimepicker` is gone.
- The sheet shows only this month, because only the 1st to today can be picked (brief 041).
- The picked day says ", selected" in its name: `aria-selected` isn't valid on a button and may be silent on web.
- Picking the same day again isn't a change, so both forms keep the saved other-currency amount.
- Changed after the build: the date, Today and Yesterday take 45, 25 and 30% of the row, and the calendar icon sits at the date's
  end (`Chip` got `trailing`). Under 360pt wide or with larger system text, each starts from its own width, so no label is cut.

## Left out

- Moving between months, typing a date and date ranges: nothing outside this month can be picked.
- Arrow keys between days: Tab reaches each one.

## Follow-ups

- In a very short window a tall sheet's last rows run off the bottom, because `BottomSheet` doesn't scroll — in BACKLOG.md
- The iPhone checks in #240's test plan — in BACKLOG.md

Full plan: `git show c1ce0f57:docs/features/140-date-picker/plan.md`
