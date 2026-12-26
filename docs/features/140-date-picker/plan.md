# Plan: Date picker in the app's own style

Status: approved <!-- draft → skeptic-approved → approved (by the user) -->
Brief: ./brief.md
Branch: feat/date-picker
Base: origin/main (`c9624adb`, v1.41.0)

## Approach

Decided by the user: the field shrinks to the chips' 32pt pill with a 44pt touch area (the chips don't grow), and the
calendar is one bottom sheet on web and iPhone, like "All categories", replacing `@react-native-community/datetimepicker`.

- **Field**: `DateField` renders the existing `Chip` with a leading calendar icon, as "N more" already does. All three
  controls are then the same component, so they can't differ in height, also at large text sizes.
- **Calendar**: a new `CalendarSheet`, opened by `DateField` as `CategoryPicker` opens `CategorySheet`. It shows the
  month of `today`, the only one with pickable days, so it has no navigation.
- **Grid**: a pure `monthWeeks` in `format.ts`, beside `addDays` and `shiftMonth` (conventions §2: pure date logic).
- **Sheet frame**: shared, not repeated. `main` has `BottomSheet`, used by `CategorySheet` and `GoalField`;
  `CalendarSheet` becomes its third caller.

Alternative considered: keep `DateField`'s own pill styles and only change the height. It lost because it repeats
`Chip`'s 32-in-44 box, which exists because `hitSlop` doesn't work on web.

## Contracts

- DB: none
- API: none
- App:
  - `format.ts`: `monthWeeks(month: string): (string | null)[][]`. `'YYYY-MM'` → its weeks from Monday, each 7 long,
    `'YYYY-MM-DD'` or null outside the month. String and UTC arithmetic only, so the device's time zone can't matter.
  - `components/CalendarSheet.tsx`: `{ visible, value, min, today, onPick(date), onClose }`; dates are `'YYYY-MM-DD'`.
    The sheet's `closeLabel` is "Close calendar", today's label.
  - `DateField`: `max` becomes `today` ("the latest pickable date"), because the calendar marks today. Its only caller,
    `DateChips`, already passes `today`. `DateChips`' props and both screens don't change.
- Reuses: `Chip`, `Icon`, `Pressable`, `Text`, `BottomSheet`, `addDays`, `shiftMonth`, `monthLabel`, `shortDate`,
  `numericDate`
- New dependencies: none. Removed: `@react-native-community/datetimepicker`

### The calendar's look

Title `monthLabel` ("December 2026"), then a row of weekday letters, then the weeks. Existing tokens only:

| Element               | Style                                                                                 | Contrast, light / dark |
| --------------------- | ------------------------------------------------------------------------------------- | ---------------------- |
| Weekday letters       | `caption`, `muted`                                                                    | 5.4 / 7.0              |
| Pickable day          | `body`, `text`                                                                        | 19.0 / 15.2            |
| Picked day (or today) | `bodyStrong`, `onAccent` on a `size.chip` (32pt) `accent` circle                      | 5.2 / 7.1              |
| Today, not picked     | `bodyStrong`, `accentText`; the weight means it isn't colour alone                    | 8.2 / 10.4             |
| Not pickable          | `body`, `muted`. Not `faint` ("never text"), nor 0.4 opacity, which falls under 4.5:1 | 5.4 / 7.0              |

