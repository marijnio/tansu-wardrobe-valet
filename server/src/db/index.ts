import { DatabaseSync } from 'node:sqlite';
import { config, ensureDataDirectories } from '../config.js';
import { deriveChatTitleFromMessage } from '../services/chatTitles.js';

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  ensureDataDirectories();
  const db = new DatabaseSync(config.dbPath);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
  `);

  runMigrations(db);
  dbInstance = db;
  return db;
}

export function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      primary_valet_id TEXT,
      location_name TEXT NOT NULL DEFAULT 'Tokyo, Japan',
      latitude REAL NOT NULL DEFAULT 35.6762,
      longitude REAL NOT NULL DEFAULT 139.6503,
      temp_unit TEXT NOT NULL DEFAULT 'C' CHECK (temp_unit IN ('C', 'F')),
      currency TEXT NOT NULL DEFAULT 'EUR',
      overworn_days_window INTEGER NOT NULL DEFAULT 7,
      overworn_threshold INTEGER NOT NULL DEFAULT 3,
      dust_collector_days INTEGER NOT NULL DEFAULT 30,
      onboarding_completed INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS garments (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      brand TEXT,
      category TEXT NOT NULL CHECK (length(trim(category)) > 0),
      silhouette TEXT NOT NULL CHECK (silhouette IN ('boxy', 'cropped', 'wide', 'tailored', 'relaxed')),
      fabric TEXT NOT NULL,
      warmth TEXT NOT NULL DEFAULT 'mid' CHECK (warmth IN ('light', 'mid', 'heavy')),
      weather_sensitive INTEGER NOT NULL DEFAULT 0,
      colors TEXT NOT NULL DEFAULT '[]',
      size TEXT,
      store_url TEXT,
      purchase_date TEXT,
      purchase_price REAL,
      condition TEXT CHECK (condition IS NULL OR condition IN ('new_with_tags', 'new_without_tags', 'very_good', 'good', 'satisfactory')),
      image_path TEXT,
      thumb_path TEXT,
      wear_count INTEGER NOT NULL DEFAULT 0,
      wears_since_wash INTEGER DEFAULT NULL,
      max_wears_before_wash INTEGER NOT NULL DEFAULT 3,
      laundry_status TEXT DEFAULT NULL CHECK (laundry_status IS NULL OR laundry_status IN ('clean', 'needs_wash')),
      last_worn_at TEXT,
      last_washed_at TEXT,
      notes TEXT,
      description TEXT,
      archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_garments_category ON garments(category);
    CREATE INDEX IF NOT EXISTS idx_garments_laundry ON garments(laundry_status);
    CREATE INDEX IF NOT EXISTS idx_garments_archived ON garments(archived);

    CREATE TABLE IF NOT EXISTS outfit_logs (
      id TEXT PRIMARY KEY,
      worn_at TEXT NOT NULL,
      valet_id TEXT NOT NULL,
      occasion TEXT NOT NULL DEFAULT 'Everyday',
      briefing TEXT,
      weather_snapshot TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_outfit_logs_worn_at ON outfit_logs(worn_at DESC);

    CREATE TABLE IF NOT EXISTS outfit_log_items (
      outfit_log_id TEXT NOT NULL REFERENCES outfit_logs(id) ON DELETE CASCADE,
      garment_id TEXT NOT NULL REFERENCES garments(id) ON DELETE CASCADE,
      PRIMARY KEY (outfit_log_id, garment_id)
    );

    CREATE INDEX IF NOT EXISTS idx_outfit_log_items_garment ON outfit_log_items(garment_id);

    CREATE TABLE IF NOT EXISTS daily_pulls (
      id TEXT PRIMARY KEY,
      date_key TEXT NOT NULL,
      valet_id TEXT NOT NULL,
      occasion TEXT NOT NULL DEFAULT 'Everyday',
      weather_snapshot TEXT NOT NULL,
      recommendations TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'local_fallback',
      avatar_state TEXT NOT NULL DEFAULT 'default',
      summary_line TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_pulls_unique
      ON daily_pulls(date_key, valet_id, occasion);

    CREATE TABLE IF NOT EXISTS chat_sessions (
      id TEXT PRIMARY KEY,
      valet_id TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'chat' CHECK (mode IN ('chat', 'packing', 'purchase_check')),
      title TEXT NOT NULL,
      metadata TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chat_sessions_updated ON chat_sessions(updated_at DESC);

    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      structured_data TEXT,
      avatar_state TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages(session_id, created_at ASC);

    CREATE TABLE IF NOT EXISTS valet_preferences (
      valet_id TEXT PRIMARY KEY,
      direction_notes TEXT NOT NULL DEFAULT '',
      hidden INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
  `);

  const settingsCols = db
    .prepare('PRAGMA table_info(settings)')
    .all() as Array<{ name: string }>;
  if (!settingsCols.some((c) => c.name === 'custom_occasions')) {
    db.exec(
      "ALTER TABLE settings ADD COLUMN custom_occasions TEXT NOT NULL DEFAULT '[]';"
    );
  }
  if (!settingsCols.some((c) => c.name === 'custom_categories')) {
    db.exec(
      "ALTER TABLE settings ADD COLUMN custom_categories TEXT NOT NULL DEFAULT '[]';"
    );
  }
  if (!settingsCols.some((c) => c.name === 'hidden_categories')) {
    db.exec(
      "ALTER TABLE settings ADD COLUMN hidden_categories TEXT NOT NULL DEFAULT '[]';"
    );
  }
  if (!settingsCols.some((c) => c.name === 'currency')) {
    db.exec(
      "ALTER TABLE settings ADD COLUMN currency TEXT NOT NULL DEFAULT 'EUR';"
    );
  }

  migrateGarmentColumns(db);
  migrateGarmentCategories(db);

  // Remove empty legacy ghost sessions with generic consult titles
  db.exec(`
    DELETE FROM chat_sessions
    WHERE id NOT IN (SELECT DISTINCT session_id FROM chat_messages)
      AND (
        lower(trim(title)) = 'wardrobe consult'
        OR lower(trim(title)) LIKE '% consult'
      );
  `);

  // Backfill non-empty generic consult sessions from their earliest user message
  const genericSessions = db
    .prepare(
      `SELECT id FROM chat_sessions
       WHERE lower(trim(title)) = 'wardrobe consult'
          OR lower(trim(title)) LIKE '% consult'`
    )
    .all() as Array<{ id: string }>;

  if (genericSessions.length > 0) {
    const getFirstUserMsg = db.prepare(
      `SELECT content FROM chat_messages
       WHERE session_id = ? AND role = 'user'
       ORDER BY created_at ASC
       LIMIT 1`
    );
    const updateSessionTitle = db.prepare(
      'UPDATE chat_sessions SET title = ? WHERE id = ?'
    );
    for (const s of genericSessions) {
      const firstMsg = getFirstUserMsg.get(s.id) as
        | { content?: string }
        | undefined;
      if (firstMsg?.content) {
        updateSessionTitle.run(deriveChatTitleFromMessage(firstMsg.content), s.id);
      }
    }
  }

  const now = new Date().toISOString();
  db.prepare(
    `INSERT OR IGNORE INTO settings (
      id, primary_valet_id, location_name, latitude, longitude, temp_unit,
      overworn_days_window, overworn_threshold, dust_collector_days,
      onboarding_completed, updated_at
    ) VALUES (1, NULL, 'Tokyo, Japan', 35.6762, 139.6503, 'C', 7, 3, 30, 0, ?)`
  ).run(now);
}

