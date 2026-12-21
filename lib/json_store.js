import fs from 'fs';
import path from 'path';

/**
 * Escribe JSON de forma atómica (archivo temporal en el mismo directorio + rename)
 * para evitar archivos corruptos si el proceso se interrumpe a mitad de escritura.
 */
export function writeJsonAtomic(filePath, data, space = 2) {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    const serialized = JSON.stringify(data, null, space);
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;

    try {
        fs.writeFileSync(tmpPath, serialized, 'utf-8');
        fs.renameSync(tmpPath, filePath);
    } catch (err) {
        if (fs.existsSync(tmpPath)) {
            try { fs.unlinkSync(tmpPath); } catch {}
        }
        throw err;
    }
}

export function readJsonSafe(filePath, fallback) {
    if (!fs.existsSync(filePath)) return fallback;
    try {
        const raw = fs.readFileSync(filePath, 'utf-8');
        const parsed = JSON.parse(raw);
        return parsed ?? fallback;
    } catch (err) {
        console.error(`[JSON] Error leyendo ${path.basename(filePath)}:`, err.message);
        return fallback;
    }
}
