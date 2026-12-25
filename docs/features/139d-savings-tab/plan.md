# Plan: Savings, part 4: the Savings tab and the goal form

Status: approved <!-- draft → skeptic-approved → approved (by the user) -->
Brief: ./brief.md
Branch: feat/savings-tab
Base: origin/main (7e5e1914, version 1.35.0)

## Approach

Two reshapes come first and change nothing on screen: the Expenses row becomes a shared component, and the category form's
Icon field moves out of that form. Then the goal data, the form, and last the tab that links to it all. The API doesn't
change.

- **The shared row, `TileRow`, takes finished text and slots**, so a goal needs no fake plan. The progress bar and note are
  Expenses' `children`, "+" is its `action`, "of €120" its `amountNote`, and the drag handlers are optional.
- **The month lives in the route** (`/savings?month=2026-11`), as on Budget and Income, not in state as on Expenses. The tab
  bar already passes each tab's params on, so 139e's goal page, opened on a month, can come back to the same one.
- **The goal form is a screen of its own**, built like `income-item.tsx`. `CategoryForm` is tied to a month, over-income
  refusals and "not in this month", so it isn't reused. What they share is `normalizeName`, `normalizePlanned` and the Icon
  field. A second 40-line copy of that field, with its open state and labels, would drift; `priceAtDate` moved out in 139b
  for the same reason, a second domain. The name and amount checks stay separate: a few lines each.
- **Editing finds the goal in the list the tab loads**, as income does. Every month's list has all goals, so no second hook.
- **A tile's colour comes from `<goalId>-goal`.** The hash moves the hue by one degree per step of the last character, so
  `goal-1` and `goal-2` would look the same. With the id first, neighbours are 151° apart, and any two of ids 1–100 that
  are within five of each other are at least 20° apart.
- **Tab width.** Seven tabs get 47.8pt each at 375pt. At 320pt they would get 40pt, so there the bar's side margins shrink
  from 20pt to 6pt, which gives 44pt.

**Size: about 960 changed lines, measured (820 added, 140 removed), twice the brief's estimate.** 330 are the two
reshapes (slices 1 and 2), 125 are tests. I built all of it in a scratch copy: typecheck, lint, format, the app's tests, both
web builds and `check-builds` pass, and I ran it in headless Chrome on a stub API. I suggest one PR in eight commits. The
split, if you want one: slices 1 and 2 first as their own patch PR (1.35.1), then the rest, about 630 lines. The rest
doesn't split well: a tab that can't add a goal, or a form nothing opens, isn't worth shipping.

Alternative considered: a copy of the Icon field in the goal form. It saves about 90 lines and leaves `CategoryForm` alone,
but the two forms would then differ at the first change.

## Contracts

**DB, API:** none. The app reads and writes 139's routes:

| Call                                            | Sends                              | Refusals the form words               |
| ----------------------------------------------- | ---------------------------------- | ------------------------------------- |
| `GET /api/ledgers/:id/savings?month=YYYY-MM`    | —                                  | —                                     |
| `POST /api/ledgers/:id/savings/goals`           | `{ name, starting, icon }`         | —                                     |
| `PUT /api/ledgers/:id/savings/goals/:goalId`    | only the changed ones of the three | 404 `not_found`                       |
| `DELETE /api/ledgers/:id/savings/goals/:goalId` | —                                  | 404 `not_found`, 409 `goal_not_empty` |

An API older than the app answers 404 `not_found` to all of them. The tab then shows its load error with Retry, and adding a
goal says "Couldn't save", not "gone": only an edit or a deletion reads `not_found` as a deleted goal.

**Types:** `SavingsGoal` in `api/types.ts`: `goalId`, `name`, `icon: string | null`, `startingEur`, `balanceEur`, `addedEur`.

**Data:**

```ts
// data/useSavings.ts, on useFocusLoad
useSavings(ledgerId: number, month: string): { goals: SavingsGoal[] | null; error: boolean; reload: () => void }
// data/savings.ts
addGoal(ledgerId, fields: GoalFields); editGoal(ledgerId, goalId, changes: Partial<GoalFields>); deleteGoal(ledgerId, goalId)
// data/goalForm.ts, pure
interface GoalFields { name: string; starting: string; icon: string | null }
checkGoal(nameText, startingText, editing: boolean): Omit<GoalFields, 'icon'> | { error: string }
changedGoalFields(fields: GoalFields, current): Partial<GoalFields>
GOAL_GONE: string; goalRefusedText(code: string | null): string | null
// data/savingsFigures.ts, pure
goalTileKey(goalId): string; savingsTotals(goals): { savedCents; addedCents }; addedText(addedCents, month): string
```

