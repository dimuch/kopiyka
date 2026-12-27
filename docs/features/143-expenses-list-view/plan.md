# Plan: Expenses: Categories / List switch, with a plain list of the month's expenses

Status: approved
Brief: ./brief.md
Branch: feat/expense-list
Base: origin/main (4663a116)

## Approach

`expenses.tsx` gets a `view` state (`'categories' | 'list'`, starting on `'categories'`), two `IconButton`s, a list
branch beside today's `ReorderList` branch, and the Undo bar the other tabs have. The list needs no new request:
`useMonth` already loads the month's expenses, newest first, and its categories. A pure `expenseRows` joins the two, and
each row is drawn with `TileRow`.

The buttons sit at the right of the section-heading row, with the caption moved under the heading (user's decision,
2026-12-27). `ScreenHeader`, `HomeButton` and `MonthSwitcher` don't change. That row is outside `LoadState` today and
stays there, so the heading and both buttons also show while loading, after an error and in an empty month, and don't
jump when the data arrives.

`TileRow` gets one optional prop, `tileLabel`, instead of a copy: its tile takes its letter from `name`, which here is
the expense's, so "Pizza" in Eating out would show P, not E.

**Scrolling.** A view switch doesn't touch the scroll position. The buttons can only be tapped while they're on screen,
at most about 128pt down (4 + card 64 + 16 + row 44), and the card's fade depends only on that position, so it stays
right. If the new view is too short for the position, the browser or iOS moves the page up and sends the scroll event
that brings the card back. A month change does scroll to the top first: the month arrows are always on screen, so it can
come from far down the list. The page already ends at the top today, because the spinner is shorter than the screen, but
iOS keeps the old position when the content shrinks during a fling (`_isUserTriggeredScrolling` in React Native's scroll
view), and a long list makes that likely.

Alternative considered: a `FlatList` for the list. It can't sit inside the page's `ScrollView`, so it would need a second
copy of the card and its collapse; a category's page already draws all its expenses in a `ScrollView`.

## Contracts

- DB: none
- API: none. Used as they are: `GET /api/ledgers/:id/expenses?month=` (ordered by date, creation, id, all descending)
  and `GET /api/ledgers/:id/categories?month=`. The demo's store sorts the same way, so `src/demo/` doesn't change.
