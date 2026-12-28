import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { Pool } from "pg";

export interface LocationPointRow {
  id: number;
  lat: number;
  lng: number;
  accuracy: number | null;
  altitude: number | null;
  speed: number | null;
  heading: number | null;
  timestamp: number; // epoch ms
  source: string;
  battery: number | null;
  h3_index: string | null;
  member_id: string;
  created_at: number;
}

export interface NewLocationPoint {
  lat: number;
  lng: number;
  accuracy: number | null;
  altitude: number | null;
  speed: number | null;
  heading: number | null;
  timestamp: number;
  source: string;
  battery: number | null;
  h3_index: string;
  member_id?: string;
}

export interface MemberRow {
  id: string;
  name: string;
  color: string;
  token: string;
  share_history: boolean;
  created_at: number;
}

export interface PlaceRow {
  id: number;
  name: string;
  category: string;
  lat: number;
  lng: number;
  radius_m: number;
  created_at: number;
}

export interface NewPlace {
  name: string;
  category: string;
  lat: number;
  lng: number;
  radius_m: number;
}

export interface TripOdometerRow {
  id: string;
  label: string;
  started_at: number;
  updated_at: number;
}

export interface FuelLogRow {
  id: number;
  fuel_type: "petrol" | "diesel";
  liters: number;
  amount: number;
  price_per_liter: number;
  is_full_tank: boolean;
  note: string;
  timestamp: number;
  created_at: number;
}

export interface FuelSettings {
  enabled: boolean;
  fuelType: "petrol" | "diesel";
  petrolPrice: number;
  dieselPrice: number;
  mileageKmPerL: number;
  tankSizeL: number;
}

let sqliteInstance: DatabaseSync | null = null;
let pgPool: Pool | null = null;
let pgInitPromise: Promise<void> | null = null;

function getPostgresUrl(): string | undefined {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || undefined;
}

function getSqlite(): DatabaseSync {
  if (sqliteInstance) return sqliteInstance;

  const dbPath =
    process.env.LOCOMAP_DB_PATH ||
    path.join(process.cwd(), "data", "locomap.db");
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA synchronous = NORMAL;");

  db.exec(`
    CREATE TABLE IF NOT EXISTS location_points (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      accuracy REAL,
      altitude REAL,
      speed REAL,
      heading REAL,
      timestamp INTEGER NOT NULL,
      source TEXT NOT NULL DEFAULT 'browser',
      battery REAL,
      h3_index TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_location_points_ts
      ON location_points(timestamp);

    CREATE INDEX IF NOT EXISTS idx_location_points_h3
      ON location_points(h3_index);

    CREATE TABLE IF NOT EXISTS places (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'custom',
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      radius_m REAL NOT NULL DEFAULT 100,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS geocode_cache (
      lat_key TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS trips (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS fuel_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fuel_type TEXT NOT NULL DEFAULT 'petrol',
      liters REAL NOT NULL,
      amount REAL NOT NULL,
      price_per_liter REAL NOT NULL,
      is_full_tank INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      timestamp INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS passenger_journeys (
      journey_id TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS members (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      color TEXT NOT NULL,
      token TEXT NOT NULL UNIQUE,
      share_history INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    );
  `);

  const memberCols = db
    .prepare(`PRAGMA table_info(members)`)
    .all() as { name: string }[];
  if (!memberCols.some((c) => c.name === "share_history")) {
    db.exec(
      `ALTER TABLE members ADD COLUMN share_history INTEGER NOT NULL DEFAULT 1;`
    );
  }

  // Safe migration for existing SQLite databases
  const cols = db
    .prepare(`PRAGMA table_info(location_points)`)
    .all() as { name: string }[];
  if (!cols.some((c) => c.name === "member_id")) {
    db.exec(
      `ALTER TABLE location_points ADD COLUMN member_id TEXT NOT NULL DEFAULT 'me';`
    );
  }
  db.exec(`
    DELETE FROM location_points
    WHERE id NOT IN (
      SELECT MIN(id) FROM location_points GROUP BY member_id, timestamp
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_location_points_member_ts
      ON location_points(member_id, timestamp);
  `);

  sqliteInstance = db;
  return db;
}

