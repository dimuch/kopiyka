# Plan: Savings, part 7: pay an expense from savings, in the app

Status: approved <!-- draft → skeptic-approved → approved (by the user) -->
Brief: ./brief.md
Branch: feat/savings-from
Base: origin/main with 139h merged (version 1.39.0); planned against 67506c3d (1.38.0), whose app is the same

## Approach

First what the app shows (short, used, deleted, a goal's expenses), then the choice on the expense form. The API doesn't
change, and every acceptance criterion can be met without a change to it.

- **"From savings" is one field on the form**, between the amounts and Add. It says "None", or the goal's name and balance,
  and opens a sheet from the bottom with None and the goals. The sheet's frame is the category sheet's, moved into
  `BottomSheet` first, so both use one.
- **The goals come from the month's list, `useSavings`**, for the month the form opens in. Only the current month's expenses
  can change, so its balances are today's. An expense that names a deleted goal moved money in its own month, so that goal
  is in `deletedGoals` there, with its name.
- **Only a changed choice is sent.** An edit that leaves the goal alone keeps one that was deleted since, and one that
  another member set meanwhile. A new expense without a goal sends exactly what it sends today.
- **`useSavings` gives the whole reply**, `goals` and `deletedGoals`, instead of a bare list. Each caller then has to say
  what it does with deleted goals. The totals count them; Home's "Not set" doesn't.
- **A row without `onPress` is only read**: `TileRow` draws the same content with no button. Only deleted goals use it.
- **Balances below €0 go through one function**, `balanceText`: "€20 short". Screens add the `danger` colour.

Alternative considered: chips for the goals on the form, like the categories, with no sheet and no `BottomSheet`. It lost
because each goal needs its balance beside its name, so a few goals take several rows and push Add down for everyone.

**Size: 902 changed lines, measured (667 added, 235 removed), 141 of them tests.** One PR: the user decided on one per part
of 139, also over the 400-line guide. Slices 3, 4, 5 and 7 are over the 150-line guide. Slice 5 only moves code. Splitting slice 3 would leave a total that counts goals the
screen doesn't show. Slices 4 and 7 are each one screen change, with no useful half.

**How it was measured.** All of it was built in a scratch clone, one commit per slice. Format, types, lint and the app's
tests pass at every slice. Both web builds and `check-builds` pass at the end. The flows below were walked in headless
Chrome on a stub that follows 139f's rules, not on the real API. The clone's `apps/mobile` differs from 67506c3d only in the
version number, and the whole diff applies there (`git apply --check`).

## Contracts

**DB, API:** none. The app starts using these, all in `main` since 139f, under `/api/ledgers/:id`:

| Call                          | What's new to the app                                                             |
| ----------------------------- | --------------------------------------------------------------------------------- |
| `GET /savings?month=`         | `usedEur` on each goal; `deletedGoals`, the same shape as `goals`                 |
| `GET /savings/goals/:goalId`  | `expenses[]`, newest first. A deleted goal is 404 `not_found`                     |
| `POST /expenses`, `PUT …/:id` | `savingsGoalId`: a goal, `null` for none, left out to keep it. 400 `unknown_goal` |
| every expense reply           | `savingsGoalId`: a number or `null`, also when that goal was deleted since        |

**Types** (`api/types.ts`):

```ts
interface Expense { …; savingsGoalId: number | null }
interface SavingsGoal { …; usedEur: string }
interface SavingsMonth { goals: SavingsGoal[]; deletedGoals: SavingsGoal[] }
interface GoalExpense extends Pick<Expense, 'expenseId' | 'expenseDate' | 'name' | 'categoryId'
  | 'amountEur' | 'amountUah' | 'enteredCurrency'> { categoryName: string }
interface SavingsGoalEntries extends Omit<SavingsGoal, 'addedEur' | 'usedEur'> { entries: SavingsEntry[]; expenses: GoalExpense[] }
```

**Data and helpers:**

```ts
// data/expenses.ts
interface ExpenseInput { …; savingsGoalId?: number | null }
// data/useSavings.ts: useFocusLoad's own result, no longer renamed
useSavings(ledgerId, month): { value: SavingsMonth | null; error: boolean; reload: () => void }
// data/savingsFigures.ts, pure
balanceText(cents): string                        // '€200', '€20 short'
movedText(addedCents, usedCents, month): string   // replaces addedText
savingsTotals(month: SavingsMonth): { savedCents; addedCents; usedCents }   // deleted goals counted
movesByDay({ expenses, entries }): { date; expenses; entries }[]            // replaces entriesByDay
goalChoices(month: SavingsMonth, storedId: number | null): { goal: SavingsGoal; deleted: boolean }[]
changedGoal(goalId: number | null, storedId: number | null): { savingsGoalId?: number | null } // {} when unchanged
savingsCard({ value, error }): HomeCard
```

**Components:**

```ts
TileRow      amountColor?: 'danger'; onPress becomes optional
BottomSheet  { visible, title, closeLabel, onClose, children }              // used by CategorySheet and GoalField
GoalField    { savings: SavingsMonth; value: number | null; storedId: number | null; onChange(goalId | null); disabled }
```

**Texts:**

| Where                       | Text                                                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| The month's moves           | "€50 added in October" · "€300 used in October" · "€50 added, €300 used in October"                                      |
| A deleted goal's row        | "Deleted", then the month's moves if any: "Deleted · €300 used in October"                                               |
| An expense on a goal's page | its name ("Expense" when it has none), "Car · ₴14,700", "−€300". Read out as "Winter tyres, Car, €300 used"              |
| The field                   | "From savings", then "None", "Vacation €500", "Old bike Deleted". In an ended month only the name, or name and "Deleted" |
| 400 `unknown_goal`          | "That savings goal was deleted. Choose another one, or None." The field then says "Deleted goal"                         |
| The goals didn't load       | "Couldn’t load your savings goals." with Retry. Saving still works                                                       |
| 409 `goal_not_empty`        | "This goal can’t be deleted until its balance is €0."                                                                    |

**The demo:** its store answers `GET /savings` with two empty lists, so the field stays away, and its expenses carry
`savingsGoalId: null`. Four modules newly reach it: `BottomSheet`, `GoalField`, `savingsFigures` and `useSavings`.

**Reuses:** `TileRow`, `CategoryTile`, `IconButton`, `LoadError`, `ErrorLine`, `fieldStyle`, `useFocusLoad`, `expenseLocked`,
`saveErrorText`, `setPendingUndo`/`useUndoOffer`, `goalTileKey`, `eur`/`uah`/`toCents`. The checked row in the sheet follows
Statistics' period menu: a radio with a check mark.

**New dependencies:** none.

## Version

Bump: minor — 1.39.0 → 1.40.0
Why: conventions §8b, "new screen, tab or user action": an expense can be paid from savings in the app. Everything that
exists keeps working. 1.39.0 is 139h, which merges first. The Base has 1.38.0 until then, so do slice 0 after the rebase and
check the number again before merging.

## Slices

Changed lines are added plus removed, as measured in the draft.

- [x] 0. Bump version to 1.40.0
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.40.0
- [x] 1. Say in words how far a savings goal is below €0 (53 lines)
  - Files: data/savingsFigures.ts, data/goalForm.ts, components/TileRow.tsx, app/(tabs)/savings.tsx, app/goal/[goalId].tsx
  - Change: `balanceText` on the tab's card and rows, the goal's page and Home's card. `danger` below €0 on the tab and the
    page. The refusal to delete a goal no longer says it "holds money".
  - Tests: savingsFigures.test.ts → `balanceText` for €200, €0, one cent short, €20 short; `savingsCard` with goals short
    together. goalForm.test.ts → the new refusal
- [x] 2. Show what was used from savings in a month (69 lines)
  - Files: api/types.ts, data/savingsFigures.ts, app/(tabs)/savings.tsx
  - Change: `usedEur`; `movedText` replaces `addedText`. A row has a caption when either figure isn't €0. With nothing used,
    all texts stay as they are.
  - Tests: savingsFigures.test.ts → `movedText` added only, neither, used only, both; `savingsTotals` with used
- [x] 3. Show deleted savings goals in the months they held money (214 lines)
  - Files: api/types.ts, data/useSavings.ts, data/savingsFigures.ts, components/TileRow.tsx, app/(tabs)/savings.tsx
  - Change: `SavingsMonth`; `GoalRow` draws both lists, deleted goals after the others, without link or "+". The totals
    count both. "No savings goals yet" needs both lists empty. Home stays "Not set" when only deleted goals are left.
  - Tests: savingsFigures.test.ts → totals with a deleted goal; `savingsCard` with only a deleted goal
- [x] 4. List the expenses paid from a goal on its page (194 lines)
  - Files: api/types.ts, data/savingsFigures.ts, app/goal/[goalId].tsx
  - Change: `movesByDay` puts entries and expenses into one list of days, newest first; within a day expenses come first.
    `MoveRow` draws both. An expense opens `/expense?expenseId=`. "No money added yet." only when both lists are empty.
  - Tests: savingsFigures.test.ts → `movesByDay` with days of one kind, a shared day, two years, and nothing
- [x] 5. Move the category sheet's frame into its own component (165 lines, no change in behaviour)
  - Files: components/BottomSheet.tsx (new), components/CategorySheet.tsx, demo-modules.txt
  - Change: the modal, backdrop, handle, title and Close move as they are. `DateField`'s iOS sheet has no title or Close, so
    it stays separate.
  - Verify: "More categories" on the form looks and closes as before (Close, a press above, a press beside it on web)
- [x] 6. Read and send the savings goal of an expense (74 lines)
  - Files: api/types.ts, data/expenses.ts, data/savingsFigures.ts, demo/expenseRoutes.ts, demo/sampleData.ts, and the test
    fixtures that build an `Expense` (demoFixture.ts, monthSummary.test.ts)
  - Change: `savingsGoalId` on `Expense` and `ExpenseInput`; `goalChoices`; the demo's answer to `GET /savings`
  - Tests: savingsFigures.test.ts → `goalChoices` for a new expense, a live goal, and a deleted one next to another deleted
    one. demoExpenses.test.ts → the demo has no goals
- [x] 7. Pay an expense from a savings goal (187 lines, and about 25 for `changedGoal`)
  - Files: components/GoalField.tsx (new), data/savingsFigures.ts, app/expense.tsx, demo-modules.txt
  - Change: the field and its sheet. The body gets `savingsGoalId` only when the choice differs from the stored one. After
    Add the choice goes back to None and the goals reload, if one was chosen. `unknown_goal` reloads them too, keeps
    everything typed, and shows its text. Read-only in an ended month.
  - Accept the demo's modules with `yarn mobile check-builds --accept`, after `yarn mobile export:web`
  - Tests: savingsFigures.test.ts → `changedGoal` for a new expense without and with a goal, and an edit that keeps, changes
    and clears it
  - Verify: the flows F1–F8 below

**Manual flows**, on the real API with the QA user, web at 390×844 and again at 375×667:

- F1. A goal with €500. Add €300 in "Car" from it. Expenses shows €300 more in Car; the goal shows €200 on the tab and on its
  page, and Home's total is €300 less. The next expense starts on None.
- F2. From the goal's page open that expense, change the amount, then the goal, then None. The balances follow each time, and
  Back and Update return to the goal's page. Delete it: the goal's page offers Undo, and Undo brings it back.
- F3. A ledger without goals: the form is as before. With goals, add an expense without touching the field: the same taps,
  and no `savingsGoalId` in the request.
- F4. Spend more than a goal holds: saved, "€… short" in red on the tab, the page, the field and its sheet.
- F5. Choose a goal at €0, delete it in a second window, then Add: the text, "Deleted goal", nothing typed is lost. Choose
  None, then Add works.
- F6. Pay a goal down to €0 and delete it. This month still lists it as deleted, since it moved money. Its expense says
  "Deleted", saves unchanged with the goal kept, and can change to another goal or None.
  Changing only its amount returns or takes money, so the API brings the goal back: the tab lists it live again.
- F7. An ended month: its expense names its goal, read-only, also a deleted one; the tab lists the deleted goal without link
  or "+". This needs an old expense and a deleted goal written to the local database, as the API refuses ended months.
- F8. The demo (`yarn mobile web:demo`): add, edit, delete and Undo an expense; no From savings.

## AC → evidence

| AC                                          | Evidence                                                                                    |
| ------------------------------------------- | ------------------------------------------------------------------------------------------- |
| €300 in "car" from a goal with €500         | F1; `savingsTotals`, `savingsCard` tests                                                    |
| Edit, delete and Undo move the balances     | F2; the API side is tested in 139f                                                          |
| No extra taps; same form without goals      | F3. In the draft every control sits where it did on `main` without goals (375 and 390 wide) |
| The form names the goal, deleted, read-only | F6, F7; `goalChoices` tests                                                                 |
| A goal deleted while the form is open       | F5                                                                                          |
| Used, on the card and the rows              | `movedText`, `savingsTotals` tests; F1                                                      |
| "€20 short" in red, clear in words alone    | `balanceText` test; F4                                                                      |
| A goal's page lists both by day             | `movesByDay` test; F2                                                                       |
| Deleted goals in past months                | `savingsTotals`, `savingsCard` tests; F6, F7. The current month's rule is the API's (139f)  |
| VoiceOver, light and dark                   | iPhone, for the user after the PR. Labels read from the page in the draft; F4 in dark       |
| The form's other behaviour                  | F1–F3; the existing app tests, unchanged                                                    |
| The demo                                    | demoExpenses.test.ts; `check-builds`; F8                                                    |

**Backlog items that name 139g:**

| Item                                                   | Slice |
| ------------------------------------------------------ | ----- |
| The total saved counts deleted goals and paid expenses | 2, 3  |
| Home's "Not set"                                       | 3     |
| The tab's rows                                         | 2, 3  |
| "No money added yet." on a goal's page                 | 4     |
| The refusal must not say a goal below €0 "holds money" | 1     |
| `savingsGoalId` in the demo's store (139f's outcome)   | 6     |

