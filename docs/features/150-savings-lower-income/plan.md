# Plan: Money put into savings lowers the month's income and its End

Status: approved
Brief: ./brief.md
Branch: feat/savings-lower-income (part 1); feat/savings-lower-income-app (part 2); feat/savings-lower-income-limit (part 3)
Base: origin/main (1c96092e, v1.48.0); parts 2 and 3 branch from `main` after the part before them merges

## Approach

The API works out the lowered figures, and every client shows what it sends. The one definition of "added to savings in
a month" is `savedRows` (`savings/goals.ts`): it already leaves out starting amounts, deleted entries and goals deleted
with their money. It gains an `added_eur` column beside today's `saved_eur` (added − used), and four places read it:

| Place                       | Uses                     | Feeds                                                 |
| --------------------------- | ------------------------ | ----------------------------------------------------- |
| `GET /months/:month/income` | earned − added           | Income tab, Budget's card, Home's card, the connector |
| `GET /summary`              | the same, per month too  | Statistics, the Income tab's year total               |
| month balance (End, Start)  | income − spent − `saved` | Budget's Start → End                                  |
| `checkIncome` (plan limit)  | earned − added           | every refusal                                         |

End and Left need no separate "used": (earned − added) − spent + used = earned − spent − (added − used), which is
`saved_eur`. Income does need `added_eur` alone, so `savedRows` as it is isn't enough.

The income totals come in the same reply as the items, so no screen loads savings separately: there is no state in which
income has loaded and savings haven't.

Alternative considered: the app subtracts `useSavings`' totals on each screen. No API change, but three screens, the
connector and the limit would each repeat the rule, and each screen would need a "savings failed" state.

### Split: three PRs

The whole is about 920 changed lines, so it's over one PR's limit. The order differs from the brief's (API, app,
connector) so that no part, deployed alone, refuses or reports by an income the user can't see:

1. **API figures, End and the connector** (~400 lines). End then matches Statistics' "Free". The connector gives earned,
   saved and income side by side. Income, Budget and Home still show today's €14,599.
2. **The app's screens** (~300 lines). Every screen shows the lowered income. The limit still compares with what was
   earned, so nothing is refused that the screen says is fine; planning past it shows below €0 in red.
3. **The plan limit, and Undo of a removed category** (~220 lines). Last, so the message names an income already on screen.

Each can be deployed alone. One deploy after part 3 is better, as for 139: between parts 1 and 2 the connector says €6,409
is left to plan while the Budget tab still says €10,809.

## Contracts

### Part 1

- DB: none
- `savedRows(db: Db | PoolConnection, …)` → rows `{ month, added_eur, saved_eur }`. `incomeRows` is unchanged.
- API, additive: `GET /api/ledgers/:id/months/:month/income` → 200
  `{ items, earnedEur, addedToSavingsEur, incomeAfterSavingsEur }`: decimal strings; the last may be negative.
  `earnedEur` is summed from the same rows as `items`. Errors as today (400, 401, 404).
- API, additive: `GET /api/ledgers/:id/summary` → `totals` and each of `months` gain `incomeAfterSavingsEur` and
  `leftAfterSavingsEur` (= `leftEur` − `savedEur`). **`incomeEur`, `leftEur` and `savedEur` keep their meaning**:
  installed apps work Free out as `leftEur` − (added − used), so they stay right. The new names are the same in both
  endpoints, so `incomeEur` never means two things.
- API, same shape, new meaning: `GET …/balance` and PUT/DELETE `…/balance/actual-end`. End = Start + earned − spent −
  (added − used). Imported months and Ends set by hand keep their numbers; a later month starts from them. This is worked
  out in the API, so installed apps show the right End too.
- A goal deleted with its money counts in no month, so its additions go back to income, and expenses paid from it then
  count as paid from free money. Its restore reverses both.
- Connector, same inputs: `month_summary` → `income: { earned, addedToSavings, total, leftToPlan }`, where `total` is now
  income after savings and `leftToPlan` is `total` − planned. `list_income` → `earned`, `addedToSavings`, `total`,
  `items`. It reads the same API paths as today, so tokens and scopes don't change. `deploy.sh` restarts the API first.
