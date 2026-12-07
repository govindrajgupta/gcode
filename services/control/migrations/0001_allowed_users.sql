CREATE TABLE IF NOT EXISTS control_allowed_users (
  email text PRIMARY KEY,
  auth_user_id uuid UNIQUE,
  role text NOT NULL CHECK (role IN ('admin', 'user')),
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT control_allowed_users_normalized_email CHECK (email = lower(trim(email)))
);

INSERT INTO control_allowed_users (email, role, enabled)
VALUES ('govind@enxtai.com', 'admin', true)
ON CONFLICT (email) DO NOTHING;

CREATE TABLE IF NOT EXISTS control_entitlements (
  email text PRIMARY KEY REFERENCES control_allowed_users (email) ON DELETE CASCADE,
  period_kind text NOT NULL CHECK (period_kind IN ('month', 'year', 'custom')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  credit_limit bigint NOT NULL CHECK (credit_limit >= 0),
  credit_used bigint NOT NULL DEFAULT 0 CHECK (credit_used >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT control_entitlements_period CHECK (ends_at > starts_at),
  CONSTRAINT control_entitlements_balance CHECK (credit_used <= credit_limit)
);

CREATE TABLE IF NOT EXISTS control_device_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_hash text NOT NULL UNIQUE,
  user_code_hash text NOT NULL UNIQUE,
  approved_user_id uuid,
  approved_email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  approved_at timestamptz,
  consumed_at timestamptz
);

CREATE INDEX IF NOT EXISTS control_device_requests_expires_at_idx
ON control_device_requests (expires_at);

CREATE TABLE IF NOT EXISTS control_cli_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  user_id uuid NOT NULL,
  email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);

CREATE INDEX IF NOT EXISTS control_cli_tokens_user_id_idx
ON control_cli_tokens (user_id);

CREATE TABLE IF NOT EXISTS control_secret_settings (
  name text PRIMARY KEY,
  ciphertext text NOT NULL,
  nonce text NOT NULL,
  auth_tag text NOT NULL,
  last4 text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
