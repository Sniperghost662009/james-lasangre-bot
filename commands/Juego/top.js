import fs from 'fs';
import path from 'path';

export default {
    name: 'top',
    alias: ['ranking', 'tabla', 'leaderboard', 'rank', 'topgacha', 'podio'],
    category: 'Juego',
    desc: 'Muestra la tabla de clasificación con los usuarios con más puntos y personajes.',

    run: async (sock, msg, args, { sender, from, styleText, dbCache }) => {
        const dbPath = path.join(process.cwd(), 'personajes.json');
        if (!fs.existsSync(dbPath)) {
            return sock.sendMessage(from, { text: styleText('❌ No existe la base de datos de personajes.') }, { quoted: msg });
        }

        const personajes = JSON.parse(fs.readFileSync(dbPath, 'utf-8'));
        const statsByUser = new Map();

        const getCleanId = (jid) => String(jid || '').split('@')[0].split(':')[0];

        let totalReclamados = 0;

        for (const p of personajes) {
            if (!p.owner) continue;
            totalReclamados++;

            const cleanId = getCleanId(p.owner);
            if (!cleanId) continue;

            if (!statsByUser.has(cleanId)) {
                statsByUser.set(cleanId, {
                    jid: p.owner,
                    cleanId,
                    points: 0,
                    charsCount: 0,
                    bestChar: null,
                    bestVal: -1
                });
            }

            const entry = statsByUser.get(cleanId);
            const val = Number(p.valor) || 0;
            entry.points += val;
            entry.charsCount += 1;

            if (val > entry.bestVal) {
                entry.bestVal = val;
                entry.bestChar = p.nombre;
            }
        }

        const allUsers = Array.from(statsByUser.values());

        if (allUsers.length === 0) {
            return sock.sendMessage(from, {
                text: `📉 *${styleText("TABLA VACÍA")}*\nNadie ha reclamado ni un solo personaje todavía.`
            }, { quoted: msg });
        }

        const mode = (args[0] || '').toLowerCase();
        const sortByChars = ['personajes', 'chars', 'cantidad', 'waifus', 'harem'].includes(mode);

        allUsers.sort((a, b) => {
            if (sortByChars) {
                return (b.charsCount - a.charsCount) || (b.points - a.points);
            }
            return (b.points - a.points) || (b.charsCount - a.charsCount);
        });

        const topList = allUsers.slice(0, 10);
        const medals = ['🥇', '🥈', '🥉', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
        const mentions = [];

        let tablaTexto = `🏆 | *${styleText("RANKING GLOBAL BDN")}* | 🏆\n`;
        tablaTexto += `📊 _Ordenado por: ${sortByChars ? 'Cantidad de Personajes' : 'Puntos Totales'}_\n`;
        tablaTexto += `────────────────────────\n\n`;

        topList.forEach((u, idx) => {
            const medal = medals[idx] || `*${idx + 1}.*`;
            mentions.push(u.jid);

            tablaTexto += `${medal} @${u.cleanId}\n`;
            tablaTexto += `   💎 *Puntos:* ${u.points.toLocaleString('en-US')} pts\n`;
            tablaTexto += `   🃏 *Personajes:* ${u.charsCount}\n`;
            if (u.bestChar) {
                tablaTexto += `   ⭐ *Joya:* ${u.bestChar} (${u.bestVal.toLocaleString('en-US')})\n`;
            }
            tablaTexto += `\n`;
        });

        const senderClean = getCleanId(sender);
        const myRankIndex = allUsers.findIndex(u => u.cleanId === senderClean);

        tablaTexto += `────────────────────────\n`;
        if (myRankIndex !== -1) {
            const me = allUsers[myRankIndex];
            tablaTexto += `👤 *Tu puesto:* #${myRankIndex + 1} de ${allUsers.length} (${me.points.toLocaleString('en-US')} pts | ${me.charsCount} 🃏)\n`;
        } else {
            tablaTexto += `👤 *Tu puesto:* Sin clasificar (0 pts | 0 🃏)\n`;
        }
        tablaTexto += `🌎 *Colección global:* ${totalReclamados}/${personajes.length} reclamados`;

        await sock.sendMessage(from, { react: { text: '🏆', key: msg.key } });
        await sock.sendMessage(from, {
            text: tablaTexto,
            mentions
        }, { quoted: msg });
    }
};

