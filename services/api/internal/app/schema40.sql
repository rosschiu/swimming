ALTER TABLE users ADD COLUMN IF NOT EXISTS self_managed boolean NOT NULL DEFAULT false;