async function getPg(): Promise<Pool> {
  const url = getPostgresUrl();
  if (!url) throw new Error("Postgres URL not configured");

  if (!pgPool) {
    pgPool = new Pool({
      connectionString: url,
      max: 5,
      ssl:
        url.includes("localhost") || url.includes("127.0.0.1")
          ? false
          : { rejectUnauthorized: false },
    });
  }

  if (!pgInitPromise) {
    pgInitPromise = pgPool
      .query(
        `
      CREATE TABLE IF NOT EXISTS location_points (
        id SERIAL PRIMARY KEY,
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
        member_id TEXT NOT NULL DEFAULT 'me',
        created_at BIGINT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_location_points_ts
        ON location_points(timestamp);

      CREATE INDEX IF NOT EXISTS idx_location_points_h3
        ON location_points(h3_index);

      CREATE UNIQUE INDEX IF NOT EXISTS idx_location_points_member_ts
        ON location_points(member_id, timestamp);

      CREATE TABLE IF NOT EXISTS places (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'custom',
        lat DOUBLE PRECISION NOT NULL,
        lng DOUBLE PRECISION NOT NULL,
        radius_m DOUBLE PRECISION NOT NULL DEFAULT 100,
        created_at BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS geocode_cache (
        lat_key TEXT PRIMARY KEY,
        display_name TEXT NOT NULL,
        created_at BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS trips (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        started_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS fuel_logs (
        id SERIAL PRIMARY KEY,
        fuel_type TEXT NOT NULL DEFAULT 'petrol',
        liters DOUBLE PRECISION NOT NULL,
        amount DOUBLE PRECISION NOT NULL,
        price_per_liter DOUBLE PRECISION NOT NULL,
        is_full_tank BOOLEAN NOT NULL DEFAULT FALSE,
        note TEXT NOT NULL DEFAULT '',
        timestamp BIGINT NOT NULL,
        created_at BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS passenger_journeys (
        journey_id TEXT PRIMARY KEY,
        created_at BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS members (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        color TEXT NOT NULL,
        token TEXT NOT NULL UNIQUE,
        share_history BOOLEAN NOT NULL DEFAULT TRUE,
        created_at BIGINT NOT NULL
      );

      ALTER TABLE members
        ADD COLUMN IF NOT EXISTS share_history BOOLEAN NOT NULL DEFAULT TRUE;

      ALTER TABLE location_points
        ADD COLUMN IF NOT EXISTS member_id TEXT NOT NULL DEFAULT 'me';

      CREATE INDEX IF NOT EXISTS idx_location_points_member
        ON location_points(member_id, timestamp);
    `
      )
      .then(() => {})
      .catch((err) => {
        pgInitPromise = null;
        throw err;
      });
  }

  await pgInitPromise;
  return pgPool;
}

