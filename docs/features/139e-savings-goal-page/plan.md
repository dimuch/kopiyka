# Plan: Savings, part 5: a goal's page, adding money, and Home's card

Status: approved <!-- draft → skeptic-approved → approved (by the user) -->
Brief: ./brief.md
Branch: feat/savings-goal-page
Base: origin/main (a3a34836, version 1.36.0)

## Approach

First the goal's own page and Home's card, then the entry form that the page and the tab open. The API doesn't change.

- **One hook loads a goal with its entries**, for the page, the entry form and the goal form. The API has no route for a
  single entry, so the entry form finds it in its goal, and its link names both. The goal form stops looking its goal up in a
  month's list, so 139f can add deleted goals to that list without touching the form.
- **The entry form is a modal, like the goal form**, built from the expense form's parts: `AmountFields`, `DateChips`,
  `useRate`, `otherAmountText` and `expenseLocked`. It closes after a save.
- **The month travels in the links** (`/goal/4?month=2026-11`), only as the way back. Back pops to the tab, which kept its
  month. The param matters after a reload on web, and when a goal is deleted: the form then goes to the tab with
  `router.dismissTo`, past the page, and a path without the month would reset it.
- **Undo shows on the goal's page, and on the Savings tab when the page is gone.** The page's bar would vanish with the page
  if you delete an entry and then the goal itself, so "Edit" hands a bar still showing back to `setPendingUndo`. The next
  screen to gain focus takes it: the page again (with a new 10 seconds), or the tab. `undo.ts` doesn't change.
- **Days show their year and no total.** The entries run over all time, so a category's "TUE 29 SEP" would be ambiguous. A
  day's total would have to mix money in and out once 139f lists expenses there.

**What stays separate, by the rule of three.** The amount state (typed side, stored other side) becomes a second copy of about
20 lines, and the day rows and `entriesByDay` a second copy of the category page's and `groupByDay`. Neither the expense form nor the category page is edited.
The only file the demo shares that changes is `TileRow`, which loses its `hint` prop: the goal row was its one user.

**Size: 822 changed lines, measured (758 added, 64 removed), 80 of them tests, twice the limit.** I built all of it in a
scratch copy: typecheck, lint, format, the app's tests, both web builds and `check-builds` pass, and I walked the flows in
headless Chrome at 375×667 on a stub API. The seam for a split is after slice 4:

1. The goal's page, read-only, and Home's card: slices 1–4, about 470 lines, 1.37.0.
2. Adding, editing, deleting and Undo: slices 5–7, about 355 lines, 1.38.0.

Each part works alone. I suggest one PR, as for 139c and 139d: nothing is deployed before 139i, so a split only makes the
reviews smaller and costs a second round of checks.

Alternative considered: the entry form as a page with the tab bar, like the expense form. It needs its own frame, keyboard
handling and lock against leaving mid-save, all of which `ModalFormScreen` has. Sharing one form with expenses lost too:
categories, name suggestions and "Added…" would each need a switch.

## Contracts

**DB, API:** none. The app starts using these, all under `/api/ledgers/:id/savings`:

| Call                             | Sends                                   | Refusals the app words                                                                      |
| -------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------- |
| `GET /goals/:goalId`             | —                                       | 404 `not_found`                                                                             |
| `POST /goals/:goalId/entries`    | `{ entryDate, note, amount, currency }` | 404 `not_found` (the goal), 409 `month_ended`, 400 `date_in_future`, 503 `rate_unavailable` |
| `PUT /entries/:entryId`          | the same, the whole entry               | the same; `not_found` is the entry or its goal                                              |
| `DELETE /entries/:entryId`       | —                                       | 404 `not_found`, 409 `month_ended`                                                          |
| `POST /entries/:entryId/restore` | —                                       | 404 `not_found`, 409 `month_ended`, both through `restoreRefusedText`                       |

**Types** (`api/types.ts`): `SavingsEntry` (`entryId`, `entryDate`, `note`, `amountEur`, `amountUah`, `enteredCurrency`) and
`SavingsGoalEntries extends Omit<SavingsGoal, 'addedEur'>` with `entries`; its `balanceEur` is over all time.

**Data and helpers:**

