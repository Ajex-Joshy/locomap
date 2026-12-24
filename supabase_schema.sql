-- Run this once in your Supabase Dashboard -> SQL Editor
-- Creates tables with Row Level Security (RLS) scoped to each signed-in Google user.

CREATE TABLE IF NOT EXISTS location_points (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  accuracy DOUBLE PRECISION,
  altitude DOUBLE PRECISION,
  speed DOUBLE PRECISION,
  heading DOUBLE PRECISION,
  timestamp BIGINT NOT NULL,
  source TEXT NOT NULL DEFAULT 'browser',
  battery DOUBLE PRECISION,
  h3_index TEXT,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_location_points_ts ON location_points(timestamp);
CREATE INDEX IF NOT EXISTS idx_location_points_h3 ON location_points(h3_index);
CREATE INDEX IF NOT EXISTS idx_location_points_user ON location_points(user_id);

CREATE TABLE IF NOT EXISTS places (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'custom',
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  radius_m DOUBLE PRECISION NOT NULL DEFAULT 100,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_places_user ON places(user_id);

ALTER TABLE location_points ENABLE ROW LEVEL SECURITY;
ALTER TABLE places ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage own location_points"
  ON location_points
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users manage own places"
  ON places
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
