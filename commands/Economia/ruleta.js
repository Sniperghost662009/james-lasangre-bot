import {
    loadEconomyDB,
    formatCoins,
    resolveLinkedEconomyUser
} from '../../lib/economy.js';
import {
    getLinkedCleanIds,
    formatMentionTag
} from '../../lib/profiles.js';
import {
    loadRouletteDB,
    parseRouletteBets,
    computeRouletteAnalytics,
    playRouletteRound
} from '../../lib/roulette.js';

function formatHistoryBar(history = [], limit = 10) {
    if (!history || history.length === 0) return '_Sin giros aún_';
    return history
        .slice(-limit)
        .reverse()
        .map(h => `${h.emoji}${h.number}`)
        .join('  ');
}

function formatPocketDetails(p) {
    if (p.number === 0) return 'Cero / Verde (la banca)';
    const parityTxt = p.parity === 'even' ? 'Par' : 'Impar';
    const halfTxt = p.half === 'low' ? 'Bajos 1-18' : 'Altos 19-36';
    return `${p.colorLabel} • ${parityTxt} • ${halfTxt} • Docena ${p.dozen} • Col ${p.column}`;
}

function formatTableCard({ balance, history, styleText, prefix }) {
    let txt = `🎡 | *${styleText('CASINO BDN — RULETA EUROPEA')}* | 🎡\n`;
    txt += `💰 *Tu saldo:* ${formatCoins(balance)} monedas\n`;
    txt += `📜 *Últimos giros:* ${formatHistoryBar(history, 10)}\n`;
    txt += `────────────────────────\n\n`;
    txt += `🎯 *Pagos de la mesa (0 al 36):*\n`;
    txt += `• *Pleno (número \`0-36\` o \`verde\`):* *35:1* _(36x)_\n`;
    txt += `• *Docena (\`docena1\`, \`docena2\`, \`docena3\`):* *2:1* _(3x)_\n`;
    txt += `• *Columna (\`col1\`, \`col2\`, \`col3\`):* *2:1* _(3x)_\n`;
    txt += `• *Rojo / Negro:* *1:1* _(2x)_\n`;
    txt += `• *Par / Impar:* *1:1* _(2x)_\n`;
    txt += `• *Bajos (\`1-18\`) / Altos (\`19-36\`):* *1:1* _(2x)_\n\n`;
    txt += `📌 *Cómo jugar:*\n`;
    txt += `• \`${prefix}ruleta rojo 5000\` | \`${prefix}ruleta 17 1k\`\n`;
    txt += `• \`${prefix}ruleta docena2 2000\` | \`${prefix}ruleta todo negro\`\n`;
    txt += `• _Múltiples fichas en un giro:_ \`${prefix}ruleta rojo 2000, 17 500\`\n`;
    txt += `📊 \`${prefix}ruleta stats\` • 🏆 \`${prefix}ruleta ranking\``;
    return txt;
}

function formatResultCard({ res, tag, styleText, prefix }) {
    const { pocket, wheelStrip, outcomes, totalStake, totalPayout, netProfit, newBalance, history } = res;
    let txt = `🎡 | *${styleText('RESULTADO DE LA RULETA')}* | 🎡\n\n`;
    txt += `[ ${wheelStrip} ]\n\n`;
    txt += `🎯 *Cayó:* ${pocket.emoji} *${pocket.number}* _(${formatPocketDetails(pocket)})_\n`;
    txt += `👤 *Jugador:* ${tag.text}\n`;
    txt += `────────────────────────\n`;

    for (const o of outcomes) {
        if (o.won) {
            const net = o.payout - o.stake;
            txt += `✅ *${o.spec.label}* (${o.spec.oddsText}) — ${formatCoins(o.stake)} ➔ *+${formatCoins(o.payout)}* _(+${formatCoins(net)})_\n`;
        } else {
            txt += `❌ *${o.spec.label}* (${o.spec.oddsText}) — ${formatCoins(o.stake)} ➔ *0*\n`;
        }
    }

    txt += `────────────────────────\n`;
    if (netProfit > 0) {
        txt += `🏆 *GANANCIA NETA:* *+${formatCoins(netProfit)} monedas*\n`;
    } else if (netProfit === 0) {
        txt += `🤝 *TABLAS:* Recuperaste tus *${formatCoins(totalPayout)} monedas*\n`;
    } else {
        txt += `💸 *PERDISTE:* -${formatCoins(Math.abs(netProfit))} monedas _(Apostado: ${formatCoins(totalStake)})_\n`;
    }
    txt += `💰 *Saldo actual:* *${formatCoins(newBalance)} monedas*\n`;
    txt += `📜 *Recientes:* ${formatHistoryBar(history, 8)}\n`;
    txt += `_Vuelve a girar con \`${prefix}ruleta <jugada> <monto>\`_`;
    return txt;
}

