import fs from 'fs';
import path from 'path';
import { getCleanId, getLinkedCleanIds, stripDeviceFromJid } from './profiles.js';

const ECON_PATH = path.join(process.cwd(), 'economy.json');

export const getCleanUserId = (jid) => String(jid || '').split('@')[0].split(':')[0];

export const formatCoins = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');

const VERBAL_SCALES = {
    medi: 0.5, medio: 0.5, media: 0.5, un: 1, uno: 1, una: 1,
    dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
    doce: 12, quince: 15, veinte: 20, veinticinco: 25, treinta: 30, cuarenta: 40, cincuenta: 50,
    sesenta: 60, setenta: 70, ochenta: 80, noventa: 90,
    cien: 100, ciento: 100, doscientos: 200, doscientas: 200,
    trescientos: 300, trescientas: 300, cuatrocientos: 400, cuatrocientas: 400,
    quinientos: 500, quinientas: 500
};

const STANDALONE_COIN_WORDS = {
    cien: 100,
    doscientos: 200,
    doscientas: 200,
    trescientos: 300,
    trescientas: 300,
    cuatrocientos: 400,
    cuatrocientas: 400,
    quinientos: 500,
    quinientas: 500,
    mil: 1000
};

const CURRENCY_UNIT_RE = /^(moneda|monedas|coin|coins|peso|pesos|dolar|dolares|varo|varos|ficha|fichas)$/;
const foldAccents = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function normalizeCoinTokens(rawArgs = []) {
    const cleaned = rawArgs
        .flatMap(a => String(a || '').trim().split(/\s+/))
        .map(a => a.replace(/^#+/, '').replace(/[!?;:.,]+$/, '').trim())
        .filter(Boolean);
    const out = [];
    for (let i = 0; i < cleaned.length; i++) {
        const cur = foldAccents(cleaned[i]);
        const next = foldAccents(cleaned[i + 1] || '');
        if (/^(millon|millones|mil)$/.test(next)) {
            const numVal = /^\d+(?:[.,]\d+)?$/.test(cur) ? Number(cur.replace(',', '.')) : VERBAL_SCALES[cur];
            if (Number.isFinite(numVal) && numVal > 0) {
                const mult = next === 'mil' ? 1000 : 1_000_000;
                out.push(`${Math.floor(numVal * mult)}$`);
                i++;
                continue;
            }
        }
        if (CURRENCY_UNIT_RE.test(next)) {
            if (/^\d+(?:[.,]\d+)?[km]$/.test(cur)) {
                out.push(`${cur}$`);
                i++;
                continue;
            }
            const coinVal = /^\d+(?:[.,]\d+)?$/.test(cur) ? Number(cur.replace(',', '.')) : (cur === 'mil' ? 1000 : VERBAL_SCALES[cur]);
            if (Number.isFinite(coinVal) && coinVal >= 1) {
                out.push(`${Math.floor(coinVal)}$`);
                i++;
                continue;
            }
        }
        if (STANDALONE_COIN_WORDS[cur] !== undefined) {
            out.push(`${STANDALONE_COIN_WORDS[cur]}$`);
            continue;
        }
        out.push(cleaned[i]);
    }
    return out;
}

export function parseBetAmountToken(rawToken, userCoins) {
    const raw = String(rawToken || '').trim().toLowerCase();
    if (!raw) return null;
    if (/^(todo|all|allin|all-in|max)$/i.test(raw)) {
        return userCoins > 0 ? Math.floor(userCoins) : 0;
    }
    if (/^(mitad|half|medio)$/i.test(raw)) {
        return userCoins > 0 ? Math.floor(userCoins / 2) : 0;
    }
    const clean = raw.replace(/[,_$\s]/g, '');
    const m = clean.match(/^(\d+(?:\.\d+)?)([km])?$/i);
    if (!m) return null;
    const base = Number(m[1]);
    if (!Number.isFinite(base) || base <= 0) return null;
    const mult = m[2] === 'm' ? 1_000_000 : m[2] === 'k' ? 1_000 : 1;
    return Math.floor(base * mult);
}

export async function resolveLinkedEconomyUser(db, sock, senderJid, participants = []) {
    const linked = getLinkedCleanIds(senderJid, participants);
    const cleanSender = getCleanId(senderJid);
    if (sock?.signalRepository?.lidMapping?.getLIDForPN && senderJid && !senderJid.endsWith('@lid')) {
        try {
            const lid = await sock.signalRepository.lidMapping.getLIDForPN(stripDeviceFromJid(senderJid));
            const lidClean = getCleanId(lid);
            if (lidClean && !linked.includes(lidClean)) linked.push(lidClean);
        } catch {}
    }

    const existingKeys = linked.filter(k => db[k] && typeof db[k].coins === 'number');
    let chosenKey = existingKeys[0] || null;
    if (existingKeys.length > 1) {
        existingKeys.sort((a, b) => (db[b]?.coins || 0) - (db[a]?.coins || 0));
        chosenKey = existingKeys[0];
    }

    if (chosenKey) {
        return { econUser: getUserEconomy(db, db[chosenKey].jid || chosenKey), linked };
    }

    const resolvedJid = await resolveEconomyJid(db, sock, senderJid);
    return { econUser: getUserEconomy(db, resolvedJid || cleanSender), linked };
}

export const resolveEconomyJid = async (db, sock, sender) => {
    const clean = getCleanUserId(sender);
    if (db[clean] || db[sender]) return sender;

    if (sender && !sender.endsWith('@lid')) {
        try {
            const lid = await sock.signalRepository?.lidMapping?.getLIDForPN?.(sender);
            if (lid) {
                const lidClean = getCleanUserId(lid);
                if (db[lidClean] || db[lid]) return lid;
            }
        } catch {}
    }
    return sender;
};

export const loadEconomyDB = () => {
    try {
        if (!fs.existsSync(ECON_PATH)) {
            fs.writeFileSync(ECON_PATH, JSON.stringify({}, null, 2));
            return {};
        }
        const data = JSON.parse(fs.readFileSync(ECON_PATH, 'utf-8'));
        return data && typeof data === 'object' ? data : {};
    } catch (e) {
        console.error('[ECONOMY] Error leyendo economy.json:', e.message);
        return {};
    }
};

export const saveEconomyDB = (db) => {
    try {
        fs.writeFileSync(ECON_PATH, JSON.stringify(db, null, 2));
        if (global.db) global.db.economy = db;
    } catch (e) {
        console.error('[ECONOMY] Error guardando economy.json:', e.message);
    }
};

export const getUserEconomy = (db, jid) => {
    const cleanId = getCleanUserId(jid);
    if (!db[cleanId]) {

        if (db[jid]) {
            db[cleanId] = {
                jid,
                cleanId,
                coins: Number(db[jid].coins ?? db[jid].balance) || 0,
                streak: Number(db[jid].streak) || 0,
                lastDaily: Number(db[jid].lastDaily) || 0,
                lastTarea: Number(db[jid].lastTarea) || 0,
                tasksDone: Number(db[jid].tasksDone) || 0
            };
            delete db[jid];
        } else {
            db[cleanId] = {
                jid,
                cleanId,
                coins: 0,
                streak: 0,
                lastDaily: 0,
                lastTarea: 0,
                tasksDone: 0
            };
        }
    } else if (jid && jid.includes('@')) {
        db[cleanId].jid = jid;
    }
    return db[cleanId];
};

export const formatCooldown = (ms) => {
    const totalSeconds = Math.max(1, Math.ceil(ms / 1000));
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    if (h > 0) return `${h}h ${m}m ${s}s`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
};

