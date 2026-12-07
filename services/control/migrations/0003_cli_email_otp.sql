-- Each terminal process starts a fresh Neon Managed Auth email OTP exchange.
-- Existing device tokens are revoked and cannot satisfy the new auth method.
ALTER TABLE control_cli_tokens
  ADD COLUMN IF NOT EXISTS auth_method text NOT NULL DEFAULT 'device';

ALTER TABLE control_cli_tokens
  DROP CONSTRAINT IF EXISTS control_cli_tokens_auth_method_check;
ALTER TABLE control_cli_tokens
  ADD CONSTRAINT control_cli_tokens_auth_method_check
  CHECK (auth_method IN ('device', 'email_otp'));

UPDATE control_cli_tokens
SET revoked_at = now()
WHERE auth_method = 'device' AND revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS control_cli_otp_limits (
  email text PRIMARY KEY REFERENCES control_allowed_users (email) ON DELETE CASCADE,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  send_count integer NOT NULL DEFAULT 0 CHECK (send_count >= 0),
  last_sent_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS control_cli_otp_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  challenge_hash text NOT NULL UNIQUE,
  email text NOT NULL REFERENCES control_allowed_users (email) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  consumed_at timestamptz
);

CREATE INDEX IF NOT EXISTS control_cli_otp_challenges_email_created_idx
  ON control_cli_otp_challenges (email, created_at DESC);