export default {
    name: 'ruleta',
    alias: ['casino', 'roulette', 'rl'],
    category: 'Economia',
    desc: 'Ruleta europea de casino con monedas del bot (colores, números 0-36, paridad, docenas y columnas).',

    run: async (sock, msg, rawArgs = [], { sender, from, isGroup, styleText, participants = [], prefix = '#' }) => {
        const cleanArgs = (rawArgs || []).map(a => String(a || '').trim()).filter(Boolean);
        const sub = (cleanArgs[0] || '').toLowerCase().replace(/^#+/, '');

        if (cleanArgs.length === 0 || ['mesa', 'tablero', 'ver', 'ayuda', 'help', 'reglas', 'como', 'info'].includes(sub)) {
            const econDb = loadEconomyDB();
            const { econUser } = await resolveLinkedEconomyUser(econDb, sock, sender, participants);
            const rDb = loadRouletteDB();
            return sock.sendMessage(from, {
                text: formatTableCard({ balance: econUser.coins, history: rDb.history, styleText, prefix })
            }, { quoted: msg });
        }

        if (['stats', 'estadisticas', 'estadísticas', 'historial', 'numeros', 'calientes'].includes(sub)) {
            const econDb = loadEconomyDB();
            const { econUser } = await resolveLinkedEconomyUser(econDb, sock, sender, participants);
            const linked = getLinkedCleanIds(sender, participants);
            const rDb = loadRouletteDB();
            const analytics = computeRouletteAnalytics(rDb.history);

            const myStat = { spins: 0, wins: 0, staked: 0, returned: 0, bestWin: 0 };
            for (const k of linked) {
                const s = rDb.stats?.[k];
                if (s) {
                    myStat.spins += s.spins || 0;
                    myStat.wins += s.wins || 0;
                    myStat.staked += s.staked || 0;
                    myStat.returned += s.returned || 0;
                    if ((s.bestWin || 0) > myStat.bestWin) myStat.bestWin = s.bestWin;
                }
            }
            const myNet = myStat.returned - myStat.staked;

            let txt = `📊 | *${styleText('ESTADÍSTICAS DEL CASINO')}* | 📊\n\n`;
            txt += `🎡 *Giros totales:* ${formatCoins(rDb.totalSpins)}\n`;
            txt += `📜 *Últimos ${Math.min(15, analytics.total)}:* ${formatHistoryBar(rDb.history, 15)}\n`;
            if (analytics.total > 0) {
                txt += `🎨 *Racha (${analytics.total} giros):* 🔴 ${analytics.red} • ⚫ ${analytics.black} • 🟢 ${analytics.green}\n`;
                if (analytics.hotNumbers.length > 0) {
                    const hotTxt = analytics.hotNumbers.map(h => `${h.emoji}*${h.number}* (${h.count}x)`).join(' | ');
                    txt += `🔥 *Calientes:* ${hotTxt}\n`;
                }
            }
            txt += `────────────────────────\n`;
            txt += `👤 *Tu historial:* ${myStat.spins} giros (${myStat.wins} ganados)\n`;
            txt += `💵 *Balance casino:* ${myNet >= 0 ? '+' : ''}${formatCoins(myNet)} monedas\n`;
            txt += `🏆 *Mejor premio:* ${formatCoins(myStat.bestWin)} monedas\n`;
            txt += `💰 *Saldo actual:* ${formatCoins(econUser.coins)} monedas`;
            return sock.sendMessage(from, { text: txt }, { quoted: msg });
        }

        if (['ranking', 'top', 'tabla', 'ricos'].includes(sub)) {
            const rDb = loadRouletteDB();
            const merged = new Map();
            for (const [key, s] of Object.entries(rDb.stats || {})) {
                const groupIds = getLinkedCleanIds(`${key}@lid`, participants);
                const canonical = groupIds.find(id => merged.has(id)) || key;
                const prev = merged.get(canonical) || { key: canonical, spins: 0, wins: 0, staked: 0, returned: 0, bestWin: 0 };
                prev.spins += s.spins || 0;
                prev.wins += s.wins || 0;
                prev.staked += s.staked || 0;
                prev.returned += s.returned || 0;
                if ((s.bestWin || 0) > prev.bestWin) prev.bestWin = s.bestWin;
                merged.set(canonical, prev);
            }

            const entries = Array.from(merged.values())
                .map(e => ({ ...e, net: e.returned - e.staked }))
                .sort((a, b) => b.net - a.net || b.bestWin - a.bestWin)
                .slice(0, 10);

            if (entries.length === 0) {
                return sock.sendMessage(from, {
                    text: `🎡 Aún no hay jugadas en la ruleta.\nEstrena la mesa con \`${prefix}ruleta rojo 1000\`.`
                }, { quoted: msg });
            }

            const mentions = [];
            let txt = `🏆 | *${styleText('RANKING RULETA BDN')}* | 🏆\n\n`;
            entries.forEach((e, i) => {
                const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `*[${i + 1}]*`;
                const tag = formatMentionTag({ jid: `${e.key}@lid`, participants, isGroup });
                if (tag.mentionJid) mentions.push(tag.mentionJid);
                txt += `${medal} ${tag.text} — *${e.net >= 0 ? '+' : ''}${formatCoins(e.net)}* _(${e.spins} giros • Mejor: +${formatCoins(e.bestWin)})_\n`;
            });
            return sock.sendMessage(from, { text: txt.trim(), mentions }, { quoted: msg });
        }

        const econDb = loadEconomyDB();
        const { econUser } = await resolveLinkedEconomyUser(econDb, sock, sender, participants);
        const parsed = parseRouletteBets(cleanArgs, econUser.coins);
        if (!parsed.ok) {
            return sock.sendMessage(from, { text: parsed.error }, { quoted: msg });
        }

        await sock.sendMessage(from, { react: { text: '🎡', key: msg.key } });
        const res = await playRouletteRound({
            sock,
            sender,
            participants,
            bets: parsed.bets
        });
        if (!res.ok) {
            return sock.sendMessage(from, { text: res.error }, { quoted: msg });
        }

        const tag = formatMentionTag({ jid: sender, participants, isGroup });
        return sock.sendMessage(from, {
            text: formatResultCard({ res, tag, styleText, prefix }),
            mentions: tag.mentionJid ? [tag.mentionJid] : []
        }, { quoted: msg });
    }
};

