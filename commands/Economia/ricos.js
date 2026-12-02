import { loadEconomyDB, getCleanUserId } from '../../lib/economy.js';

export default {
    name: 'ricos',
    alias: ['millonarios', 'topdinero', 'topmonedas', 'forbes', 'topeconomia'],
    category: 'Economia',
    desc: 'Muestra la tabla con los usuarios más millonarios de la economía.',

    run: async (sock, msg, args, { sender, from, styleText }) => {
        const db = loadEconomyDB();
        const now = Date.now();
        const STREAK_EXPIRE = 48 * 60 * 60 * 1000;

        const usersList = Object.values(db)
            .filter(u => u && typeof u === 'object' && (Number(u.coins) || 0) > 0)
            .map(u => {
                const cleanId = u.cleanId || getCleanUserId(u.jid);
                const jid = u.jid && u.jid.includes('@') ? u.jid : `${cleanId}@lid`;
                const streakViva = u.lastDaily && (now - u.lastDaily <= STREAK_EXPIRE) ? (u.streak || 0) : 0;
                return {
                    jid,
                    cleanId,
                    coins: Number(u.coins) || 0,
                    streak: streakViva,
                    tasksDone: Number(u.tasksDone) || 0
                };
            })
            .sort((a, b) => (b.coins - a.coins) || (b.streak - a.streak));

        if (usersList.length === 0) {
            return sock.sendMessage(from, {
                text: `📉 *${styleText("TODOS ESTÁN EN QUIEBRA")}*\nNadie tiene ni una moneda todavía. Usa \`#tarea\` o \`#diario\` para empezar a amasar fortuna.`
            }, { quoted: msg });
        }

        const top10 = usersList.slice(0, 10);
        const medals = ['🥇', '🥈', '🥉', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
        const mentions = [];
        const totalEnCirculacion = usersList.reduce((acc, u) => acc + u.coins, 0);

        let tabla = `🎩 | *${styleText("LISTA FORBES: MÁS MILLONARIOS")}* | 💸\n`;
        tabla += `────────────────────────\n\n`;

        top10.forEach((u, idx) => {
            const medal = medals[idx] || `*${idx + 1}.*`;
            mentions.push(u.jid);
            tabla += `${medal} @${u.cleanId}\n`;
            tabla += `   🪙 *Fortuna:* ${u.coins.toLocaleString('en-US')} monedas\n`;
            tabla += `   🔥 *Racha:* ${u.streak > 0 ? `Día ${u.streak}` : '0'} | 🧹 *Chambas:* ${u.tasksDone}\n\n`;
        });

        const senderClean = getCleanUserId(sender);
        const myRank = usersList.findIndex(u => u.cleanId === senderClean);

        tabla += `────────────────────────\n`;
        if (myRank !== -1) {
            const me = usersList[myRank];
            tabla += `👤 *Tu posición:* #${myRank + 1} de ${usersList.length} (${me.coins.toLocaleString('en-US')} 🪙)\n`;
        } else {
            tabla += `👤 *Tu posición:* En bancarrota (0 🪙)\n`;
        }
        tabla += `🏦 *Dinero en circulación:* ${totalEnCirculacion.toLocaleString('en-US')} monedas`;

        await sock.sendMessage(from, { react: { text: '🎩', key: msg.key } });
        await sock.sendMessage(from, {
            text: tabla,
            mentions
        }, { quoted: msg });
    }
};

