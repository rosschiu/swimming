ALTER TABLE lesson_settings ADD COLUMN makeup_limit integer NOT NULL DEFAULT 2 CHECK(makeup_limit BETWEEN 0 AND 100);
ALTER TABLE pool_closures DROP CONSTRAINT pool_closures_reason_check;
ALTER TABLE pool_closures ADD CHECK(reason IN ('maintenance','cleaning','repair','holiday','weather','event'));
CREATE TABLE announcements (
 id text PRIMARY KEY, author text NOT NULL REFERENCES users(id), audience text NOT NULL CHECK(audience IN ('all','coach','parent','student')),
 message text NOT NULL, published_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('progress.created','progress.updated','milestone.achieved','milestone.revoked','booking.created','lesson_change.requested','lesson_change.approved','lesson_change.rejected','booking.cancelled','class.cancelled','class.coach_changed','booking.reminder','tuition.renew','lesson_change.transferred'));
