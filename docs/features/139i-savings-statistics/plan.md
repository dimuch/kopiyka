# Plan: Savings, part 9: savings in Statistics

Status: approved <!-- draft → skeptic-approved → approved (by the user) -->
Brief: ./brief.md
Branch: feat/savings-statistics
Base: origin/main with 139h (1.39.0) and 139g (1.40.0) merged. Rebase before slice 0.

## Approach

Statistics reads the goals that 139h added to the summary. All rules are pure functions in `data/periodSummary.ts`; the screen
draws them.

- **One function decides whether a period had savings.** `periodSavings` answers null when no money was added or used, also for an
  API that sends no goals. The two rows, the switch, "By goal" and "By month"'s saved all depend on it, so without savings today's
  screen is left.
- **Saved comes from the goals**, added less used, as 139h's contract defines it. The card and the bars then can't disagree, and no
  default is needed for an older API. Only the months use the reply's `savedEur`, because goals have no figures per month.
- **The bars move out of `statistics.tsx` first**, into `BarChart`, as the backlog suggested for a second chart. Spent and Saved
  both draw with it.
- **The switch is Settings' Light / Dark / Auto row**, made general as `PillRadios`. I first tried two `Chip`s: Chrome's
  accessibility tree didn't say which one was chosen, because they are buttons. Radios do.

Alternative considered: `TileRow` for "By goal", as on the Savings tab. It lost because "By category" and "By month" beside it are
plain cards without tiles, and it would have needed a place for added, used and balance together.

**Size: 574 changed lines, measured (454 added, 120 removed), 130 of them tests.** One PR, as the user decided. Slice 2 is over the
150-line guide: 84 of its lines are tests, and the card and the empty state both need `periodSavings`.

**How it was measured.** Built in a scratch clone on 139h's branch plus 139g's draft, one commit per slice. Format, types, lint and
the app's tests pass at every slice; both web builds and `check-builds` pass at the end. The screens were checked in headless
Chrome on a stub that sends 139h's reply, not on the real API.

## Contracts

**DB, API:** none. The app starts reading these from `GET /api/ledgers/:id/summary`, all from 139h:

```ts
// api/types.ts
interface SummaryMonth { …; savedEur?: string }        // may be negative; missing from an older API
interface PeriodSummary { …; goals?: SavingsGoal[]; deletedGoals?: SavingsGoal[] }
```

`SavingsGoal` has the reply's exact fields once 139g adds `usedEur`. `totals.savedEur` isn't mirrored: nothing reads it.

**Data** (`data/periodSummary.ts`, pure, in integer cents):

```ts
isEmptySummary(summary): boolean                        // now also needs periodSavings to be null
periodSavings(summary): { savedCents; freeCents } | null
savedFigure(savedCents): { name: 'Saved' | 'Used from savings'; cents }   // cents never negative
periodGoals(summary): PeriodGoal[]                      // live goals, then deleted ones
savedBars(goals: PeriodGoal[]): (PeriodGoal & { fill })[]                 // largest first
interface PeriodGoal { goalId; name; deleted; addedCents; usedCents; balanceCents }
```

`spentBars` and its tests don't change.

**Components:**

```ts
BarChart    { title: string; bars: { id; name; note?; amount; fill; tileKey; label }[] }        // new; Spent and Saved
PillRadios  { label: string; options: { value; label }[]; value; onChange }  // was AppearancePicker; Settings and Statistics
```

**Texts:**

| Where          | Shown                                                            | Read out                                        |
| -------------- | ---------------------------------------------------------------- | ----------------------------------------------- |
| Totals card    | "Saved €200" or "Used from savings €300", then "Free €300"       | "Saved, €200" · "Free, €300"                    |
| The switch     | "Spent" · "Saved"                                                | radios in a group named "Chart"                 |
| Saved chart    | heading "Added by goal"; "Deleted" under a deleted goal's name   | "Old bike, deleted, added €150"                 |
| Only used      | "Nothing was added to savings in this period. €300 was used."    | the same                                        |
| By goal        | "Added €50 · Used €0" ("Deleted · …" first), "€640.50" "balance" | "Vacation, added €50, used €0, balance €640.50" |
| By goal, short | "€20 short" in `danger`                                          | "…, balance €20 short"                          |
| By month       | a second line, "Saved €200" or "Used from savings €300"          | today's sentence, then the same words           |

**From 139g**, by the names in its approved plan. Check after the rebase, before slice 1:

- `savingsTotals({ goals, deletedGoals })` in `data/savingsFigures.ts` gives `addedCents` and `usedCents`, with deleted goals counted.
- `balanceText(cents)` there gives "€200" and "€20 short".
- `SavingsGoal` in `api/types.ts` has `usedEur`.
- Its word for a deleted goal is still "Deleted".

