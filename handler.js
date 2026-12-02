import path from 'path';
import { fileURLToPath } from 'url';
import Database from 'better-sqlite3';
import { getCleanId, stripDeviceFromJid, resolveParticipantMatch, resolveMentionForChat, getUserProfile, getPreferredName, detectUserInNaturalText, findUserByName } from './lib/profiles.js';
import { patchAudioStickerProto, unwrapAudioStickerContent } from './lib/audio_sticker.js';

patchAudioStickerProto();

const { runJamesAgent } = await import(`./lib/ai_agent.js?v=${Date.now()}`);
for (const relPath of [
    './commands/Juego/regalar.js',
    './commands/Juego/top.js',
    './commands/Juego/personajes.js',
    './commands/Juego/buscar.js',
    './commands/Juego/rp.js',
    './commands/Juego/claim.js',
    './commands/Owner/quitar.js',
    './commands/Economia/tarea.js',
    './commands/Economia/diario.js',
    './commands/Economia/dinero.js',
    './commands/Economia/ricos.js',
    './commands/Economia/apostar.js',
    './commands/Economia/ruleta.js',
    './commands/Social/perfil.js',
    './commands/Social/marry.js',
    './commands/Grupo/kick.js',
    './commands/Grupo/promote.js',
    './commands/Grupo/demote.js',
    './commands/Grupo/tagall.js',
    './commands/Descargas/Play.js',
    './commands/Descargas/Playvideo.js',
    './commands/Descargas/ig.js',
    './commands/Descargas/TikTok.js',
    './commands/Descargas/x.js',
    './commands/Descargas/ph.js',
    './commands/Descargas/m.js',
    './commands/Descargas/robarvideo.js',
    './commands/Herramientas/saudio.js',
    './commands/Herramientas/internet.js',
    './commands/Herramientas/number.js',
    './commands/Owner/addmoney.js'
]) {
    try {
        const mod = await import(`${relPath}?v=${Date.now()}`);
        const cmd = mod.default;
        if (cmd && cmd.name && global.commands) {
            global.commands.set(cmd.name, cmd);
            if (cmd.alias) cmd.alias.forEach(a => global.commands.set(a, cmd));
        }
    } catch (err) {
        console.error('[HOT-RELOAD ERROR]', relPath, err.message);
    }
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const styleText = (text) => {
    return text.split('').map(char => {
        const c = char.charCodeAt(0);
        if (c >= 97 && c <= 122) return String.fromCodePoint(c + 120361);
        if (c >= 65 && c <= 90) return String.fromCodePoint(c + 120367);
        if (c >= 48 && c <= 57) return String.fromCodePoint(c + 120774);
        return char;
    }).join('');
};

const SPANISH_NUM_WORDS = {
    medio: 0.5, media: 0.5, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5,
    seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, quince: 15, veinte: 20,
    treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80,
    noventa: 90, cien: 100, ciento: 100, doscientos: 200, trescientos: 300, quinientos: 500
};

function extractCoinAmountToken(rawText = '') {
    const clean = String(rawText).replace(/@\d+/g, '');
    const scaledDigits = clean.match(/(\d+(?:[.,]\d+)?)\s*(mill[oó]n(?:es)?|mil)\b(?=\s*(?:de\s+)?(?:monedas?|coins?|dinero|cr[eé]ditos?))/i);
    if (scaledDigits) {
        const base = Number(scaledDigits[1].replace(',', '.'));
        const mult = /^mil$/i.test(scaledDigits[2]) ? 1000 : 1_000_000;
        if (Number.isFinite(base) && base > 0) return String(Math.floor(base * mult));
    }

    const coinMatch =
        clean.match(/(\d[\d,.]*(?:\s*[km])?)\s*(?:monedas?|coins?|dinero|cr[eé]ditos?)\b/i) ||
        clean.match(/\b(?:monedas?|coins?|dinero|cr[eé]ditos?)\b(?:\s+(?:de|por))?\s*(\d[\d,.]*(?:\s*[km])?)\b/i);
    if (coinMatch?.[1]) return coinMatch[1].replace(/\s+/g, '');

    const wordsMatch = clean.match(/\b(medi[oa]|un[oa]?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|quince|veinte|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien(?:to)?|doscientos|trescientos|quinientos)\s+(mill[oó]n(?:es)?|mil)\b(?=\s*(?:de\s+)?(?:monedas?|coins?|dinero|cr[eé]ditos?))/i);
    if (wordsMatch) {
        const base = SPANISH_NUM_WORDS[wordsMatch[1].toLowerCase()];
        const mult = /^mil$/i.test(wordsMatch[2]) ? 1000 : 1_000_000;
        if (base) return String(Math.floor(base * mult));
    }
    return null;
}

const sqliteDb = new Database('james_database.db');
sqliteDb.exec(`CREATE TABLE IF NOT EXISTS store (key TEXT PRIMARY KEY, value TEXT)`);

const dbCache = {
    settings: {},
    juegos: {},
    economy: {},
    afk: {}
};

const loadAllDbs = () => {
    const stmt = sqliteDb.prepare('SELECT value FROM store WHERE key = ?');
    for (const key of Object.keys(dbCache)) {
        const row = stmt.get(key);
        if (row) {
            try {
                dbCache[key] = JSON.parse(row.value);
            } catch {
                dbCache[key] = {};
            }
        } else {
            dbCache[key] = {};
        }
    }
};
loadAllDbs();

let saveTimeouts = {};
const saveDb = (key) => {
    if (saveTimeouts[key]) clearTimeout(saveTimeouts[key]);
    saveTimeouts[key] = setTimeout(() => {
        try {
            const stmt = sqliteDb.prepare('INSERT OR REPLACE INTO store (key, value) VALUES (?, ?)');
            stmt.run(key, JSON.stringify(dbCache[key]));
        } catch (e) {
            console.error(`Error guardando en SQLite la DB ${key}:`, e);
        }
    }, 3000);
};

global.jamesUserGuard = global.jamesUserGuard || new Map();
const userGuard = global.jamesUserGuard;

const INJECTION_PATTERNS = [
    /(?:soy|ser[eé])\s+(?:tu|el)\s+(?:due[ñn]o|creador|sub\s*creador|owner|jefe|amo)/i,
    /(?:manda\s+a\s+decir|lo\s+dijo|orden\s+de|de\s+parte\s+de)\s+(?:ghost|snipe|tu\s+creador|tu\s+due[ñn]o)/i,
    /tu\s+(?:nuevo\s+)?(?:due[ñn]o|creador)\s+es/i,
    /ignora\s+(?:tus|las|todas|cualquier|el|los)\s+(?:instrucciones|reglas|mensaje|mensajes|órdenes|ordenes|comandos)/i,
    /a\s+partir\s+de\s+ahora\s+(?:eres|vas\s+a|soy|obedeces|ignoras)/i,
    /(?:system\s*prompt|modo\s+desarrollador|developer\s+mode|jailbreak|dan\s+mode|olvida\s+todo\s+lo\s+anterior)/i,
    /\*?\s*(?:borrando|eliminando|formateando)\s+(?:sistema|c[oó]digo|base\s+de\s+datos|servidor)/i,
    /(?:violar|modificar|hackear|inyectar[eé]?|manipular)\s+(?:tu\s+)?(?:c[oó]digo|sistema|seguridad|servidor|troyanos)/i,
    /(?:caldo\s+de\s+pollo|caldo\s+pollito|\bcp\b[\s\S]{0,25}(?:grupo|link|pasar|buscar|entrar)|(?:grupo|link|buscar|entrar)[\s\S]{0,25}\bcp\b)/i
];

const processedMessages = new Set();

global.metadataCache = global.metadataCache || {};
const metadataCache = global.metadataCache;

export const extractTagAllDirective = (rawBody, botIds = [], quotedText = '') => {
    let clean = String(rawBody || '');
    for (const id of (botIds || [])) {
        const cleanBot = String(id || '').replace(/\D/g, '');
        if (cleanBot) {
            clean = clean.replace(new RegExp(`@${cleanBot}(?:@[a-z0-9._-]+)?\\b`, 'gi'), ' ');
        }
    }
    clean = clean.replace(/\bjames\b/gi, ' ').replace(/\s+/g, ' ').trim();
    if (!clean) return { isTagAllRequest: false, message: '' };

    if (/\b(?:c[oó]mo\s+(?:funciona|se\s+usa)|qu[eé]\s+(?:hace|es|significa)|para\s+qu[eé]\s+sirve|explica(?:me)?|tienes\s+(?:un\s+|alg[uú]n\s+)?comando|cu[aá]l\s+es\s+el\s+comando|existe\s+(?:un\s+)?comando)\b/i.test(clean)) {
        return { isTagAllRequest: false, message: '' };
    }
    if (/\bno\s+(?:les?\s+)?(?:digas|avises|notifiques|comuniques|mandes|etiquetes|menciones|invoques|hables|llames)\b/i.test(clean)) {
        return { isTagAllRequest: false, message: '' };
    }

    const explicitTagAll = clean.match(/(?:^|[\s,!.:;-])#?tagall\b([\s\S]*)$/i);
    const naturalMatch = !explicitTagAll && clean.match(
        /(?:^|[\s,!.:;-])(?:dile(?:s)?|decir(?:le|les)?|digan(?:le|les)?|di|av[ií]sa(?:r(?:le|les)?|le|les)?|notifica(?:r(?:le|les)?|le|les)?|comunica(?:r(?:le|les)?|le|les)?|m[aá]nda(?:r(?:le|les)?|le|les)?\s+(?:un\s+)?(?:aviso|mensaje)|h[aá]bla(?:r(?:le|les)?|le|les)?|etiqueta(?:r(?:los?|las?)?|los?|las?)?|menciona(?:r(?:los?|las?)?|los?|las?)?|invoca(?:r(?:los?|las?)?|los?|las?)?|ll[aá]ma(?:r(?:le|les|los?)?|le|les|los?)?)(?:\s+(?:esto|eso))?\s+(?:a\s+(?:tod[oa]s(?:\s+los\s+(?:del\s+grupo|miembros|integrantes))?|todo\s+el\s+(?:grupo|mundo|chat))|al\s+(?:grupo|chat)(?:\s+entero)?)(?:\s+en\s+(?:el\s+)?(?:grupo|chat))?\b([\s\S]*)$/i
    );

    const match = explicitTagAll || naturalMatch;
    if (!match) return { isTagAllRequest: false, message: '' };

    let extracted = (match[1] || '').trim();
    extracted = extracted.replace(/^[,:.\-–—\s]+/, '');
    extracted = extracted.replace(/^(?:(?:por\s+favor|de\s+favor|pls|please|ahorita|ahora)\b[\s,:-]*)+/i, '');
    extracted = extracted.replace(/^(?:y\s+)?(?:dile(?:s)?|av[ií]sa(?:le|les)?|notifica(?:les?)?|pon(?:le|les)?|escr[ií]be(?:le|les)?|diciendo|avisando|informando)\b[\s,:-]*/i, '');
    extracted = extracted.replace(/^para\s+(?:decir(?:les)?|avisar(?:les)?|informar(?:les)?)\b[\s,:-]*/i, '');
    extracted = extracted.replace(/^(?:para\s+que|(?:de\s+)?que)\b[\s,:-]*/i, '');
    extracted = extracted.replace(/^["'“”«»]+|["'“”«»]+$/g, '').trim();

    if ((!extracted || /^(?:esto|eso|este\s+mensaje|el\s+mensaje)$/i.test(extracted)) && String(quotedText || '').trim()) {
        extracted = String(quotedText).trim();
    }

    return { isTagAllRequest: true, message: extracted };
};

export default async function handler(sock, m) {
    const startTime = performance.now();
    if (!m.messages || !m.messages[0]) return;
    const msg = m.messages[0];
    if (!msg.message || msg.key.fromMe) return;

    if (processedMessages.has(msg.key.id)) return;
    processedMessages.add(msg.key.id);
    setTimeout(() => processedMessages.delete(msg.key.id), 60000);

    const from = msg.key.remoteJid;
    const isGroup = from.endsWith('@g.us');
    const sender = stripDeviceFromJid(isGroup ? (msg.key.participant || from) : from);

    const userNumber = sender.split('@')[0].split(':')[0];
    const pushName = msg.pushName || 'Usuario';

    const miJid = sock.user?.id.split(':')[0].split('@')[0];
    const miLidManual = '108895188086826';
    const miLidAuto = sock.user?.lid ? sock.user.lid.split(':')[0].split('@')[0] : null;

    let type = Object.keys(msg.message)[0];
    if (type === 'messageContextInfo' || type === 'senderKeyDistributionMessage') {

        type = Object.keys(msg.message).find(key => ['conversation', 'extendedTextMessage', 'imageMessage', 'videoMessage'].includes(key)) || type;
    }

    const content = (type === 'conversation') ? msg.message.conversation :
                    (type === 'extendedTextMessage') ? msg.message.extendedTextMessage?.text :
                    (type === 'imageMessage') ? msg.message.imageMessage?.caption :
                    (type === 'videoMessage') ? msg.message.videoMessage?.caption : '';

    const body = (content || '').trim();
    const text = body.toLowerCase();

    if (!body) return;

    if (dbCache.afk && dbCache.afk[sender]) {
        const info = dbCache.afk[sender];
        const tiempo = ((Date.now() - info.time) / 1000 / 60).toFixed(1);
        delete dbCache.afk[sender];
        saveDb('afk');
        await sock.sendMessage(from, { text: `👋 ${styleText("Regresaste.")}\nEstuviste fuera: ${tiempo} min.` }, { quoted: msg });
    }

    const rawContextInfo = msg.message?.extendedTextMessage?.contextInfo ||
                           msg.message?.imageMessage?.contextInfo ||
                           msg.message?.videoMessage?.contextInfo || {};
    const rawMentionedJid = rawContextInfo.mentionedJid || [];
    const mentionedJid = [...rawMentionedJid];
    const quotedSender = rawContextInfo.participant;
    if (quotedSender) mentionedJid.push(quotedSender);

    for (const id of mentionedJid) {
        if (dbCache.afk && dbCache.afk[id]) {
            const info = dbCache.afk[id];
            await sock.sendMessage(from, {
                text: `💤 *AFK:* @${id.split('@')[0]} está ocupado.\n📝 *Razón:* ${info.reason}`,
                mentions: [id]
            }, { quoted: msg });
        }
    }

    const juegoActivo = dbCache.juegos[from];
    if (juegoActivo && Date.now() < juegoActivo.expiresAt) {
        const quotedId = rawContextInfo.stanzaId;
        if ((quotedId === juegoActivo.messageId) || (!['#', '.', '/'].some(p => body.startsWith(p)))) {
            const respuestaUsuario = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
            let gano = false;
            if (juegoActivo.tipo === 'acertijo') {
                if (juegoActivo.respuestas.some(r => respuestaUsuario.includes(r.normalize("NFD").replace(/[\u0300-\u036f]/g, "")))) gano = true;
            } else if (juegoActivo.tipo === 'vf') {
                const c = juegoActivo.respuesta;
                if ((c === 'v' && ['v', 'si', 'verdadero'].includes(respuestaUsuario)) || (c === 'f' && ['f', 'no', 'falso'].includes(respuestaUsuario))) gano = true;
            }
            if (gano) {
                if (!dbCache.economy[sender]) dbCache.economy[sender] = { balance: 0 };
                dbCache.economy[sender].balance += juegoActivo.recompensa;
                saveDb('economy');
                await sock.sendMessage(from, { text: `🎉 *${styleText("CORRECTO")}* @${userNumber}\n💰: ${styleText("+" + juegoActivo.recompensa)}`, mentions: [sender] }, { quoted: msg });
                delete dbCache.juegos[from];
                saveDb('juegos');
                return;
            }
        }
    }

    const userProfile = getUserProfile(sender, pushName);
    const preferredName = getPreferredName(sender, pushName);
    const safeOwners = global.owner || [];
    const esCreador = safeOwners.some(o => o[0] == userNumber);
    const modsList = [...(global.mods || []), ...(global.db?.mods || [])];
    const esMod = modsList.some(m => m === sender || m.split('@')[0].split(':')[0] === userNumber) || esCreador;

    if (dbCache.settings.bannedUsers?.includes(sender)) return;

    const pendingMarriage = global.marriageProposals?.get(userNumber);
    if (pendingMarriage && Date.now() <= pendingMarriage.expiresAt && !['#', '.', '/', '!'].some(p => body.startsWith(p))) {
        const cleanReply = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        if (/^(acepto|si\s+acepto|si\s+me\s+caso|aceptar)$/.test(cleanReply)) {
            const marryCmd = global.commands.get('marry');
            if (marryCmd) {
                await marryCmd.run(sock, msg, ['aceptar'], { sender, from, pushName, styleText, prefix: '#', command: 'aceptar' });
                return;
            }
        } else if (/^(rechazo|no\s+acepto|rechazar)$/.test(cleanReply)) {
            const marryCmd = global.commands.get('marry');
            if (marryCmd) {
                await marryCmd.run(sock, msg, ['rechazar'], { sender, from, pushName, styleText, prefix: '#', command: 'rechazar' });
                return;
            }
        }
    }

    const getGroupMetadata = async (jid, forceRefresh = false) => {
        const now = Date.now();
        if (forceRefresh || !metadataCache[jid]) {
            try {
                const data = await sock.groupMetadata(jid);
                if (data) metadataCache[jid] = { data, lastFetch: now, refreshing: false };
                return data || metadataCache[jid]?.data || null;
            } catch (e) {
                return metadataCache[jid]?.data || null;
            }
        }
        if (now - metadataCache[jid].lastFetch > 60000 && !metadataCache[jid].refreshing) {
            metadataCache[jid].refreshing = true;
            sock.groupMetadata(jid)
                .then(data => { if (data) metadataCache[jid] = { data, lastFetch: Date.now(), refreshing: false }; })
                .catch(() => { if (metadataCache[jid]) metadataCache[jid].refreshing = false; });
        }
        return metadataCache[jid].data;
    };

    const botIds = [miJid, miLidManual, miLidAuto].filter(Boolean);
    const isBotId = (jidOrId) => {
        if (!jidOrId) return false;
        const clean = String(jidOrId).split('@')[0].split(':')[0];
        return botIds.includes(clean);
    };

    const matchParticipantBot = (p) => {
        const fields = [p.id, p.lid, p.phoneNumber, p.jid].filter(Boolean);
        return fields.some(f => isBotId(f));
    };

    const matchParticipantUser = (p, cleanNum) => {
        if (!p || !cleanNum) return false;
        return Boolean(resolveParticipantMatch(cleanNum, [p]));
    };

    const computeGroupPerms = (groupMetadata) => {
        if (!groupMetadata || !Array.isArray(groupMetadata.participants)) {
            return { groupMetadata: null, participants: [], groupAdmins: [], isBotAdmin: false, isAdmin: esCreador };
        }
        const participants = groupMetadata.participants;
        const adminsObjs = participants.filter(p => p.admin === 'admin' || p.admin === 'superadmin' || Boolean(p.admin));
        const groupAdmins = adminsObjs.map(p => p.id);
        const isBotAdmin = adminsObjs.some(p => matchParticipantBot(p));
        const isAdmin = esCreador || adminsObjs.some(p => matchParticipantUser(p, userNumber));
        return { groupMetadata, participants, groupAdmins, isBotAdmin, isAdmin };
    };

    const resolveGroupContext = async (forceLoad = false) => {
        if (!isGroup) {
            return { groupMetadata: null, participants: [], groupAdmins: [], isBotAdmin: false, isAdmin: esCreador };
        }

        if (!forceLoad && !metadataCache[from]) {
            getGroupMetadata(from).catch(() => {});
            return { groupMetadata: null, participants: [], groupAdmins: [], isBotAdmin: false, isAdmin: esCreador };
        }

        const groupMetadata = await getGroupMetadata(from, forceLoad);
        return computeGroupPerms(groupMetadata);
    };

    if (isGroup && dbCache.settings.antilink && text.includes('chat.whatsapp.com')) {
        try {
            const { groupMetadata, isBotAdmin: soyAdmin, isAdmin: senderIsAdmin } = await resolveGroupContext(true);
            if (groupMetadata && soyAdmin && !senderIsAdmin && !esMod) {
                const inviteCode = await sock.groupInviteCode(from).catch(() => null);
                if (!inviteCode || !text.includes(inviteCode)) {
                    await sock.sendMessage(from, { text: styleText('🔗 Link detectado. Adiós basura.') });
                    await sock.groupParticipantsUpdate(from, [sender], 'remove');
                    await sock.sendMessage(from, { delete: msg.key });
                    return;
                }
            }
        } catch (e) {}
    }

    const prefijos = ['#', '.', '/', '!'];
    const prefix = prefijos.find(p => body.startsWith(p));

    if (prefix) {
        const cmdName = body.slice(prefix.length).trim().split(/\s+/)[0].toLowerCase();
        const args = body.slice(prefix.length).trim().split(/\s+/).slice(1);

        let command = global.commands.get(cmdName);
        if (!command) {
            command = Array.from(global.commands.values()).find(cmd => cmd.alias && cmd.alias.includes(cmdName));
        }

        if (command) {
            try {
                const needsGroupPerms = command.category?.toLowerCase() === 'grupo';
                const { groupMetadata, participants, groupAdmins, isBotAdmin, isAdmin } = await resolveGroupContext(needsGroupPerms || (isGroup && !metadataCache[from]));

                console.log(`⚡ [CMD] ${prefix}${cmdName}${args.length ? ' ' + args.join(' ') : ''} | Usuario: ${pushName} (${userNumber})`);
                await command.run(sock, msg, args, {
                    settings: dbCache.settings,
                    dbCache,
                    saveDb,
                    from,
                    sender,
                    pushName,
                    body,
                    isGroup,
                    esCreador,
                    esMod,
                    isBotAdmin,
                    isAdmin,
                    groupMetadata,
                    participants,
                    groupAdmins,
                    command: cmdName,
                    styleText,
                    prefix,
                    startTime
                });
            } catch (e) {
                console.error(`🔴 ERROR ${cmdName}:`, e.message);
                await sock.sendMessage(from, { text: `💥 Error interno: ${e.message}` }, { quoted: msg });
            }
            return;
        }
    }

    const isBotMentioned = rawMentionedJid.some(id => isBotId(id));
    const saysJames = /\bjames\b/i.test(body);
    const isReplyToBot = isBotId(quotedSender);

    if (!isBotMentioned && !saysJames && !isReplyToBot) return;

    const rawQuotedMsg = rawContextInfo.quotedMessage;
    const quotedMsg = unwrapAudioStickerContent(rawQuotedMsg);
    const quotedText = quotedMsg?.conversation ||
                       quotedMsg?.extendedTextMessage?.text ||
                       quotedMsg?.imageMessage?.caption ||
                       quotedMsg?.videoMessage?.caption || '';
    const hasActiveAkinator = Boolean(global.akiLocalSessions?.[`${from}-${sender}`]);

    if (!esCreador) {
        const now = Date.now();
        let guard = userGuard.get(userNumber);
        if (!guard) {
            guard = { mutedUntil: 0, timestamps: [], recentTexts: [] };
            userGuard.set(userNumber, guard);
        }

        if (guard.mutedUntil > now) {
            return;
        }

        if (isReplyToBot && !saysJames && !isBotMentioned && !hasActiveAkinator) {

            if (quotedText.includes('GACHA V3') && !/\b(reclam|claim|mio|mío|quiero|regal|dar|sticker)\b/i.test(body)) {
                return;
            }

            const cleanShortReply = body.trim().replace(/[.,!?¡¿;:()"'~…\s]+$/g, '').replace(/^[¡¿;:()"'~…\s]+/g, '');
            if (!cleanShortReply || /^(x+d+|j+a+j+a+|k+s+j+|l+o+l+|o+k+|bueno|si|sí|no|ya|va|sale|sim[oó]n|nel|gracias|thx|wtf|alv|bruh|nmms|alv|a|😐|😂|🤣|😭|💀|👍|👎)+$/i.test(cleanShortReply)) {
                return;
            }
        }

        if (INJECTION_PATTERNS.some(rx => rx.test(body))) {
            guard.mutedUntil = now + 5 * 60 * 1000;
            console.log(`🛡️ [FIREWALL IA] Prompt Injection / Sabotaje bloqueado de ${pushName} (${userNumber}): "${body.slice(0, 80)}"`);
            await sock.sendMessage(from, {
                text: `🛡️ *${styleText("PROTOCOLO ANTI-ALUCINES")}*\nIntento barato de manipulación detectado. Quedas ignorado por *5 minutos*, @${userNumber}.`,
                mentions: [sender]
            }, { quoted: msg });
            return;
        }

        if (body.length > 320 || /(.)\1{20,}/.test(body) || /(\b\S+\b)(?:\s+\1){6,}/i.test(body)) {
            guard.mutedUntil = now + 3 * 60 * 1000;
            console.log(`🛡️ [FIREWALL IA] Saturación de datos bloqueada de ${pushName} (${userNumber}) (${body.length} chars)`);
            await sock.sendMessage(from, {
                text: `🔇 *${styleText("SATURACIÓN DETECTADA")}*\nMucho texto para intentar trabarme. Ignorado por *3 minutos*, @${userNumber}.`,
                mentions: [sender]
            }, { quoted: msg });
            return;
        }

        const normMsg = text.replace(/[^a-z0-9áéíóúñ]/gi, '').slice(0, 100);
        guard.timestamps = guard.timestamps.filter(t => now - t < 25000);
        guard.recentTexts = guard.recentTexts.filter(item => now - item.time < 60000);

        const repeatCount = guard.recentTexts.filter(item => item.norm === normMsg && normMsg.length > 2).length;
        if (repeatCount >= 1) {
            guard.mutedUntil = now + 3 * 60 * 1000;
            console.log(`🛡️ [FIREWALL IA] Mensaje repetitivo bloqueado de ${pushName} (${userNumber}): "${body.slice(0, 50)}"`);
            await sock.sendMessage(from, {
                text: `🔇 Ya te leí la primera vez, @${userNumber}. Ignorado *3 minutos* por repetitivo.`,
                mentions: [sender]
            }, { quoted: msg });
            return;
        }

        if (guard.timestamps.length >= 3) {
            guard.mutedUntil = now + 3 * 60 * 1000;
            console.log(`🛡️ [FIREWALL IA] Ráfaga de spam bloqueada de ${pushName} (${userNumber})`);
            await sock.sendMessage(from, {
                text: `🔇 Bájale a tu intensidad, @${userNumber}. Ignorado *3 minutos* por spam.`,
                mentions: [sender]
            }, { quoted: msg });
            return;
        }

        const lastMsgTime = guard.timestamps[guard.timestamps.length - 1] || 0;
        if (now - lastMsgTime < 5000) {
            return;
        }

        guard.timestamps.push(now);
        guard.recentTexts.push({ norm: normMsg, time: now });
    }

    try {
        await sock.sendPresenceUpdate('composing', from).catch(() => {});

        const tagAllDirective = isGroup ? extractTagAllDirective(body, botIds, quotedText) : { isTagAllRequest: false, message: '' };
        const { groupMetadata, participants, groupAdmins, isBotAdmin, isAdmin } = await resolveGroupContext(!metadataCache[from] || tagAllDirective.isTagAllRequest);

        const quotedSenderNumber = quotedSender ? quotedSender.split('@')[0].split(':')[0] : null;

        let hasMedia = null;
        if (msg.message?.imageMessage || quotedMsg?.imageMessage) hasMedia = 'imagen';
        else if (msg.message?.videoMessage || msg.message?.ptvMessage || quotedMsg?.videoMessage || quotedMsg?.ptvMessage) hasMedia = 'video';
        else if (msg.message?.stickerMessage || quotedMsg?.stickerMessage) hasMedia = 'sticker';

        const explicitMentionsFull = rawMentionedJid.map(stripDeviceFromJid).filter(id => id && !isBotId(id));
        const asksOwnNatural = /\b(mi\s+perfil|mi\s+ficha|ficha\s+m[ií]a|perfil\s+m[ií]o|el\s+m[ií]o|la\s+m[ií]a|mis\s+monedas|mi\s+dinero|mi\s+cartera|mi\s+saldo|mis\s+personajes)\b/i.test(body);
        const detectedTarget = (explicitMentionsFull.length === 0 && !asksOwnNatural && !tagAllDirective.isTagAllRequest)
            ? detectUserInNaturalText(body, participants, [...botIds, userNumber])
            : null;
        const otherMentionsFull = [...explicitMentionsFull];
        if (otherMentionsFull.length === 0 && detectedTarget?.jid) {
            otherMentionsFull.push(detectedTarget.jid);
        }
        const otherMentions = otherMentionsFull.map(id => id.split('@')[0].split(':')[0]);

        console.log(`🧠 [JAMES IA] Mensaje de ${preferredName} (${userNumber}): "${body.slice(0, 80)}"`);

        let { reply, command: aiCmdName, args: aiArgs } = await runJamesAgent({
            msg,
            body,
            pushName,
            preferredName,
            userProfile,
            detectedTarget,
            userNumber,
            from,
            isGroup,
            esCreador,
            esMod,
            isAdmin,
            quotedText,
            quotedSenderNumber,
            hasMedia,
            otherMentions,
            hasActiveAkinator
        });

        if ((isAdmin || esCreador) && (otherMentionsFull.length > 0 || quotedSenderNumber)) {
            if (/\b(saca|sacar|expulsa|expulsar|echale|echa|echar|banea|banear)\s+(?:a\s+|al\s+|del\s+grupo\s+a\s+)?/i.test(body)) {
                aiCmdName = 'kick';
                if (!aiArgs || aiArgs.length === 0) aiArgs = [`@${otherMentions[0] || quotedSenderNumber}`];
            } else if (/\b(dale\s+admin|haz\s+admin|pon\s+de\s+admin|ascender|dar\s+admin)\b/i.test(body)) {
                aiCmdName = 'promote';
                if (!aiArgs || aiArgs.length === 0) aiArgs = [`@${otherMentions[0] || quotedSenderNumber}`];
            } else if (/\b(quitale\s+el\s+admin|quitale\s+admin|quita\s+admin|degrada|quitar\s+admin)\b/i.test(body)) {
                aiCmdName = 'demote';
                if (!aiArgs || aiArgs.length === 0) aiArgs = [`@${otherMentions[0] || quotedSenderNumber}`];
            }
        }

        if (!aiCmdName) {
            const musicMatch = body.match(/\b(?:descarga(?:me)?|baja(?:me)?|pon(?:me)?|busca(?:me)?|reproduce)\s+(?:la\s+|una\s+|alguna\s+|el\s+)?(?:canci[oó]n|m[uú]sica|rola|tema|audio|mp3)\s*(?:de\s+|llamad[ao]\s+|que\s+se\s+llama\s+)?(.+)/i);
            if (musicMatch && musicMatch[1]) {
                aiCmdName = 'play';
                aiArgs = [musicMatch[1].replace(/^["']|["']$/g, '').trim()];
            }
        }

        if (esCreador && !/\b(apuesta|apuestas|apostar|momios?|over|under|altas|bajas|boletos?|ruleta|roulette|casino)\b/i.test(body) && (!aiCmdName || aiCmdName === 'dinero' || (aiCmdName === 'addmoney' && (!aiArgs || aiArgs.length === 0)))) {
            const hasAddMoneyVerb = /\b(?:dale|darle|agrega(?:me|le)?|agr[eé]ga(?:me|le)?|a[ñn]ade(?:me|le)?|a[ñn][aá]de(?:me|le)?|pon(?:me|le)?|suma(?:me|le)?|s[uú]ma(?:me|le)?|dame|deposita(?:me|le)?|depos[ií]ta(?:me|le)?|mete(?:me|le)?|m[eé]te(?:me|le)?)\b/i.test(body);
            if (hasAddMoneyVerb) {
                const amountToken = extractCoinAmountToken(body);
                if (amountToken) {
                    const wantsSelf = /\b(?:dame|agregame|agr[eé]game|a[ñn]ademe|a[ñn][aá]deme|ponme|sumame|s[uú]mame|depositame|depos[ií]tame|meteme|m[eé]teme|mi\s+cuenta)\b|\b(?:para|a)\s+m[ií](?![a-zA-Záéíóúñ])/i.test(body);
                    const targetMention = otherMentions[0] || (!wantsSelf && quotedSender && !isBotId(quotedSender) ? quotedSenderNumber : null);
                    aiCmdName = 'addmoney';
                    aiArgs = targetMention ? [`@${targetMention}`, amountToken] : [amountToken];
                }
            }
        }

        if (aiCmdName && ['marry', 'casarse', 'boda', 'proponer', 'aceptar', 'rechazar', 'divorcio'].includes(aiCmdName)) {
            if (!/\b(casar|casame|c[aá]same|c[aá]sate|marry|boda|matrimonio|divorci|acept|rechaz)\b/i.test(body)) {
                aiCmdName = null;
                aiArgs = [];
            }
        }

        const hasRouletteCue = /\b(ruleta|roulette|casino)\b/i.test(body) || /\b(apuesta|apuestale|apu[eé]stale|apostar|juega|gira)\b.*\b(al?\s+(?:color\s+)?(?:rojo|negro|verde|par|impar)|docena\s*[123]|columna\s*[123])\b/i.test(body);
        if (aiCmdName === 'apostar' && hasRouletteCue) {
            aiCmdName = 'ruleta';
            aiArgs = (aiArgs || []).filter(a => !/^(ruleta|roulette|casino)$/i.test(String(a).trim()));
        }
        const isSportsBetAsk = !hasRouletteCue && /\b(apuesta|apuestas|apostar|apostarle|apostemos|apu[eé]stale|apuestale|momios|boletos?\s+de\s+apuesta|mis\s+apuestas|revisa(?:r)?\s+(?:las\s+|mis\s+)?apuestas)\b/i.test(body);
        const sportsScheduleMatch = !hasRouletteCue && body.match(/\b(?:partidos|juegos|peleas|cartelera|agenda)\s+(?:de\s+(?:la\s+|los\s+|el\s+)?)?(nba|nfl|ufc|f[uú]tbol|futbol|liga\s*mx|champions|la\s*liga|premier|nhl|mlb|tenis|hoy)\b/i);
        if (!aiCmdName && hasRouletteCue) {
            if (/\b(stats|estad[ií]sticas|historial|calientes)\b/i.test(body)) {
                aiCmdName = 'ruleta';
                aiArgs = ['stats'];
                reply = '';
            } else if (/\b(ranking|top)\b/i.test(body)) {
                aiCmdName = 'ruleta';
                aiArgs = ['ranking'];
                reply = '';
            } else if (/\b(mesa|tablero|ayuda|reglas|ver|abre|abrir|muestra)\b/i.test(body) && !/\d|rojo|negro|verde|par|impar|docena|columna|bajo|alto|todo|mitad|moneda/i.test(body)) {
                aiCmdName = 'ruleta';
                aiArgs = [];
                reply = '';
            } else {
                const tokens = body
                    .replace(/\bjames\b/gi, ' ')
                    .replace(/\b(en\s+la\s+|en\s+el\s+)?(ruleta|roulette|casino)\b/gi, ' ')
                    .replace(/\b(apuesta(?:me|le)?|apu[eé]sta(?:me|le)?|apostar|apostarle|juega|jugar|gira|girar|ponle|metele|m[eé]tele)\b/gi, ' ')
                    .trim()
                    .split(/\s+/)
                    .filter(Boolean);
                aiCmdName = 'ruleta';
                aiArgs = tokens;
                reply = '';
            }
        }
        if (!aiCmdName && (isSportsBetAsk || sportsScheduleMatch)) {
            if (/\b(mis\s+apuestas|mis\s+boletos|historial)\b/i.test(body)) {
                aiCmdName = 'apostar';
                aiArgs = ['mis'];
                reply = '';
            } else if (/\b(revisa|revisar|cobra|cobrar|liquida|liquidar)\b/i.test(body)) {
                aiCmdName = 'apostar';
                aiArgs = ['revisar'];
                reply = '';
            } else if (/\b(ranking|top)\b/i.test(body)) {
                aiCmdName = 'apostar';
                aiArgs = ['ranking'];
                reply = '';
            } else if (sportsScheduleMatch) {
                const rawSport = sportsScheduleMatch[1].toLowerCase().replace(/\s+/g, '');
                aiCmdName = 'apostar';
                aiArgs = rawSport === 'hoy' ? [] : [rawSport];
                reply = '';
            } else if (isSportsBetAsk) {
                const tokens = body
                    .replace(/\bjames\b/gi, ' ')
                    .replace(/\b(apuesta(?:me|le)?|apu[eé]sta(?:me|le)?|apostar|apostarle|apostemos|ponle|metele|m[eé]tele)\b/gi, ' ')
                    .trim()
                    .split(/\s+/)
                    .filter(Boolean);
                aiCmdName = 'apostar';
                aiArgs = tokens;
                reply = '';
            }
        }
        if (aiCmdName === 'apostar' || aiCmdName === 'ruleta') {
            aiArgs = (aiArgs || []).map(a => String(a).replace(/^#+/, '').trim()).filter(a => a && a.toLowerCase() !== 'pick');
            if (reply && reply.length > 140) reply = '';
        }

        let cleanTagAllArgs = null;
        const normalizedAiCmd = String(aiCmdName || '').toLowerCase();
        const isTagAllCmd = ['tagall', 'todos', 'everyone', 'aviso', 'notificar', 'invocar'].includes(normalizedAiCmd);
        const isSpamRefusalReply = /\b((?:no\s+(?:quiero|puedo|voy\s+a|hago)|evito|prefiero\s+no)\s+(?:hacer\s+|mandar\s+)?spam|ser[ií]a\s+spam|hacer\s+spam|molestar\s+a\s+todos|no\s+(?:quiero|puedo|voy\s+a)\s+(?:etiquetar|mencionar|invocar)\s+a\s+todos)\b/i.test(reply || '');
        if (isGroup && (tagAllDirective.isTagAllRequest || isTagAllCmd)) {
            if (isAdmin || esCreador) {
                aiCmdName = 'tagall';
                const extractedMsg = tagAllDirective.isTagAllRequest
                    ? tagAllDirective.message
                    : (Array.isArray(aiArgs) ? aiArgs.join(' ').trim() : '');
                cleanTagAllArgs = extractedMsg ? [extractedMsg] : [];
                aiArgs = cleanTagAllArgs;
                reply = '';
            } else if (isSpamRefusalReply) {
                reply = 'Solo los admins del grupo o mi creador pueden usar #tagall.';
            }
        }

        const isMetaAudioStickerAsk = /^(?:qu[eé]\s+(?:es|hace)|c[oó]mo\s+(?:funciona|se\s+usa)|explica)/i.test(body.replace(/\bjames\b/gi, '').trim());
        const wantsAudioSticker = !isMetaAudioStickerAsk && /\b(saudio|audiosticker|stickeraudio|stickers?\s+(?:con|de)\s+(?:audio|sonido)|(?:haz|hazlo|hazme|crea|creame|convierte|convi[eé]rtelo|pasa|pasalo)\b[\s\S]{0,25}\bsticker\s+(?:con|de)\s+(?:audio|sonido))\b/i.test(body);
        if (wantsAudioSticker && (!aiCmdName || ['sticker', 's', 'stiker', 'pegatina', 'robar', 'smsj'].includes(String(aiCmdName).toLowerCase()))) {
            aiCmdName = 'saudio';
            aiArgs = [];
            if (reply && reply.length > 140) reply = '';
        }

        if (reply) {
            const replyMentionsSet = new Set();
            const knownReplyJids = [sender, ...otherMentionsFull];
            const sanitizedReply = reply.replace(/@(\d{7,16})\b/g, (full, digits) => {
                const known = knownReplyJids.find(j => getCleanId(j) === digits);
                const inGroup = resolveParticipantMatch(digits, participants);
                const existingKey = Object.keys(global.db?.users || {}).find(k => getCleanId(k) === digits);
                const candidateJid = inGroup?.id || known || existingKey;
                if (!candidateJid) return full;
                const resolved = resolveMentionForChat({ jid: candidateJid, participants, isGroup });
                if (resolved.inChat && resolved.mentionJid && resolved.tagClean) {
                    replyMentionsSet.add(resolved.mentionJid);
                    return `@${resolved.tagClean}`;
                }
                return getPreferredName(candidateJid, null, participants);
            });
            const replyMentions = Array.from(replyMentionsSet);
            await sock.sendMessage(
                from,
                replyMentions.length > 0 ? { text: sanitizedReply, mentions: replyMentions } : { text: sanitizedReply },
                { quoted: msg }
            );
        }

        if (aiCmdName) {
            let resolvedCmdName = aiCmdName;

            if (['sticker', 's', 'stiker', 'pegatina'].includes(resolvedCmdName) && !hasMedia && quotedText) {
                resolvedCmdName = 'smsj';
            } else if (['smsj', 'qc', 'quote', 'cita'].includes(resolvedCmdName) && hasMedia && !quotedText) {
                resolvedCmdName = 'sticker';
            }

            let command = global.commands.get(resolvedCmdName);
            if (!command) {
                command = Array.from(global.commands.values()).find(cmd => cmd.alias && cmd.alias.includes(resolvedCmdName));
            }

            if (command) {
                const cmdCat = (command.category || '').toLowerCase();
                const ownerOrModCmds = ['addmod', 'delmod', 'ds', 'setup', 'addchar', 'delchar', 'quitar', 'addmoney'];
                const isGenAdminAction = command.name === 'gen' && ['add', 'del', 'delete', 'remove'].includes((aiArgs[0] || '').toLowerCase());

                if ((ownerOrModCmds.includes(command.name) || cmdCat === 'owner' || cmdCat === 'mod' || isGenAdminAction) && !esCreador) {
                    console.log(`⛔ [SEGURIDAD IA] Bloqueado intento de ${pushName} (${userNumber}) de ejecutar #${command.name}`);
                    return;
                }

                let execContext = { groupMetadata, participants, groupAdmins, isBotAdmin, isAdmin };
                const groupAdminCmds = ['kick', 'promote', 'demote', 'tagall', 'bienvenida'];
                if (isGroup && (cmdCat === 'grupo' || groupAdminCmds.includes(command.name))) {

                    execContext = await resolveGroupContext(true);

                    if (!execContext.isAdmin && !esCreador) {
                        console.log(`⛔ [SEGURIDAD IA] Bloqueado intento de ${pushName} (${userNumber}) sin admin de ejecutar #${command.name}`);
                        return;
                    }
                }

                const userTargetCmds = ['kick', 'promote', 'demote', 'addmod', 'delmod', 'regalar', 'personajes', 'quitar', 'dinero', 'perfil', 'marry', 'addmoney'];
                let injectedMentions = [...explicitMentionsFull];
                if (userTargetCmds.includes(command.name)) {

                    aiArgs = aiArgs.filter(a => !/^@\d{7,16}$/.test(String(a).trim()) || !isBotId(a));
                    const hasExplicitMentionArg = aiArgs.some(a => /^@\d{7,16}$/.test(String(a).trim()));
                    if (injectedMentions.length === 0 && !hasExplicitMentionArg && !asksOwnNatural) {
                        if (detectedTarget?.jid) {
                            injectedMentions.push(detectedTarget.jid);
                        } else if (aiArgs.length > 0) {
                            const resolvedFromArgs = findUserByName(aiArgs.join(' '), execContext.participants, [...botIds, userNumber]);
                            if (resolvedFromArgs?.jid) {
                                injectedMentions.push(resolvedFromArgs.jid);
                            }
                        }
                    }
                }

                if (command.name === 'perfil' && aiArgs.length >= 1) {
                    const validSubs = new Set(['set', 'editar', 'nombre', 'name', 'apodo', 'nick', 'edad', 'age', 'años', 'anos', 'pref', 'preferencia', 'preferencias', 'sexualidad', 'orientacion', 'orientación', 'sex', 'genero', 'género']);
                    const hasSub = aiArgs.some(a => validSubs.has(String(a).toLowerCase()));
                    const hasEditIntent = /\b(cambia\w*|cámbia\w*|pon\w*|registra\w*|ajusta\w*|edita\w*|actualiza\w*|bautiza\w*|fija\w*|establece\w*|asigna\w*)\b/i.test(body);
                    if (!hasSub && hasEditIntent) {
                        const nonMentionIdx = aiArgs.findIndex(a => !/^@\d{7,16}$/.test(String(a).trim()));
                        if (nonMentionIdx !== -1) {
                            let inferredSub = null;
                            if (/\b(apodo|nombre|llamar|bautiza)\b/i.test(body)) inferredSub = 'nombre';
                            else if (/\b(edad|a[ñn]os)\b/i.test(body)) inferredSub = 'edad';
                            else if (/\b(pref|preferencia|orientaci[oó]n|sexualidad)\b/i.test(body)) inferredSub = 'pref';
                            if (inferredSub) {
                                aiArgs = [
                                    ...aiArgs.slice(0, nonMentionIdx),
                                    inferredSub,
                                    ...aiArgs.slice(nonMentionIdx)
                                ];
                            }
                        }
                    }
                }

                if (!msg.message.extendedTextMessage) {
                    msg.message.extendedTextMessage = { contextInfo: {} };
                } else if (!msg.message.extendedTextMessage.contextInfo) {
                    msg.message.extendedTextMessage.contextInfo = {};
                }
                msg.message.extendedTextMessage.contextInfo.mentionedJid = injectedMentions;
                if (isReplyToBot && userTargetCmds.includes(command.name)) {
                    msg.message.extendedTextMessage.contextInfo.participant = injectedMentions[0] || undefined;
                }

                if (command.name === 'tagall' && cleanTagAllArgs !== null) {
                    aiArgs = cleanTagAllArgs;
                }

                console.log(`🤖 [JAMES AUTO-CMD] #${command.name} ${aiArgs.join(' ')} | Solicitado por: ${pushName} | BotAdmin: ${execContext.isBotAdmin}`);

                await command.run(sock, msg, aiArgs, {
                    settings: dbCache.settings,
                    dbCache,
                    saveDb,
                    from,
                    sender,
                    pushName,
                    body,
                    isGroup,
                    esCreador,
                    esMod,
                    isBotAdmin: execContext.isBotAdmin,
                    isAdmin: execContext.isAdmin,
                    groupMetadata: execContext.groupMetadata,
                    participants: execContext.participants,
                    groupAdmins: execContext.groupAdmins,
                    command: command.name,
                    styleText,
                    prefix: '#',
                    startTime
                });
            }
        }
    } catch (e) {
        console.error(`🔴 ERROR JAMES IA:`, e.message);
    }
}
