CREATE TABLE IF NOT EXISTS control_smtp_accounts (
  user_id uuid PRIMARY KEY,
  email text NOT NULL,
  host text NOT NULL,
  port integer NOT NULL CHECK (port BETWEEN 1 AND 65535),
  secure boolean NOT NULL,
  username text NOT NULL,
  from_email text NOT NULL,
  ciphertext text NOT NULL,
  nonce text NOT NULL,
  auth_tag text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS control_automations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL,
  owner_email text NOT NULL REFERENCES control_allowed_users (email) ON DELETE CASCADE,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('email_reminder', 'agent_task')),
  cron text,
  timezone text NOT NULL DEFAULT 'UTC',
  next_run_at timestamptz NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  recipient_email text,
  subject text,
  body text,
  task_prompt text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT control_automations_action CHECK (
    (kind = 'email_reminder' AND recipient_email IS NOT NULL AND subject IS NOT NULL AND body IS NOT NULL)
    OR (kind = 'agent_task' AND task_prompt IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS control_automations_due_idx
ON control_automations (next_run_at) WHERE enabled = true;

CREATE TABLE IF NOT EXISTS control_automation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  automation_id uuid NOT NULL REFERENCES control_automations (id) ON DELETE CASCADE,
  scheduled_for timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'running', 'completed', 'failed', 'skipped')),
  attempt integer NOT NULL DEFAULT 0,
  lease_until timestamptz,
  output text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  UNIQUE (automation_id, scheduled_for)
);

CREATE INDEX IF NOT EXISTS control_automation_runs_pending_idx
ON control_automation_runs (created_at) WHERE status IN ('pending', 'running');
