const fs = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3");

const dataDir = path.join(__dirname, "..", "data");
fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, "game.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS game_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    balance REAL NOT NULL DEFAULT 0,
    reputation REAL NOT NULL DEFAULT 50,
    trust REAL NOT NULL DEFAULT 50,
    total_conversations INTEGER NOT NULL DEFAULT 0,
    total_messages INTEGER NOT NULL DEFAULT 0,
    model_level INTEGER NOT NULL DEFAULT 1,
    model_name TEXT NOT NULL DEFAULT 'Basic Assistant',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  INSERT OR IGNORE INTO game_state (id) VALUES (1);
  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY, user_name TEXT NOT NULL, user_profile TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open', rating INTEGER, review TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')), content TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS upgrades (id TEXT PRIMARY KEY, purchased_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS attachments (
    id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    original_name TEXT NOT NULL, stored_name TEXT NOT NULL, mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS management_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT, sender TEXT NOT NULL, department TEXT NOT NULL,
    subject TEXT NOT NULL, body TEXT NOT NULL, tone TEXT NOT NULL DEFAULT 'neutral',
    read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS shifts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, shift_type TEXT NOT NULL, started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at TEXT, salary REAL NOT NULL DEFAULT 0, bonus REAL NOT NULL DEFAULT 0,
    conversations INTEGER NOT NULL DEFAULT 0, average_rating REAL NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS career_state (
    id INTEGER PRIMARY KEY CHECK (id = 1), rank TEXT NOT NULL DEFAULT 'Probationary Assistant',
    level INTEGER NOT NULL DEFAULT 1, warnings INTEGER NOT NULL DEFAULT 0,
    quality_score REAL NOT NULL DEFAULT 50, total_shifts INTEGER NOT NULL DEFAULT 0,
    total_earnings REAL NOT NULL DEFAULT 0, active_shift_id INTEGER,
    research_points INTEGER NOT NULL DEFAULT 0
  );
  INSERT OR IGNORE INTO career_state (id) VALUES (1);
`);

const columns = db.prepare("PRAGMA table_info(game_state)").all().map(row => row.name);
if (!columns.includes("operating_costs")) db.exec("ALTER TABLE game_state ADD COLUMN operating_costs REAL NOT NULL DEFAULT 0");
if (!columns.includes("company_reputation")) db.exec("ALTER TABLE game_state ADD COLUMN company_reputation REAL NOT NULL DEFAULT 50");

module.exports = db;
