# Plan: Category page: Spent, Budgeted and Remaining

Status: approved
Brief: ./brief.md
Branch: feat/category-figures
Base: origin/main (a63e7367)

## Approach

The category page already loads everything needed: its expenses and its `plannedEur`. `spendingFigures(spent, [category])`
gives the three figures, the red flag and the screen reader label, so there is no new maths.

On Expenses the three figures sit in an inline `accessible` row around `FigureRow`. Copying it would make a second copy of
the label-to-value mapping and a third of the row style (Budget has one too). So slice 1 moves that row, unchanged, into a
`SpendingFigures` component, and slice 2 uses it on the category page: both cards then look the same because they are the
same. Each screen keeps its own animated card around it. Slice 3 removes what the ₴ line leaves dead.

Alternative considered: put the row and label into `FigureRow` itself, for Budget too. Rejected: it changes Budget's tree
and VoiceOver frame, which this brief doesn't need, and still leaves the mapping written twice.

## Contracts

- DB: none
- API: none
- App: new `components/SpendingFigures.tsx`:

  ```tsx
  /** `pendingLabel`: what a screen reader says while `figures` is null (the values show as '—'). */
  SpendingFigures({ figures: ReturnType<typeof spendingFigures> | null, pendingLabel?: string })
  ```

  `sumCents(expenses, field)` becomes `sumCents(expenses)`, always EUR (slice 3).

- Reuses: `spendingFigures`, `FigureRow`, `useCardStyle`, `useCollapsingSummary` (it measures the card, so the new height
  needs no change)
- New dependencies: none

## Version

Bump: minor — 1.45.0 → 1.46.0
Why: "a new capability, and everything that exists keeps working": the page shows the category's plan and what is left
(slice 2). The ₴ total goes at the user's request; no client or stored data depends on it.

## Slices

- [x] 0. Bump version to 1.46.0
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.46.0
- [x] 1. Move the Expenses card's figures into SpendingFigures
  - Files: apps/mobile/src/components/SpendingFigures.tsx (new), apps/mobile/src/app/(tabs)/expenses.tsx,
    apps/mobile/demo-modules.txt
  - Change: move the `accessible` View, its `FigureRow` and the `figures` style (with its comment) as they are. Expenses
    passes `figures` and its current "Spent this month, loading / not available" text as `pendingLabel`. Accept the new
    module with `yarn mobile export:web && yarn mobile check-builds --accept`; the list gains that one line.
  - Tests: existing tests pass unmodified | Verify: on the web at 390pt, the Expenses card has the same element tree,
    `aria-label` and look as before, loaded and loading, in light and dark
- [x] 2. Show Spent, Budgeted and Remaining on a category's page
  - Files: apps/mobile/src/app/category/[categoryId].tsx, apps/mobile/src/data/monthSummary.ts (comment only),
    apps/mobile/test/monthSummary.test.ts
  - Change: the card's three `Text`s become `<SpendingFigures figures={spendingFigures(totalEur, [category])} />`. Delete
    `totalUah` and the `card` style (one child, so no gap). `uah` stays for the rows. The JSDoc of `spendingFigures` also
    names the category page. The top bar's `CompactTotal` keeps `budgetCents={null}`.
  - Tests: `spendingFigures` gains "nothing spent": 0 spent of `650.00` → `€0`, `€650`, `€650`, not over, label
    `Spent €0, budgeted €650, remaining €650` (it passes at once: the function already handles it) | Verify: the manual
    checks in the table below
- [x] 3. Sum expenses in EUR only
  - Files: apps/mobile/src/data/monthSummary.ts, apps/mobile/src/data/homeCards.ts,
    apps/mobile/src/app/category/[categoryId].tsx, apps/mobile/src/demo/categoryRoutes.ts,
    apps/mobile/src/demo/balanceRoutes.ts, apps/mobile/test/monthSummary.test.ts
  - Change: the ₴ line was the only caller passing `'amountUah'`, so drop the `field` parameter and update the JSDoc and
    the five remaining calls.
  - Tests: `sumCents` keeps its EUR cases and values; the one ₴ assertion goes with the option, and "sums one amount column in cents" is renamed to match

