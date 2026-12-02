export default {
    name: 'bienvenida',
    alias: ['welcome', 'despedida', 'setwelcome', 'setbye'],
    category: 'Grupo',
    desc: 'Administra la hipocresía social del grupo (bienvenidas y despedidas).',

    run: async (sock, msg, args, { isGroup, isAdmin, esCreador, dbCache, saveDb, from, prefix, body }) => {

        if (!isGroup) return sock.sendMessage(from, { text: '❌ El vacío de tu chat privado no requiere bienvenidas.' }, { quoted: msg });
        if (!isAdmin && !esCreador) return sock.sendMessage(from, { text: '❌ Privilegios insuficientes. Vuelve cuando seas administrador.' }, { quoted: msg });

        if (!dbCache.settings[from]) {
            dbCache.settings[from] = { welcome: false, welcomeText: '', byeText: '' };
        }
        const groupSet = dbCache.settings[from];

        const action = args[0] ? args[0].toLowerCase() : '';

        let customText = '';
        if (args.length > 1) {

            const escapeRegExp = (string) => string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const regex = new RegExp(`^\\s*\\S+\\s+${escapeRegExp(action)}\\s+`, 'i');
            customText = body.replace(regex, '');
        }

        const uso = `*Manual de supervivencia:*\n\n` +
                    `▫️ \`${prefix}bienvenida on\` (Activa)\n` +
                    `▫️ \`${prefix}bienvenida off\` (Desactiva)\n` +
                    `▫️ \`${prefix}bienvenida textoin @usuario bienvenido al infierno\` (Cambia texto)\n` +
                    `▫️ \`${prefix}bienvenida textout @usuario finalmente escapó\` (Cambia texto)\n\n` +
                    `> _Nota: Usa "@usuario" en el texto para que el bot mencione a la víctima._`;

        switch (action) {
            case 'on':
                groupSet.welcome = true;
                saveDb('settings');
                return sock.sendMessage(from, { text: '✅ Bienvenidas y despedidas activadas. Que comience la farsa.' }, { quoted: msg });

            case 'off':
                groupSet.welcome = false;
                saveDb('settings');
                return sock.sendMessage(from, { text: '🚫 Función desactivada. El silencio vuelve a reinar.' }, { quoted: msg });

            case 'textoin':
                if (!customText) return sock.sendMessage(from, { text: `❌ Te faltó poner el texto.\nEjemplo: \`${prefix}bienvenida textoin Hola @usuario\`` }, { quoted: msg });
                groupSet.welcomeText = customText;
                saveDb('settings');

                return sock.sendMessage(from, { text: `✅ Texto de bienvenida actualizado.\n\nPrevisualización:\n${customText}` }, { quoted: msg });

            case 'textout':
                if (!customText) return sock.sendMessage(from, { text: `❌ Te faltó poner el texto.\nEjemplo: \`${prefix}bienvenida textout Adiós @usuario\`` }, { quoted: msg });
                groupSet.byeText = customText;
                saveDb('settings');
                return sock.sendMessage(from, { text: `✅ Texto de despedida actualizado.\n\nPrevisualización:\n${customText}` }, { quoted: msg });

            default:
                return sock.sendMessage(from, { text: uso }, { quoted: msg });
        }
    }
};
