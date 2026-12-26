# Outcome: Tab bar: names on hover, Savings third, a new Income icon

Brief: ./brief.md · Finished 2026-12-26

## PRs

- [#243](https://github.com/dimuch/kopiyka/pull/243) Tab names on hover, Savings third and a new Income icon — v1.42.0

## Decided

- The tooltip is drawn in `TabBar.tsx`, not the browser's `title`: that one doesn't show on keyboard focus, and Escape can't hide it.
- It shows on hover and on `:focus-visible` only, because a tap or click focuses the tab too.
- The first and last tooltips grow inwards from their tab's outer edge, so nothing is measured.
- Income is Lucide's `banknote-arrow-down`. Lucide tags that one "expense" and the up arrow "income"; the user kept the down
  arrow, which reads as money coming in.

## Left out

- A shared `Tooltip` component: one caller.
- Escape for a tooltip opened by hover: the brief asks for it on keyboard focus.
- The order of Home's cards, and text under the icons.

## Follow-ups

- `docs/design/design-system.md` still describes the removed "+" beside the tab bar — in BACKLOG.md
- The iPhone checks in #243's test plan — in BACKLOG.md

Full plan: `git show 0c02590e:docs/features/141-tab-bar-tooltips/plan.md`
