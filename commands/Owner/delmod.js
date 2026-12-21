import { saveDatabase } from '../../lib/database.js';

export default {
    name: 'delmod',
    alias: ['unmod', 'quitarmod'],
    category: 'Owner',
    desc: 'Arranca la placa del pecho de un moderador (Solo Sheriff).',

    run: async (sock, msg, args, { esCreador, styleText, from }) => {

        if (!esCreador) {
            return sock.sendMessage(from, {
                text: `⭐ ${styleText("Tienes grande el ano.")}\nSolo Snipe tiene autoridad para despedir a los ayudantes.`
            }, { quoted: msg });
        }

        const mentioned = msg.message.extendedTextMessage?.contextInfo?.mentionedJid || [];
        const rawDigits = args[0] ? args[0].replace(/\D/g, '') : '';
        const target = mentioned[0] || (rawDigits.length >= 7 ? `${rawDigits}@s.whatsapp.net` : null);

        if (!target) {
            return sock.sendMessage(from, {
                text: `⚠️ ${styleText("¿A quién despido?")}\nNo puedo degradar al aire. Menciona a alguien.`
            }, { quoted: msg });
        }

        if (!global.db.mods || !global.db.mods.includes(target)) {
            return sock.sendMessage(from, {
                text: `🚬 ${styleText("Error burocrático.")}\nEse sujeto ya es un simple pendejo. No tiene rango que quitarle.`
            }, { quoted: msg });
        }

        global.db.mods = global.db.mods.filter(m => m !== target);
        saveDatabase('mods');

        await sock.sendMessage(from, {
            text: `💔 *BAJA DISCIPLINARIA*\n\n` +
                  `👤 @${target.split('@')[0]} ha sido degradado a la fuerza.\n` +
                  `_Ahora eres puto._`,
            mentions: [target]
        }, { quoted: msg });
    }
};
