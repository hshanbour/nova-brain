-- Additive only. Preserve nova_gmail_connections and all existing tokens.
-- Rollback: revert application code; leave this table intact for recovery.
BEGIN;
CREATE TABLE IF NOT EXISTS nova_project_gmail_connections (
  owner_id text NOT NULL REFERENCES nova_owners(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES nova_projects(id) ON DELETE CASCADE,
  email text NOT NULL,
  scopes jsonb NOT NULL,
  encrypted_access_token jsonb,
  access_token_expires_at timestamptz,
  encrypted_refresh_token jsonb NOT NULL,
  connected_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(owner_id,project_id)
);
INSERT INTO nova_schema_migrations(version) VALUES (33) ON CONFLICT DO NOTHING;
COMMIT;
