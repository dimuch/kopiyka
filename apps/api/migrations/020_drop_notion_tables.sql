-- Brief 135. The Notion sync's and history import's bookkeeping (briefs 020–022 and 049, migrations 004–006). Nothing
-- has read or written it since brief 109 removed that code. Children go before parents, so no foreign key blocks a
-- drop; IF EXISTS lets a re-run after a partial run (DDL commits as it goes) end in the same state. The expenses,
-- categories and ledgers they pointed at stay as they are.
DROP TABLE IF EXISTS notion_counted_expenses;
DROP TABLE IF EXISTS notion_total_adds;
DROP TABLE IF EXISTS notion_grocery_rows;
DROP TABLE IF EXISTS notion_syncs;
