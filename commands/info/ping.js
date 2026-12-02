export default {
    name: 'ping',
    alias: ['p'],
    category: 'info',
    desc: 'Muestra la velocidad interna del bot y la latencia con WhatsApp.',
    run: async (sock, msg, args, { from, styleText, startTime }) => {

        const internalMs = startTime ? (performance.now() - startTime).toFixed(2) : '1.00';

        const netStart = performance.now();
        await sock.sendMessage(from, { react: { text: "⚡", key: msg.key } });
        const waPing = Math.round(performance.now() - netStart);

        await sock.sendMessage(from, {
            text: `🚀 *ESTADO DE LATENCIA*\n\n` +
                  `⚡ *Velocidad del Bot:* ${internalMs} ms\n` +
                  `🌐 *Conexión WhatsApp:* ${waPing} ms\n\n` +
                  `_Sin drama, solo velocidad._`
        }, { quoted: msg });
    }
};