**Day target**: each day is a `Pressable` with `flex: 1` and `minHeight: size.iconButton`; the circle is a View inside.
In the sheet's 20pt padding a day is 51.7pt wide at 402 but only 40 at 320. So the grid has `marginHorizontal:
-space.lg`, which leaves 4pt each side: 56.3 at 402, 52.4 at 375, 44.6 at 320. It also puts the first column's numbers
about under the title's left edge.

**Screen readers**: a day is a button named "Tuesday, 13 Oct 2026" (the column's weekday and `shortDate`), `disabled`
outside `min`–`today`, and the picked one's name ends in ", selected" ("Tuesday, 13 Oct 2026, selected"). No
`aria-selected`: it isn't valid on a button and may be silent on web (BACKLOG, 095 follow-up), and with it iPhone would
say it twice. The letters are `aria-hidden`: the names say them.

## Version

Bump: patch — 1.41.0 → 1.41.1
Why: §8b "production changes, with no new capability": people can already pick a date; this changes how it looks and
opens. Nothing installed depends on the removed package. If 139i merges first, this becomes one patch above its number
(rebase, take `main`'s, bump once).

## Slices

- [x] 0. Bump version to 1.41.1
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.41.1, or one patch above `main` after a rebase
- 1\. Dropped: `BottomSheet` is on `main` since #237.
- [x] 2. Lay a month out in weeks from Monday (~60 lines)
  - Files: src/format.ts, test/format.test.ts
  - Change: add `monthWeeks`. Blanks before the 1st are `(getUTCDay() + 6) % 7` of its UTC midnight; the last day is
    `addDays` −1 from the next month's 1st.
  - Tests: format.test.ts → `monthWeeks`, a table of blanks before / days / weeks:

    | Month   | Blanks | Days | Weeks | Why                               |
    | ------- | ------ | ---- | ----- | --------------------------------- |
    | 2026-06 | 0      | 30   | 5     | starts on Monday                  |
    | 2026-11 | 6      | 30   | 6     | starts on Sunday                  |
    | 2027-02 | 0      | 28   | 4     | 28 days from a Monday: no blanks  |
    | 2028-02 | 1      | 29   | 5     | leap year                         |
    | 2026-12 | 1      | 31   | 5     | the next month is in another year |
    | 2026-03 | 6      | 31   | 6     | the clocks change on the 29th     |

    Also: 2026-11's first and last weeks in full (`null` × 6 then `2026-11-01`; `2026-11-30` then `null` × 6), and the
    2026-06 row again with `vi.stubEnv('TZ', …)` for `Pacific/Kiritimati` and `America/Los_Angeles`. Checked in a scratch
    test: the stub does change local dates, and a local `getDay()` gives Sunday for that 1st in Los Angeles.

- [x] 3. Make the date field a pill as high as Today and Yesterday (~35 lines)
  - Files: components/DateField.tsx
  - Change: replace the field's `Pressable`, `Text` and styles with `Chip` (`label={numericDate(value)}`, a leading 18pt
    calendar icon, the same accessibility label and `disabled`). It fills the row as now. The pickers stay.
  - Verify: web at 402 and 320, New expense and savings entry: the three pills are 32 high in 44 boxes, on one line, the
    date isn't cut; an ended month's expense shows its date.
- [x] 4. Open the app's own calendar from the date field (~185 lines, ~80 of them deleted)
  - Files: components/CalendarSheet.tsx (new), components/DateField.tsx, components/DateChips.tsx, src/format.ts,
    src/theme.ts, demo-modules.txt, docs/design/design-system.md
  - Change: add `CalendarSheet` as above. `DateField` loses the hidden web input, the iOS modal, `toValue`, `WebInput` and
    its `Platform` branches. It calls `Keyboard.dismiss()` before opening, as `GoalField` does. A pick closes the sheet and calls `onChange` only if the date changed: both forms drop the
    saved other-currency amount on `onChange`, and re-picking the same day in today's calendars doesn't call it.
    `parseDate`'s comment loses "or seed the picker". `accentText`'s use (theme.ts, the design doc) gains "today in the
    calendar", and the doc's Components table gains a Calendar row. In demo-modules.txt `src/components/CalendarSheet.tsx`
    comes in and the package goes out (regenerate with `check-builds --accept`).
  - Verify: the manual checks in the AC table; `yarn mobile export:web && yarn mobile check-builds`.
- [x] 5. Remove the unused date picker package (~25 lines)
  - Files: apps/mobile/package.json, yarn.lock, apps/mobile/app.json, test/buildCheck.test.ts
  - Change: `yarn workspace @kopiyka/mobile remove @react-native-community/datetimepicker`, and delete its line in
    `plugins`. yarn.lock loses the workspace line and the package's own block, nothing else: its only dependency,
    `invariant`, is also used by react-native, expo-linking and expo-modules-core, so it stays in demo-modules.txt too.
    The build check test names the package as something the demo may hold: drop it from the sample and the test's name.
  - Tests: buildCheck.test.ts → "passes CategoryPicker and apiError" | Verify: `rg datetimepicker apps yarn.lock` finds
    nothing; `yarn mobile expo config --type public` works; `check-builds` passes.

About 310 changed lines. Slice 4 is over 150 because the old pickers go in the same commit;
splitting it would leave an unused component or two calendars.

## AC → evidence

| AC                                  | Evidence                                                                                                                                    |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Same height, 44pt touch area        | All three are `Chip`; slice 3: measure pill and button boxes on web, both screens; look on iPhone                                           |
| App's calendar on web and iPhone    | Slice 4: open it on both; slice 5: `rg datetimepicker` and `rg "type: 'date'"` find nothing in `src`                                        |
| Tokens and `Text` roles, Light/Dark | Lint's style-number rule; slice 4: view it in both themes on web, and on iPhone                                                             |
| Monday first, right weekday         | `monthWeeks` tests, with the two stubbed zones; slice 4: compare the current month with a real calendar                                     |
| Only `min` to `max`                 | Slice 4: tomorrow is muted, has `aria-disabled`, and a press does nothing; the 1st and today can be picked                                  |
| Pick sets and closes; closing keeps | Slice 4: pick a day; then Close, a press above, a press beside the column at 1200pt, and Esc, each leaving the date                         |
| Named days, selected announced      | Slice 4: read the web accessibility tree : "Tuesday, 13 Oct 2026", and only the picked day's name ends in ", selected"; VoiceOver on iPhone |
| Ended month's entry                 | Slice 3 and 4: open an ended month's expense and savings entry: the date shows, a press opens nothing, no Today or Yesterday                |

## Not doing (YAGNI)

- Month arrows, a year list, typing a date, ranges (out of scope in the brief).
- Arrow-key movement between days: Tab reaches each day, and no AC asks for more.
- A `Calendar` component apart from its sheet: there's one use.

## Risks

- 139i merges first — check before the push; if it has, rebase and renumber (demo-modules.txt: keep both sides' lines).
- The demo list changes more than expected — slice 4: the diff of `check-builds --accept` must be the two lines named.

## Open questions

- Blocking: none.
- Not blocking — the calendar icon moves from the field's right end to before the date, as icons sit in every other chip.
  Assumption: fine; the brief only says "with the date and a calendar icon".

## Follow-ups

- In a very short web window (a phone on its side, under about 410pt) a tall sheet's last rows can run off the bottom, since
  the sheet doesn't scroll. "All categories" has the same limit.

## Deviations

- The user chose a new row layout after slice 5: the date, Today and Yesterday take 45, 25 and 30% of the row with 12pt
  gaps, and the calendar icon goes back to the field's end (`Chip` gets `trailing`). Under 360pt wide or with
  larger system text each control starts from its own width instead, so no label is cut.

## Consolidate

- `monthWeeks`: LEAVE. No other code lays out days; it reuses `addDays` and `shiftMonth`.
- `CalendarSheet`: REUSE of `BottomSheet`, `Pressable` and `Text`. Its weekday names have no twin: `dayLabel` formats one
  date's short weekday.
- `DateField`: REUSE of `Chip`, replacing its own field styles.