- App types: `MonthIncome { items, earnedEur, addedToSavingsEur, incomeAfterSavingsEur }`; the two new fields on
  `SummaryTotals` and `SummaryMonth`, required (part 1 is live before the app reads them).
- Demo routes do change (conventions §2, DTO change): income answers the three totals with `addedToSavingsEur: '0.00'`,
  and each summary month gains `incomeAfterSavingsEur` = `incomeEur`. The demo's balance has no savings, so it stays.

### Part 2

- `useIncome(ledgerId, month)` → `{ value: MonthIncome | null, error, reload }`, like `useSavings`.
- `moneyCards(month, income: { value: MonthIncome | null; error: boolean })`: Income is 'Not set' only with no items and
  nothing added to savings.
- `data/monthSummary.ts`: `earnedText(income: MonthIncome): string | null` → `'€14,599 earned − €4,400 to savings'`, null
  when nothing was added. `incomeYearTotal(month, yearMonths, income: MonthIncome)` sums `incomeAfterSavingsEur`, and is
  null when nothing was earned and the total is €0.
- `periodSavings` → `{ savedCents } | null`; `freeCents` goes. It stays an object: €0 saved is still a period with
  savings, and a bare 0 would read as "none".

### Part 3

- API: the `over_income` 409 gains a field: `{ error, overEur, incomeAfterSavingsEur }`, the income the change would leave
  the month with. Installed apps ignore it and show today's text.
- `OverIncome` → `{ overCents, incomeCents }`. `checkIncome`'s signature is unchanged.
- App: `overIncomeText` → `'Planned would exceed income (€10,199) by €50.'`. Without a valid income in the body it says
  today's text.
- API: `POST /api/ledgers/:id/categories/:categoryId/months/:month/restore` no longer answers `over_income`.
- The demo's store follows both.

Every path that can be refused over income, from the callers of `checkIncome`:

| Change                                  | Code             | After this plan                      |
| --------------------------------------- | ---------------- | ------------------------------------ |
| Raise a category's planned amount       | `editInMonth`    | refused above the lowered income     |
| Add a category with an amount above €0  | `addToMonth`     | refused above the lowered income     |
| Lower an income item, or delete one     | income routes    | refused when the plan no longer fits |
| Undo of removing a category with a plan | `restoreToMonth` | **never refused over income**        |

Lowering a plan, renaming, adding or raising income, both month copies (149), expenses and every savings write never call
it, so saving can't be blocked. Nothing in `savings/` changes for this.

- Reuses: `savedRows`, `incomeRows`, `spentRows`, `addRows`, `goalsInPeriod`; `useFocusLoad`, `FigureRow`, `LoadState`,
  `savedFigure`, `eur`/`toCents`.
- New dependencies: none

### Refresh, loading and failure (part 2)

- **Changes on another screen** (save, edit, delete an entry or goal): Home, Income, Budget and Statistics load through
  `useFocusLoad`, which reloads each time the screen gains focus. Nothing to add.
- **Undo in place**: the bar appears on the next screen with one to gain focus. The goal page can be left during a delete
  (`goal/[goalId].tsx`, `focused`), so a goal's Undo can run on Home or Budget. Neither reloads income there today; both
  will. Income and Statistics have no Undo bar.
- **Loading**: as today, "—" on Home, a spinner on Income, no card on Budget.
- **Failed**: as today, "—" read as not available on Home, an error with Retry on Income and Budget. A failed refetch keeps
  the last lowered total. An unlowered total is never shown, because the app no longer adds up the items.

## Version

One bump per PR:

- Part 1. Bump: minor — 1.48.0 → 1.49.0. Why: new optional fields in two API routes and two MCP tools; none is removed.
- Part 2. Bump: minor — 1.49.0 → 1.50.0. Why: the screens gain the lowered income and the line that explains it.
- Part 3. Bump: minor — 1.50.0 → 1.51.0. Why: a new optional field in the `over_income` reply, and an Undo that was
  refused now works. It refuses some plans that are accepted today, with a refusal installed apps already show, so it isn't counted as
  `major`; see Open questions.

