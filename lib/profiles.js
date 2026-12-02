import fs from 'fs';
import path from 'path';
import { saveDatabase } from './database.js';

export const getCleanId = (jid) => String(jid || '').trim().replace(/^@+/, '').split('@')[0].split(':')[0].replace(/\D/g, '');

export const stripDeviceFromJid = (jid) => {
    const raw = String(jid || '').trim();
    if (!raw) return '';
    if (!raw.includes('@')) return raw.split(':')[0];
    const [userPart, server] = raw.split('@');
    return `${userPart.split(':')[0]}@${server}`;
};

const lidMapCache = new Map();

export const getMappedCounterpartId = (cleanId) => {
    const clean = getCleanId(cleanId);
    if (!clean) return null;
    if (lidMapCache.has(clean)) return lidMapCache.get(clean);

    const authDir = path.join(process.cwd(), 'auth_james_v3');
    let counterpart = null;
    for (const fileName of [`lid-mapping-${clean}_reverse.json`, `lid-mapping-${clean}.json`]) {
        try {
            const p = path.join(authDir, fileName);
            if (fs.existsSync(p)) {
                const val = JSON.parse(fs.readFileSync(p, 'utf-8'));
                const mapped = getCleanId(val);
                if (mapped && mapped !== clean) {
                    counterpart = mapped;
                    break;
                }
            }
        } catch {}
    }

    if (counterpart) lidMapCache.set(clean, counterpart);
    return counterpart;
};

export const getLinkedCleanIds = (jidOrId, participants = []) => {
    const clean = getCleanId(jidOrId);
    if (!clean) return [];
    const set = new Set([clean]);

    const mapped = getMappedCounterpartId(clean);
    if (mapped) set.add(mapped);

    if (Array.isArray(participants) && participants.length > 0) {
        for (const p of participants) {
            const pFields = [p?.id, p?.lid, p?.phoneNumber, p?.jid].map(getCleanId).filter(Boolean);
            if (pFields.some(f => set.has(f))) {
                pFields.forEach(f => set.add(f));
            }
        }
    }
    return Array.from(set);
};

export const resolveParticipantMatch = (jidOrClean, participants = []) => {
    if (!Array.isArray(participants) || participants.length === 0) return null;
    const linked = new Set(getLinkedCleanIds(jidOrClean, participants));
    if (linked.size === 0) return null;

    return participants.find(p => {
        const pFields = [p?.id, p?.lid, p?.phoneNumber, p?.jid].map(getCleanId).filter(Boolean);
        return pFields.some(f => linked.has(f));
    }) || null;
};

export const resolveMentionForChat = ({ jid, participants = [], isGroup = true }) => {
    const cleanJid = stripDeviceFromJid(jid);
    if (!cleanJid) return { inChat: false, mentionJid: null, tagClean: null };

    if (isGroup && Array.isArray(participants) && participants.length > 0) {
        const found = resolveParticipantMatch(cleanJid, participants);
        if (found?.id) {
            const mentionJid = stripDeviceFromJid(found.id);
            return { inChat: true, mentionJid, tagClean: getCleanId(mentionJid) };
        }
        return { inChat: false, mentionJid: null, tagClean: null };
    }

    if (!isGroup && cleanJid.endsWith('@s.whatsapp.net')) {
        return { inChat: true, mentionJid: cleanJid, tagClean: getCleanId(cleanJid) };
    }
    return { inChat: false, mentionJid: null, tagClean: null };
};

export const normalizeText = (str) => {
    const basic = String(str || '')

        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')

        .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    return basic.replace(/\b([a-z])\s+(?=[a-z]\b)/g, '$1');
};

export const ensureUsersDB = () => {
    if (!global.db) global.db = {};
    if (!global.db.users || typeof global.db.users !== 'object') {
        const pPath = path.join(process.cwd(), 'profiles.json');
        try {
            global.db.users = fs.existsSync(pPath) ? JSON.parse(fs.readFileSync(pPath, 'utf-8')) : {};
        } catch {
            global.db.users = {};
        }
    }
    return global.db.users;
};

export const saveProfilesDB = () => {
    saveDatabase('users');
};

