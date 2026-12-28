ALTER TABLE "users"
  ADD COLUMN "failedLoginAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "lockedUntil" TIMESTAMPTZ(6),
  ADD COLUMN "totpSecretEncrypted" VARCHAR(255),
  ADD COLUMN "totpPendingSecretEncrypted" VARCHAR(255),
  ADD COLUMN "totpEnabledAt" TIMESTAMPTZ(6),
  ADD COLUMN "totpLastUsedStep" INTEGER,
  ADD COLUMN "totpBackupCodeHashes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD CONSTRAINT "users_failed_login_attempts_nonnegative" CHECK ("failedLoginAttempts" >= 0);
