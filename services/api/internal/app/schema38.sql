ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin','tier1_admin','parent','coach','student'));

CREATE TABLE admin_coach_assignments (
  admin_user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  coach_user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (admin_user_id, coach_user_id)
);

CREATE INDEX admin_coach_assignments_coach_idx ON admin_coach_assignments (coach_user_id);
