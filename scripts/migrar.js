import fs from 'fs';
import path from 'path';
import { setStore, closeSqliteDb } from '../lib/sqlite.js';

const dbKeys = ['settings', 'akinator_db', 'cuentas', 'profiles', 'afk'];

console.log("Iniciando la exhumación de datos...");

for (const key of dbKeys) {
    const filePath = path.join(process.cwd(), `${key}.json`);

    if (fs.existsSync(filePath)) {
        try {
            const rawData = fs.readFileSync(filePath, 'utf-8');
            const parsed = JSON.parse(rawData);
            setStore(key, parsed);
            console.log(`✅ Archivo ${key}.json transferido con éxito a SQLite.`);
        } catch (e) {
            console.error(`❌ Error al migrar ${key}.json:`, e.message);
        }
    } else {
        console.log(`⚠️ Archivo ${key}.json no encontrado.`);
    }
}

closeSqliteDb();
console.log("\nMigración terminada.");
