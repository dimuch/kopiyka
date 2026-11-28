# Outcome: Replace shipped plans with short outcomes

Brief: ./brief.md · Finished 2026-11-28

## PRs

- [#207](https://github.com/dimuch/kopiyka/pull/207) Replace shipped plans with short outcomes — v1.27.0

## Decided

- No version bump (§8b `none`: docs, skills and `deploy/README.md` only), so #207 merged at main's v1.27.0.
- The after-merge commit lands on its own small `chore/outcome-<slug>` PR, not on the next brief's branch.
- One PR with 21 commits (Gate A): template, flow step, snapshot doc, backlog refresh, then 12 batches by number range.
- 135 plans became outcomes; `docs/features` dropped from 3,709,299 to 794,719 bytes (−78.6%).
- The snapshot script moved byte for byte to `docs/design/layout-snapshots.md`.
- Drafting agents wrote the outcome files; each batch was checked against `gh` and `git` before its commit.
- Batch 16 rehearsed Phase 7 and found four gaps, fixed in their own commit. Review added a check that the feature
  branch holds nothing unpushed before `git branch -D`.
- 134 merged mid-build (#206), so its plan stayed for its own after-merge run.

## Left out

- A committed checker script or CI rule for outcomes: the checks were one-off and are in the plan.
- Edits to `brief.md` files beyond their plan links, and to `docs/audits/` or `design-system.md`.
- Cleaning up older worktrees and branches, and remote branch deletion.

## Follow-ups

- About 50 follow-ups from the old plans — in BACKLOG.md ("Small follow-ups", each with its brief number)
- 134's outcome — done in 111's after-merge run (`chore/outcome-statistics-chart-view`)

Full plan: `git show 10ac3ce2:docs/features/111-plan-outcomes/plan.md`
