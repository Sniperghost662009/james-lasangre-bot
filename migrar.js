import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';

const sqliteDb = new Database('james_database.db');
sqliteDb.exec(`CREATE TABLE IF NOT EXISTS store (key TEXT PRIMARY KEY, value TEXT)`);

const dbKeys = ['akinator_db', 'cuentas', 'profiles', 'afk'];

console.log("Iniciando la exhumación de datos inútiles...");

for (const key of dbKeys) {
    const filePath = path.join(process.cwd(), `${key}.json`);

    if (fs.existsSync(filePath)) {
        try {

            const rawData = fs.readFileSync(filePath, 'utf-8');

            JSON.parse(rawData);

            const stmt = sqliteDb.prepare('INSERT OR REPLACE INTO store (key, value) VALUES (?, ?)');
            stmt.run(key, rawData);

            console.log(`✅ Archivo ${key}.json transferido con éxito al abismo de SQLite.`);
        } catch (e) {
            console.error(`❌ Error al migrar ${key}.json (Seguramente ya lo habías roto antes):`, e.message);
        }
    } else {
        console.log(`⚠️ Archivo ${key}.json no encontrado. Qué sorpresa.`);
    }
}

console.log("\nMigración terminada. Puedes proceder a borrar tus archivos .json o enmarcarlos.");