```ts
// data/useGoal.ts, on useFocusLoad. A 404 not_found resolves to { goal: null }: gone, not an error to retry
interface LoadedGoal { goal: SavingsGoalEntries | null }
useGoal(ledgerId, goalId): { value: LoadedGoal | null; error: boolean; reload: () => void }
// data/savings.ts
interface EntryInput { entryDate: string; note: string; amount: string; currency: Currency }
saveEntry(ledgerId, goalId, entryId: number | null, input); deleteEntry(ledgerId, entryId); restoreEntry(ledgerId, entryId)
// data/entryForm.ts, pure
ENTRY_GONE: string; entryRefusedText(code: string | null, month: string, adding: boolean): string | null
// data/savingsFigures.ts, pure
entriesByDay(entries): { date: string; entries: SavingsEntry[] }[]
savingsCard({ goals, error }): HomeCard   // here, not in homeCards.ts, which the demo bundles
// savingsTab.ts, beside closeToBudget.ts
savingsTab(month: string | null): Href    // '/savings', on the month when there is one
```

**Component:** `components/GoalLoad.tsx`, `{ value, error, reload, children: (goal) => ReactNode }`: `LoadState` with the goal's
load message, and `GOAL_GONE` for a goal that's gone. Three callers: the page and both forms.

**Routes**, both registered in `app/_layout.tsx` in the signed-in group and added to `BANNED_IN_DEMO`. `month` is optional
in all of them, and a malformed one is ignored:

| Route                                    | What                                      | Exits                                                                    |
| ---------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------ |
| `/goal/[goalId]?month=`                  | the page, `PageTabBar fallback="savings"` | Back, or the tab on `month` when there's nothing to go back to           |
| `/savings-entry?goalId=&month=`          | modal, "Add money"                        | the same, after a save too                                               |
| `/savings-entry?goalId=&entryId=&month=` | modal, "Edit entry"                       | the same, after a save or a deletion too                                 |
| `/goal-form?month=`, `&goalId=`          | as today                                  | the same; after deleting the goal, `router.dismissTo(savingsTab(month))` |

**Texts:**

- Page: "Balance", the amount, "Starting amount €500" when it isn't €0. A row is the note, or "Money added" without one, with
  ₴ under it and € at the end. A day's heading is `shortDate(date)`, "29 Sep 2026". No entries: "No money added yet."
- Buttons: "Add money to Vacation" on the row and the page, "Edit goal" on the page.
- Form: "For Vacation" at the top; Save, and "Delete entry" when editing. An ended entry shows `monthEndedText`, "November has
  ended, so it can't change.", with every field locked and no buttons. The note field has `maxLength` 200, as the API allows,
  and is sent trimmed. A blank or bad amount: "Enter an amount above 0, like 120 or 120.50."
- Failures: "Couldn't load this goal.", "Couldn't save." and "Couldn't delete.", each with "Check your connection and try
  again.", as in the goal form.
- Refusals: "This entry isn't there any more.", "This goal isn't there any more." (when adding), "That date is in the future.",
  "The NBU rate for that day isn't available. Try again later.", and `monthEndedText`. The first two lock the form; after the
  others what was typed stays, with Save.
- Undo: "Deleted €100 from “Vacation”".

**Reuses:** `useFocusLoad`, `LoadState`, `LoadError`, `ModalFormScreen`, `ScreenHeader`, `PageTabBar`, `UndoToast`,
`useToastRoom`, `useUndoOffer`, `setPendingUndo`, `AmountFields`, `DateChips`, `useRate`, `rateLabel`, `otherAmountText`,
`normalizeAmount`, `shortDate`, `expenseLocked`, `firstOpenDate`, `monthEndedText`, `restoreRefusedText`, `useAnnouncedError`,
`CategoryTile`, `goalTileKey`, `savingsTotals`, `useSavings`, `usePushOnce`, `backOr`, `parseIdParam`, `parseMonthParam`.

**New dependencies:** none.

## Version

Bump: minor — 1.36.0 → 1.37.0
Why: §8b's `minor` row, "new screen, tab or user action". Everything that exists keeps working. Before the push and the
merge, check that `git show origin/main:package.json` is still below it.

## Slices

Line counts (added + removed) are the draft's, divided between slices by hand.

- [x] 0. Bump version to 1.37.0
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.37.0
- [x] 1. Load a savings goal with its entries, and open its form on it (≈ 125)
  - Files: apps/mobile/src/api/types.ts, apps/mobile/src/data/useGoal.ts, apps/mobile/src/components/GoalLoad.tsx,
    apps/mobile/src/app/goal-form.tsx
  - Change: the types, the hook and `GoalLoad`; the goal form's `EditLoader` uses them instead of the month's list.
  - Verify: `/goal-form?goalId=4` edits as before; an unknown id says the goal isn't there, without Retry; with
    `window.fetch` failing, the load error has Retry and it works.
