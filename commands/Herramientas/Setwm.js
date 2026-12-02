import { saveDatabase } from '../../lib/database.js';

export default {
    name: 'setwm',
    alias: ['wm', 'take', 'marca'],
    category: 'Herramientas',
    desc: 'Ponle tu nombre a los stickers. Pura vanidad humana.',

    run: async (sock, msg, args, { styleText, sender }) => {
        const text = args.join(" ");
        const [packname, author] = text.split('|');

        if (!packname || !author) {
            return sock.sendMessage(msg.key.remoteJid, {
                text: `🚬 ${styleText("¿Eres idiota o practicas?")}\n\n` +
                      `Necesito que separes las cosas con una barra vertical (|).\n` +
                      `No es física nuclear, socio.\n\n` +
                      `*Uso correcto:* \`#setwm Texto Arriba | Texto Abajo\`\n` +
                      `_Ejemplo: #setwm Robado por | El más guapo_`
            }, { quoted: msg });
        }

        if (!global.db.users) global.db.users = {};
        if (!global.db.users[sender]) global.db.users[sender] = {};

        global.db.users[sender].packname = packname.trim();
        global.db.users[sender].author = author.trim();

        saveDatabase('users');

        await sock.sendMessage(msg.key.remoteJid, {
            text: `🔥 *GANADO MARCADO*\n\n` +
                  `📦 *Pack:* ${packname.trim()}\n` +
                  `👤 *Autor:* ${author.trim()}\n\n` +
                  `_Listo. Has inmortalizado tu nombre en un sticker que nadie va a ver en dos semanas. Felicidades por tu irrelevancia._`
        }, { quoted: msg });
    }
};