**Components:**

```ts
// components/TileRow.tsx
{ tileKey: string; name: string; icon: string | null; amount: string; amountNote?: string; label: string; hint?: string;
  onPress: () => void; drag?: DragHandlers; action?: ReactNode; children?: ReactNode }
// components/CategoryIconPicker.tsx: CategoryIconField is exported, the picker itself no longer
{ value: string | null; onChange: (icon: string | null) => void; disabled: boolean; hint?: string }
// components/AmountFields.tsx: AmountField gets label?: string, 'Amount' by default ("Amount in EUR")
```

**Routes:** `(tabs)/savings.tsx`, and the modal `/goal-form` (add) or `/goal-form?goalId=4` (edit), registered in
`app/_layout.tsx` inside the signed-in group. Closing the form goes back, or to `/savings` when it was opened from a link.

**Tabs:** `TabName` and `TABS` get `savings` ("Savings", icon `savings`, `/savings`) after `expenses`. `readTabs`,
`tabTitle`, `useTabItems` and `(tabs)/_layout.tsx` all read `TABS`, and both `PageTabBar` fallbacks stay as they are. The demo
has its own list and layout, so it stays at four tabs.

**Texts:**

- Card: "Saved by the end of December", the total, "€150 added in December". Row: the same "€50 added in December", left
  out at €0. Row label: "Vacation, €650, €150 added in December".
- Empty: "No savings goals yet" with "Add a goal".
- Under the starting amount: "What you'd saved before adding the goal here. It counts in every month."
- Refusals: "This goal holds money, so it can't be deleted. Its balance has to be €0 first." and "This goal isn't there any
  more." The second also hides Save and Delete.

**Reuses:** `useFocusLoad`, `LoadState`, `EmptyMonth`, `MonthSwitcher`, `ScreenHeader`, `ModalFormScreen`, `AmountField`,
`CategoryTile`, `normalizeName`, `normalizePlanned`, `useAnnouncedError`, `usePushOnce`, `backOr`, `parseMonthParam`,
`parseIdParam`.

**New dependencies:** none. The tab icon is Lucide's piggy bank, already in the repo as a category icon.

## Version

Bump: minor — 1.35.0 → 1.36.0
Why: §8b's `minor` row, "new screen, tab or user action". Everything that exists keeps working. Before the push and the
merge, check that `git show origin/main:package.json` is still below it.

## Slices

Line counts (added + removed) come from the draft; those of slices 4–8 are divided up by hand.

- [x] 0. Bump version to 1.36.0
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.36.0
- [x] 1. Move the Expenses row into a shared component (≈ 185)
  - Files: apps/mobile/src/components/TileRow.tsx, apps/mobile/src/app/(tabs)/expenses.tsx, apps/mobile/demo-modules.txt
  - Change: `TileRow` as above, with the row's styles and its "two sibling buttons" comment; Expenses passes the rest in.
    `demo-modules.txt` gains `src/components/TileRow.tsx`, the only new module that reaches the demo.
  - Verify: layout snapshots (`docs/design/layout-snapshots.md`) of Expenses in the current and an ended month, light and
    dark, with a category under, near and over its plan. The before set is taken on the base. Then a drag, a tap and "+" by
    hand. `yarn mobile export:web && yarn mobile check-builds`.
- [x] 2. Move the category form's icon field beside its picker (≈ 135)
  - Files: apps/mobile/src/components/CategoryIconPicker.tsx, apps/mobile/src/components/CategoryForm.tsx
  - Change: `CategoryIconField` holds the label, the button, its open state and the picker. The picker is no longer exported.
  - Verify: layout snapshots of `/category-form` for adding and editing, picker closed and open, light and dark; pick an
    icon and save it.