export function migrateGarmentColumns(db: DatabaseSync): void {
  const columns = db
    .prepare('PRAGMA table_info(garments)')
    .all() as Array<{ name?: unknown }>;
  const existing = new Set(columns.map((col) => String(col.name ?? '')));

  const migrations: Array<[string, string]> = [
    ['size', 'ALTER TABLE garments ADD COLUMN size TEXT'],
    ['store_url', 'ALTER TABLE garments ADD COLUMN store_url TEXT'],
    ['description', 'ALTER TABLE garments ADD COLUMN description TEXT'],
    ['brand', 'ALTER TABLE garments ADD COLUMN brand TEXT'],
    ['purchase_date', 'ALTER TABLE garments ADD COLUMN purchase_date TEXT'],
    ['purchase_price', 'ALTER TABLE garments ADD COLUMN purchase_price REAL'],
    ['condition', 'ALTER TABLE garments ADD COLUMN condition TEXT'],
  ];

  for (const [colName, ddl] of migrations) {
    if (!existing.has(colName)) {
      db.exec(ddl);
    }
  }
}

export function migrateGarmentCategories(db: DatabaseSync): void {
  const tableRow = db
    .prepare(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'garments'"
    )
    .get() as { sql?: string } | undefined;

  const needsCategoryCheckMigration =
    tableRow?.sql &&
    /category\s+TEXT\s+NOT\s+NULL\s+CHECK\s*\(\s*category\s+IN\s*\(/i.test(
      tableRow.sql
    );
  const needsNullableLaundryMigration =
    tableRow?.sql &&
    (/wears_since_wash\s+INTEGER\s+NOT\s+NULL/i.test(tableRow.sql) ||
      /laundry_status\s+TEXT\s+NOT\s+NULL/i.test(tableRow.sql));

  if (needsCategoryCheckMigration || needsNullableLaundryMigration) {
    migrateGarmentColumns(db);
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN;');
    try {
      db.exec(`
        CREATE TABLE garments_new (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          brand TEXT,
          category TEXT NOT NULL CHECK (length(trim(category)) > 0),
          silhouette TEXT NOT NULL CHECK (silhouette IN ('boxy', 'cropped', 'wide', 'tailored', 'relaxed')),
          fabric TEXT NOT NULL,
          warmth TEXT NOT NULL DEFAULT 'mid' CHECK (warmth IN ('light', 'mid', 'heavy')),
          weather_sensitive INTEGER NOT NULL DEFAULT 0,
          colors TEXT NOT NULL DEFAULT '[]',
          size TEXT,
          store_url TEXT,
          purchase_date TEXT,
          purchase_price REAL,
          condition TEXT CHECK (condition IS NULL OR condition IN ('new_with_tags', 'new_without_tags', 'very_good', 'good', 'satisfactory')),
          image_path TEXT,
          thumb_path TEXT,
          wear_count INTEGER NOT NULL DEFAULT 0,
          wears_since_wash INTEGER DEFAULT NULL,
          max_wears_before_wash INTEGER NOT NULL DEFAULT 3,
          laundry_status TEXT DEFAULT NULL CHECK (laundry_status IS NULL OR laundry_status IN ('clean', 'needs_wash')),
          last_worn_at TEXT,
          last_washed_at TEXT,
          notes TEXT,
          description TEXT,
          archived INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        INSERT INTO garments_new (
          id, name, brand, category, silhouette, fabric, warmth, weather_sensitive,
          colors, size, store_url, purchase_date, purchase_price, condition,
          image_path, thumb_path, wear_count, wears_since_wash,
          max_wears_before_wash, laundry_status, last_worn_at, last_washed_at,
          notes, description, archived, created_at, updated_at
        )
        SELECT
          id, name, brand, category, silhouette, fabric, warmth, weather_sensitive,
          colors, size, store_url, purchase_date, purchase_price, condition,
          image_path, thumb_path, wear_count, wears_since_wash,
          max_wears_before_wash, laundry_status, last_worn_at, last_washed_at,
          notes, description, archived, created_at, updated_at
        FROM garments;

        DROP TABLE garments;
        ALTER TABLE garments_new RENAME TO garments;

        CREATE INDEX IF NOT EXISTS idx_garments_category ON garments(category);
        CREATE INDEX IF NOT EXISTS idx_garments_laundry ON garments(laundry_status);
        CREATE INDEX IF NOT EXISTS idx_garments_archived ON garments(archived);
      `);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  const legacyMappings: Array<[string, string]> = [
    ['top', 't-shirts'],
    ['outerwear', 'jackets'],
    ['bottom', 'pants-shorts'],
    ['accessory', 'accessories'],
  ];
  const updateStmt = db.prepare(
    'UPDATE garments SET category = ? WHERE category = ?'
  );
  for (const [legacy, next] of legacyMappings) {
    updateStmt.run(next, legacy);
  }
}
