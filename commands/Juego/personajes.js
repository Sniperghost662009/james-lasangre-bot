import fs from 'fs';
import path from 'path';
import { findUserByName } from '../../lib/profiles.js';

export default {
    name: 'personajes',
    alias: ['mispersonajes', 'harem', 'inv', 'inventario', 'coleccion', 'chars', 'waifus', 'cartas'],
    category: 'Juego',
    desc: 'Muestra tu colección de personajes reclamados y su valor total.',

    run: async (sock, msg, args, { sender, from, body = '', styleText, participants = [], prefix = '#', dbCache }) => {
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
        const asksOwn = /\b(mis|mi\s+colecci[oó]n|mi\s+inventario|mi\s+harem|tengo)\b/i.test(body);

        let targetJid = sender;

        if (mentionedJids.length > 0) {
            targetJid = mentionedJids[0];
        } else {
            const mentionArg = args.find(a => /^@?\d{7,16}$/.test(a.replace(/[^0-9@]/g, '')));
            if (mentionArg) {
                const cleanNum = mentionArg.replace(/\D/g, '');
                const foundInGroup = participants.find(p => {
                    const fields = [p.id, p.lid, p.phoneNumber, p.jid].filter(Boolean).join(' ');
                    return fields.includes(cleanNum);
                });
                targetJid = foundInGroup ? foundInGroup.id : `${cleanNum}@lid`;
            } else if (args.length > 0) {
                const byName = findUserByName(args.join(' '), participants, [botCleanId, botLidClean]);
                if (byName) targetJid = byName.jid;
            } else if (quotedParticipant && quotedClean !== botCleanId && quotedClean !== botLidClean && !asksOwn) {
                targetJid = quotedParticipant;
            }
        }

        const targetClean = getCleanId(targetJid);
        const senderClean = getCleanId(sender);
        const isSelf = targetClean === senderClean;

        const personajes = JSON.parse(fs.readFileSync(dbPath, 'utf-8'));

        const misPersonajes = personajes
            .filter(p => p.owner && getCleanId(p.owner) === targetClean)
            .sort((a, b) => (Number(b.valor) || 0) - (Number(a.valor) || 0));

        if (misPersonajes.length === 0) {
            const msgVacio = isSelf
                ? `🃏 *${styleText("INVENTARIO VACÍO")}*\n\nNo tienes ni un solo personaje reclamado, @${targetClean}.\n_Usa \`${prefix}rp\` para invocar uno y \`${prefix}c\` para reclamarlo._`
                : `🃏 *${styleText("INVENTARIO VACÍO")}*\n\n@${targetClean} no tiene ningún personaje en su colección.`;

            return sock.sendMessage(from, {
                text: msgVacio,
                mentions: [targetJid]
            }, { quoted: msg });
        }

        const valorPersonajes = misPersonajes.reduce((acc, p) => acc + (Number(p.valor) || 0), 0);

        let texto = `🃏 | *${styleText("COLECCIÓN DE PERSONAJES")}* | 🃏\n\n`;
        texto += `👤 *Dueño:* @${targetClean}\n`;
        texto += `📦 *Personajes:* ${misPersonajes.length}\n`;
        texto += `💎 *Valor de colección:* ${valorPersonajes.toLocaleString('en-US')} pts\n`;
        texto += `────────────────────────\n\n`;

        misPersonajes.forEach((p, idx) => {
            const val = (Number(p.valor) || 0).toLocaleString('en-US');
            texto += `*${idx + 1}.* ${p.nombre} — _💎 ${val} pts_\n`;
        });

        texto += `\n────────────────────────\n`;
        texto += `_Usa \`${prefix}regalar @usuario Nombre\` si quieres ceder alguno._`;

        await sock.sendMessage(from, { react: { text: '🃏', key: msg.key } });
        await sock.sendMessage(from, {
            text: texto,
            mentions: [targetJid]
        }, { quoted: msg });
    }
};