- [x] 3. Load a month's savings goals and add up their figures (≈ 110)
  - Files: apps/mobile/src/api/types.ts, apps/mobile/src/data/useSavings.ts, apps/mobile/src/data/savingsFigures.ts,
    apps/mobile/test/savingsFigures.test.ts
  - Tests: savingsFigures.test.ts → balances €150.10 + €20.20 and added €0.10 + €0.20 give 17030 and 30 cents; no goals
    give 0; the added text at €50, €12.50 and €0; "gives goals made one after another clearly different hues": ids 1–30,
    each at least 15° from the next three.
- [x] 4. Check a goal's fields and send only the changed ones (≈ 105)
  - Files: apps/mobile/src/data/goalForm.ts, apps/mobile/src/data/savings.ts, apps/mobile/test/goalForm.test.ts
  - Change: `checkGoal`, `changedGoalFields`, `addGoal` and `editGoal`. A blank starting amount is €0 for a new goal and
    refused for an old one, so clearing the field can't wipe it, as for a category's plan.
  - Tests: goalForm.test.ts → trimmed name and "500,5" → "500.50"; 40 characters pass; blank and 41-character names, "-1",
    "1.234" and nine digits refused; blank amount when adding and when editing; a rename sends the name alone, a cleared icon
    sends `null`, nothing changed gives `{}`.
- [x] 5. Add the form for a new savings goal (≈ 145)
  - Files: apps/mobile/src/app/goal-form.tsx, apps/mobile/src/app/\_layout.tsx, apps/mobile/src/components/AmountFields.tsx
  - Change: the modal with name, starting amount, its line, icon and Save, and `automaticallyAdjustKeyboardInsets`, as in
    `CategoryForm`. Until slice 8 nothing links to it, and closing it lands on the not-found page.
  - Verify: at `/goal-form` on web, a blank name and "abc" as the amount are refused with no request sent; a save sends
    `{ name, starting, icon }`; offline, the error shows and the fields keep their text; `/income-item` still says
    "Amount in EUR".
