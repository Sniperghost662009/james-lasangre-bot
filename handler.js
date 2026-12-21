import path from 'path';
import { getCleanId, stripDeviceFromJid, resolveParticipantMatch, resolveMentionForChat, getUserProfile, getPreferredName, detectUserInNaturalText, findUserByName } from './lib/profiles.js';
import { patchAudioStickerProto, unwrapAudioStickerContent } from './lib/audio_sticker.js';
import { getStore, setStore, readJsonSafe } from './lib/sqlite.js';
import { loadEconomyDB, saveEconomyDB, getUserEconomy } from './lib/economy.js';
import { extractTagAllDirective, applyIntentFallbacks } from './lib/intent_router.js';
import { runJamesAgent } from './lib/ai_agent.js';

export { extractTagAllDirective };

patchAudioStickerProto();

const styleText = (text) => {
    return text.split('').map(char => {
        const c = char.charCodeAt(0);
        if (c >= 97 && c <= 122) return String.fromCodePoint(c + 120361);
        if (c >= 65 && c <= 90) return String.fromCodePoint(c + 120367);
        if (c >= 48 && c <= 57) return String.fromCodePoint(c + 120774);
        return char;
    }).join('');
};

const SETTINGS_JSON_PATH = path.join(process.cwd(), 'settings.json');

const dbCache = {
    settings: {},
    juegos: {},
    afk: {}
};

const loadAllDbs = () => {
    for (const key of Object.keys(dbCache)) {
        const fallback = key === 'settings' ? readJsonSafe(SETTINGS_JSON_PATH, {}) : {};
        dbCache[key] = getStore(key, fallback);
    }
};
loadAllDbs();

const saveTimeouts = {};
const saveDb = (key, { immediate = false } = {}) => {
    if (!(key in dbCache)) return;
    if (saveTimeouts[key]) {
        clearTimeout(saveTimeouts[key]);
        delete saveTimeouts[key];
    }

    const persist = () => {
        try {
            setStore(key, dbCache[key]);
        } catch (e) {
            console.error(`Error guardando en SQLite la DB ${key}:`, e);
        }
    };

    if (immediate) {
        persist();
        return;
    }

    saveTimeouts[key] = setTimeout(() => {
        delete saveTimeouts[key];
        persist();
    }, 3000);
};

export function flushPendingDbs() {
    for (const key of Object.keys(saveTimeouts)) {
        clearTimeout(saveTimeouts[key]);
        delete saveTimeouts[key];
        try {
            setStore(key, dbCache[key]);
        } catch (e) {
            console.error(`Error haciendo flush en SQLite de ${key}:`, e);
        }
    }
}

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
                const econDb = loadEconomyDB();
                const econUser = getUserEconomy(econDb, sender);
                econUser.coins += Number(juegoActivo.recompensa) || 0;
                saveEconomyDB(econDb);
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
    const esCreador = safeOwners.some(o => String(o[0]) === String(userNumber));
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

        let cleanTagAllArgs;
        ({ reply, command: aiCmdName, args: aiArgs, cleanTagAllArgs } = applyIntentFallbacks({
            body,
            reply,
            aiCmdName,
            aiArgs,
            isGroup,
            isAdmin,
            esCreador,
            otherMentions,
            otherMentionsFull,
            quotedSender,
            quotedSenderNumber,
            isBotId,
            tagAllDirective
        }));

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