export const getUserProfile = (jid, pushNameFallback = null, participants = []) => {
    const users = ensureUsersDB();
    const cleanJid = stripDeviceFromJid(jid);
    const clean = getCleanId(cleanJid);
    if (!clean || cleanJid.endsWith('@g.us') || cleanJid === 'status@broadcast') return null;

    const linkedSet = new Set(getLinkedCleanIds(cleanJid, participants));
    let existingKey = Object.keys(users).find(k => linkedSet.has(getCleanId(k)));
    const canonicalKey = existingKey || (cleanJid.includes('@') ? cleanJid : `${clean}@lid`);

    if (!users[canonicalKey]) {
        users[canonicalKey] = {};
    }

    const prof = users[canonicalKey];
    prof.jid = cleanJid.includes('@') ? cleanJid : canonicalKey;
    prof.cleanId = getCleanId(prof.jid) || clean;

    if (pushNameFallback && pushNameFallback !== 'Usuario') {
        prof.pushName = pushNameFallback;
    }

    return prof;
};

export const getPreferredName = (jid, pushNameFallback = null, participants = []) => {
    const prof = getUserProfile(jid, pushNameFallback, participants);
    if (prof?.name) return prof.name;
    if (pushNameFallback && pushNameFallback !== 'Usuario') return pushNameFallback;
    if (prof?.pushName) return prof.pushName;

    const linkedSet = new Set(getLinkedCleanIds(jid, participants));
    const contact = global.store?.contacts?.[jid] ||
                    Object.entries(global.store?.contacts || {}).find(([k]) => linkedSet.has(getCleanId(k)))?.[1];
    if (contact?.name || contact?.notify) return contact.name || contact.notify;

    const inGroup = resolveParticipantMatch(jid, participants);
    if (inGroup?.notify || inGroup?.name || inGroup?.verifiedName) {
        return inGroup.notify || inGroup.name || inGroup.verifiedName;
    }
    return getCleanId(jid) || 'Usuario';
};

export const formatMentionTag = ({ jid, participants = [], isGroup = true }) => {
    const displayName = getPreferredName(jid, null, participants);
    const res = resolveMentionForChat({ jid, participants, isGroup });
    if (res.inChat && res.mentionJid && res.tagClean) {
        return { text: `@${res.tagClean}`, mentionJid: res.mentionJid };
    }
    return { text: `*${displayName}*`, mentionJid: null };
};

export const getUserRoleLabel = ({ jid, isGroupAdmin = false }) => {
    const clean = getCleanId(jid);
    const safeOwners = global.owner || [];
    const isOwner = safeOwners.some(o => String(o[0]).replace(/\D/g, '') === clean);
    if (isOwner) return '👑 Owner Supremo';

    const modsList = [...(global.mods || []), ...(global.db?.mods || [])];
    const isMod = modsList.some(m => getCleanId(m) === clean);
    if (isMod) return '⭐ Moderador BDN';

    if (isGroupAdmin) return '🛡️ Admin del Grupo';
    return '👤 Usuario Mortal';
};

const buildGroupCleanSet = (participants = []) => {
    const groupSet = new Set();
    for (const p of participants) {
        const fields = [p?.id, p?.lid, p?.phoneNumber, p?.jid].map(getCleanId).filter(Boolean);
        for (const f of fields) {
            groupSet.add(f);
            const mapped = getMappedCounterpartId(f);
            if (mapped) groupSet.add(mapped);
        }
    }
    return groupSet;
};

