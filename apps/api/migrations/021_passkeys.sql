-- Brief 137: passkeys (WebAuthn) for the web sign-in. The code sign-in stays; a user may have up to 10 passkeys.
-- The two tables come first with IF NOT EXISTS, so a re-run after a crash halfway only meets the plain ALTER last.
CREATE TABLE IF NOT EXISTS passkeys (
  passkey_id    INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id       INT UNSIGNED     NOT NULL,                -- whose passkey it is
  credential_id VARBINARY(1023)  NOT NULL UNIQUE,         -- raw bytes, so ids differing only in case can't collide
  public_key    BLOB             NOT NULL,                -- COSE public key; never secret, but never logged either
  sign_count    INT UNSIGNED     NOT NULL,                -- the authenticator's counter; 0 = it doesn't count (synced)
  transports    VARCHAR(100)     NOT NULL DEFAULT '',     -- comma-separated known values, e.g. 'hybrid,internal'
  backed_up     TINYINT(1)       NOT NULL,                -- 1 when the passkey syncs (iCloud Keychain and the like)
  name          VARCHAR(100)     NOT NULL,                -- 'Passkey' at first; the user can rename it
  created_at    DATETIME         NOT NULL,                -- UTC from the app clock, like api_tokens
  last_used_at  DATETIME         NULL,                    -- NULL: never used to sign in
  INDEX (user_id),
  CONSTRAINT fk_passkeys_user FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS passkey_challenges (
  challenge_hash CHAR(64)                     NOT NULL PRIMARY KEY, -- sha256 of the challenge; only the cookie has it
  ceremony       ENUM('register', 'sign_in')  NOT NULL,             -- a challenge serves only the step it was made for
  user_id        INT UNSIGNED                 NULL,                 -- who is adding a passkey; NULL for a sign-in
  expires_at     DATETIME                     NOT NULL,             -- issued + 5 minutes, then useless
  INDEX (expires_at),
  CONSTRAINT fk_passkey_challenges_user FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE
);

-- The WebAuthn user handle: 32 random bytes, set on the first registration. Never the user id or the username, so a
-- passkey reveals neither.
ALTER TABLE users
  ADD COLUMN passkey_user_id BINARY(32) NULL UNIQUE;