- [x] 2. Show a savings goal on its own page (≈ 175; over 150, a new screen with its way in and out)
  - Files: apps/mobile/src/app/goal/[goalId].tsx, apps/mobile/src/savingsTab.ts, apps/mobile/src/app/goal-form.tsx,
    apps/mobile/src/app/\_layout.tsx, apps/mobile/src/app/(tabs)/savings.tsx, apps/mobile/src/components/TileRow.tsx,
    apps/mobile/scripts/buildCheck.mts, apps/mobile/test/buildCheck.test.ts
  - Change: the page with the tile, name, balance card and "Edit goal". A goal's row opens it, and the `hint` prop goes. The
    goal form takes the month and leaves a deleted goal through `dismissTo`.
  - Tests: buildCheck.test.ts → the route is banned in the demo. Verify: with an ended month open, tab → goal → Back, and tab →
    goal → Edit → Delete both end on that month; the same from a reloaded page; `/goal/abc` says the link isn't valid.
- [x] 3. List the money added to a goal, by day (≈ 95)
  - Files: apps/mobile/src/app/goal/[goalId].tsx, apps/mobile/src/data/savingsFigures.ts,
    apps/mobile/test/savingsFigures.test.ts
  - Tests: savingsFigures.test.ts → `entriesByDay`: two entries on one date and one a year earlier keep their order; none
    give none. Verify: entries with and without a note added through the API, plus one dated last year inserted with SQL into
    the QA database (the API refuses an ended month).
- [x] 4. Show the total saved on Home (≈ 75)
  - Files: apps/mobile/src/app/(tabs)/index.tsx, apps/mobile/src/data/savingsFigures.ts,
    apps/mobile/test/savingsFigures.test.ts
  - Change: the card after Expenses, from the current month's list. The invites and cards sit in a `ScrollView` that ends
    above the tab bar or the Undo bar; the title stays put. `HomeCards`, `moneyCards` and the demo's Home don't change.
  - Tests: savingsFigures.test.ts → `savingsCard`: loading, failed, no goals "Not set", goals at €0 "€0", a sum with cents, a
    failed refresh that keeps its figure. Verify: at 375×667 the cards' boxes; with two invites, scroll to Settings.
- [x] 5. Add money to a savings goal (≈ 230; over 150, because the form alone is about 175)
  - Files: apps/mobile/src/app/savings-entry.tsx, apps/mobile/src/data/entryForm.ts, apps/mobile/src/data/savings.ts,
    apps/mobile/src/app/\_layout.tsx, apps/mobile/src/app/goal/[goalId].tsx, apps/mobile/src/app/(tabs)/savings.tsx,
    apps/mobile/scripts/buildCheck.mts, apps/mobile/test/entryForm.test.ts, apps/mobile/test/buildCheck.test.ts
  - Change: the form for adding, `saveEntry`, and "+" on the page and on each row, in ended months too.
  - Tests: entryForm.test.ts → each code's text, `not_found` for both the goal and the entry, `null` for any other code and
    for none; buildCheck.test.ts → the route is banned. Verify: €100 with only the amount sends today's date and `''` as the note;
    ₴ shows its € side; blank, a 2099 date typed on web, a missing rate and offline are each said in words, and the text stays.
- [x] 6. Edit a savings entry, or view one from an ended month (≈ 60)
  - Files: apps/mobile/src/app/savings-entry.tsx, apps/mobile/src/app/goal/[goalId].tsx
  - Change: the page's rows become buttons ("Edit this entry" or "View this entry" as the hint). The form starts from the entry
    with its stored amounts, or locked with the reason.
  - Verify: an edit shows on the page; an ended entry, seeded with SQL, has no Save; `&entryId=`, no `goalId` and `goalId=abc` say the link isn't valid, an unknown id that
    the entry isn't there; an entry whose goal another member just deleted.
- [x] 7. Delete a savings entry, with Undo (≈ 65)
  - Files: apps/mobile/src/app/savings-entry.tsx, apps/mobile/src/data/savings.ts, apps/mobile/src/app/goal/[goalId].tsx,
    apps/mobile/src/app/(tabs)/savings.tsx
  - Change: "Delete entry" without a question first, as for an expense; the Undo bar on the page (outside `GoalLoad`, so it
    stays when the goal is gone) and the tab; the hand-over on
    "Edit goal", for a bar in `offer` or `failed`.
  - Verify: the Undo checks in the table below.