export const findUserByName = (searchName, participants = [], excludeCleanIds = []) => {
    const rawTrimmed = String(searchName || '').trim();
    if (/^@?\d{7,16}$/.test(rawTrimmed)) return null;

    const query = normalizeText(rawTrimmed).replace(/^@/, '');
    if (!query || query.length < 2) return null;

    const users = ensureUsersDB();
    const excludeSet = new Set();
    for (const id of excludeCleanIds) {
        for (const linked of getLinkedCleanIds(id, participants)) {
            excludeSet.add(linked);
        }
    }

    const hasGroupScope = Array.isArray(participants) && participants.length > 0;
    const groupSet = hasGroupScope ? buildGroupCleanSet(participants) : new Set();
    const candidates = [];

    const scoreCandidateName = (rawVal, weight) => {
        const normVal = normalizeText(rawVal);
        if (!normVal) return 0;
        if (normVal === query) return 1.0 * weight;
        if (normVal.startsWith(query)) return 0.94 * weight;
        if (normVal.split(/\s+/).some(w => w === query)) return 0.92 * weight;
        if (normVal.includes(query) && query.length >= 3) return 0.85 * weight;
        if (query.includes(normVal) && normVal.length >= 3) return 0.82 * weight;
        return 0;
    };

    for (const [key, prof] of Object.entries(users)) {
        const cleanId = getCleanId(key);
        if (!cleanId || excludeSet.has(cleanId) || String(key).endsWith('@g.us')) continue;

        const namesToCheck = [
            { val: prof.name, weight: 1.0, isProfileNick: true },
            { val: prof.pushName, weight: 0.90, isProfileNick: false },
            { val: prof.packname && prof.packname !== 'BDN' ? prof.packname : null, weight: 0.78, isProfileNick: false },
            { val: prof.author && prof.author !== 'BDN' ? prof.author : null, weight: 0.78, isProfileNick: false }
        ].filter(n => n.val);

        for (const { val, weight, isProfileNick } of namesToCheck) {
            const score = scoreCandidateName(val, weight);
            if (score > 0) {
                candidates.push({
                    jid: stripDeviceFromJid(prof.jid || key),
                    cleanId,
                    name: prof.name || val,
                    score,
                    isProfileNick,
                    source: 'profile'
                });
            }
        }
    }

    const contacts = global.store?.contacts || {};
    for (const [jid, cObj] of Object.entries(contacts)) {
        const cleanId = getCleanId(jid);
        if (!cleanId || excludeSet.has(cleanId) || String(jid).endsWith('@g.us')) continue;
        const cName = cObj?.name || cObj?.notify || cObj?.vname;
        if (!cName) continue;

        const score = scoreCandidateName(cName, 0.88);
        if (score > 0) {
            candidates.push({
                jid: stripDeviceFromJid(jid),
                cleanId,
                name: cName,
                score,
                isProfileNick: false,
                source: 'contact'
            });
        }
    }

    for (const p of participants) {
        const cleanId = getCleanId(p.id || p.lid || p.phoneNumber);
        if (!cleanId || excludeSet.has(cleanId)) continue;
        const pName = p.notify || p.name || p.verifiedName;
        if (!pName) continue;

        const score = scoreCandidateName(pName, 0.86);
        if (score > 0) {
            candidates.push({
                jid: stripDeviceFromJid(p.id),
                cleanId,
                name: pName,
                score,
                isProfileNick: false,
                source: 'participant'
            });
        }
    }

    if (candidates.length === 0) return null;

    if (hasGroupScope) {
        const inGroupCandidates = [];
        for (const cand of candidates) {
            const linked = getLinkedCleanIds(cand.cleanId, participants);
            if (linked.some(id => groupSet.has(id))) {
                const inGroup = resolveParticipantMatch(cand.cleanId, participants);
                if (inGroup?.id) {
                    cand.jid = stripDeviceFromJid(inGroup.id);
                    cand.cleanId = getCleanId(cand.jid);
                }
                inGroupCandidates.push(cand);
            }
        }

        if (inGroupCandidates.length > 0) {
            inGroupCandidates.sort((a, b) => b.score - a.score);
            return inGroupCandidates[0];
        }

        const explicitNickFallback = candidates.filter(c => c.isProfileNick && c.score >= 0.92);
        if (explicitNickFallback.length === 0) return null;
        explicitNickFallback.sort((a, b) => b.score - a.score);
        return explicitNickFallback[0];
    }

    candidates.sort((a, b) => b.score - a.score);
    return candidates[0];
};

const NATURAL_TEXT_STOP_WORDS = new Set([
    'james', 'bot', 'usuario', 'admin', 'owner', 'mod', 'perfil', 'ficha', 'edad', 'nombre', 'apodo',
    'todos', 'hola', 'como', 'para', 'con', 'los', 'las', 'del', 'por', 'que', 'una', 'uno', 'unos', 'unas',
    'si', 'no', 'el', 'la', 'mi', 'mis', 'tu', 'tus', 'su', 'sus', 'es', 'en', 'de', 'un', 'al', 'lo',
    'me', 'te', 'se', 'le', 'les', 'nos', 'ya', 'va', 'ok', 'mas', 'muy', 'bien', 'mal', 'quiero', 'dame',
    'ver', 'ese', 'esa', 'eso', 'mio', 'mia', 'este', 'esta', 'esto', 'quien', 'cual', 'pon', 'ponme',
    'soy', 'tengo', 'tiene', 'favor', 'oye', 'hey', 'pero', 'solo', 'ahora', 'todo', 'nada', 'aqui', 'ahi',
    'esposa', 'esposo', 'pareja', 'dinero', 'monedas', 'saldo', 'cartera', 'personajes', 'pendejo', 'wey'
]);