- [x] 6. Edit and delete a savings goal from its form (≈ 80)
  - Files: apps/mobile/src/app/goal-form.tsx, apps/mobile/src/data/savings.ts, apps/mobile/src/data/goalForm.ts,
    apps/mobile/test/goalForm.test.ts
  - Change: `EditLoader` (it reads the current month's list), the prefilled form, "Delete goal", `deleteGoal` and
    `goalRefusedText`. Save with nothing changed closes the form without a request, as `category-form.tsx` does; the API
    answers 400 to an empty body.
  - Tests: goalForm.test.ts → each code's text, and `null` for any other code and for none. Verify: `/goal-form?goalId=4`
    edits; `?goalId=` says the link isn't valid; an unknown id says the goal isn't there; deleting a goal with money is
    refused in words, and Save still works after it. Save on an untouched goal closes with no request sent.
- [x] 7. Fit the tab bar to more tabs on a narrow screen (≈ 15)
  - Files: apps/mobile/src/components/TabBar.tsx, docs/design/design-system.md
  - Change: the side margin is `Math.min(space.xl, (width - tabs × 44) / 2)`, with `useWindowDimensions`. With six tabs, or
    the demo's four, it stays 20 at every width from 320pt. The design doc's "20pt in from each side" gets the exception.
  - Verify: the bar's box at 320, 375 and 390 is the same as before.
- [x] 8. Show savings goals on their own tab (≈ 190; over 150, because the screen alone is 134)
  - Files: apps/mobile/src/app/(tabs)/savings.tsx, apps/mobile/src/tabs.ts, apps/mobile/src/components/Icon.tsx,
    apps/mobile/src/components/TabBar.tsx (the "6 of 6" comment), apps/mobile/src/demo/tabItems.ts (its comment),
    apps/mobile/scripts/buildCheck.mts, and the tests below
  - Change: the screen, the tab and its icon. The header's "+" ("Add a goal") opens `/goal-form`; it shows once the goals
    have loaded, in every month, ended ones included (Income and Budget hide theirs). Rows open the form in ended months
    too. The card shows only with loaded goals, inside `LoadState`; a ledger with none shows the empty state alone. Both new route files join `BANNED_IN_DEMO`, like the app's other screens the
    demo doesn't have.
  - Tests: tabList, tabItems and tabs tests → seven tabs in order, `savings` read as a tab with its month, and titled;
    demoTabItems → still four; buildCheck → both routes banned. Verify: the manual checks below.

## AC → evidence

"QA" is the web build with the real local API and two QA users in one ledger; entries are added through the API, since the app
can't add money yet.

| AC                                         | Evidence                                                                                                          |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| Savings in every tab bar, marked when open | tabList, tabItems and tabs tests; QA on the tab, a category's page and the expense form                           |
| Balances, total and added per month        | savingsFigures tests; QA with entries in two months, stepping back one. The API's figures are 139's tests         |
| One shared row, Expenses unchanged         | both screens render `TileRow`; slice 1's snapshots                                                                |
| Empty state adds the first goal            | QA in a ledger without goals                                                                                      |
| A new goal is listed, for both members     | QA: with and without an amount and an icon, then as the second user                                               |
| Goals can change whichever month is shown  | QA: with an ended month open, add from the header, edit and delete                                                |
| An edit shows, and the colour stays        | QA: change each field; `goalTileKey` reads only the id                                                            |
| Delete at €0; refused with money           | goalForm test for the text; QA for both                                                                           |
| Refused in words; failures keep the text   | goalForm tests; QA: offline save, and a goal the second user deleted meanwhile                                    |
| Loading, Retry, failed refresh             | `LoadState`, as on the other tabs; QA with `window.fetch` failing, on first load and after coming back to the tab |
| 44pt tabs, and the bar fits                | measured at 375 and 320 with `getBoundingClientRect`. The draft: 47.8pt and 44pt, the bar at 6–314 of 320         |
| VoiceOver, light and dark                  | the labels read on web; VoiceOver and both themes on iPhone: each row one stop, the card two                      |
| The demo: four tabs, no savings            | demoTabItems and buildCheck tests; `check-builds`; the demo opened at phone width                                 |

## Not doing (YAGNI)

- A goal's page, the row's "+", Home's card: 139e. `TileRow`'s `action` slot is already there for Expenses.
- A month in the form's link: goals aren't month data, and Back returns to the tab with its month.
- `GET /savings/goals/:goalId` in the app: 139e needs it for the entries.
- A "Goals" heading above the rows, a shared card component for one figure, `TileRow` on Budget (its row has no second line).
- Saying up front that a goal can't be deleted: the server decides, over all months.

## Risks

- **The reshapes move something.** Compared in the draft on web, light and dark: Expenses in both months, the category form
  with the picker closed and open, and the income form. All the same, except that each Expenses amount is 0.03px narrower,
  since "of €700" is now one piece of text. The snapshot script rounds to 0.5, so it may show that as a 0.5 step in an
  amount's x or width; anything else is a real difference.
- **iPhone isn't covered by the draft.** Dragging a row on Expenses, the modal's keyboard and VoiceOver need the phone, in
  slices 1, 5 and 8.
- **The demo picks up savings code.** The draft's demo build gained only `TileRow`. The module list fails on anything else.
- **Another PR takes 1.36.0 first:** see Version.

## Open questions

- Settled at Gate A, under the user's standing OK for this run: one PR of about 960 lines, as for 139c; deleting a goal
  doesn't ask first; the tab's icon is the piggy bank.

## Follow-ups

- For 139e: the row's tap and its hint ("Edits the goal") change to the goal's page, whose tab bar needs
  `PageTabBar fallback="savings"`.
- For 139f: `GET /savings` will also list deleted goals, with a flag. `EditLoader` finds a goal in that list, so it must then
  treat a deleted one as gone.

## Deviations

## Consolidate

CONSOLIDATE: reused 0 · extracted 0 · left 3 (slices 1 and 2 already shared the row and the icon field)

- LEFT `checkGoal` beside `checkFields` (`data/categoryForm.ts`): two copies of four lines on the shared `normalizeName` and
  `normalizePlanned`, and a category lets an untouched long name from Notion pass.
- LEFT `changedGoalFields` beside `changedFields`: the same shape over different field names.
- LEFT the goal form's save lock (`inFlight`, `busy`, `gone`) beside the income and category forms': each words its own
  refusals and leaves its own way, and 128 shared the frame but kept this part per form.