If a name moved, follow the merged code. Don't write a second copy.

**Demo:** nothing new reaches it. `demo-modules.txt` doesn't change; `buildCheck.mts` and its test ban `PillRadios` where they
banned `AppearancePicker`. The demo's own summary answer stays as it is, since the new fields are optional.

**Reuses:** `savingsTotals`, `balanceText`, `goalTileKey`, `categoryTile`, `Card`, `EmptyMonth`, `Text`, `eur`, `toCents`, and
the screen's row styles.

**New dependencies:** none.

## Version

Bump: minor — 1.40.0 → 1.41.0
Why: conventions §8b, "new screen, tab or user action": new figures and the Spent / Saved switch, and everything that exists keeps
working. The branch still says 1.38.0, so do slice 0 after the rebase, and check `git show origin/main:package.json` again before
the push and the merge.

## Slices

Changed lines are added plus removed, as measured in the draft.

- [x] 0. Bump version to 1.41.0
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.41.0
- [x] 1. Move the chart's bars into their own component (115 lines, no change in behaviour)
  - Files: components/BarChart.tsx (new), app/(tabs)/statistics.tsx, docs/design/design-system.md
  - Change: the card, bars and their styles move; `SpentChart` keeps the empty text and turns categories into bars. The design
    system's component table gets a `BarChart` row.
  - Tests: `spentBars`' tests, untouched | Verify: the Spent chart looks as before and reads "groceries, spent €380.40"
- [x] 2. Show what was saved in Statistics' totals and months (228 lines)
  - Files: api/types.ts, data/periodSummary.ts, app/(tabs)/statistics.tsx, test/periodSummary.test.ts
  - Change: the optional fields; `periodSavings`, `savedFigure`; `isEmptySummary` counts savings; two rows in the card, a line in
    each month. A negative Free is in `danger`, like Left. The card is drawn once above both views instead of once in each.
    `SavingsGoal`'s comments say it covers a period too.
  - Tests, in periodSummary.test.ts:
    - `periodSavings` with €500 left: €200 added → saved €200, free €300; €300 used → −€300, €800; €100 added and used → €0, €500;
      three goals, one deleted, to the cent. Null without goals in the reply, with none, and with goals that moved nothing.
    - `savedFigure` for €200, €0 and −€300.
    - `isEmptySummary`: not empty with only savings; still empty when a goal only holds money.
- [x] 3. List each savings goal in Statistics' table (90 lines)
  - Files: data/periodSummary.ts, app/(tabs)/statistics.tsx, test/periodSummary.test.ts
  - Change: `periodGoals`, and "By goal" between "By category" and "By month"
  - Tests: `periodGoals` with two live goals, one below €0, and a deleted one
- [x] 4. Make the appearance picker's pills a shared radio row (43 lines)
  - Files: components/AppearancePicker.tsx → PillRadios.tsx, app/(tabs)/settings.tsx, components/CategoryIconPicker.tsx (a
    comment), scripts/buildCheck.mts, test/buildCheck.test.ts
  - Change: options and label become props; Light / Dark / Auto move to Settings. Its group is now named "Appearance" for screen
    readers; nothing else changes.
  - Tests: buildCheck.test.ts with the new name | Verify: Settings looks the same, and each choice applies at once
- [x] 5. Chart what was added to each savings goal (104 lines)
  - Files: data/periodSummary.ts, components/BarChart.tsx, app/(tabs)/statistics.tsx, test/periodSummary.test.ts
  - Change: `savedBars`, `SavedChart`, the bars' `note`, and the switch, starting on Spent. The choice stays while the period
    changes, as Chart / Table does; a period without savings shows Spent, without the switch.
  - Tests: `savedBars` → largest first, a deleted goal among them, one that was only used left out, the sum equal to
    `savingsTotals`' added; none when money was only used
  - Then `yarn mobile export:web` and `yarn mobile check-builds`, with no change to `demo-modules.txt`

**Manual flows**, on the real API with the QA user, web at 375 and 320 wide, light and dark. The API writes only the current month,
so earlier months' income, expenses and entries go into the local QA database directly:

- F1. In a month with €2,000 income and €1,500 spent, add €200 to a goal. Card: Left €500, Saved €200, Free €300. The switch is on
  Spent; Saved shows one full bar in the goal's tile colour.
- F2. In a month where only €300 was used: "Used from savings €300", Free is Left + €300, and Saved says it in words.
- F3. Pay a goal down to €0 in this month and delete it: listed as deleted in the chart (if money was added) and the table. Spend
  more than another goal holds: "€… short" in red.
