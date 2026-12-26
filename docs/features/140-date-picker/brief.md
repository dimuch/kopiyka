# Date picker in the app's own style

Type: feature

## Why

On New expense the date field is 48pt high and the Today and Yesterday chips beside it are 32pt, so the row looks
uneven. Tapping the field on web opens the browser's own calendar, which has the browser's font and colours and can't be
styled; on iPhone it's the system calendar, which takes the accent colour but not the app's font.

## What

- The date field looks like the two chips beside it: a 32pt `fill` pill with the date and a calendar icon.
- Tapping it opens the app's own calendar, the same on web and iPhone: a bottom sheet like "All categories", with the
  month name, weekday letters from Monday, and a grid of days in Inter and the theme's colours.
- The picked day is an `accent` circle, today has `accentText`, and days that can't be picked are dimmed.
- Tapping a day picks it and closes the sheet.

The savings entry form uses the same row, so it changes too.

## Acceptance criteria

- [ ] The date field, Today and Yesterday are the same height on New expense and on the savings entry form; the field's
      touch area is at least 44pt high.
- [ ] Tapping the field opens the app's calendar on web and iPhone; the browser's and the system's calendars no longer
      open.
- [ ] The calendar uses only `theme.ts` tokens and the `Text` roles, and follows Light and Dark.
- [ ] Weeks start on Monday, and every date sits under its right weekday, whatever the device's time zone.
- [ ] Only days from `min` to `max` (the 1st of this month to today) can be picked.
- [ ] Picking a day sets it and closes the sheet; Close, a tap outside and Esc close it with the date unchanged.
- [ ] Each day is a button a screen reader names with its full date, and the picked one is announced as selected.
- [ ] An ended month's entry still shows its date and can't open the calendar.

## Out of scope

- Moving between months or years: only days in the current month can be picked (brief 041).
- Typing a date, date ranges, and the Statistics period picker.

## Notes

- `DateField` is used only by `DateChips`, on `expense.tsx` and `savings-entry.tsx`; both pass the 1st of the current
  month as `min` and today as `max`.
- `@react-native-community/datetimepicker` has no other use, so it can go, with its plugin in `app.json` and its line in
  `demo-modules.txt`.
