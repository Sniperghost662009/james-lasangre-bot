import { findUserByName } from '../../lib/profiles.js';

export default {
    name: 'kick',
    alias: ['ban', 'echar', 'sacar', 'largate'],
    category: 'Grupo',
    desc: 'Saca a la basura del grupo.',

    run: async (sock, msg, args, { isGroup, isBotAdmin, isAdmin, participants, from, styleText }) => {

        if (!isGroup) return sock.sendMessage(from, { text: `⚠️ ${styleText("Solo en grupos.")}` }, { quoted: msg });
        if (!isBotAdmin) return sock.sendMessage(from, { text: `⛔ ${styleText("No soy Admin.")}\nDame la corona primero.` }, { quoted: msg });
        if (!isAdmin) return sock.sendMessage(from, { text: `🚫 ${styleText("No tienes rango.")}\nSolo admins.` }, { quoted: msg });

        let targetId = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0] ||
                       msg.message?.extendedTextMessage?.contextInfo?.participant;

        const matchParticipant = (p, cleanNum) => {
            const fields = [p.id, p.lid, p.phoneNumber, p.jid].filter(Boolean).join(' ');
            return fields.includes(cleanNum);
        };

        if (!targetId && args.length > 0) {
            const numLimpio = args[0].replace(/[^0-9]/g, '');
            if (numLimpio.length >= 7) {
                const found = participants.find(p => matchParticipant(p, numLimpio));
                if (found) targetId = found.id;
            }
            if (!targetId) {
                const byName = findUserByName(args.join(' '), participants);
                if (byName) targetId = byName.jid;
            }
        }

        if (!targetId) return sock.sendMessage(from, { text: `⚠️ ${styleText("Etiqueta a alguien.")}` }, { quoted: msg });

        const targetClean = targetId.split('@')[0].split(':')[0];
        const targetObj = participants.find(p => matchParticipant(p, targetClean));

        if (!targetObj) return sock.sendMessage(from, { text: styleText('❌ Ese usuario no está aquí.') }, { quoted: msg });

        const myNumber = sock.user.id.split(':')[0].split('@')[0];
        const targetNumber = targetObj.id.split(':')[0].split('@')[0];
        const owners = global.owner.map(o => o[0]);

        if (owners.includes(targetNumber) || targetNumber === myNumber) {
            return sock.sendMessage(from, { text: `🛡️ ${styleText("Inmune.")}\nNo puedo tocar a la élite.` }, { quoted: msg });
        }

        await sock.groupParticipantsUpdate(from, [targetObj.id], 'remove');
        if (global.metadataCache) delete global.metadataCache[from];
        await sock.sendMessage(from, { text: `👋 ${styleText("Adiós popó.")}` }, { quoted: msg });
    }
};
