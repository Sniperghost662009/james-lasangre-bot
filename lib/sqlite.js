import path from 'path';
import Database from 'better-sqlite3';

export { writeJsonAtomic, readJsonSafe } from './json_store.js';

const DEFAULT_DB_PATH = path.join(process.cwd(), 'james_database.db');

let dbInstance = null;
let currentDbPath = null;

/**
 * Retorna una única conexión singleton a SQLite (modo WAL) con la tabla `store` lista.
 */
export function getSqliteDb(dbPath = DEFAULT_DB_PATH) {
    if (dbInstance && currentDbPath === dbPath && dbInstance.open) {
        return dbInstance;
    }
    if (dbInstance && dbInstance.open) {
        try { dbInstance.close(); } catch {}
    }

    dbInstance = new Database(dbPath);
    currentDbPath = dbPath;
    dbInstance.pragma('journal_mode = WAL');
    dbInstance.exec('CREATE TABLE IF NOT EXISTS store (key TEXT PRIMARY KEY, value TEXT)');
    return dbInstance;
}

export function getStore(key, fallback = {}, dbPath = DEFAULT_DB_PATH) {
    const db = getSqliteDb(dbPath);
    const row = db.prepare('SELECT value FROM store WHERE key = ?').get(key);
    if (!row) return fallback;
    try {
        const parsed = JSON.parse(row.value);
        return parsed ?? fallback;
    } catch {
        return fallback;
    }
}

export function setStore(key, value, dbPath = DEFAULT_DB_PATH) {
    const db = getSqliteDb(dbPath);
    db.prepare('INSERT OR REPLACE INTO store (key, value) VALUES (?, ?)').run(key, JSON.stringify(value));
}

export function closeSqliteDb() {
    if (dbInstance && dbInstance.open) {
        try { dbInstance.close(); } catch {}
    }
    dbInstance = null;
    currentDbPath = null;
}
