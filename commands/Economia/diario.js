import { loadEconomyDB, saveEconomyDB, getUserEconomy, formatCooldown } from '../../lib/economy.js';

const BASE_DAILY = 10000;
const DAY_MS = 24 * 60 * 60 * 1000;
const STREAK_EXPIRE_MS = 48 * 60 * 60 * 1000;

export default {
    name: 'diario',
    alias: ['daily', 'recompensa', 'dia', 'bono', 'sueldo'],
    category: 'Economia',
    desc: 'Reclama tus 10,000 monedas cada 24h con crecimiento exponencial por racha diaria.',

    run: async (sock, msg, args, { sender, from, styleText }) => {
        const db = loadEconomyDB();
        const user = getUserEconomy(db, sender);

        const now = Date.now();
        const lastDaily = user.lastDaily || 0;
        const elapsed = now - lastDaily;

        if (lastDaily > 0 && elapsed < DAY_MS) {
            const restante = DAY_MS - elapsed;
            const nextStreak = (user.streak || 1) + 1;
            const nextReward = BASE_DAILY * Math.pow(2, nextStreak - 1);

            return sock.sendMessage(from, {
                text: `⏳ *${styleText("RECOMPENSA DIARIA EN ENFRIAMIENTO")}*\n\n` +
                      `Ya cobraste tu cheque de hoy, @${user.cleanId}.\n` +
                      `⏰ *Disponible en:* ${formatCooldown(restante)}\n` +
                      `🔥 *Racha actual:* Día ${user.streak || 1}\n` +
                      `📈 *Próximo cobro (Día ${nextStreak}):* ${nextReward.toLocaleString('en-US')} monedas`,
                mentions: [sender]
            }, { quoted: msg });
        }

        let rachaPerdida = false;
        const prevStreak = user.streak || 0;

        if (lastDaily === 0) {
            user.streak = 1;
        } else if (elapsed > STREAK_EXPIRE_MS) {
            if (prevStreak > 1) rachaPerdida = true;
            user.streak = 1;
        } else {
            user.streak = prevStreak + 1;
        }

        const recompensa = BASE_DAILY * Math.pow(2, user.streak - 1);
        const recompensaManana = BASE_DAILY * Math.pow(2, user.streak);

        user.coins += recompensa;
        user.lastDaily = now;
        saveEconomyDB(db);

        await sock.sendMessage(from, { react: { text: '💸', key: msg.key } });

        let texto = `💸 | *${styleText("RECOMPENSA DIARIA")}* | 💸\n\n`;
        if (rachaPerdida) {
            texto += `⚠️ _No reclamaste ayer y perdiste tu racha de ${prevStreak} días. Vuelves a empezar desde 10,000 monedas._\n\n`;
        }
        texto += `👤 *Usuario:* @${user.cleanId}\n`;
        texto += `🔥 *Racha consecutiva:* Día ${user.streak} (x${Math.pow(2, user.streak - 1)})\n`;
        texto += `🪙 *Recibiste hoy:* +${recompensa.toLocaleString('en-US')} monedas\n`;
        texto += `💰 *Saldo total:* ${user.coins.toLocaleString('en-US')} monedas\n\n`;
        texto += `📈 *Si reclamas mañana (Día ${user.streak + 1}):* +${recompensaManana.toLocaleString('en-US')} monedas\n`;
        texto += `_Si dejas pasar un día sin reclamar, volverás a 10,000 monedas._`;

        await sock.sendMessage(from, {
            text: texto,
            mentions: [sender]
        }, { quoted: msg });
    }
};

