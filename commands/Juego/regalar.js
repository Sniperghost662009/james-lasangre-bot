import fs from 'fs';
import path from 'path';

const normalizeStr = (str) =>
    String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();

export default {
    name: 'regalar',
    alias: ['give', 'dar', 'gift', 'transferir', 'ceder'],
    category: 'Juego',
    desc: 'Regala uno de tus personajes del gacha a otro usuario.',

    run: async (sock, msg, args, { sender, from, styleText, participants = [], esCreador, prefix = '#' }) => {
        const dbPath = path.join(process.cwd(), 'personajes.json');
        if (!fs.existsSync(dbPath)) {
            return sock.sendMessage(from, { text: styleText('❌ No existe la base de datos de personajes.') }, { quoted: msg });
        }

        const contextInfo = msg.message?.extendedTextMessage?.contextInfo ||
                            msg.message?.imageMessage?.contextInfo ||
                            msg.message?.videoMessage?.contextInfo || {};

        const mentionedJids = contextInfo.mentionedJid || [];
        const quotedParticipant = contextInfo.participant;

        let targetId = mentionedJids[0] || null;

        if (!targetId) {
            const mentionArg = args.find(a => /^@?\d{7,16}$/.test(a.replace(/[^0-9@]/g, '')));
            if (mentionArg) {
                const cleanNum = mentionArg.replace(/\D/g, '');
                const foundInGroup = participants.find(p => {
                    const fields = [p.id, p.lid, p.phoneNumber, p.jid].filter(Boolean).join(' ');
                    return fields.includes(cleanNum);
                });
                targetId = foundInGroup ? foundInGroup.id : `${cleanNum}@lid`;
            } else if (quotedParticipant) {
                targetId = quotedParticipant;
            }
        }

        let charNameInput = args
            .filter(a => !/^@\d+$/.test(a.trim()))
            .join(' ')
            .trim();

        if (!charNameInput && contextInfo.quotedMessage) {
            const quotedMsg = contextInfo.quotedMessage?.ephemeralMessage?.message || contextInfo.quotedMessage;
            const textoRespondido = quotedMsg?.imageMessage?.caption ||
                                    quotedMsg?.conversation ||
                                    quotedMsg?.extendedTextMessage?.text || '';
            const match = textoRespondido.match(/👤[\s\S]*?:\s*([^\n]+)/);
            if (match) {
                charNameInput = match[1].trim();
            }
        }

        if (!targetId || !charNameInput) {
            return sock.sendMessage(from, {
                text: `🎁 *${styleText("SISTEMA DE REGALOS BDN")}*\n\n` +
                      `Debes indicar a quién se lo regalas y el nombre del personaje.\n\n` +
                      `📌 *Formas de uso:*\n` +
                      `• \`${prefix}regalar @usuario NombreDelPersonaje\`\n` +
                      `• Responder al mensaje de alguien con: \`${prefix}regalar NombreDelPersonaje\`\n` +
                      `• O pedirle a James: _"James regálale mi Mbappé a @usuario"_`
            }, { quoted: msg });
        }

        const senderClean = sender.split('@')[0].split(':')[0];
        const targetClean = targetId.split('@')[0].split(':')[0];

        if (senderClean === targetClean) {
            return sock.sendMessage(from, {
                text: `🚬 ${styleText("¿Regalarte algo a ti mismo?")}\nBusca amigos reales, socio.`
            }, { quoted: msg });
        }

        if (participants.length > 0) {
            const foundObj = participants.find(p => {
                const fields = [p.id, p.lid, p.phoneNumber, p.jid].filter(Boolean).join(' ');
                return fields.includes(targetClean);
            });
            if (foundObj) targetId = foundObj.id;
        }

        let personajes = JSON.parse(fs.readFileSync(dbPath, 'utf-8'));
        const searchNorm = normalizeStr(charNameInput);

        const isOwnedBySender = (p) => {
            if (!p.owner) return false;
            const ownerClean = p.owner.split('@')[0].split(':')[0];
            return ownerClean === senderClean;
        };

        let index = personajes.findIndex(p => isOwnedBySender(p) && normalizeStr(p.nombre) === searchNorm);

        if (index === -1) {
            index = personajes.findIndex(p => isOwnedBySender(p) && normalizeStr(p.nombre).includes(searchNorm));
        }

        if (index === -1) {
            index = personajes.findIndex(p => normalizeStr(p.nombre) === searchNorm);
        }
        if (index === -1) {
            index = personajes.findIndex(p => normalizeStr(p.nombre).includes(searchNorm));
        }

        if (index === -1) {
            return sock.sendMessage(from, {
                text: `❌ El personaje *"${charNameInput}"* no existe en los registros.`
            }, { quoted: msg });
        }

        const personaje = personajes[index];

        if (!isOwnedBySender(personaje)) {
            if (esCreador && !personaje.owner) {

            } else if (!personaje.owner) {
                return sock.sendMessage(from, {
                    text: `⚠️ *${personaje.nombre}* está libre. Primero reclámalo antes de andar de generoso.`
                }, { quoted: msg });
            } else {
                const realOwnerClean = personaje.owner.split('@')[0].split(':')[0];
                return sock.sendMessage(from, {
                    text: `🚫 *${styleText("Intento de robo.")}*\n*${personaje.nombre}* no es tuyo, le pertenece a @${realOwnerClean}.`,
                    mentions: [personaje.owner]
                }, { quoted: msg });
            }
        }

        personajes[index].owner = targetId;
        personajes[index].fechaClaim = new Date().toISOString();
        fs.writeFileSync(dbPath, JSON.stringify(personajes, null, 2));

        await sock.sendMessage(from, { react: { text: '🎁', key: msg.key } });

        const textoConfirmacion =
            `🎁 | *${styleText("TRANSFERENCIA COMPLETADA")}* | 🎁\n\n` +
            `👤 *Personaje:* ${personaje.nombre}\n` +
            `💎 *Valor:* ${(Number(personaje.valor) || 0).toLocaleString('en-US')} pts\n` +
            `📤 *De:* @${senderClean}\n` +
            `📥 *Para:* @${targetClean}\n\n` +
            `_Un acto de caridad en medio del vacío._`;

        await sock.sendMessage(from, {
            text: textoConfirmacion,
            mentions: [sender, targetId]
        }, { quoted: msg });
    }
};

