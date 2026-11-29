# Plan: Drop the four notion\_\* tables

Status: approved <!-- draft → skeptic-approved → approved (by the user) -->
Brief: ./brief.md
Branch: chore/drop-notion-tables
Base: origin/main (`d122ed3d`, v1.27.0)

## Approach

Migration `020_drop_notion_tables.sql` drops the four tables, one `DROP TABLE IF EXISTS` per table, children first:
`notion_counted_expenses` (FKs to `expenses` and `notion_total_adds`), then `notion_total_adds`, `notion_grocery_rows`
and `notion_syncs`. Nothing else references them (`git grep notion_` outside `docs/` hits only migrations 004–006 and
`migrations.int.test.ts`), and `DATA_TABLES` in `test/helpers.ts` never listed them. `IF EXISTS` makes a re-run after
a crash halfway through (MySQL DDL auto-commits, so `schema_migrations` may lack the row) end in the same state.
The proof lives in `migrations.int.test.ts`, which already builds old schemas: its `oldSchema` helper gets its file
list from the migrations folder instead of a hard-coded 001–008 list, so it can stop at 019.
Alternative considered: a new `dropNotionTables.migration.int.test.ts` with its own copy of the "schema up to NNN"
helper. Rejected because it would duplicate `oldSchema`. Generalising `oldSchema` costs about 5 lines and drops the
hard-coded list.

## Contracts

- DB: `apps/api/migrations/020_drop_notion_tables.sql`. A header comment (brief 135: Notion bookkeeping from briefs
  020–022 and 049, unused since brief 109; children before parents so no FK blocks a drop; `IF EXISTS` so a re-run
  after a partial run passes), then:
  ```sql
  DROP TABLE IF EXISTS notion_counted_expenses;
  DROP TABLE IF EXISTS notion_total_adds;
  DROP TABLE IF EXISTS notion_grocery_rows;
  DROP TABLE IF EXISTS notion_syncs;
  ```
  No other table, column or row changes. `expenses`, `categories` and `ledgers` keep no FK to the dropped tables (the
  FKs were all on the notion side).
- API: none.
- App: none.
- Reuses: `oldSchema`, `runMigrations(url, dir)`, `MIGRATIONS_DIR`, `resetSchema`, `makeUser` (works on a 019 schema,
  which already has every table it writes).
- New dependencies: none.

## Version

Bump: patch, 1.27.0 → 1.27.1
Why: per §8b `patch`, production changes (the schema loses four tables) and nothing gains a capability. It is not
`major`, because rollback holds: v1.27.0 reads and writes none of the four tables (no `notion_` outside migrations on
Base), so it runs on the new schema. The brief also calls it a patch.

## Slices

- [x] 0. Bump version to 1.27.1
  - Files: package.json, apps/mobile/app.json
  - Change: set both to 1.27.1
- [x] 1. Let the old-schema test helper stop at any migration (~10 lines)
  - Files: apps/api/test/migrations.int.test.ts
  - Change: `oldSchema(last)` copies `(await readdir(MIGRATIONS_DIR)).filter(f => f.endsWith('.sql')).sort()` up to
    and including `last`, in place of the fixed 001–008 list. This matches `runMigrations`' own listing. The JSDoc
    stays. For today's callers (`last` ≤ 008) it copies the same files.
  - Tests: the existing 003, 007, 008 and 009 cases pass unchanged (they are the evidence the helper behaves as before).
- [x] 2. Drop the four notion tables Notion's sync and import left (~80 lines)
  - Files: apps/api/migrations/020_drop_notion_tables.sql (new), apps/api/test/migrations.int.test.ts
  - Change: the migration above, and a `describe.skipIf(!(await testDbReachable()))('020_drop_notion_tables (MySQL)')`
    block with a small `notionTables()` query (`SHOW TABLES LIKE 'notion\_%'`, names only).
  - Tests, in `migrations.int.test.ts`:
    - "leaves a fresh database with no notion tables": `resetSchema()`, then `notionTables()` → `[]` and
      `runMigrations(TEST_DB_URL!)` → `[]`.
    - "drops the tables and their rows from a 019 database, and keeps everything else":
      `dir = await oldSchema('019_category_icons.sql')`, then `makeUser`. Raw SQL seeds two live expenses in one
      category, one `income_items` row and one `month_balances` row. It also seeds one row in each notion table:
      `notion_syncs` for the ledger, `notion_grocery_rows` for expense A, `notion_total_adds` for the category, and
      `notion_counted_expenses` for expense B pointing at that add. A snapshot (`SELECT * … ORDER BY` primary key) is
      taken of `expenses`, `categories`, `ledgers`, `income_items` and `month_balances`. Copy 020 into `dir`. Then
      `runMigrations(TEST_DB_URL!, dir)` → `['020_drop_notion_tables.sql']`, again → `[]`, `notionTables()` → `[]`,
      and the five snapshots `toEqual` the ones taken before.
    - Same case, continued: "runs cleanly where the tables are already gone".
      `DELETE FROM schema_migrations WHERE version = '020_drop_notion_tables.sql'`, then
      `runMigrations(TEST_DB_URL!, dir)` → `['020_drop_notion_tables.sql']` without throwing, and `notionTables()` → `[]`.
      This is the state a crash after the drops and before the `schema_migrations` insert would leave (§6 crash
      safety).
    - `afterAll` closes the db and removes `dir`, as the sibling blocks do.

