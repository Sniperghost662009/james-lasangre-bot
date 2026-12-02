export default {
    name: 'afk',
    alias: ['away', 'ocupado', 'voyme'],
    category: 'Herramientas',
    desc: 'Te marca como ausente y avisa a quien te mencione.',

    run: async (sock, msg, args, { sender, from, styleText, dbCache, saveDb }) => {

        const reason = args.join(" ") || "Sin razón especificada (Misterioso el asunto)";

        if (!dbCache.afk) dbCache.afk = {};

        dbCache.afk[sender] = {
            reason: reason,
            time: Date.now()
        };

        if (typeof saveDb === 'function') saveDb('afk');

        await sock.sendMessage(from, {
            text: `😴 *AFK ACTIVADO*\n\nTe has ido a la dimensión desconocida.\n📝 *Razón:* ${styleText(reason)}\n\n_Avisaré a quien te etiquete que no estás._`
        }, { quoted: msg });
    }
};