No migration, so rollback works after each part.

## Slices

### Part 1: API figures, End and the connector

- [x] 1.0. Bump version to 1.49.0
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.49.0
- [x] 1.1. Say what was earned and saved with a month's income (~85 lines)
  - Files: apps/api/src/savings/goals.ts, apps/api/src/income/routes.ts, apps/mobile/src/api/types.ts,
    apps/mobile/src/demo/incomeRoutes.ts, tests
  - Change: `savedRows` also selects `SUM(m.added_eur) AS added_eur`. The income GET adds the three totals. `MonthIncome`
    type; the demo answers it.
  - Tests: `income.int.test.ts` → €14,599 earned and €4,400 added give 10199.00; an expense paid from a goal changes none of
    the three; a starting amount, a deleted entry, another month's and another ledger's entry don't count; savings with no
    income give a negative total; the two `{ items: [] }` cases gain zeros. `savings.int.test.ts` "changes no figure…"
    leaves out the new fields. `demoIncome.test.ts` → totals with nothing saved.
- [x] 1.2. Give income and left after savings in the period summary (~95 lines)
  - Files: apps/api/src/summary/routes.ts, apps/mobile/src/api/types.ts, apps/mobile/src/demo/incomeRoutes.ts, tests
  - Change: one helper works out income, spent, left, saved and the two new figures from the period's rows, for the totals
    and for each month; it replaces today's two copies of that.
  - Tests: `summary.int.test.ts` → January's table with months summing to the totals; `leftEur` − `savedEur` =
    `leftAfterSavingsEur` while `leftEur` stays income − spent (installed apps); for one month `incomeAfterSavingsEur`
    equals the income endpoint's; a €1,000 expense paid from a goal leaves `leftAfterSavingsEur` unchanged, one not paid
    from it lowers it by €1,000. `demoIncome.test.ts` → the month field.
- [x] 1.3. Leave money put into savings out of a month's End (~110 lines)
  - Files: apps/api/src/balances/routes.ts, comments in balances/carry.ts, summary/periodRows.ts, savings/routes.ts and
    savings/entryRoutes.ts; .claude/skills/kopiyka-conventions/SKILL.md and its copy from `yarn skills:build`; tests
  - Change: `monthBalance` also subtracts each `savedRows` row's `saved_eur` from that month's flow. Conventions §3 then
    says that deleting a goal or an entry changes ended months' Income, Left, Start, End and Saved, never Spent.
  - Tests: `balances.int.test.ts` → €4,400 added lowers that month's End and the next Start by 4400.00; adding, editing,
    deleting, restoring an entry, and deleting a goal with its money and restoring it, each move End; a €1,000 expense paid
    from a goal leaves End, one not paid from it lowers End; a starting amount doesn't count; an imported month and an
    actual End keep their numbers with savings in them, and the month after starts from them. `savings.int.test.ts`
    "changes no figure…" keeps income items, budgets and expenses, and drops the balances.
- [x] 1.4. Tell Claude what was earned, saved and is left to plan (~110 lines)
  - Files: apps/mcp/src/money.ts, apps/mcp/src/mcp/summary.ts, apps/mcp/src/mcp/tools.ts, tests
  - Change: both tools use the API's totals instead of adding up the items; their descriptions say that `total` is earned
    less what was added to savings. `delete_income` keeps reading `items`. `toCents` also
    reads a negative amount, as the API's does; its comment says so.
  - Tests: `summary.test.ts` → the brief's numbers (14599.00, 4400.00, 10199.00, 6409.00), and no savings;
    `tools.test.ts` → both tools' answers, with the same API calls as today; `money.test.ts` → '-100.50' is -10050n and
    '-0.50' is -50n; `summary.test.ts` → a negative income with cents gives the right `total` and `leftToPlan`.

