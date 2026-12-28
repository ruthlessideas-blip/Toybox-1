CREATE TABLE trips (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  edit_key_hash TEXT NOT NULL,
  title TEXT NOT NULL,
  date_range TEXT,
  default_theme TEXT NOT NULL DEFAULT 'scrapbook',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- day_number is NULL for the "unsorted" stop that collects photos with no date.
CREATE TABLE stops (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  order_index INTEGER NOT NULL,
  day_number INTEGER,
  title TEXT NOT NULL DEFAULT '',
  location_name TEXT NOT NULL DEFAULT '',
  lat REAL,
  lng REAL,
  story_text TEXT NOT NULL DEFAULT '',
  presenter_cue TEXT NOT NULL DEFAULT '',
  rating INTEGER,
  award_badge TEXT,
  hide_in_family_cut INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX stops_trip ON stops(trip_id, order_index);
CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  stop_id TEXT NOT NULL REFERENCES stops(id) ON DELETE CASCADE,
  r2_key TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  taken_at TEXT,
  order_index INTEGER NOT NULL
);
CREATE INDEX photos_stop ON photos(stop_id, order_index);
CREATE TABLE bookmarks (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  stop_id TEXT NOT NULL REFERENCES stops(id) ON DELETE CASCADE,
  viewer_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
