import fs from 'fs';
import path from 'path';

const normalizeStr = (str) =>
    String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();

export default {
    name: 'quitar',
    alias: ['quitarc', 'quitarpersonajes', 'quitarpersonaje', 'unchar', 'liberar', 'resetgacha', 'expropiar'],
    category: 'Owner',
    desc: 'Quita personajes a un usuario, por nombre de personaje o a todos (Solo Owner).',

    run: async (sock, msg, args, { esCreador, from, styleText, participants = [], prefix = '#' }) => {

        if (!esCreador) {
            return sock.sendMessage(from, {
                text: `🚫 ${styleText("Acceso denegado.")}\nSolo el Creador Supremo puede expropiar personajes.`
            }, { quoted: msg });
        }

        const dbPath = path.join(process.cwd(), 'personajes.json');
        if (!fs.existsSync(dbPath)) {
            return sock.sendMessage(from, { text: styleText('❌ No existe la base de datos de personajes.') }, { quoted: msg });
        }

        const getCleanId = (jid) => String(jid || '').split('@')[0].split(':')[0];
        const botCleanId = getCleanId(sock.user?.id);
        const botLidClean = getCleanId(sock.user?.lid) || '108895188086826';

        const contextInfo = msg.message?.extendedTextMessage?.contextInfo ||
                            msg.message?.imageMessage?.contextInfo ||
                            msg.message?.videoMessage?.contextInfo || {};

        const mentionedJids = (contextInfo.mentionedJid || []).filter(jid => {
            const c = getCleanId(jid);
            return c !== botCleanId && c !== botLidClean;
        });

        const quotedParticipant = contextInfo.participant;
        const quotedClean = getCleanId(quotedParticipant);
        const rawQuoted = contextInfo.quotedMessage;
        const quotedMsg = rawQuoted?.ephemeralMessage?.message ||
                          rawQuoted?.viewOnceMessage?.message ||
                          rawQuoted?.viewOnceMessageV2?.message ||
                          rawQuoted;
        const textoRespondido = quotedMsg?.imageMessage?.caption ||
                                quotedMsg?.conversation ||
                                quotedMsg?.extendedTextMessage?.text || '';

        const rawInput = args.join(' ').trim();
        const cleanInputNoMentions = args
            .filter(a => !/^@\d+$/.test(a.trim()))
            .join(' ')
            .trim();

        let personajes = JSON.parse(fs.readFileSync(dbPath, 'utf-8'));

        if (['todos', 'todo', 'all', 'global', 'reset'].includes(normalizeStr(rawInput))) {
            let liberados = 0;
            for (const p of personajes) {
                if (p.owner) {
                    p.owner = null;
                    delete p.fechaClaim;
                    liberados++;
                }
            }
            global.gachaReservations?.clear();
            fs.writeFileSync(dbPath, JSON.stringify(personajes, null, 2));

            await sock.sendMessage(from, { react: { text: '💀', key: msg.key } });
            return sock.sendMessage(from, {
                text: `💀 | *${styleText("PURGA GLOBAL COMPLETADA")}* | 💀\n\n` +
                      `🔓 *Personajes liberados:* ${liberados}\n` +
                      `📦 *Total en base de datos:* ${personajes.length}\n\n` +
                      `_Todos han quedado en la ruina. Sus personajes vuelven a ser libres._`
            }, { quoted: msg });
        }

        let targetJid = mentionedJids[0] || null;
        if (!targetJid) {
            const mentionArg = args.find(a => /^@?\d{7,16}$/.test(a.replace(/[^0-9@]/g, '')));
            if (mentionArg) {
                const cleanNum = mentionArg.replace(/\D/g, '');
                const foundInGroup = participants.find(p => {
                    const fields = [p.id, p.lid, p.phoneNumber, p.jid].filter(Boolean).join(' ');
                    return fields.includes(cleanNum);
                });
                targetJid = foundInGroup ? foundInGroup.id : `${cleanNum}@lid`;
            } else if (quotedParticipant && quotedClean !== botCleanId && quotedClean !== botLidClean && !textoRespondido.includes('GACHA')) {
                targetJid = quotedParticipant;
            }
        }

        let charNameInput = cleanInputNoMentions;
        if (!charNameInput && textoRespondido.includes('GACHA')) {
            const match = textoRespondido.match(/👤[\s\S]*?:\s*([^\n]+)/);
            if (match) charNameInput = match[1].trim();
        }

        if (targetJid && !charNameInput) {
            const targetClean = getCleanId(targetJid);
            const quitados = [];

            for (const p of personajes) {
                if (p.owner && getCleanId(p.owner) === targetClean) {
                    quitados.push(p.nombre);
                    p.owner = null;
                    delete p.fechaClaim;
                }
            }

            if (quitados.length === 0) {
                return sock.sendMessage(from, {
                    text: `⚠️ @${targetClean} no tiene ningún personaje que quitarle.`,
                    mentions: [targetJid]
                }, { quoted: msg });
            }

            fs.writeFileSync(dbPath, JSON.stringify(personajes, null, 2));
            await sock.sendMessage(from, { react: { text: '🔨', key: msg.key } });

            return sock.sendMessage(from, {
                text: `🔨 | *${styleText("EXPROPIACIÓN COMPLETADA")}* | 🔨\n\n` +
                      `👤 *Usuario:* @${targetClean}\n` +
                      `🔓 *Personajes quitados (${quitados.length}):*\n` +
                      `• ${quitados.join('\n• ')}\n\n` +
                      `_Todos sus personajes ahora están libres de nuevo._`,
                mentions: [targetJid]
            }, { quoted: msg });
        }

        if (charNameInput) {
            const searchNorm = normalizeStr(charNameInput);

            let index = personajes.findIndex(p => p.owner && normalizeStr(p.nombre) === searchNorm);
            if (index === -1) index = personajes.findIndex(p => normalizeStr(p.nombre) === searchNorm);
            if (index === -1) index = personajes.findIndex(p => p.owner && normalizeStr(p.nombre).includes(searchNorm));
            if (index === -1) index = personajes.findIndex(p => normalizeStr(p.nombre).includes(searchNorm));

            if (index === -1) {
                return sock.sendMessage(from, {
                    text: `❌ No encontré ningún personaje llamado *"${charNameInput}"*.`
                }, { quoted: msg });
            }

            const p = personajes[index];
            if (!p.owner) {
                return sock.sendMessage(from, {
                    text: `ℹ️ *${p.nombre}* ya está libre (no tiene dueño).`
                }, { quoted: msg });
            }

            const prevOwner = p.owner;
            const prevOwnerClean = getCleanId(prevOwner);
            p.owner = null;
            delete p.fechaClaim;
            global.gachaReservations?.delete(p.nombre.toLowerCase().trim());

            fs.writeFileSync(dbPath, JSON.stringify(personajes, null, 2));
            await sock.sendMessage(from, { react: { text: '🔓', key: msg.key } });

            return sock.sendMessage(from, {
                text: `🔓 | *${styleText("PERSONAJE LIBERADO")}* | 🔓\n\n` +
                      `🃏 *Personaje:* ${p.nombre}\n` +
                      `💎 *Valor:* ${(Number(p.valor) || 0).toLocaleString('en-US')} pts\n` +
                      `👤 *Ex-dueño:* @${prevOwnerClean}\n\n` +
                      `_Ha vuelto al catálogo como personaje libre._`,
                mentions: [prevOwner]
            }, { quoted: msg });
        }

        return sock.sendMessage(from, {
            text: `⚖️ *${styleText("EXPROPIADOR DE PERSONAJES (OWNER)")}*\n\n` +
                  `📌 *Modos de uso:*\n` +
                  `1️⃣ *Quitar a un usuario:* \`${prefix}quitar @usuario\` (o respondiendo a su mensaje)\n` +
                  `2️⃣ *Quitar por nombre:* \`${prefix}quitar NombreDelPersonaje\`\n` +
                  `3️⃣ *Quitar a todos:* \`${prefix}quitar todos\``
        }, { quoted: msg });
    }
};