### Part 2: the app's screens

- [x] 2.0. Bump version to 1.50.0
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.50.0
- [x] 2.1. Load a month's income together with its totals (~45 lines, no visible change)
  - Files: data/useIncome.ts, data/homeCards.ts, app/(tabs)/{index,income,budget}.tsx, app/income-item.tsx
    (apps/mobile/src), homeCards.test.ts
  - Change: the hook returns the whole reply; callers read `value.items`. `useCopyPrevious` gets `value` as `current`, which
    it compares by identity only. The demo's Home passes the hook's result on, so it doesn't change.
  - Tests: `homeCards.test.ts` with the new shape and the same figures | Verify: typecheck; copying last month's income
    into an empty month.
- [x] 2.2. Show income after savings on Home and the Income tab (~120 lines)
  - Files: data/monthSummary.ts, data/homeCards.ts, app/(tabs)/{index,income}.tsx, tests
  - Change: both totals are `incomeAfterSavingsEur`. The Income tab shows `earnedText` as a muted caption under its
    heading. In a month with savings but no income items, the heading, the negative total (such as −€100) and the caption
    show above "No income … yet", so the tab matches Home and Budget. The year total is lowered. Home's Undo also reloads
    income.
  - Tests: `monthSummary.test.ts` → `earnedText` with and without savings, `incomeYearTotal` lowered, negative, and null;
    `homeCards.test.ts` → €10,199, 'Not set', and no items with €100 saved (−€100) | Verify: web at 320pt and 390pt, a
    month with and one without savings, loading and offline; a month with €100 saved and no income items shows −€100 above
    "No income … yet" on the Income tab, and −€100 on Home.
- [x] 2.3. Show income after savings on the Budget tab (~60 lines)
  - Files: app/(tabs)/budget.tsx, data/monthSummary.ts, demo/state.ts, monthSummary.test.ts
  - Change: `IncomeFigures` takes the `MonthIncome`. The figures keep their row, with the caption under it only when there
    are savings; the card's screen-reader label includes it. Undo also reloads income. Delete
    `incomeCents` from `data/monthSummary.ts` and its tests: Budget is the last screen that calls it. The demo's
    `monthIncomeCents` (`demo/state.ts`) still does, so it takes over that one-line sum.
  - Tests: `demoIncome.test.ts` and `demoBalance.test.ts` still pass, unchanged by this slice | Verify: web → €10,199 / €3,790 / €6,409 and the caption; −€ in red when saved past the plan; no change in a month
    without savings; add, edit, delete and Undo an entry, then switch tabs; leave a goal's page during its delete (slowed
    network) and Undo on Budget and on Home.
- [x] 2.4. Use income and left after savings in Statistics, without Free (~65 lines)
  - Files: data/periodSummary.ts, app/(tabs)/statistics.tsx, periodSummary.test.ts
  - Change: the totals card and "By month" read the new fields; `freeCents` and the Free line go; Saved or Used from
    savings stays. Update the comments this makes stale in statistics.tsx: the card's "what's saved and what's free", and
    "Only Left and Free can be negative" (now Income and Left).
  - Tests: `periodSummary.test.ts` → `periodSavings` without `freeCents`, still an object at €0 saved | Verify: web, a month
    and a year with savings; the month's Income equals Budget's and the Income tab's.
- [x] 2.5. Ask for free money only on the "Actual end" form (~10 lines)
  - Files: app/actual-end.tsx
  - Change: "Enter what it really ended with" becomes "Enter the free money it really ended with, not counting any savings".
    One sentence for both apps: it also holds in the demo, which has no savings, so it needs no condition.
  - Verify: web and the demo at 320pt: the sentence reads well, and the form still saves and clears.

### Part 3: the plan limit and Undo

