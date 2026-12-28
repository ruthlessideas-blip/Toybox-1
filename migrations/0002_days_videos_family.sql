-- Stops belong to a calendar date; day numbers are worked out from the dates.
ALTER TABLE stops ADD COLUMN date TEXT;
ALTER TABLE stops ADD COLUMN starts_at TEXT;
ALTER TABLE stops ADD COLUMN ends_at TEXT;
ALTER TABLE stops ADD COLUMN manual INTEGER NOT NULL DEFAULT 0; -- 1 = someone made it by hand, so show it even while empty
ALTER TABLE stops ADD COLUMN added_by TEXT; -- members.id, or NULL for the owner
UPDATE stops SET
  starts_at = (SELECT MIN(taken_at) FROM photos WHERE stop_id = stops.id),
  ends_at = (SELECT MAX(taken_at) FROM photos WHERE stop_id = stops.id);
UPDATE stops SET date = substr(starts_at, 1, 10);
DROP INDEX stops_trip;
ALTER TABLE stops DROP COLUMN order_index;
ALTER TABLE stops DROP COLUMN day_number;
CREATE INDEX stops_trip ON stops(trip_id, date);

CREATE TABLE days (
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (trip_id, date)
);

ALTER TABLE photos ADD COLUMN kind TEXT NOT NULL DEFAULT 'photo';
ALTER TABLE photos ADD COLUMN has_poster INTEGER NOT NULL DEFAULT 0;
ALTER TABLE photos ADD COLUMN added_by TEXT;

ALTER TABLE trips ADD COLUMN invite_key TEXT;
UPDATE trips SET invite_key = lower(hex(randomblob(12)));
CREATE TABLE members (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  removed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX members_trip ON members(trip_id);
