# Outcome: Statistics: Chart / Table switch, with a category bar chart

Brief: ./brief.md · Finished 2026-11-28

## PRs

- [#206](https://github.com/dimuch/kopiyka/pull/206) Statistics: Chart / Table switch, with a category bar chart — v1.27.0

## Decided

- `minor` (1.26.19 → 1.27.0): a new Chart view, and an optional `techName` on the summary's categories.
- Statistics opens on Chart, not remembered between visits; the totals show in both views, By month only in Table.
- Gate A: at 320pt the period label may truncate, as long as nothing overlaps or leaves the row. The label uses
  `heading`, and the period menu aligns left under the period button.
- Gate A: a summary without `techName` (an older API during a rollback) still draws bars; the colour falls back to
  the category name.
- Chart reuses the tab bar's `stats` glyph; Table got a new grid glyph.
- Consolidate left `spentBars`, the chart's bar and its colour apart from `budgetProgress` and `ProgressBar`: different
  rules and looks.

## Left out

- Pie, stacked or other chart types, a chart-type picker, and a generic `BarChart` with one caller.
- Remembering the view, tap-on-bar, per-month or income charts, and a chart library or SVG bars.
- Client-side re-sorting: the API's order is the contract.

## Follow-ups

- Move the chart sections to `components/` when a second chart type lands (`statistics.tsx` is ~480 lines) — in
  BACKLOG.md
- A chart bar in `docs/design/design-system.md`, if the bar look is kept for later charts — in BACKLOG.md
- The iPhone check with VoiceOver — in BACKLOG.md

Full plan: `git show 4d3e6189:docs/features/134-statistics-chart-view/plan.md`
