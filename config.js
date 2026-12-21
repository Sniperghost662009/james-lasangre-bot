import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { watchFile, unwatchFile } from 'fs';
import { readJsonSafe, writeJsonAtomic } from './lib/json_store.js';

const __filename = fileURLToPath(import.meta.url);

global.owner = [
    ['5214922108173', 'El Caos (God)', true],
    ['17553950769367', 'El Caos (Ghost)', true]
];

const modsPath = path.join(process.cwd(), 'mods.json');

const loadMods = () => {
    try {
        if (fs.existsSync(modsPath)) {
            const modsData = readJsonSafe(modsPath, []);
            global.mods = Array.isArray(modsData) ? modsData : [];
            if (global.db) global.db.mods = global.mods;
            console.log(`\x1b[32m[SYSTEM]\x1b[0m ${global.mods.length} Mods cargados desde JSON.`);
        } else {
            global.mods = [];
            console.log('\x1b[33m[WARN]\x1b[0m mods.json no encontrado. Iniciando sin moderadores.');
            writeJsonAtomic(modsPath, []);
        }
    } catch (e) {
        console.error('Error crítico leyendo mods.json:', e);
        global.mods = [];
    }
};

loadMods();

unwatchFile(modsPath);
watchFile(modsPath, () => {
    console.log(`\x1b[35m[UPDATE]\x1b[0m Se detectó cambio en mods.json. Recargando...`);
    loadMods();
});

global.botname = 'James LaSangre';
global.packname = 'Propiedad de';
global.author = 'LaSangre Inc.';

const pathImagen = path.join(process.cwd(), 'menu.jpg');
global.imagen1 = fs.existsSync(pathImagen) ? fs.readFileSync(pathImagen) : null;

global.wait = '🚬 *Quemando tiempo...*';
global.error = '📉 *Fallo crítico.*';

global.msg = {
    owner: '🚬 Esta función es solo para la mesa directiva (Dueños).',
    mod: '🚬 Nivel insuficiente. Necesitas ser Moderador.',
    group: '🚬 Esto es para grupos, llanero solitario.',
    private: '🚬 Hablemos en privado.',
    admin: '🚬 No tienes rango de Admin en este grupo.'
};

unwatchFile(__filename);
watchFile(__filename, async () => {
    console.log(`\x1b[31m[SISTEMA]\x1b[0m config.js ha mutado. Aplicando cambios...`);
    try {
        const url = `${import.meta.url}?update=${Date.now()}`;
        await import(url);
    } catch (e) {
        console.error('Error al recargar config:', e);
    }
});
