# Outcome: Drop the four notion\_\* tables

Brief: ./brief.md · Finished 2026-11-29

## PRs

- [#211](https://github.com/dimuch/kopiyka/pull/211) Drop the four notion_* tables — v1.27.1

## Decided

- Migration 020 drops `notion_counted_expenses`, `notion_total_adds`, `notion_grocery_rows` and `notion_syncs`,
  children first, each with `IF EXISTS`, so a re-run after a partial run ends in the same state.
- The user ruled, 2026-11-29: v1.23.3 had run fine, and the tables go outright, with no dump first.
- Patch: no capability changes, and v1.27.0 never touched the tables, so rollback holds.
- `oldSchema` in `migrations.int.test.ts` lists the migrations folder the way `runMigrations` does, instead of a fixed
  001–008 list, so a test can start from any schema (here 019).
- The crash case seeds a half-dropped state with no 020 row. The tests were checked against a no-op 020 (all three
  fail) and one without `IF EXISTS` (the crash case fails).

## Left out

- Editing migrations 004–006: they are history, and the old-schema tests replay them.
- Dropping `categories.deleted_at`, and revoking the Notion token: both still in BACKLOG.md.

## Follow-ups

- The droplet's row counts before the deploy, and a check after it that the tables are gone — in BACKLOG.md

Full plan: `git show fd492a3d:docs/features/135-drop-notion-tables/plan.md`