export async function insertLocationPoints(
  points: NewLocationPoint[]
): Promise<number> {
  if (points.length === 0) return 0;
  const now = Date.now();

  if (getPostgresUrl()) {
    const pool = await getPg();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const sql = `
        INSERT INTO location_points (
          lat, lng, accuracy, altitude, speed, heading,
          timestamp, source, battery, h3_index, member_id, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        ON CONFLICT (member_id, timestamp) DO NOTHING
      `;
      let inserted = 0;
      for (const pt of points) {
        const res = await client.query(sql, [
          pt.lat,
          pt.lng,
          pt.accuracy,
          pt.altitude,
          pt.speed,
          pt.heading,
          pt.timestamp,
          pt.source,
          pt.battery,
          pt.h3_index,
          pt.member_id || "me",
          now,
        ]);
        inserted += res.rowCount ?? 0;
      }
      await client.query("COMMIT");
      return inserted;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  const db = getSqlite();
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO location_points (
      lat, lng, accuracy, altitude, speed, heading,
      timestamp, source, battery, h3_index, member_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  db.exec("BEGIN");
  try {
    let inserted = 0;
    for (const pt of points) {
      const info = stmt.run(
        pt.lat,
        pt.lng,
        pt.accuracy,
        pt.altitude,
        pt.speed,
        pt.heading,
        pt.timestamp,
        pt.source,
        pt.battery,
        pt.h3_index,
        pt.member_id || "me",
        now
      );
      inserted += Number(info.changes ?? 0);
    }
    db.exec("COMMIT");
    return inserted;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export async function getLocationPoints(opts?: {
  dateRange?: [number, number];
  limit?: number;
  memberId?: string;
}): Promise<LocationPointRow[]> {
  const memberId = opts?.memberId || "me";
  if (getPostgresUrl()) {
    const pool = await getPg();
    if (opts?.dateRange) {
      const res = await pool.query(
        `SELECT * FROM location_points WHERE member_id = $1 AND timestamp BETWEEN $2 AND $3 ORDER BY timestamp ASC`,
        [memberId, opts.dateRange[0], opts.dateRange[1]]
      );
      return res.rows.map((r) => ({
        ...r,
        timestamp: Number(r.timestamp),
        created_at: Number(r.created_at),
      }));
    }
    const res = await pool.query(
      `SELECT * FROM location_points WHERE member_id = $1 ORDER BY timestamp ASC`,
      [memberId]
    );
    return res.rows.map((r) => ({
      ...r,
      timestamp: Number(r.timestamp),
      created_at: Number(r.created_at),
    }));
  }

  const db = getSqlite();
  if (opts?.dateRange) {
    return db
      .prepare(
        `SELECT * FROM location_points WHERE member_id = ? AND timestamp BETWEEN ? AND ? ORDER BY timestamp ASC`
      )
      .all(memberId, opts.dateRange[0], opts.dateRange[1]) as unknown as LocationPointRow[];
  }
  return db
    .prepare(
      `SELECT * FROM location_points WHERE member_id = ? ORDER BY timestamp ASC`
    )
    .all(memberId) as unknown as LocationPointRow[];
}

export async function deleteLocationPoints(
  dateRange?: [number, number]
): Promise<void> {
  if (getPostgresUrl()) {
    const pool = await getPg();
    if (dateRange) {
      await pool.query(
        `DELETE FROM location_points WHERE timestamp BETWEEN $1 AND $2`,
        [dateRange[0], dateRange[1]]
      );
    } else {
      await pool.query(`DELETE FROM location_points`);
    }
    return;
  }

  const db = getSqlite();
  if (dateRange) {
    db.prepare(
      `DELETE FROM location_points WHERE timestamp BETWEEN ? AND ?`
    ).run(dateRange[0], dateRange[1]);
  } else {
    db.exec(`DELETE FROM location_points`);
  }
}

export async function getPlaces(): Promise<PlaceRow[]> {
  if (getPostgresUrl()) {
    const pool = await getPg();
    const res = await pool.query(
      `SELECT * FROM places ORDER BY created_at DESC`
    );
    return res.rows.map((r) => ({
      ...r,
      created_at: Number(r.created_at),
    }));
  }

  const db = getSqlite();
  return db
    .prepare(`SELECT * FROM places ORDER BY created_at DESC`)
    .all() as unknown as PlaceRow[];
}

export async function insertPlace(place: NewPlace): Promise<number> {
  const now = Date.now();
  if (getPostgresUrl()) {
    const pool = await getPg();
    const res = await pool.query(
      `INSERT INTO places (name, category, lat, lng, radius_m, created_at)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [place.name, place.category, place.lat, place.lng, place.radius_m, now]
    );
    return Number(res.rows[0]?.id ?? 0);
  }

  const db = getSqlite();
  const res = db
    .prepare(
      `INSERT INTO places (name, category, lat, lng, radius_m, created_at) VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(place.name, place.category, place.lat, place.lng, place.radius_m, now);
  return Number(res.lastInsertRowid);
}

export async function deletePlace(id: number): Promise<void> {
  if (getPostgresUrl()) {
    const pool = await getPg();
    await pool.query(`DELETE FROM places WHERE id = $1`, [id]);
    return;
  }

  const db = getSqlite();
  db.prepare(`DELETE FROM places WHERE id = ?`).run(id);
}

export async function getCachedGeocode(latKey: string): Promise<string | null> {
  if (getPostgresUrl()) {
    const pool = await getPg();
    const res = await pool.query(
      `SELECT display_name FROM geocode_cache WHERE lat_key = $1 LIMIT 1`,
      [latKey]
    );
    return (res.rows[0]?.display_name as string) ?? null;
  }

  const db = getSqlite();
  const row = db
    .prepare(`SELECT display_name FROM geocode_cache WHERE lat_key = ? LIMIT 1`)
    .get(latKey) as { display_name?: string } | undefined;
  return row?.display_name ?? null;
}

export async function saveCachedGeocode(
  latKey: string,
  displayName: string
): Promise<void> {
  const now = Date.now();
  if (getPostgresUrl()) {
    const pool = await getPg();
    await pool.query(
      `INSERT INTO geocode_cache (lat_key, display_name, created_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (lat_key) DO UPDATE SET display_name = EXCLUDED.display_name`,
      [latKey, displayName, now]
    );
    return;
  }

  const db = getSqlite();
  db.prepare(
    `INSERT OR REPLACE INTO geocode_cache (lat_key, display_name, created_at) VALUES (?, ?, ?)`
  ).run(latKey, displayName, now);
}

export async function getTripOdometers(): Promise<TripOdometerRow[]> {
  const now = Date.now();
  if (getPostgresUrl()) {
    const pool = await getPg();
    await pool.query(
      `INSERT INTO trips (id, label, started_at, updated_at)
       VALUES ('A', 'Trip A', $1, $1), ('B', 'Trip B', $1, $1)
       ON CONFLICT (id) DO NOTHING`,
      [now]
    );
    const res = await pool.query(`SELECT * FROM trips ORDER BY id ASC`);
    return res.rows.map((r) => ({
      id: String(r.id),
      label: String(r.label),
      started_at: Number(r.started_at),
      updated_at: Number(r.updated_at),
    }));
  }

  const db = getSqlite();
  db.prepare(
    `INSERT OR IGNORE INTO trips (id, label, started_at, updated_at) VALUES ('A', 'Trip A', ?, ?)`
  ).run(now, now);
  db.prepare(
    `INSERT OR IGNORE INTO trips (id, label, started_at, updated_at) VALUES ('B', 'Trip B', ?, ?)`
  ).run(now, now);
  return db
    .prepare(`SELECT * FROM trips ORDER BY id ASC`)
    .all() as unknown as TripOdometerRow[];
}

export async function updateTripOdometer(
  id: "A" | "B",
  opts: { reset?: boolean; label?: string }
): Promise<TripOdometerRow[]> {
  const now = Date.now();
  await getTripOdometers(); // Ensure rows exist

  if (getPostgresUrl()) {
    const pool = await getPg();
    if (opts.reset) {
      await pool.query(
        `UPDATE trips SET started_at = $1, updated_at = $1 WHERE id = $2`,
        [now, id]
      );
    }
    if (opts.label && opts.label.trim()) {
      await pool.query(
        `UPDATE trips SET label = $1, updated_at = $2 WHERE id = $3`,
        [opts.label.trim(), now, id]
      );
    }
    return getTripOdometers();
  }

  const db = getSqlite();
  if (opts.reset) {
    db.prepare(
      `UPDATE trips SET started_at = ?, updated_at = ? WHERE id = ?`
    ).run(now, now, id);
  }
  if (opts.label && opts.label.trim()) {
    db.prepare(
      `UPDATE trips SET label = ?, updated_at = ? WHERE id = ?`
    ).run(opts.label.trim(), now, id);
  }
  return getTripOdometers();
}

const DEFAULT_FUEL_SETTINGS: FuelSettings = {
  enabled: true,
  fuelType: "petrol",
  petrolPrice: 104.5,
  dieselPrice: 92.0,
  mileageKmPerL: 45,
  tankSizeL: 5.5,
};

export async function getFuelSettings(): Promise<FuelSettings> {
  let raw: string | null = null;
  if (getPostgresUrl()) {
    const pool = await getPg();
    const res = await pool.query(
      `SELECT value FROM app_settings WHERE key = 'fuel_settings' LIMIT 1`
    );
    raw = (res.rows[0]?.value as string) ?? null;
  } else {
    const db = getSqlite();
    const row = db
      .prepare(`SELECT value FROM app_settings WHERE key = 'fuel_settings' LIMIT 1`)
      .get() as { value?: string } | undefined;
    raw = row?.value ?? null;
  }

  if (!raw) return { ...DEFAULT_FUEL_SETTINGS };
  try {
    return { ...DEFAULT_FUEL_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_FUEL_SETTINGS };
  }
}

export async function saveFuelSettings(
  next: Partial<FuelSettings>
): Promise<FuelSettings> {
  const current = await getFuelSettings();
  const merged: FuelSettings = { ...current, ...next };
  const now = Date.now();
  const payload = JSON.stringify(merged);

  if (getPostgresUrl()) {
    const pool = await getPg();
    await pool.query(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ('fuel_settings', $1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
      [payload, now]
    );
  } else {
    const db = getSqlite();
    db.prepare(
      `INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('fuel_settings', ?, ?)`
    ).run(payload, now);
  }
  return merged;
}

export async function getFuelLogs(): Promise<FuelLogRow[]> {
  if (getPostgresUrl()) {
    const pool = await getPg();
    const res = await pool.query(
      `SELECT * FROM fuel_logs ORDER BY timestamp DESC`
    );
    return res.rows.map((r) => ({
      id: Number(r.id),
      fuel_type: r.fuel_type === "diesel" ? "diesel" : "petrol",
      liters: Number(r.liters),
      amount: Number(r.amount),
      price_per_liter: Number(r.price_per_liter),
      is_full_tank: Boolean(r.is_full_tank),
      note: String(r.note || ""),
      timestamp: Number(r.timestamp),
      created_at: Number(r.created_at),
    }));
  }

  const db = getSqlite();
  const rows = db
    .prepare(`SELECT * FROM fuel_logs ORDER BY timestamp DESC`)
    .all() as Record<string, unknown>[];
  return rows.map((r) => ({
    id: Number(r.id),
    fuel_type: r.fuel_type === "diesel" ? "diesel" : "petrol",
    liters: Number(r.liters),
    amount: Number(r.amount),
    price_per_liter: Number(r.price_per_liter),
    is_full_tank: Boolean(r.is_full_tank),
    note: String(r.note || ""),
    timestamp: Number(r.timestamp),
    created_at: Number(r.created_at),
  }));
}

export async function insertFuelLog(log: {
  fuel_type: "petrol" | "diesel";
  liters: number;
  amount: number;
  price_per_liter: number;
  is_full_tank: boolean;
  note: string;
  timestamp: number;
}): Promise<number> {
  const now = Date.now();
  if (getPostgresUrl()) {
    const pool = await getPg();
    const res = await pool.query(
      `INSERT INTO fuel_logs (
        fuel_type, liters, amount, price_per_liter, is_full_tank, note, timestamp, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [
        log.fuel_type,
        log.liters,
        log.amount,
        log.price_per_liter,
        log.is_full_tank,
        log.note,
        log.timestamp,
        now,
      ]
    );
    return Number(res.rows[0]?.id ?? 0);
  }

  const db = getSqlite();
  const res = db
    .prepare(
      `INSERT INTO fuel_logs (
        fuel_type, liters, amount, price_per_liter, is_full_tank, note, timestamp, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      log.fuel_type,
      log.liters,
      log.amount,
      log.price_per_liter,
      log.is_full_tank ? 1 : 0,
      log.note,
      log.timestamp,
      now
    );
  return Number(res.lastInsertRowid);
}

export async function deleteFuelLog(id: number): Promise<void> {
  if (getPostgresUrl()) {
    const pool = await getPg();
    await pool.query(`DELETE FROM fuel_logs WHERE id = $1`, [id]);
    return;
  }
  const db = getSqlite();
  db.prepare(`DELETE FROM fuel_logs WHERE id = ?`).run(id);
}

export async function getPassengerJourneyIds(): Promise<string[]> {
  if (getPostgresUrl()) {
    const pool = await getPg();
    const res = await pool.query(`SELECT journey_id FROM passenger_journeys`);
    return res.rows.map((r) => String(r.journey_id));
  }
  const db = getSqlite();
  const rows = db
    .prepare(`SELECT journey_id FROM passenger_journeys`)
    .all() as { journey_id: string }[];
  return rows.map((r) => r.journey_id);
}

export async function setPassengerJourney(
  journeyId: string,
  isPassenger: boolean
): Promise<void> {
  const now = Date.now();
  if (getPostgresUrl()) {
    const pool = await getPg();
    if (isPassenger) {
      await pool.query(
        `INSERT INTO passenger_journeys (journey_id, created_at) VALUES ($1, $2) ON CONFLICT (journey_id) DO NOTHING`,
        [journeyId, now]
      );
    } else {
      await pool.query(
        `DELETE FROM passenger_journeys WHERE journey_id = $1`,
        [journeyId]
      );
    }
    return;
  }
  const db = getSqlite();
  if (isPassenger) {
    db.prepare(
      `INSERT OR IGNORE INTO passenger_journeys (journey_id, created_at) VALUES (?, ?)`
    ).run(journeyId, now);
  } else {
    db.prepare(`DELETE FROM passenger_journeys WHERE journey_id = ?`).run(
      journeyId
    );
  }
}

export async function getMembers(): Promise<MemberRow[]> {
  if (getPostgresUrl()) {
    const pool = await getPg();
    const res = await pool.query(
      `SELECT * FROM members ORDER BY created_at ASC`
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      color: String(r.color),
      token: String(r.token),
      share_history: r.share_history !== false,
      created_at: Number(r.created_at),
    }));
  }
  const db = getSqlite();
  const rows = db
    .prepare(`SELECT * FROM members ORDER BY created_at ASC`)
    .all() as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    color: String(r.color),
    token: String(r.token),
    share_history: r.share_history !== 0 && r.share_history !== false,
    created_at: Number(r.created_at),
  }));
}

export async function getMemberByToken(
  token: string
): Promise<MemberRow | null> {
  if (!token) return null;
  if (getPostgresUrl()) {
    const pool = await getPg();
    const res = await pool.query(
      `SELECT * FROM members WHERE token = $1 LIMIT 1`,
      [token]
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: String(r.id),
      name: String(r.name),
      color: String(r.color),
      token: String(r.token),
      share_history: r.share_history !== false,
      created_at: Number(r.created_at),
    };
  }
  const db = getSqlite();
  const r = db
    .prepare(`SELECT * FROM members WHERE token = ? LIMIT 1`)
    .get(token) as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    id: String(r.id),
    name: String(r.name),
    color: String(r.color),
    token: String(r.token),
    share_history: r.share_history !== 0 && r.share_history !== false,
    created_at: Number(r.created_at),
  };
}

export async function createMember(
  name: string,
  color: string
): Promise<MemberRow> {
  const id = `m_${crypto.randomBytes(6).toString("hex")}`;
  const token = `lm_${crypto.randomBytes(12).toString("hex")}`;
  const now = Date.now();
  const cleanName = name.trim();

  if (getPostgresUrl()) {
    const pool = await getPg();
    await pool.query(
      `INSERT INTO members (id, name, color, token, share_history, created_at) VALUES ($1, $2, $3, $4, TRUE, $5)`,
      [id, cleanName, color, token, now]
    );
  } else {
    const db = getSqlite();
    db.prepare(
      `INSERT INTO members (id, name, color, token, share_history, created_at) VALUES (?, ?, ?, ?, 1, ?)`
    ).run(id, cleanName, color, token, now);
  }

  return {
    id,
    name: cleanName,
    color,
    token,
    share_history: true,
    created_at: now,
  };
}

export async function setMemberShareHistory(
  id: string,
  shareHistory: boolean
): Promise<void> {
  if (getPostgresUrl()) {
    const pool = await getPg();
    await pool.query(
      `UPDATE members SET share_history = $1 WHERE id = $2`,
      [shareHistory, id]
    );
    return;
  }
  const db = getSqlite();
  db.prepare(`UPDATE members SET share_history = ? WHERE id = ?`).run(
    shareHistory ? 1 : 0,
    id
  );
}

export async function deleteMember(id: string): Promise<void> {
  if (getPostgresUrl()) {
    const pool = await getPg();
    await pool.query(`DELETE FROM location_points WHERE member_id = $1`, [id]);
    await pool.query(`DELETE FROM members WHERE id = $1`, [id]);
    return;
  }
  const db = getSqlite();
  db.prepare(`DELETE FROM location_points WHERE member_id = ?`).run(id);
  db.prepare(`DELETE FROM members WHERE id = ?`).run(id);
}

export async function getLatestMemberLocations(): Promise<
  (MemberRow & {
    lat: number;
    lng: number;
    speed: number | null;
    battery: number | null;
    timestamp: number;
  })[]
> {
  const members = await getMembers();
  if (members.length === 0) return [];

  const results: (MemberRow & {
    lat: number;
    lng: number;
    speed: number | null;
    battery: number | null;
    timestamp: number;
  })[] = [];

  if (getPostgresUrl()) {
    const pool = await getPg();
    for (const m of members) {
      const res = await pool.query(
        `SELECT lat, lng, speed, battery, timestamp FROM location_points WHERE member_id = $1 ORDER BY timestamp DESC LIMIT 1`,
        [m.id]
      );
      const r = res.rows[0];
      if (r) {
        results.push({
          ...m,
          lat: Number(r.lat),
          lng: Number(r.lng),
          speed: r.speed != null ? Number(r.speed) : null,
          battery: r.battery != null ? Number(r.battery) : null,
          timestamp: Number(r.timestamp),
        });
      }
    }
    return results;
  }

  const db = getSqlite();
  const stmt = db.prepare(
    `SELECT lat, lng, speed, battery, timestamp FROM location_points WHERE member_id = ? ORDER BY timestamp DESC LIMIT 1`
  );
  for (const m of members) {
    const r = stmt.get(m.id) as
      | {
          lat: number;
          lng: number;
          speed: number | null;
          battery: number | null;
          timestamp: number;
        }
      | undefined;
    if (r) {
      results.push({ ...m, ...r });
    }
  }
  return results;
}