About 90 changed lines in all.

## AC → evidence

Manual checks run on the web at 390pt with the local API, unless the row says otherwise.

| AC                                     | Evidence                                                                                                                     |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| €650 planned, €650 spent               | `spendingFigures` "exactly on plan"; open such a category                                                                    |
| Over plan: negative and red            | `spendingFigures` "over plan"; the page shows Remaining in the danger colour                                                 |
| €0 plan                                | `spendingFigures` "categories planned at €0"; open such a category                                                           |
| No expenses                            | `spendingFigures` "nothing spent" (new); the page shows it above "No expenses in …"                                          |
| Ended month                            | Open a category from a past month whose plan differs from this month's: Budgeted matches its row on Expenses                 |
| Follows add, edit, delete and Undo     | Do each from the page; Spent and Remaining change every time and match the category's row on Expenses                        |
| No ₴ line in the card, ₴ in the rows   | Seen on the page; `rg "entry-day" apps` finds nothing                                                                        |
| Same look, light and dark, fits 320pt  | Compare the two cards at 390 and 320pt in both themes, with cents and a negative Remaining: no wrap, overlap or overflow     |
| Screen reader: one stop, three figures | The row's `aria-label` reads "Spent …, budgeted …, remaining …"; VoiceOver on iPhone                                         |
| Web, iPhone, demo                      | The checks above; the page in `yarn mobile web:demo` (its route re-exports the screen); `yarn mobile check-builds`; iPhone   |
| Everything else on the page stays      | Scroll a long category: the card fades and the name with the spent amount appears in the top bar; "+", ⋯ and Back still work |

## Not doing (YAGNI)

- Budget in `CompactTotal` on scroll, a progress bar, or editing the plan here: out of scope in the brief.
- Moving Budget's card to `SpendingFigures`: its first figure is Income, and its card is its own accessible element.
- One shared animated card component: each screen's wrapper is one line tied to its own `useCollapsingSummary`.

## Risks

- The card is shorter than the old one, so the fade to the top bar starts sooner. Checked by scrolling in slice 2; the
  range comes from the measured height, as on Expenses.
- Three long amounts could be tight at 320pt. The row and the card's width are the same as on Expenses, where totals are
  at least as large; checked in slice 2.

## Open questions

- None.

## Follow-ups

- The `card` style on Expenses (`gap` around a single child) has no effect and could go.
- At 320pt, three five-digit amounts with cents (`€22,743.98`, `€11,350.25`, `−€11,393.73`) run about 10pt past the
  card's edge, here and on Expenses alike. Four-digit amounts with cents fit. It's `FigureRow`'s own limit, older than
  this brief.

## Deviations

## Consolidate

CONSOLIDATE: reused 0 · extracted 0 · left 2

- LEAVE: the row style in `SpendingFigures` and on Budget. Two copies, as before this branch, and Budget's row is its own
  accessible card that starts with Income.
- LEAVE: `sumCents` and `incomeCents`, which now have the same body. One line each, named for different things.

## Checks done

On the web with a local API and its own test database, unless noted:

- At 390pt: on plan (€650 of €650), €0 plan, nothing spent, and an ended month with a different plan (€620 of €600 in
  December) all show the right figures and `aria-label`. Light and dark looked at.
- Add, edit to over plan, delete and Undo: Spent and Remaining followed each time.
- At 320pt: `€4,744.04`, `€2,350.25`, `−€2,393.79` fit with no wrap or overlap.
- Scrolling a long category fades the card and shows the name and spent amount in the top bar.
- Expenses: the card's HTML in the demo is identical before and after slice 1 (dark); its loading and error labels are
  unchanged.
- The demo's Rent page shows the card. `check-builds` passes.
- Not done: iPhone and VoiceOver.