export const detectUserInNaturalText = (textBody, participants = [], excludeCleanIds = []) => {
    const normBody = normalizeText(textBody);
    if (!normBody) return null;

    const users = ensureUsersDB();
    const excludeSet = new Set();
    for (const id of excludeCleanIds) {
        for (const linked of getLinkedCleanIds(id, participants)) {
            excludeSet.add(linked);
        }
    }

    const hasGroupScope = Array.isArray(participants) && participants.length > 0;
    const groupSet = hasGroupScope ? buildGroupCleanSet(participants) : new Set();
    const matches = [];

    const checkNameAgainstBody = (rawName, jid, cleanId, priorityWeight) => {
        const cleanJid = stripDeviceFromJid(jid);
        if (!cleanId || excludeSet.has(cleanId) || cleanJid.endsWith('@g.us')) return;
        if (hasGroupScope) {
            const linked = getLinkedCleanIds(cleanId, participants);
            if (!linked.some(id => groupSet.has(id))) return;
        }

        const n = normalizeText(rawName);
        if (!n || n.length < 3 || NATURAL_TEXT_STOP_WORDS.has(n) || /^\d+$/.test(n)) return;

        const escapedFull = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const rxFull = new RegExp(`(?:^|\\s|@)${escapedFull}(?:$|\\s|[.,!?])`, 'i');
        if (rxFull.test(normBody)) {
            matches.push({
                jid: cleanJid,
                cleanId,
                name: rawName,
                priority: priorityWeight + 1,
                len: n.length
            });
            return;
        }

        const words = n.split(/\s+/).filter(w => w.length >= 4 && !NATURAL_TEXT_STOP_WORDS.has(w) && !/^\d+$/.test(w));
        for (const w of words) {
            const escapedWord = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const rxWord = new RegExp(`(?:^|\\s|@)${escapedWord}(?:$|\\s|[.,!?])`, 'i');
            if (rxWord.test(normBody)) {
                matches.push({
                    jid: cleanJid,
                    cleanId,
                    name: rawName,
                    priority: priorityWeight * 0.85,
                    len: w.length
                });
            }
        }
    };

    for (const [key, prof] of Object.entries(users)) {
        const cleanId = getCleanId(key);
        if (!cleanId || excludeSet.has(cleanId)) continue;

        if (prof.name) checkNameAgainstBody(prof.name, prof.jid || key, cleanId, 3.0);
        if (prof.pushName) checkNameAgainstBody(prof.pushName, prof.jid || key, cleanId, 2.0);
        if (prof.packname && prof.packname !== 'BDN') checkNameAgainstBody(prof.packname, prof.jid || key, cleanId, 1.5);
    }

    for (const p of participants) {
        const cleanId = getCleanId(p.id || p.lid || p.phoneNumber);
        const pName = p.notify || p.name || p.verifiedName;
        if (cleanId && pName) checkNameAgainstBody(pName, p.id, cleanId, 2.2);
    }

    const contacts = global.store?.contacts || {};
    for (const [jid, cObj] of Object.entries(contacts)) {
        const cleanId = getCleanId(jid);
        if (!cleanId || excludeSet.has(cleanId)) continue;
        const rawName = cObj?.name || cObj?.notify;
        if (rawName) checkNameAgainstBody(rawName, jid, cleanId, 1.8);
    }

    if (matches.length === 0) return null;

    matches.sort((a, b) => (b.priority - a.priority) || (b.len - a.len));
    const best = matches[0];

    if (hasGroupScope) {
        const inGroup = resolveParticipantMatch(best.cleanId, participants);
        if (inGroup?.id) {
            best.jid = stripDeviceFromJid(inGroup.id);
            best.cleanId = getCleanId(best.jid);
        }
    }

    return best;
};

