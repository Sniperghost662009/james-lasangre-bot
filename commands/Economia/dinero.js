import { loadEconomyDB, getUserEconomy, getCleanUserId, formatCooldown } from '../../lib/economy.js';
import { findUserByName } from '../../lib/profiles.js';

export default {
    name: 'dinero',
    alias: ['cartera', 'monedas', 'balance', 'bal', 'banco', 'wallet', 'saldo'],
    category: 'Economia',
    desc: 'Muestra cuántas monedas tienes en tu cartera y el estado de tu racha diaria.',

    run: async (sock, msg, args, { sender, from, body = '', styleText, participants = [], prefix = '#' }) => {
        const botCleanId = getCleanUserId(sock.user?.id);
        const botLidClean = getCleanUserId(sock.user?.lid) || '108895188086826';

        const contextInfo = msg.message?.extendedTextMessage?.contextInfo ||
                            msg.message?.imageMessage?.contextInfo ||
                            msg.message?.videoMessage?.contextInfo || {};

        const mentionedJids = (contextInfo.mentionedJid || []).filter(jid => {
            const c = getCleanUserId(jid);
            return c !== botCleanId && c !== botLidClean;
        });
        const quotedParticipant = contextInfo.participant;
        const quotedClean = getCleanUserId(quotedParticipant);
        const asksOwn = /\b(mi\s+dinero|mis\s+monedas|mi\s+cartera|mi\s+saldo|tengo|cu[aá]nto\s+tengo)\b/i.test(body);

        let targetJid = sender;
        if (mentionedJids.length > 0) {
            targetJid = mentionedJids[0];
        } else {
            const mentionArg = args.find(a => /^@?\d{7,16}$/.test(a.replace(/[^0-9@]/g, '')));
            if (mentionArg) {
                const cleanNum = mentionArg.replace(/\D/g, '');
                const foundInGroup = participants.find(p => {
                    const fields = [p.id, p.lid, p.phoneNumber, p.jid].filter(Boolean).join(' ');
                    return fields.includes(cleanNum);
                });
                targetJid = foundInGroup ? foundInGroup.id : `${cleanNum}@lid`;
            } else if (args.length > 0) {
                const byName = findUserByName(args.join(' '), participants, [botCleanId, botLidClean]);
                if (byName) targetJid = byName.jid;
            } else if (quotedParticipant && quotedClean !== botCleanId && quotedClean !== botLidClean && !asksOwn) {
                targetJid = quotedParticipant;
            }
        }

        const db = loadEconomyDB();
        const user = getUserEconomy(db, targetJid);
        const now = Date.now();

        const TAREA_CD = 5 * 60 * 1000;
        const DAILY_CD = 24 * 60 * 60 * 1000;
        const STREAK_EXPIRE = 48 * 60 * 60 * 1000;

        const tareaRestante = TAREA_CD - (now - (user.lastTarea || 0));
        const dailyRestante = DAILY_CD - (now - (user.lastDaily || 0));

        const streakViva = user.lastDaily && (now - user.lastDaily <= STREAK_EXPIRE) ? (user.streak || 0) : 0;

        const estadoTarea = tareaRestante > 0 ? `⏳ En ${formatCooldown(tareaRestante)}` : `🟢 Disponible (\`${prefix}tarea\`)`;
        const estadoDiario = dailyRestante > 0 ? `⏳ En ${formatCooldown(dailyRestante)}` : `🟢 Disponible (\`${prefix}diario\`)`;

        let texto = `🏦 | *${styleText("BILLETERA VIRTUAL BDN")}* | 🏦\n\n`;
        texto += `👤 *Titular:* @${user.cleanId}\n`;
        texto += `🪙 *Monedas:* ${user.coins.toLocaleString('en-US')}\n`;
        texto += `🔥 *Racha diaria:* ${streakViva > 0 ? `Día ${streakViva}` : 'Sin racha activa'}\n`;
        texto += `🧹 *Tareas hechas:* ${user.tasksDone || 0}\n`;
        texto += `────────────────────────\n`;
        texto += `🛠️ *Tarea (5m):* ${estadoTarea}\n`;
        texto += `💸 *Diario (24h):* ${estadoDiario}`;

        await sock.sendMessage(from, { react: { text: '💰', key: msg.key } });
        await sock.sendMessage(from, {
            text: texto,
            mentions: [targetJid]
        }, { quoted: msg });
    }
};

