import fs from 'fs';
import path from 'path';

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

export const loadDatabase = () => {
    try {
        if (fs.existsSync(files.economy)) global.db.economy = JSON.parse(fs.readFileSync(files.economy));
        else fs.writeFileSync(files.economy, JSON.stringify({}));

        if (fs.existsSync(files.timers)) global.db.timers = JSON.parse(fs.readFileSync(files.timers));
        else fs.writeFileSync(files.timers, JSON.stringify({}));

        if (fs.existsSync(files.users)) global.db.users = JSON.parse(fs.readFileSync(files.users));
        else fs.writeFileSync(files.users, JSON.stringify({}));

        if (fs.existsSync(files.mods)) {
            const modsData = JSON.parse(fs.readFileSync(files.mods));
            global.db.mods = Array.isArray(modsData) ? modsData : [];
        } else {
            fs.writeFileSync(files.mods, JSON.stringify([]));
        }
        global.mods = global.db.mods;
    } catch (e) {
        console.error("🔥 Error crítico cargando base de datos:", e);
    }
};

export const saveDatabase = (type) => {
    try {
        if (type === 'economy') fs.writeFileSync(files.economy, JSON.stringify(global.db.economy, null, 2));
        else if (type === 'timers') fs.writeFileSync(files.timers, JSON.stringify(global.db.timers, null, 2));
        else if (type === 'users') fs.writeFileSync(files.users, JSON.stringify(global.db.users, null, 2));
        else if (type === 'mods') {
            global.mods = global.db.mods;
            fs.writeFileSync(files.mods, JSON.stringify(global.db.mods, null, 2));
        }
    } catch (e) {
        console.error(`❌ Error guardando ${type}:`, e);
    }
};

loadDatabase();
