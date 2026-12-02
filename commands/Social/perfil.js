import fs from 'fs';
import path from 'path';
import {
    getCleanId,
    stripDeviceFromJid,
    getLinkedCleanIds,
    resolveParticipantMatch,
    resolveMentionForChat,
    getUserProfile,
    saveProfilesDB,
    getPreferredName,
    getUserRoleLabel,
    findUserByName
} from '../../lib/profiles.js';
import { loadEconomyDB, getUserEconomy } from '../../lib/economy.js';

const formatUserMention = ({ jid, displayName, participants = [], isGroup = true }) => {
    const res = resolveMentionForChat({ jid, participants, isGroup });
    if (res.inChat && res.mentionJid && res.tagClean) {
        return { text: `@${res.tagClean}`, mentionJid: res.mentionJid };
    }
    return { text: `*${displayName || getCleanId(jid) || 'Usuario'}*`, mentionJid: null };
};

export default {
    name: 'perfil',
    alias: ['profile', 'p', 'miperfil', 'apodo', 'setperfil', 'editarperfil'],
    category: 'Social',
    desc: 'Muestra tu perfil (o el de otro usuario) y permite configurar nombre/apodo, edad y preferencia sexual.',

    run: async (sock, msg, args, { sender, from, pushName, body = '', isGroup = String(from || '').endsWith('@g.us'), esCreador = false, styleText, participants = [], prefix = '#', command = 'perfil' }) => {
        const botCleanId = getCleanId(sock.user?.id);
        const botLidClean = getCleanId(sock.user?.lid) || '108895188086826';
        const isBotClean = (c) => Boolean(c) && (c === botCleanId || c === botLidClean || c === '108895188086826');

        const senderJid = stripDeviceFromJid(sender);
        const senderClean = getCleanId(senderJid);
        const senderLinkedSet = new Set(getLinkedCleanIds(senderJid, participants));

        const contextInfo = msg.message?.extendedTextMessage?.contextInfo ||
                            msg.message?.imageMessage?.contextInfo ||
                            msg.message?.videoMessage?.contextInfo || {};

        const mentionedJids = (contextInfo.mentionedJid || [])
            .map(stripDeviceFromJid)
            .filter(jid => !isBotClean(getCleanId(jid)));
        const quotedParticipant = stripDeviceFromJid(contextInfo.participant);
        const quotedClean = getCleanId(quotedParticipant);

        const mentionArg = args.find(a => /^@\d{7,16}$/.test(a.trim()));
        let argMentionJid = null;
        if (mentionArg) {
            const cleanNum = getCleanId(mentionArg);
            if (cleanNum && !isBotClean(cleanNum)) {
                if (senderLinkedSet.has(cleanNum)) {
                    argMentionJid = senderJid;
                } else {
                    const foundInGroup = resolveParticipantMatch(cleanNum, participants);
                    const knownProf = foundInGroup ? null : getUserProfile(cleanNum, null, participants);
                    argMentionJid = foundInGroup?.id
                        ? stripDeviceFromJid(foundInGroup.id)
                        : (knownProf?.jid || `${cleanNum}@lid`);
                }
            }
        }

        const cleanArgs = args.filter(a => !/^@\d{7,16}$/.test(a.trim()));
        const sub = (cleanArgs[0] || '').toLowerCase();
        const restText = cleanArgs.slice(1).join(' ').trim();
        const fullArgsText = cleanArgs.join(' ').trim();

        const asksSelf = /\b(ponme|mi\s+perfil|mi\s+ficha|ficha\s+m[ií]a|perfil\s+m[ií]o|el\s+m[ií]o|la\s+m[ií]a|mi\s+edad|mi\s+nombre|mi\s+apodo|mi\s+preferencia|me\s+llamo)\b/i.test(body);
        let externalTargetJid = mentionedJids[0] || argMentionJid || null;
        if (!externalTargetJid && quotedParticipant && !isBotClean(quotedClean) && !senderLinkedSet.has(quotedClean) && !asksSelf) {
            externalTargetJid = quotedParticipant;
        }
        if (asksSelf && mentionedJids.length === 0 && (!externalTargetJid || senderLinkedSet.has(getCleanId(externalTargetJid)))) {
            externalTargetJid = null;
        }

        const isEditCommand =
            command === 'apodo' ||
            command === 'setperfil' ||
            command === 'editarperfil' ||
            ['set', 'editar', 'nombre', 'name', 'apodo', 'nick', 'edad', 'age', 'años', 'anos', 'pref', 'preferencia', 'preferencias', 'sexualidad', 'orientacion', 'orientación', 'sex', 'genero', 'género'].includes(sub);

        if (isEditCommand && externalTargetJid && !senderLinkedSet.has(getCleanId(externalTargetJid)) && !esCreador) {
            return sock.sendMessage(from, {
                text: `🚫 *${styleText("ACCESO DENEGADO")}*\nSolo el Owner Supremo puede crear o modificar el perfil de otros usuarios.`
            }, { quoted: msg });
        }

        const editTargetJid = (esCreador && externalTargetJid) ? externalTargetJid : senderJid;
        const editTargetLinked = new Set(getLinkedCleanIds(editTargetJid, participants));
        const editingOther = !editTargetLinked.has(senderClean);
        const editMention = formatUserMention({
            jid: editTargetJid,
            displayName: getPreferredName(editTargetJid, editingOther ? null : pushName, participants),
            participants,
            isGroup
        });
        const editMentions = editMention.mentionJid ? [editMention.mentionJid] : [];

        if (command === 'apodo' && fullArgsText) {
            const prof = getUserProfile(editTargetJid, editingOther ? null : pushName, participants);
            prof.name = fullArgsText.slice(0, 35);
            saveProfilesDB();
            return sock.sendMessage(from, {
                text: `🏷️ *${styleText("APODO ACTUALIZADO")}*\n\n` +
                      (editingOther
                          ? `El nombre/apodo de ${editMention.text} ahora es *${prof.name}*.`
                          : `Ahora te llamaré *${prof.name}*, ${editMention.text}.`) +
                      `\nYa puedo identificar a este usuario por ese nombre sin necesidad de etiquetarlo.`,
                mentions: editMentions
            }, { quoted: msg });
        }

        if ((command === 'setperfil' || command === 'editarperfil' || sub === 'set' || sub === 'editar') && (fullArgsText.includes('|') || restText)) {
            const rawData = ['set', 'editar'].includes(sub) ? restText : fullArgsText;
            const parts = rawData.split('|').map(s => s.trim());
            const prof = getUserProfile(editTargetJid, editingOther ? null : pushName, participants);

            if (parts[0]) prof.name = parts[0].slice(0, 35);
            if (parts[1]) prof.age = parts[1].slice(0, 20);
            if (parts[2]) prof.orientation = parts[2].slice(0, 45);
            saveProfilesDB();

            return sock.sendMessage(from, {
                text: `✅ *${styleText("PERFIL ACTUALIZADO")}*\n\n` +
                      `👤 *Usuario:* ${editMention.text}\n` +
                      `🏷️ *Nombre/Apodo:* ${prof.name || 'Sin definir'}\n` +
                      `🎂 *Edad:* ${prof.age || 'Sin definir'}\n` +
                      `💘 *Preferencia sexual:* ${prof.orientation || 'Sin definir'}\n\n` +
                      `_Usa \`${prefix}perfil\` para ver la ficha completa._`,
                mentions: editMentions
            }, { quoted: msg });
        }

        if (['nombre', 'name', 'apodo', 'nick'].includes(sub)) {
            if (!restText) {
                return sock.sendMessage(from, {
                    text: `⚠️ Escribe el nombre o apodo.\n📌 Ejemplo: \`${prefix}perfil nombre ${pushName || 'Ghost'}\``
                }, { quoted: msg });
            }
            const prof = getUserProfile(editTargetJid, editingOther ? null : pushName, participants);
            prof.name = restText.slice(0, 35);
            saveProfilesDB();
            return sock.sendMessage(from, {
                text: `🏷️ *${styleText("NOMBRE REGISTRADO")}*\n\n` +
                      `👤 *Usuario:* ${editMention.text}\n` +
                      `🏷️ *Nombre/Apodo:* *${prof.name}*\n\n` +
                      `_A partir de ahora lo llamaré así y lo reconoceré por ese nombre._`,
                mentions: editMentions
            }, { quoted: msg });
        }

        if (['edad', 'age', 'años', 'anos'].includes(sub)) {
            if (!restText) {
                return sock.sendMessage(from, {
                    text: `⚠️ Escribe la edad.\n📌 Ejemplo: \`${prefix}perfil edad 21\``
                }, { quoted: msg });
            }
            const prof = getUserProfile(editTargetJid, editingOther ? null : pushName, participants);
            prof.age = restText.slice(0, 20);
            saveProfilesDB();
            return sock.sendMessage(from, {
                text: `🎂 *${styleText("EDAD REGISTRADA")}*\n\n` +
                      `👤 *Usuario:* ${editMention.text}\n` +
                      `🎂 *Edad:* *${prof.age}*`,
                mentions: editMentions
            }, { quoted: msg });
        }

        if (['pref', 'preferencia', 'preferencias', 'sexualidad', 'orientacion', 'orientación', 'sex', 'genero', 'género'].includes(sub)) {
            if (!restText) {
                return sock.sendMessage(from, {
                    text: `⚠️ Escribe la preferencia u orientación sexual.\n📌 Ejemplo: \`${prefix}perfil pref Heterosexual\``
                }, { quoted: msg });
            }
            const prof = getUserProfile(editTargetJid, editingOther ? null : pushName, participants);
            prof.orientation = restText.slice(0, 45);
            saveProfilesDB();
            return sock.sendMessage(from, {
                text: `💘 *${styleText("PREFERENCIA REGISTRADA")}*\n\n` +
                      `👤 *Usuario:* ${editMention.text}\n` +
                      `💘 *Preferencia sexual:* *${prof.orientation}*`,
                mentions: editMentions
            }, { quoted: msg });
        }

        let viewTargetJid = externalTargetJid || senderJid;
        if (!externalTargetJid && !asksSelf && fullArgsText) {
            const numTry = fullArgsText.replace(/\D/g, '');
            if (numTry.length >= 7) {
                if (senderLinkedSet.has(numTry)) {
                    viewTargetJid = senderJid;
                } else {
                    const foundInGroup = resolveParticipantMatch(numTry, participants);
                    const knownProf = foundInGroup ? null : getUserProfile(numTry, null, participants);
                    viewTargetJid = foundInGroup?.id
                        ? stripDeviceFromJid(foundInGroup.id)
                        : (knownProf?.jid || `${numTry}@lid`);
                }
            } else {
                const excludeIds = [botCleanId, botLidClean, '108895188086826'];
                const foundByName = findUserByName(fullArgsText, participants, excludeIds);
                if (foundByName) {
                    viewTargetJid = foundByName.jid;
                } else {
                    return sock.sendMessage(from, {
                        text: `❌ No encontré a ningún usuario con el nombre o apodo *"${fullArgsText}"*.\n\n` +
                              `💡 _Si querías cambiar tu propio nombre, escribe:_\n` +
                              `• \`${prefix}perfil nombre ${fullArgsText}\``
                    }, { quoted: msg });
                }
            }
        }

        const viewTargetLinked = new Set(getLinkedCleanIds(viewTargetJid, participants));
        const isSelf = viewTargetLinked.has(senderClean);
        const prof = getUserProfile(viewTargetJid, isSelf ? pushName : null, participants);
        saveProfilesDB();

        const targetMatchedParticipant = resolveParticipantMatch(viewTargetJid, participants);
        const targetIsGroupAdmin = Boolean(
            targetMatchedParticipant &&
            (targetMatchedParticipant.admin === 'admin' || targetMatchedParticipant.admin === 'superadmin' || Boolean(targetMatchedParticipant.admin))
        );

        let rolTexto = getUserRoleLabel({ jid: prof?.jid || viewTargetJid, isGroupAdmin: targetIsGroupAdmin });
        if (rolTexto === '👤 Usuario Mortal') {
            for (const linkedId of viewTargetLinked) {
                const candidateRole = getUserRoleLabel({ jid: `${linkedId}@lid`, isGroupAdmin: targetIsGroupAdmin });
                if (candidateRole !== '👤 Usuario Mortal') {
                    rolTexto = candidateRole;
                    break;
                }
            }
        }

        const displayName = getPreferredName(viewTargetJid, isSelf ? pushName : null, participants);
        const targetMention = formatUserMention({
            jid: targetMatchedParticipant?.id || prof?.jid || viewTargetJid,
            displayName,
            participants,
            isGroup
        });

        const mentionsSet = new Set();
        if (targetMention.mentionJid) mentionsSet.add(targetMention.mentionJid);

        let estadoCivil = '💔 Soltero/a';
        if (prof?.partner) {
            const partnerClean = getCleanId(prof.partner);
            const partnerJid = prof.partner.includes('@') ? stripDeviceFromJid(prof.partner) : `${partnerClean}@lid`;
            const partnerName = getPreferredName(partnerJid, null, participants);
            const partnerMention = formatUserMention({
                jid: partnerJid,
                displayName: partnerName,
                participants,
                isGroup
            });
            if (partnerMention.mentionJid) mentionsSet.add(partnerMention.mentionJid);

            const diasCasados = prof.marriedSince
                ? Math.max(0, Math.floor((Date.now() - prof.marriedSince) / (1000 * 60 * 60 * 24)))
                : 0;
            const tiempoTexto = diasCasados === 0 ? 'hoy' : `hace ${diasCasados} día(s)`;
            estadoCivil = partnerMention.mentionJid
                ? `💍 Casado/a con *${partnerName}* (${partnerMention.text}) — _${tiempoTexto}_`
                : `💍 Casado/a con *${partnerName}* — _${tiempoTexto}_`;
        }

        let charsCount = 0;
        let charsValue = 0;
        const dbPath = path.join(process.cwd(), 'personajes.json');
        if (fs.existsSync(dbPath)) {
            try {
                const chars = JSON.parse(fs.readFileSync(dbPath, 'utf-8'));
                for (const c of chars) {
                    if (c.owner && viewTargetLinked.has(getCleanId(c.owner))) {
                        charsCount++;
                        charsValue += Number(c.valor) || 0;
                    }
                }
            } catch {}
        }

        const econDb = loadEconomyDB();
        const existingEconKey = Array.from(viewTargetLinked).find(id => econDb[id]);
        const econUser = existingEconKey
            ? getUserEconomy(econDb, existingEconKey)
            : getUserEconomy(econDb, prof?.jid || viewTargetJid);

        let ficha = `🪪 | *${styleText("EXPEDIENTE PERSONAL BDN")}* | 🪪\n\n`;
        ficha += `👤 *Usuario:* ${targetMention.text}\n`;
        ficha += `🏷️ *Nombre / Apodo:* ${prof?.name ? `${prof.name} ✅` : `${displayName} _(sin fijar)_`}\n`;
        ficha += `🎖️ *Rango:* ${rolTexto}\n`;
        ficha += `🎂 *Edad:* ${prof?.age || 'Sin especificar'}\n`;
        ficha += `💘 *Preferencia sexual:* ${prof?.orientation || 'Sin especificar'}\n`;
        ficha += `💍 *Estado civil:* ${estadoCivil}\n`;
        ficha += `────────────────────────\n`;
        ficha += `🪙 *Monedas:* ${(econUser.coins || 0).toLocaleString('en-US')}\n`;
        ficha += `🃏 *Personajes:* ${charsCount} (${charsValue.toLocaleString('en-US')} pts)\n`;

        if (isSelf) {
            ficha += `────────────────────────\n`;
            ficha += `⚙️ *Personaliza tu perfil:*\n`;
            ficha += `• \`${prefix}perfil nombre TuApodo\`\n`;
            ficha += `• \`${prefix}perfil edad 21\`\n`;
            ficha += `• \`${prefix}perfil pref Heterosexual\`\n`;
            ficha += `• \`${prefix}marry @usuario\` _(para casarte)_`;
        }

        await sock.sendMessage(from, { react: { text: '🪪', key: msg.key } });
        const mentions = Array.from(mentionsSet);
        await sock.sendMessage(from, mentions.length > 0 ? { text: ficha, mentions } : { text: ficha }, { quoted: msg });
    }
};

