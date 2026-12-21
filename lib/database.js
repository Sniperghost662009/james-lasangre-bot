import fs from 'fs';
import path from 'path';
import { writeJsonAtomic, readJsonSafe } from './json_store.js';

const files = {
    economy: path.join(process.cwd(), 'economy.json'),
    timers: path.join(process.cwd(), 'timers.json'),
    users: path.join(process.cwd(), 'profiles.json'),
    mods: path.join(process.cwd(), 'mods.json')
};

global.db = {
    economy: {},
    timers: {},
    users: {},
    mods: []
};

const ensureFile = (filePath, fallback) => {
    if (!fs.existsSync(filePath)) {
        writeJsonAtomic(filePath, fallback);
        return fallback;
    }
    return readJsonSafe(filePath, fallback);
};

export const loadDatabase = () => {
    try {
        global.db.economy = ensureFile(files.economy, {});
        global.db.timers = ensureFile(files.timers, {});
        global.db.users = ensureFile(files.users, {});

        const modsData = ensureFile(files.mods, []);
        global.db.mods = Array.isArray(modsData) ? modsData : [];
        global.mods = global.db.mods;
    } catch (e) {
        console.error("🔥 Error crítico cargando base de datos:", e);
    }
};

export const saveDatabase = (type) => {
    try {
        if (type === 'economy') writeJsonAtomic(files.economy, global.db.economy);
        else if (type === 'timers') writeJsonAtomic(files.timers, global.db.timers);
        else if (type === 'users') writeJsonAtomic(files.users, global.db.users);
        else if (type === 'mods') {
            global.mods = global.db.mods;
            writeJsonAtomic(files.mods, global.db.mods);
        }
    } catch (e) {
        console.error(`❌ Error guardando ${type}:`, e);
    }
};

loadDatabase();