## Not doing (YAGNI)

- A page for deleted goals, a link from their rows, or restoring one by hand.
- Red on Home's card: its words say "short", and the card has no warning colour today.
- A warning before Add when a goal holds less than the amount: the brief says the balance beside the name is enough.
- Daily totals on a goal's page, and an order by time between entries and expenses of one day: the API sends no time.
- Moving the date picker's iOS sheet onto `BottomSheet`: it has no title or Close.

## Risks

- **At 375×667 the field pushes Add below the visible part** (from 516–564 to 588–636; the view ends at about 575), so on a
  small phone a ledger with goals needs a scroll there. The taps are the same, and at 390×844 Add stays visible. With the
  keyboard up, Add is already out of view today. Slice 7 checks it on both sizes.
- **The field appears when the goals arrive**, and Add moves down by 72pt then. Keeping room for it would change the form in
  ledgers without goals. The goals load with the categories, before which Add is disabled, so the time is short. F3 checks.
- **The stub could differ from the real API.** The types were checked against 139f's code. F1–F6 run on the real one.
- **An API older than 1.33.0** (a rollback after the deploy, with an open tab) has no `/savings`. The form then shows the
  "Couldn’t load" line, and expenses still save. Proven in the draft with a failing answer.
- **139h merges late or takes another number**: rebase and bump again (conventions §8b). It doesn't touch the app.

