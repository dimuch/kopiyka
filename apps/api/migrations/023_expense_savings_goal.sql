-- Brief 139f. The savings goal an expense was paid from. The expense keeps its category and counts as spent there; the
-- goal's balance goes down by its amount_eur, worked out when read. The previous release names its columns, so it runs on
-- this schema and leaves the goal alone.
-- One ALTER, so MySQL applies both parts or neither. It has no IF NOT EXISTS for a column, so the check comes first.
SET @alter_expenses = IF(
  EXISTS (SELECT 1 FROM information_schema.columns
           WHERE table_schema = DATABASE() AND table_name = 'expenses' AND column_name = 'savings_goal_id'),
  'DO 0',
  'ALTER TABLE expenses
     ADD COLUMN savings_goal_id INT UNSIGNED NULL, -- NULL: not paid from savings
     ADD CONSTRAINT fk_expenses_savings_goal FOREIGN KEY (savings_goal_id) REFERENCES savings_goals (goal_id)'
);
PREPARE alter_expenses FROM @alter_expenses;
EXECUTE alter_expenses;
DEALLOCATE PREPARE alter_expenses;