## AC → evidence

| AC                                                                                                               | Evidence                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| None of the four tables exists, fresh and migrated from 019 with rows                                            | `020_drop_notion_tables` › "leaves a fresh database with no notion tables" and "drops the tables … from a 019 database …" (`notionTables()` → `[]`)                                      |
| Runs once: second run applies nothing; no failure when tables are gone                                           | Same 019 case: second `runMigrations` → `[]`. "Runs cleanly where the tables are already gone": the 020 row deleted, 020 re-applies without error                                        |
| `expenses`, `categories`, `ledgers`, `income_items`, `month_balances` unchanged, incl. expenses with notion rows | 019 case: the before/after snapshots of the five tables are equal. Expense A had a `notion_grocery_rows` row and expense B a `notion_counted_expenses` row                               |
| No code/test/script/demo data names a `notion_*` table outside 004–006 and their test                            | `git grep -n notion_ -- ':!docs'` on the branch hits only `apps/api/migrations/00{4,5,6}_*.sql`, `020_drop_notion_tables.sql` and `migrations.int.test.ts`. Recorded in the PR test plan |
| Existing migration tests still pass                                                                              | `yarn test` with `DATABASE_URL_TEST` reachable: the 003, 007, 008 and 009 blocks pass after slice 1 and after slice 2 (worktree: export it from the main checkout's `.env`)              |
| (Notes) Production row counts noted before deploy                                                                | Manual, in the PR: the four tables' `SELECT COUNT(*)` on the droplet, run by the user. Not a code check                                                                                  |

## Not doing (YAGNI)

- Editing or deleting migrations 004–006, dropping `categories.deleted_at`, revoking the Notion token, any export or
  dump (brief: Out of scope and Decisions).
- `deploy/export-ledger.sh`'s comment "No expenses, sessions, Notion records or other months": it stays true (the
  script exports no Notion records) and names no table.
- BACKLOG.md: moving the "Drop the four `notion_*` tables" line to Recently finished happens in `/kopiyka-hos` Phase 7
  after merge, not in a slice. BACKLOG line 138 ("the four `notion_*` tables stay") is 109's history and stays.
- A separate migration test file: `migrations.int.test.ts` already owns old-schema replays.

## Risks

- A FK from a table outside the four might reference them and block the drop. Disproved by reading 001–019: only
  004–006 mention `notion_`, and every FK there points out of the notion tables. Slice 2's 019 case would fail on the
  drop if this were wrong.
- `oldSchema` copying from a listing could pick up a stray non-migration file. Disproved: it uses the same `.sql`
  filter and sort as `runMigrations`. Slice 1's existing cases prove the 001–008 replays are unchanged.
- The shared test DB is used by other sessions (see design-system memory). A concurrent run could break the suite, but
  not the migration. Same exposure as every int test; nothing to plan.

## Open questions

- No (not blocking): the brief's Notes ask for production row counts before the deploy. This plan assumes the user runs
  the count on the droplet and the PR records it. The developer has no droplet access.

## Follow-ups

None found.

## Deviations

- Slice 2's third case seeds a half-dropped state (`notion_syncs` back, the other three gone, no 020 row) instead of
  "all gone", per the skeptic's suggestion and conventions §6. Its pattern is `'notion%'`, not `'notion\\_%'`, so lint
  sees no useless escape.
- Checked that the tests catch a broken migration: a no-op 020 fails all three cases, and 020 without `IF EXISTS`
  fails the crash case.

## Consolidate

CONSOLIDATE: reused 0 · extracted 0 · left 2

- `notionTables()` (020 block) — LEAVE: its only near twin, `resetSchema`'s `SHOW TABLES` in `test/helpers.ts`,
  lists every table to drop it, on its own connection; sharing would be one line for two different jobs.
- `keptRows()` (020 block) — LEAVE: no other test snapshots whole tables.
- Reused as planned: `oldSchema` (generalised in slice 1), `makeUser`, `resetSchema`, `runMigrations`.