## Open questions

None is blocking.

- Not blocking — may a scroll to Add be needed at 375×667 in a ledger with goals? — Assumed yes: the criterion counts taps,
  though the brief's Rules say "no more steps than today". With the keyboard up, Add is out of view today too. The other choice is the field below Add, where it's easy to miss and VoiceOver reaches it too late.
- Not blocking — may the card say only "€300 used in October" when nothing was added? — Assumed yes: "€0 added" there says
  nothing.
- Not blocking — does the month's total also read "€20 short" in red when all goals together are below €0? — Assumed yes, as
  for one goal.

## Follow-ups

- None found.

## Deviations

- slice 7: `changedGoal` and its test, added to the measured draft at the skeptic's suggestion.

## Consolidate

`reused 0 · extracted 1 · left 3`:

- `BottomSheet` — EXTRACTED in slice 5, from `CategorySheet`; `GoalField` is its second caller. `DateField`'s iOS sheet has no title
  or Close, so it stays apart.
- `movesByDay` — LEFT beside `groupByDay` (`data/monthSummary.ts`): that one takes one sorted list and totals each day; this one
  merges two lists that have different dates and has to sort the days.
- The sheet's rows — LEFT beside Statistics' period menu, the other list with a check mark: a menu row is a label alone, a goal's
  has a tile and a balance.
- `changedGoal` — LEFT beside `changedGoalFields`: one value that may be null, not a goal's three fields.
