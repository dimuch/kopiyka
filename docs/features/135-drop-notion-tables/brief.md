# Drop the four notion_* tables

Type: chore

## Why

Brief 109 (#158, #159, v1.23.3) removed every line of code that reads or writes Notion, but kept the four tables its
sync and importers used: `notion_grocery_rows`, `notion_syncs`, `notion_total_adds` and `notion_counted_expenses`
(migrations 004–006). Nothing reads them now. They still hold Notion page ids, and their foreign keys to `expenses`,
`categories` and `ledgers` are one more thing to think about whenever those tables change. 109 left the drop for its
own brief, once its release had run fine.

## What

A new migration drops the four tables, children before parents, so the foreign keys never block it. Nothing the app
or the API shows changes. Imported expenses, income, month balances and categories stay exactly as they are: only the
Notion bookkeeping goes.

## Acceptance criteria

- [ ] After the migration, none of the four tables exists, on a fresh database and on one migrated up from 019 with
      rows in all four.
- [ ] The migration runs once: a second run applies nothing, and it doesn't fail on a database where the tables are
      already gone.
- [ ] Rows in `expenses`, `categories`, `ledgers`, `income_items` and `month_balances` are unchanged by the migration (same counts and ids),
      including expenses that had a `notion_grocery_rows` or `notion_counted_expenses` row.
- [ ] No code, test, script or demo data outside migrations 004–006 and their test names a `notion_*` table
      (`git grep notion_` hits only those, the new migration and docs).
- [ ] The existing migration tests (`migrations.int.test.ts`, which rebuild old schemas through 006) still pass.

## Out of scope

- Editing or deleting migrations 004–006: they are history, and old-schema tests replay them.
- Dropping `categories.deleted_at` or any other leftover column (its own follow-up in BACKLOG.md).
- Revoking the Notion integration token or the laptop's `NOTION_*` keys (a manual step, in BACKLOG.md).
- Exporting the tables' contents anywhere before the drop, including a one-off dump (decided 2026-11-29).

## Notes

- Production imported its history from Notion (brief 049) and never synced, so its tables hold import bookkeeping only.
  Check the row counts on the droplet before the deploy and note them in the PR.
- The drop can't be undone; that is accepted (see Decisions).
- Version: patch (no API or app change).

## Decisions

- 2026-11-29: v1.23.3 has run fine; the drop can go ahead.
- 2026-11-29: drop outright, with no copy of the four tables first: they hold Notion bookkeeping only.
