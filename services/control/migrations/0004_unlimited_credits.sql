ALTER TABLE control_entitlements
  ADD COLUMN IF NOT EXISTS unlimited boolean NOT NULL DEFAULT false;

ALTER TABLE control_entitlements
  DROP CONSTRAINT IF EXISTS control_entitlements_balance;

ALTER TABLE control_entitlements
  ADD CONSTRAINT control_entitlements_balance
  CHECK (unlimited OR credit_used <= credit_limit);
