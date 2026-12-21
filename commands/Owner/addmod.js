import { saveDatabase } from '../../lib/database.js';

export default {
    name: 'addmod',
    alias: ['moderador', 'newmod'],
    category: 'Owner',
    desc: 'Hacer Moderador a un usuario.',

    run: async (sock, msg, args, { esCreador, styleText, from }) => {

        if (!esCreador) {
            return sock.sendMessage(from, {
                text: `⭐ ${styleText("No.")}\nSolo Snipe reparte mods.`
            }, { quoted: msg });
        }

        const mentioned = msg.message.extendedTextMessage?.contextInfo?.mentionedJid || [];
        const rawDigits = args[0] ? args[0].replace(/\D/g, '') : '';
        const target = mentioned[0] || (rawDigits.length >= 7 ? `${rawDigits}@s.whatsapp.net` : null);

        if (!target) {
            return sock.sendMessage(from, {
                text: `⚠️ ${styleText("Menciona a alguien.")}\nNo puedo darle una placa al aire.\nEj: *#addmod @usuario*`
            }, { quoted: msg });
        }

        if (!global.db.mods) global.db.mods = [];

        if (global.db.mods.includes(target)) {
            return sock.sendMessage(from, {
                text: `🚬 ${styleText("Ya trabaja para mí.")}\nEse usuario ya tiene placa de moderador.`
            }, { quoted: msg });
        }

        global.db.mods.push(target);
        saveDatabase('mods');

        await sock.sendMessage(from, {
            text: `⭐ *NUEVO PENDEJO RECLUTADO*\n\n` +
                  `👤 *Sujeto:* @${target.split('@')[0]}\n` +
                  `🔫 *Estado:* Pendejo y corrupto.\n\n` +
                  `_Ahora eres parte del sistema corrupto. Tienes permiso para usar comandos de staff. No me hagas arrepentirme._`,
            mentions: [target]
        }, { quoted: msg });
    }
};