- App:
  - `format.ts`: `dayMonth(date: string): string`, `'2026-12-25'` → `'25 Dec'`. `shortDate` is rebuilt on it.
  - `data/monthSummary.ts`: `expenseRows(expenses: Expense[], categories: Category[]): ExpenseRow[]`, in the order given.
    `ExpenseRow` has `expenseId: number`, `techName: string`, `icon: string | null`, `category: string` (its display
    name, for the tile's letter), `amountCents: number` and three texts:

    |          | named expense                       | unnamed expense             |
    | -------- | ----------------------------------- | --------------------------- |
    | `name`   | `Market`                            | `Groceries`                 |
    | `detail` | `Groceries · 25 Dec`                | `25 Dec`                    |
    | `label`  | `Market, Groceries, 25 Dec, €28.72` | `Groceries, 25 Dec, €28.72` |

    An expense whose category isn't in `categories` is left out (see Risks).

  - `IconButton`: props unchanged. On web `aria-selected` is sent as `aria-pressed`; on iOS it stays `aria-selected`.
  - `Icon`: new names `categories` (four squares) and `list` (three lines with dots), our own paths.
  - `TileRow`: `tileLabel?: string`, the text whose first letter the tile shows; default `name`.
- Reuses: `useMonth`, `useUndoOffer`, `UndoToast`, `useToastRoom`, `usePushOnce`, `useCollapsingSummary`,
  `EmptyMonth`, `LoadState`, `expenseCount`, `eur`, `monthName`.
- New dependencies: none

## Version

Bump: minor — 1.42.0 → 1.43.0
Why: §8b "a new capability, and everything that exists keeps working": a new view on the Expenses tab (slice 3).

## Slices

- [x] 0. Bump version to 1.43.0
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.43.0
- [x] 1. Build the rows for a plain list of a month's expenses (~100 lines)
  - Files: apps/mobile/src/format.ts, apps/mobile/src/data/monthSummary.ts, apps/mobile/test/format.test.ts,
    apps/mobile/test/monthSummary.test.ts
  - Change: `dayMonth` and `expenseRows` as in Contracts, with a comment on why a category can be missing.
  - Tests:
    - format.test.ts → `dayMonth` for `2026-12-25` and `2026-09-01` ("1 Sep"); `shortDate` still passes.
    - monthSummary.test.ts → `expenseRows`: keeps the given order, two on one day included; a named and an unnamed
      expense; the category's `techName` and `icon`; `[]` → `[]`; an expense of an unlisted category is left out, and
      the rows' sum equals `spentByCategory` over the listed categories.
- [x] 2. Tell browsers which view button is selected (~10 lines)
  - Files: apps/mobile/src/components/IconButton.tsx
  - Change: on web, pass `aria-pressed` instead of `aria-selected`. React Native's types lack it, so it goes in through
    a spread object, with a comment. The role stays `button`: react-native-web presses only buttons with Space, so
    `radio` would lose that key. Statistics' Chart / Table are the only callers today and get the fix too.
  - Verify: web, Statistics: the DOM has `aria-pressed` true on one button and false on the other, and it moves on a
    click, Enter and Space; Home and the month arrows have neither attribute.
- [x] 3. Add a plain list of the month's expenses to the Expenses tab (~125 lines)
  - Files: apps/mobile/src/app/(tabs)/expenses.tsx, apps/mobile/src/components/{Icon,TileRow}.tsx,
    apps/mobile/src/app/expense.tsx (comment only)
  - Change:
    - Section head, in both views: heading over caption at the left (`flex: 1`, gap `space.xxs`), "Categories view" and
      "List view" at the right with no gap between them, centred on the row. In List the texts are "All expenses" and
      `expenseCount(rows.length)`, or "—" until the month has loaded, as in `FigureRow`, so nothing shifts.
    - The buttons only set `view`; tapping the active one sets the same value, so nothing happens. A tap while a row is
      being dragged is ignored: `ReorderList` doesn't report the drag's end when it unmounts, so the page would stay
      unscrollable.
    - The month's `onChange` first calls `scrollRef.current?.scrollTo({ y: 0, animated: false })`, with a comment on the
      fling.
    - List body, inside the same `LoadState`: no categories → today's `EmptyMonth`, shared by both views; no expenses →
      `EmptyMonth` "No expenses in December."; otherwise a `TileRow` per expense, keyed by `expenseId`, with `detail` as
      a muted caption, opening `/expense` through `usePushOnce`. `detail` may wrap, so a long category name can't cut
      off the day.
    - The list's own container has `gap: space.sm` and `paddingBottom: space.sm`, so the last card's shadow isn't cut.
      Not on `content`: `ReorderList` already leaves that space in Categories.
    - Comments that go stale: `remove()` in `expense.tsx` (which screens take the Undo offer) and `TileRow`'s doc
      comment (it draws an expense too).
    - Undo: `useUndoOffer(reload)`, with `UndoToast` outside the view branch and the scroll view's bottom margin as on
      Savings.
  - Verify: the manual checks below, on web at 320 and 390pt, on iPhone, and in the demo (`web-demo`).

About 235 lines without the bump.

## AC → evidence

| AC                                       | Evidence                                                                                                                                                                                                                       |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Opens on Categories, works as today      | Web + iPhone: a fresh open shows Categories; drag a row, use "+", compare the bars with main. Both buttons are at the right of the heading. Switch tabs and come back in List: still List; reload: Categories                  |
| N rows, API order, sum equals Spent      | `expenseRows` order and sum tests; web: compare the row count and order with the `/expenses?month=` response                                                                                                                   |
| Row content; unnamed shows category once | `expenseRows` named and unnamed tests; web: a category without an icon shows the category's letter, not the expense's                                                                                                          |
| Month change stays in List               | Web + iPhone: from the bottom of a long List go to the previous month: its rows, still List, at the top, card fully visible. On iPhone also during a fling                                                                     |
| Row opens the expense; Back; edit shows  | Web + iPhone: open, Back (same place in the list); change the amount: the row and Spent change; in an ended month it opens read-only                                                                                           |
| Delete → Undo bar → row back             | Web + iPhone: delete from List, the bar shows above the tab bar, Undo brings the row back and Spent with it. Again, switching to Categories while the bar shows: it stays and Undo works                                       |
| Empty, no budget, loading, errors        | Demo: copy the categories into next month, List says "No expenses in …"; a month with no budget looks the same in both views. Web with the API stopped: error and Retry in both views, with the heading and buttons above them |
| Screen reader                            | `expenseRows` label tests; slice 2's DOM check; iPhone VoiceOver: "List view, selected, button", and each row is one stop                                                                                                      |
| Heading, caption and buttons at 320pt    | Web at 320, both views: heading and caption each on one line, clear of the buttons, no sideways scroll                                                                                                                         |
| Web, iPhone, demo                        | The checks above; `yarn mobile export:web` and `yarn mobile check-builds` pass with `demo-modules.txt` unchanged (every module used is already in it)                                                                          |

## Not doing (YAGNI)

- A shared view-switch component for Statistics and Expenses: two uses of two `IconButton`s, not three.
- `FlatList`, paging or memoised rows, unless slice 3's 200-row check fails.
- An accessibility hint on list rows ("Edit this expense"): no AC asks, and `TileRow` has no hint.
- The compact total in the top bar when the card has scrolled away: the tab doesn't have it today.

## Risks

- **The section head at 320pt.** Measured with the app's Inter files, it fits: 280 less the row's 4pt side padding, the
  buttons' 88 and an 8pt gap leaves 176pt. The widest texts are "All expenses" (100pt) and "spent of planned" (96pt).
  With larger text on iOS they wrap in their own column instead of running under the buttons — checked in slice 3.
- **The rows start about 22pt lower in Categories.** The head row grows from one 22pt text line to the buttons' 44pt.
  It comes with the chosen place; seen in slice 3.
- **An expense whose category isn't in the month's list.** The API keeps this from being stored (brief 028), but
  `useMonth` sends two requests, and another member's change can land between them. Today's card and rows already ignore
  such an expense, so the list does too: the rows still add up to Spent, and the next load puts it right. Proven by
  slice 1's test.
- **Switching while partly scrolled.** From a long view to one that fits the screen, the page moves up and the buttons
  end up lower than the finger. Only the card can land under it, and that isn't tappable. Between two long views
  nothing moves — checked in slice 3 on web and iPhone: scroll until the card is half faded, switch both ways, also in a
  month with one expense; the card must never stay faded at the top.
- **A long month.** Every row is drawn at once. Largest real month unknown — slice 3 seeds 200 expenses in a local month
  and checks that the switch and scrolling stay smooth on iPhone. If not, stop and revise the plan.
- **Undo taken in Categories view.** The bar belongs to the tab, not the view. An expense deleted on a category's page is
  still offered there, and a removed category's Undo still goes to Home or Budget, since the first screen focused takes
  it. Expenses can only pick up an offer nobody took, and its text names what was deleted — checked in slice 3 by
  deleting from a category's page, then going back to Expenses: no second bar.

## Open questions

- None. Closed: where the view buttons go. Home, the month and both buttons need a screen about 371pt wide, so the user
  chose the section heading (2026-12-27), and the brief says so.

## Follow-ups

- BACKLOG.md's note that the Chart / Table buttons don't tell a browser which one is chosen (139i) is half done by slice
  2: `Chip` still has the problem. Update it when this brief's outcome is recorded.
- `PillRadios` can't be pressed with Space in a browser: react-native-web gives that key only to buttons.
- "September" may already be too wide for the month tabs' header at 320pt: the switcher needs 209pt and the title slot has
  176pt. Measured only, not seen on a screen, and this plan doesn't change it.

## Deviations

- slice 3: a month change during a drag is ignored too, not only a view tap. The same stuck scrolling, found in review;
  it was there before this branch.
- slice 2: `docs/design/layout-snapshots.md` records `aria-pressed` as well, so a snapshot still sees which view is
  selected.

## Checks done (2026-12-27)

Web, against a throwaway API and database, at 390×844 unless said otherwise:

- Fresh open and reload: Categories. List kept across a tab switch and month changes. Dragging a row, "+" on a row and
  the progress bars work; a view or month tap while a row is held is ignored, and the page scrolls after the drop.
- December, 18 expenses: 18 rows in the API's order, adding up to Spent (€1,440.03).
- From the bottom of the list to the previous month: at the top, card fully visible.
- Edit, Back and the read-only ended month; the list keeps its place. Delete, then Undo, also after switching to
  Categories. Deleted on a category's page: the bar shows there, and no second one on Expenses.
- Card faded (60pt down), then to a list of one expense and back: the card returns. Between two long views nothing moves.
- "No expenses in January.", a month with no budget, and the API stopped, then Retry: in both views.
- 320pt, both views: heading and caption on one line each, clear of the 44pt buttons, no sideways scroll. Light and dark.
- `aria-pressed` on Statistics and Expenses; click, Enter and Space checked on Statistics.
- 200 expenses: about 0.3 s to switch to the list in the development build on a Mac.
- Demo build: the list, its rows and its sum. Both web builds pass `check-builds`.

Not done, for the user on an iPhone: 200 rows or a long real month, a month change during a fling, VoiceOver, and larger
text.

## Consolidate

CONSOLIDATE: reused 1 · extracted 0 · left 3

- REUSE: `dayLabel` built the same "25 Dec" text by hand; it now calls `dayMonth`.
- LEAVE: the two view buttons on Statistics and Expenses. Two copies, with their own icons, labels and rules (Expenses
  ignores a tap during a drag).
- LEAVE: a category page's expense rows and `ExpenseList`. They show different things: UAH and day headings there, a tile
  and the category here.
- LEAVE: the category-by-id map in `quick.ts` and `expenseRows`: one line, two copies.

## Revision 1

2026-12-27: the user put the view buttons in the section heading instead of beside the month. Dropped
`MonthSwitcher.monthVariant`, the toolbar row and the divider move. Slice 3 is smaller, and a view switch no longer
scrolls to the top. Slices 0–2 and the version are unchanged.

Skeptic: APPROVE, no blockers. Its three suggestions are in slice 3: the list's bottom space, two stale comments, and
ignoring a view tap during a drag.
