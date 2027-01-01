-- Brief 145. Whether a goal's money was deleted with it. Such a goal is left out of every month, while one deleted at €0
-- keeps its past figures. Its entries and the expenses naming it stay as they are, so Undo only has to clear this.
-- The goals deleted so far were all at €0, so 0 is right for them. The previous release names its columns and runs on this
-- schema. MySQL has no IF NOT EXISTS for a column, so the check comes first.
SET @alter_savings_goals = IF(
  EXISTS (SELECT 1 FROM information_schema.columns
           WHERE table_schema = DATABASE() AND table_name = 'savings_goals' AND column_name = 'deleted_with_money'),
  'DO 0',
  'ALTER TABLE savings_goals
     ADD COLUMN deleted_with_money TINYINT(1) NOT NULL DEFAULT 0 -- only read while deleted_at is set
     AFTER deleted_at'
);
PREPARE alter_savings_goals FROM @alter_savings_goals;
EXECUTE alter_savings_goals;
DEALLOCATE PREPARE alter_savings_goals;