- [x] 3.0. Bump version to 1.51.0
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.51.0
- [x] 3.1. (shipped on its own as brief 151, #259) Let Undo bring back a category in a month planned above its income (~95 lines, mostly deleted)
  - Files: apps/api/src/categories/{monthLists,routes}.ts, apps/mobile/src/app/delete-category.tsx,
    apps/mobile/src/demo/categoryRoutes.ts, tests
  - Change: `restoreToMonth` no longer checks income, so its result type, the route and the Undo bar's text lose that case.
  - Tests: `categories.int.test.ts` → "refuses an Undo…" becomes: a month planned above its income gives back the category,
    its amount and its expenses; the €0 and before-the-rule cases it covers go. `name_taken` and `month_ended` still refuse.
    `demoCategories.test.ts` → the same flip.
- [x] 3.2. Hold a month's plan to its income after savings (~125 lines)
  - Files: apps/api/src/income/limit.ts, apps/mobile/src/data/overIncome.ts, apps/mobile/src/demo/incomeLimit.ts, tests
  - Change: `checkIncome` takes `savedRows`' `added_eur` off the month's income, on the same connection under the ledger
    lock, which every savings write takes too. The 409 and the message name the income.
  - Tests: `categories.int.test.ts` → €14,599 earned, €4,400 added: a plan of 10,199 is saved, 10,199.01 refused with
    `overEur` 0.01 and income 10199.00, and adding a category likewise. `income.int.test.ts` → a cut that fits what was
    earned but not the lowered income is refused, a starting amount doesn't count, and a month over its plan takes a lower
    plan and more income. `savings.int.test.ts` → adding, raising and restoring an entry past the plan answer 2xx.
    `overIncome.test.ts` → with an income, a negative one, and none. Existing exact-body tests gain the field (API ~10,
    demo ~6).

## AC → evidence

| AC                                                         | Evidence                                                                                                                                         |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| €10,199 on Income, Budget and Home; €6,409 left to plan    | 1.1 `income.int`; 2.2 `homeCards.test`; 2.2 and 2.3 on web                                                                                       |
| Earned and to savings shown; no savings looks as today     | 2.2 `earnedText` tests; 2.2 and 2.3 on web, both kinds of month                                                                                  |
| Add, edit, delete and Undo an entry leave figures right    | 1.3 `balances.int` after each; 2.3 on web, including Undo on Home and Budget                                                                     |
| €4,400 lowers End and the next Start                       | 1.3 `balances.int`                                                                                                                               |
| €1,000 paid from a goal leaves End and Left                | 1.2 `summary.int`, 1.3 `balances.int`; existing goal balance tests in `savings.int`                                                              |
| An expense not from savings lowers End and Left            | 1.2 `summary.int`, 1.3 `balances.int`                                                                                                            |
| A starting amount changes no month                         | 1.1, 1.3 and 3.2 integration tests; Left through 1.2's `leftEur` − `savedEur` and the existing starting-amount test                              |
| A plan above €10,199 is refused, naming it                 | 3.2 `categories.int`, `overIncome.test`; web: the message on the category form                                                                   |
| Savings past the plan are saved; shortfall in sign and red | 3.2 `savings.int`; 2.3 on web (−€ and `danger`)                                                                                                  |
| Imported months and Ends set by hand keep their numbers    | 1.3 `balances.int`                                                                                                                               |
| Statistics, Budget and Income agree; no Free line          | 1.2 compares the two endpoints; 2.4 on web                                                                                                       |
| The connector's four figures                               | 1.4 `summary.test`, `tools.test`; after the deploy, ask Claude about January                                                                     |
| An older app doesn't take savings off twice                | 1.2 `leftEur` unchanged, existing assertions kept; the v1.48.0 web app against part 1's API shows the same Free                                  |
| The demo builds and looks the same                         | Demo tests; `yarn mobile export:web` and `check-builds` with no change to `demo-modules.txt`; the demo on web, where only 2.5's sentence differs |

## Not doing (YAGNI)

- A shared function for earned − added: one subtraction in three places, over one definition (`savedRows`), with a test
  that the endpoints agree.
- Showing earned in Statistics, or an explanation under Home's card or the year total.
- A reason in the refusal ("because of savings"): the income it names is the one on screen.
- Changing Ends already set by hand, or listing them.
- Fallbacks in the app for an API older than part 1.

## Risks

- A month's `savedRows` and `spentRows` could treat an expense differently (one in a category deleted before 028), so End
  would be off. Nothing sets `categories.deleted_at` any more and goals came later, so there's no such expense. Checked
  in the code; 1.3 compares End − Start with the summary's `leftAfterSavingsEur`.
- Past Ends move: any worked-out month with savings since December 2026 changes, and so do the Starts after it until an
  imported month or an End set by hand. The brief wants this; the PR says so. Before the deploy, note production's December
  and January lines to compare.
- An End set by hand that included savings now counts that money as free, and adding to savings afterwards takes it off.
  The user has to re-enter it as free money only. 1.3's PR says so.
- A screen that gains focus while a delete is still being sent shows figures from before it until the next focus. True
  of every delete today; 2.3's slowed-network check shows whether it's noticeable.

## Open questions

- Blocking? only for part 3: it needs the user's yes — May Undo of a removed category always work, even above income? This
  departs from the brief, which keeps the limit "for the same changes that are refused today"; this Undo is one of them.
  Why: once savings lower the limit, removing and undoing a category in such a month would lose its expenses for good,
  which works today, while the confirmation promises Undo. Assumed yes (3.1). If no, drop 3.1, and the confirmation's text
  has to change instead.
- Blocking? no — Is `minor` right for part 3, or `major`? Plans between the lowered and the earned income are accepted today and will
  be refused. Assumed `minor`: it's the brief's own rule, with a refusal every installed app already shows, and no
  data, route or sign-in is lost.
- Blocking? no — With savings but no income in a month, income is shown as −€100 rather than "Not set". Assumed from the
  brief's formula.
- Blocking? no — Is one deploy after part 3 fine? Assumed yes; each part is also safe alone.

## Follow-ups

- The follow-up from 149 in BACKLOG.md (Undo above income) closes with part 3.
- The savings inserts repeated in four API integration test files: done in part 3 (`insertGoal`, `insertSavingsEntry`).
- In a month with expenses paid from savings, Statistics' figures don't add up at a glance: €10,199 income, €4,595 spent, but
  €6,604 left, because €1,000 was used from savings while "Saved" shows only the net €3,400. The By goal table has the
  used amount. Showing it in the totals card would be a small follow-up (seen in part 2's browser check).

## Deviations

- 3.1 is dropped from part 3: brief 151 (#259, v1.48.1) shipped the same change first. Part 1 is rebased onto it and stays
  1.49.0; part 3 is now only the plan limit, still minor for the new field in the `over_income` reply.
- 1.4: `apps/mcp/test/flow.test.ts` also changed: its fake income reply needed the three totals.

## Consolidate

### Part 1

CONSOLIDATE: reused 0 · extracted 1 · left 2

- Extracted within 1.2 and 1.4: `figuresOf` (the summary's totals and months), `incomeTotals` (both connector tools).
- Left: earned − added to savings in the income route and in `figuresOf`, two one-line subtractions over `savedRows`, with a
  test that they agree (see Not doing).
- Left: `toCents` in `apps/mcp` and in `apps/api`, a copy on purpose, because the connector can't import from the API.

### Part 2

CONSOLIDATE: reused 1 · extracted 1 · left 1

- Reused: `useFocusLoad`'s own result in `useIncome`, as `useSavings` does.
- Extracted within 2.2: `earnedText`, which Home, Income and Budget all ask whether anything was saved.
- Left: the small layouts around it, a heading with a caption on Income and a card with a caption on Budget: two screens, two shapes.

### Part 3

CONSOLIDATE: reused 2 · extracted 2 · left 1

- Reused: `savedRows` and `addRows` for the limit's income, so it can't differ from the one the screens show.
- Extracted: `insertGoal` and `insertSavingsEntry` in `test/helpers.ts`, for four integration test files and then a fifth.
- Left: earned − added to savings, now a third one-line subtraction over `savedRows` (see Not doing); the limit's has the
  change to the month applied to it.