- F4. Last 3 months, Table: each month has its line, and together they make the card's Saved.
- F5. A ledger without savings, and an earlier month without any: as on `main`, in both views. Choose Saved, step to such a month
  and back: Spent without the switch, then Saved again.
- F6. A new ledger with only money added to a goal: not empty.

## AC → evidence

| AC                                              | Evidence                                                                                                     |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| €500, €200, €300                                | `periodSavings` test; F1                                                                                     |
| "Used from savings €300"                        | `periodSavings` and `savedFigure` tests; F2                                                                  |
| Bars add up, largest first; Spent unchanged     | `savedBars` test; `spentBars`' tests untouched; F1                                                           |
| Only used: said in words                        | `savedBars` test (no bars); F2                                                                               |
| Each goal's figures, "€20 short", month's saved | `periodGoals` test, 139g's `balanceText` test; F3, F4                                                        |
| Only savings isn't empty                        | `isEmptySummary` test; F6                                                                                    |
| No savings or an older API: as today            | null cases of `periodSavings`; F5. In the draft the page's HTML was identical to the build before, see below |
| VoiceOver, light and dark, 320 and 375          | labels and radios read from the page in the draft; F1–F4 in both themes; VoiceOver on iPhone, by the user    |

**"As today", in the draft:** for an older API's reply and one without savings, each with figures and empty, in both views and
themes (16 cases), the HTML was the same with and without this change.

## Not doing (YAGNI)

- A total or a "used" chart beside the bars, Free per month, or a "Saved" legend for the period.
- A link from a goal in Statistics to its page.
- Remembering Spent / Saved between visits.
- One shared function for `spentBars` and `savedBars`: two short ones, with different fields and order.
- Moving Chart / Table to `PillRadios`. They are icon buttons in the toolbar, where there's no room for words.

## Risks

- **139g could merge with other names than planned** — slice 1 starts with the check under Contracts, and `yarn typecheck` finds
  the rest.
- **The stub could differ from the real API** — it follows 139h's types, and F1–F6 run on the real one.
- **A goal's bar could be too pale on its track** — disproven: over 2,000 goal ids the lowest contrast is 3.05:1 in light and
  4.71:1 in dark. The design system asks for 3:1.
- **Long names and amounts at 320pt** — in the draft, five-digit amounts and 40-letter names wrap in the table and truncate in the
  chart, with nothing cut off. The period label truncates at both widths, as before this part.
- **Weak tests** — 12 deliberate mistakes put into `periodSummary.ts` one at a time (used ignored, deleted goals left out, sorted the
  wrong way, and so on) each failed a test.

## Open questions

None is blocking.

- Not blocking — the card's Saved is added less used, while the bars show only what was added, so with both they differ. — The brief
  asks for both. The chart's heading says "Added by goal", so the bars name what they count.
- Not blocking — does "By goal" list a live goal that moved no money in a period with savings? — Assumed yes: the criterion says each
  goal, and its balance is still news.
- Not blocking — does a period in which goals only hold money, with nothing added or used, count as "without savings"? — Assumed
  yes, by 139h's rule. Statistics then looks as today; the balances are on the Savings tab.
- Not blocking — does a month without savings say "Saved €0" in a longer period that has some? — Assumed yes: the brief asks for
  each month's saved.

## Follow-ups

- For the outcome: the backlog's two notes from 134 (move the chart out, a chart bar in the design system) are done by slice 1.
- `statistics.tsx` grows from 445 to about 527 lines. Its period switcher and menu (about 100 lines) could move out next.
- The Chart / Table buttons and the `Chip`s have the gap found here: in a browser, screen readers aren't told which one is chosen.

## Deviations

- slice 2: `SavingsGoal`'s other comments and one in `periodSavings` were clarified after the skeptic's notes.

## Consolidate

`reused 1 · extracted 2 · left 2`:

- `periodSavings` — REUSES `savingsTotals` for added and used over live and deleted goals.
- `BarChart` — EXTRACTED in slice 1 from the Spent chart; the Saved chart is its second caller.
- `PillRadios` — EXTRACTED in slice 4 from the appearance picker; Settings and the Spent / Saved switch use it.
- `savedBars` — LEFT beside `spentBars`: both scale to the largest bar, but one sorts goals by what was added, and the other keeps
  the order the categories came in and turns their amounts into cents.
- `GoalRows` — LEFT beside `CategoryRows` and `MonthRows`: the three share the screen's row styles, and each has its own figures and
  sentence for a screen reader.
