-- Brief 139. Savings goals and the money added to them. A goal belongs to the ledger, apart from its budget
-- categories, and isn't tied to a month. Its balance is worked out when read (starting amount + live entries), never
-- stored. Saving isn't spending: no income, plan, spent or month-balance total reads these tables.
CREATE TABLE IF NOT EXISTS savings_goals (
  goal_id       INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ledger_id     INT UNSIGNED  NOT NULL,
  name          VARCHAR(40)   NOT NULL,            -- 'Vacation'; the API trims it, 1–40 characters
  icon          VARCHAR(40)   NULL,                -- a key from categories/icons.ts; NULL: the letter
  starting_eur  DECIMAL(12,2) NOT NULL DEFAULT 0,  -- saved before the app, >= 0; in every month's balance, never "added"
  created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at    DATETIME      NULL,                -- soft delete: the row and its entries stay for past figures
  INDEX (ledger_id),
  CONSTRAINT fk_savings_goals_ledger FOREIGN KEY (ledger_id) REFERENCES ledgers (ledger_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS savings_entries (       -- money added to a goal, priced like an expense
  entry_id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  goal_id           INT UNSIGNED  NOT NULL,
  entry_date        DATE          NOT NULL,
  note              VARCHAR(200)  NOT NULL DEFAULT '',
  amount_eur        DECIMAL(12,2) NOT NULL,        -- > 0, checked by the API; used for every balance
  amount_uah        DECIMAL(14,2) NOT NULL,
  eur_uah_rate      DECIMAL(10,4) NOT NULL,        -- NBU rate for entry_date
  entered_currency  ENUM('EUR','UAH') NOT NULL,
  created_by        INT UNSIGNED  NOT NULL,        -- the member who added it
  created_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at        DATETIME      NULL,            -- soft delete, enables Undo
  INDEX (goal_id, entry_date),
  CONSTRAINT fk_savings_entries_goal    FOREIGN KEY (goal_id)    REFERENCES savings_goals (goal_id) ON DELETE CASCADE,
  CONSTRAINT fk_savings_entries_creator FOREIGN KEY (created_by) REFERENCES users (user_id)
);