## AC → evidence

"QA" is the web build with the real local API and two QA users in one ledger, then an iPhone. The draft passed the web
checks against a stub API that follows the routes' rules.

| AC                                                  | Evidence                                                                                                                                      |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| The page: balance, starting amount, entries by day  | `entriesByDay` test; QA with and without a starting amount                                                                                    |
| "+" on the row and the page; new figures everywhere | QA: add from each, then read the page, the tab on this month, and Home                                                                        |
| EUR or UAH, €100 with only the amount               | existing `useRate` and `otherAmountText` tests; QA: the request bodies                                                                        |
| Edit, delete, Undo with the same figures            | QA: note the row before, delete, Undo, compare                                                                                                |
| Undo with the goal deleted in between               | QA twice: the second user deletes the goal while the bar shows; and I delete the entry, then the goal through Edit, and press Undo on the tab |
| Ended month read-only; ended and future dates       | `entryRefusedText` test; QA: an entry stored last month, and a 2099 date typed on web. The picker can't reach an ended month                  |
| Failures in words, text kept                        | `entryRefusedText` test; QA: slices 1, 5 and 6's checks                                                                                       |
| Savings marked; Back on the tab's month             | QA: from an ended month, from a page reloaded on web, and with the tab bar                                                                    |
| Home's total, "Not set", all reachable              | `savingsCard` test; QA at 375×667 with none and two invites                                                                                   |
| The goal form from the page; delete returns         | QA: slice 2's checks                                                                                                                          |
| VoiceOver, light and dark                           | labels read on web; VoiceOver and both themes on iPhone: the balance one stop, each entry one stop with its hint, each "+" naming its goal    |
| Expense form, category page, Expenses as before     | their files don't change, nor any component they use but `TileRow`; layout snapshot of Expenses for that                                      |
| The demo: four tabs, its Home, no savings           | `check-builds` with `demo-modules.txt` unchanged (159 modules in the draft); buildCheck tests                                                 |

## Not doing (YAGNI)

- The category page's collapsing total and ⋯ menu: `CompactTotal` says "spent", and the page has one action, Edit.
- Totals per day, or a list type that could hold expenses: 139f decides those with its data.
- "€20 short": 139g. A balance can't be negative before 139f.
- Staying open after a save to add another entry, as the expense form does.
- A shared "+" component for its two uses, or a shared amount hook (see Approach).

## Risks

- **iPhone isn't covered by the draft.** Check in slice 2 that `dismissTo` closes the modal and the page under it in one
  move, and in slice 5 that the date sheet (a React Native `Modal`) opens over the modal form and that Save stays reachable
  above the number keyboard.
- **A handed-over Undo is never taken.** Every way out of the goal form ends on the page or the Savings tab, and both take it.
  Slice 7 checks Back and Delete.
- **The demo picks up savings code.** The module list fails on anything new.
- **Another PR takes 1.37.0 first:** see Version.

## Open questions

- Settled at Gate A, under the user's standing OK for this run: one PR, as for 139c and 139d. "+" on the tab in an ended month
  adds to today, as the brief asks; the form shows the date. Home scrolls, because two pending invites already push Settings
  under the tab bar.

## Follow-ups

- For 139f: once `GET /savings` also lists deleted goals, `savingsTotals`, `savingsCard`'s "Not set" and the tab's rows have to
  treat them on purpose. The goal form no longer reads that list.
- For 139f: the page's list, `entriesByDay` and "No money added yet." are where the paid expenses join.

## Deviations

## Consolidate

CONSOLIDATE: reused 0 · extracted 0 · left 4 (`GoalLoad`, `useGoal` and `savingsTab` already serve three callers each)

- LEFT the entry form's amount state (typed side, stored other side) beside the expense form's: a second copy of about 20
  lines. The expense form also resets it for "Added…", and the demo bundles it.
- LEFT the page's day rows and `entriesByDay` beside the category page's and `groupByDay`: other date field, no total, and
  the year shown.
- LEFT the two "+" buttons with "Add money to …": one line of props each, with different params.
- LEFT `entryRefusedText` beside the expense form's error texts: worded per screen, by convention.
