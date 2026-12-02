import {
    MIN_BET_COINS,
    SPORTS_LEAGUES,
    loadSportsbookDB,
    formatMoney,
    formatAmericanOdds,
    formatKickoffLocal,
    parseBetAmountToken,
    resolveBettorEconomy,
    fetchSlate,
    buildCuratedBoard,
    saveChatBoard,
    getChatBoardMatch,
    enrichMatchWithSummary,
    findMatchesByTeamQuery,
    placeSportsBet,
    cancelSportsBet,
    settlePendingBets,
    getTicketLiveStatus
} from '../../lib/sportsbook.js';
import { loadEconomyDB, normalizeCoinTokens } from '../../lib/economy.js';
import {
    getLinkedCleanIds,
    formatMentionTag
} from '../../lib/profiles.js';

const FILTER_KEYWORDS = new Set([
    'partidos', 'cartelera', 'lista', 'juegos', 'hoy', 'ver',
    ...SPORTS_LEAGUES.flatMap(l => [l.id.toLowerCase(), l.league.toLowerCase(), l.sport.toLowerCase(), ...l.aliases])
]);

const SPORT_HINT_TOKENS = new Set([
    'futbol', 'soccer', 'basket', 'basquet', 'basquetbol', 'baloncesto',
    'nba', 'nfl', 'ufc', 'mma', 'nhl', 'mlb', 'atp', 'wta',
    'tenis', 'tennis', 'hockey', 'beisbol', 'baseball', 'americano',
    'combate', 'lucha', 'ligamx', 'champions', 'ucl', 'laliga', 'premier', 'epl',
    'seriea', 'bundesliga', 'ligue1', 'libertadores', 'conmebol', 'mls',
    'nations', 'fifa', 'amistosos', 'selecciones', 'brasileirao', 'lpf',
    'basketball', 'football'
]);

const foldAccents = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function parsePickToken(tok = '') {
    const t = String(tok || '').toLowerCase().trim();
    if (/^(1|local|home|casa|l)$/i.test(t)) return 'home';
    if (/^(x|empate|empata|empaten|empates|draw|emp|tablas)$/i.test(t)) return 'draw';
    if (/^(2|visita|visitante|away|v)$/i.test(t)) return 'away';
    if (/^(alta|altas|over|mas|más)$/i.test(t)) return 'over';
    if (/^(baja|bajas|under|menos)$/i.test(t)) return 'under';
    return null;
}

function cleanFillerTokens(tokens) {
    const filler = new Set([
        'a', 'al', 'el', 'la', 'los', 'las', 'por', 'para', 'con', 'en', 'que', 'de', 'del', 'mi',
        'monedas', 'moneda', 'coins', 'coin', 'pesos', 'peso', 'dolar', 'dolares', 'varo', 'varos', 'ficha', 'fichas', 'vs', 'contra',
        'pick', 'apuesta', 'apostar', 'apuestale', 'apuestas',
        'ganar', 'gana', 'gane', 'ganen', 'victoria', 'triunfo', 'vence', 'win',
        'equipo', 'partido', 'juego', 'pelea', 'hoy'
    ]);
    return tokens.filter(t => {
        const low = foldAccents(t);
        return !filler.has(low) && !SPORT_HINT_TOKENS.has(low);
    });
}

async function findTeamMatchesWide(teamQuery, { onlyBettable = false } = {}) {
    let slate = await fetchSlate({ includeDays: 2 });
    let matchesFound = findMatchesByTeamQuery(slate, teamQuery, { onlyBettable });
    if (matchesFound.length === 0) {
        slate = await fetchSlate({ includeDays: 6 });
        matchesFound = findMatchesByTeamQuery(slate, teamQuery, { onlyBettable });
    }
    return { slate, matchesFound };
}

function formatOddsRow(m) {
    const hO = `${m.odds.homeOdds.toFixed(2)}x`;
    const aO = `${m.odds.awayOdds.toFixed(2)}x`;
    const parts = [`1️⃣ *${m.home.shortName || m.home.name}:* ${hO}`];
    if (m.allowDraw && m.odds.drawOdds) {
        parts.push(`🤝 *Empate:* ${m.odds.drawOdds.toFixed(2)}x`);
    }
    parts.push(`2️⃣ *${m.away.shortName || m.away.name}:* ${aO}`);
    if (m.odds.overUnderLine) {
        parts.push(`📊 *A/B ${m.odds.overUnderLine}:* ${m.odds.overOdds || 1.91}x`);
    }
    return parts.join(' | ');
}

function formatCarteleraText({ matches, balance, filterLabel, styleText, prefix }) {
    let txt = `🎰 | *${styleText('CASA DE APUESTAS BDN')}* | 🎰\n`;
    txt += filterLabel ? `🔎 *Filtro:* ${filterLabel}\n` : `🔥 *Cartelera Deportiva Destacada*\n`;
    txt += `💰 *Tu saldo:* ${formatMoney(balance)} monedas\n`;
    txt += `────────────────────────\n`;

    if (matches.length === 0) {
        txt += `\n😴 No hay partidos programados disponibles en este momento para ese filtro.\n`;
        txt += `_Prueba \`${prefix}apostar nba\`, \`${prefix}apostar nfl\`, \`${prefix}apostar ufc\` o \`${prefix}apostar\`._`;
        return txt;
    }

    matches.forEach((m, idx) => {
        const num = idx + 1;
        const hRec = m.home.record ? ` (${m.home.record})` : '';
        const aRec = m.away.record ? ` (${m.away.record})` : '';

        if (m.state === 'in') {
            const sc = (m.home.score !== null && m.away.score !== null) ? ` ${m.home.score}-${m.away.score}` : '';
            txt += `\n*[${num}]* 🔴 *EN VIVO* (${m.detail}${sc}) • ${m.emoji} ${m.leagueLabel}\n`;
            txt += `   ${m.home.name}${hRec} vs ${m.away.name}${aRec}\n`;
        } else {
            txt += `\n*[${num}]* ${m.emoji} *${m.leagueLabel}* — _${formatKickoffLocal(m.kickoffIso)}_\n`;
            txt += `   *${m.home.name}*${hRec} vs *${m.away.name}*${aRec}\n`;
            txt += `   ${formatOddsRow(m)}\n`;
        }
    });

    txt += `\n────────────────────────\n`;
    txt += `📌 *Cómo apostar rápido:*\n`;
    txt += `• \`${prefix}apostar 1 local 5000\` _(Local/Empate/Visita)_\n`;
    txt += `• \`${prefix}apostar 1 altas 2k\` _(Altas / Bajas)_\n`;
    txt += `• \`${prefix}apostar Lakers 5000\` _(Por nombre de equipo)_\n`;
    txt += `📊 *Ver estadísticas:* \`${prefix}apostar info <#oEquipo>\`\n`;
    txt += `🎟️ *Tus boletos:* \`${prefix}apostar mis\` | ⚡ *Liquidar:* \`${prefix}apostar revisar\``;
    return txt;
}

function formatMatchInfoCard({ match, styleText, prefix, indexHint = null }) {
    const hRec = match.home.record ? ` (${match.home.record})` : '';
    const aRec = match.away.record ? ` (${match.away.record})` : '';

    let statusLine = `🕒 *Inicio:* ${formatKickoffLocal(match.kickoffIso)}`;
    if (match.state === 'in') statusLine = `🔴 *EN VIVO:* ${match.detail} (${match.home.score ?? 0} - ${match.away.score ?? 0})`;
    if (match.state === 'post') statusLine = `🏁 *FINALIZADO:* ${match.home.score ?? 0} - ${match.away.score ?? 0} (${match.detail || 'Final'})`;

    let txt = `📊 | *${styleText('ANÁLISIS Y ESTADÍSTICAS')}* | 📊\n\n`;
    txt += `${match.emoji} *${match.leagueLabel}*${match.venue ? ` • ${match.venue}` : ''}\n`;
    txt += `🆚 *${match.home.name}*${hRec} vs *${match.away.name}*${aRec}\n`;
    txt += `${statusLine}\n`;

    txt += `\n💵 *Momios (${match.odds.source}):*\n`;
    txt += `• 1️⃣ *${match.home.name} (Local):* ${match.odds.homeOdds.toFixed(2)}x _(${formatAmericanOdds(match.odds.homeOdds)})_\n`;
    if (match.allowDraw && match.odds.drawOdds) {
        txt += `• 🤝 *Empate (90'):* ${match.odds.drawOdds.toFixed(2)}x _(${formatAmericanOdds(match.odds.drawOdds)})_\n`;
    }
    txt += `• 2️⃣ *${match.away.name} (Visita):* ${match.odds.awayOdds.toFixed(2)}x _(${formatAmericanOdds(match.odds.awayOdds)})_\n`;
    if (match.odds.overUnderLine) {
        txt += `• 📈 *Altas (+${match.odds.overUnderLine}):* ${(match.odds.overOdds || 1.91).toFixed(2)}x | 📉 *Bajas (-${match.odds.overUnderLine}):* ${(match.odds.underOdds || 1.91).toFixed(2)}x\n`;
    }
    if (match.odds.spread) {
        txt += `• 🎯 *Línea / Hándicap:* ${match.odds.spread}\n`;
    }

    if (match.home.form || match.away.form) {
        txt += `\n🔥 *Forma reciente:* ${match.home.abbr} [${match.home.form || 'N/D'}] vs ${match.away.abbr} [${match.away.form || 'N/D'}]\n`;
    }

    if (match.statsBlocks && match.statsBlocks.length > 0) {
        txt += `\n${match.statsBlocks.join('\n\n')}\n`;
    }

    if (match.state === 'pre') {
        const ref = indexHint || match.home.shortName || match.home.name;
        txt += `\n────────────────────────\n`;
        txt += `🎟️ *Apostar a este juego:*\n`;
        txt += `• \`${prefix}apostar ${indexHint ? `${indexHint} local` : match.home.shortName} 5000\`\n`;
        if (match.odds.overUnderLine) {
            txt += `• \`${prefix}apostar ${ref} altas 5000\``;
        }
    }

    return txt.trim();
}

export default {
    name: 'apostar',
    alias: ['apuesta', 'apuestas', 'bet', 'sportsbook', 'deportes', 'momios'],
    category: 'Economia',
    desc: 'Apuestas deportivas en línea con dinero del bot, estadísticas reales y pago automático al finalizar.',

    run: async (sock, msg, rawArgs, { sender, from, isGroup, styleText, participants = [], prefix = '#' }) => {
        global.__jamesSock = sock;

        const args = normalizeCoinTokens(rawArgs);
        const econDb = loadEconomyDB();
        const { econUser } = await resolveBettorEconomy(econDb, sock, sender, participants);
        const sub = (args[0] || '').toLowerCase();

        if (['ayuda', 'help', 'reglas', 'como'].includes(sub)) {
            return sock.sendMessage(from, {
                text: `🎰 | *${styleText('GUÍA CASA DE APUESTAS BDN')}* | 🎰\n\n` +
                      `Apuesta monedas virtuales del bot en partidos reales de *Liga MX, Champions, La Liga, Premier, NBA, NFL, UFC, MLB, NHL y Tenis*.\n\n` +
                      `📋 *Comandos disponibles:*\n` +
                      `• \`${prefix}apostar\` — Ver cartelera general y momios\n` +
                      `• \`${prefix}apostar nba\` _(o futbol, nfl, ufc, ligamx, tenis)_ — Filtrar liga\n` +
                      `• \`${prefix}apostar info <#oEquipo>\` — Revisar estadísticas y cuotas reales\n` +
                      `• \`${prefix}apostar <#> <local|empate|visita|altas|bajas> <monto>\` — Apostar por número\n` +
                      `• \`${prefix}apostar <equipo> <monto>\` — Apostar directo por nombre\n` +
                      `• \`${prefix}apostar mis\` — Ver tus boletos activos e historial\n` +
                      `• \`${prefix}apostar revisar\` — Revisar estadísticas finales y cobrar ahora\n` +
                      `• \`${prefix}apostar cancelar <ID>\` — Cancelar boleto (mín. 15m antes)\n` +
                      `• \`${prefix}apostar ranking\` — Tabla de mejores apostadores\n\n` +
                      `⚠️ *Reglas:*\n` +
                      `• Apuesta mínima: *${MIN_BET_COINS === 1 ? '1 moneda' : `${formatMoney(MIN_BET_COINS)} monedas`}* (acepta \`5k\`, \`1m\`, \`todo\`, \`mitad\`).\n` +
                      `• Solo se aceptan apuestas *antes de que inicie* el partido.\n` +
                      `• En fútbol, el mercado 1X2 aplica a 90 minutos + agregado.\n` +
                      `• James revisa automáticamente los marcadores y estadísticas al acabar y entrega el dinero al instante.`
            }, { quoted: msg });
        }

        if (['cancelar', 'cancel', 'anular'].includes(sub)) {
            const res = await cancelSportsBet({ sock, sender, participants, ticketIdRaw: args[1] });
            if (!res.ok) return sock.sendMessage(from, { text: res.error }, { quoted: msg });
            return sock.sendMessage(from, {
                text: `♻️ *BOLETO CANCELADO (#${res.ticket.id})*\n\n` +
                      `📌 *Partido:* ${res.ticket.matchTitle}\n` +
                      `🪙 *Reembolso:* +${formatMoney(res.ticket.stake)} monedas\n` +
                      `💰 *Nuevo saldo:* ${formatMoney(res.newBalance)} monedas`
            }, { quoted: msg });
        }

        if (['revisar', 'cobrar', 'liquidar', 'resultados', 'check'].includes(sub)) {
            await sock.sendMessage(from, { react: { text: '🔍', key: msg.key } });
            const result = await settlePendingBets({ sock, forceCheckAll: true, notifyChats: false });

            const hereReports = result.reports.filter(r => r.chatJid === from);
            const otherReports = result.reports.filter(r => r.chatJid !== from);

            for (const rep of otherReports) {
                await sock.sendMessage(rep.chatJid, rep.mentions.length ? { text: rep.text, mentions: rep.mentions } : { text: rep.text }).catch(() => {});
            }

            if (hereReports.length > 0) {
                for (const rep of hereReports) {
                    await sock.sendMessage(
                        from,
                        rep.mentions.length ? { text: rep.text, mentions: rep.mentions } : { text: rep.text },
                        { quoted: msg }
                    );
                }
                return;
            }

            const sbDb = loadSportsbookDB();
            const linked = getLinkedCleanIds(sender, participants);
            const pendingList = sbDb.bets.filter(b => b.status === 'pending' && (b.chatJid === from || linked.includes(b.userKey)));
            if (pendingList.length === 0) {
                const msgExtra = result.settledCount > 0
                    ? `✅ Se liquidaron ${result.settledCount} apuesta(s) en otros chats, pero no hay boletos terminados pendientes aquí.`
                    : `📭 No hay boletos pendientes por cobrar en este chat.`;
                return sock.sendMessage(from, { text: msgExtra }, { quoted: msg });
            }

            const statusLines = [];
            for (const t of pendingList.slice(0, 6)) {
                const live = await getTicketLiveStatus(t);
                if (live?.state === 'in') {
                    statusLines.push(`• *#${t.id}* | ${t.matchTitle}: 🔴 EN VIVO ${live.home?.score ?? 0}-${live.away?.score ?? 0} (${live.detail})`);
                } else {
                    statusLines.push(`• *#${t.id}* | ${t.matchTitle}: ⏳ ${formatKickoffLocal(t.kickoffIso)} — Pick: *${t.pickLabel}*`);
                }
            }
            return sock.sendMessage(from, {
                text: `⏳ *PARTIDOS AÚN EN CURSO O POR INICIAR*\n\n${statusLines.join('\n')}\n\n_James revisará las estadísticas finales y pagará automáticamente en cuanto terminen._`
            }, { quoted: msg });
        }

        if (['mis', 'boletos', 'tickets', 'historial', 'activas', 'mias'].includes(sub)) {
            const sbDb = loadSportsbookDB();
            const linked = getLinkedCleanIds(sender, participants);
            const myBets = sbDb.bets.filter(b => linked.includes(b.userKey));
            const pending = myBets.filter(b => b.status === 'pending');
            const settled = myBets.filter(b => b.status !== 'pending').slice(-5).reverse();

            const tag = formatMentionTag({ jid: sender, participants, isGroup });
            let stat = { wins: 0, losses: 0, pushes: 0, staked: 0, returned: 0 };
            for (const k of linked) {
                const s = sbDb.stats?.[k];
                if (s) {
                    stat.wins += s.wins || 0;
                    stat.losses += s.losses || 0;
                    stat.pushes += s.pushes || 0;
                    stat.staked += s.staked || 0;
                    stat.returned += s.returned || 0;
                }
            }
            const netProfit = stat.returned - stat.staked;

            let txt = `🎟️ | *${styleText('TUS BOLETOS DE APUESTA')}* | 🎟️\n\n`;
            txt += `👤 *Apostador:* ${tag.text}\n`;
            txt += `💰 *Saldo actual:* ${formatMoney(econUser.coins)} monedas\n`;
            txt += `📊 *Récord:* ${stat.wins}G - ${stat.losses}P - ${stat.pushes}R | *Balance neto:* ${netProfit >= 0 ? '+' : ''}${formatMoney(netProfit)} monedas\n`;
            txt += `────────────────────────\n`;

            if (pending.length > 0) {
                txt += `\n🔥 *APUESTAS ACTIVAS (${pending.length}):*\n`;
                for (const b of pending) {
                    txt += `• *#${b.id}* | ${b.emoji} ${b.matchTitle}\n`;
                    txt += `  🎯 Pick: *${b.pickLabel}* (@${b.odds}x) | 🪙 ${formatMoney(b.stake)} ➔ *${formatMoney(b.potentialPayout)}*\n`;
                    txt += `  🕒 _${formatKickoffLocal(b.kickoffIso)}_\n`;
                }
            } else {
                txt += `\n📭 No tienes apuestas pendientes en curso.\n`;
            }

            if (settled.length > 0) {
                txt += `\n📜 *ÚLTIMAS LIQUIDADAS:*\n`;
                for (const b of settled) {
                    const icon = b.status === 'won' ? '✅' : b.status === 'void' || b.status === 'cancelled' ? '♻️' : '❌';
                    const resTxt = b.status === 'won'
                        ? `+${formatMoney(b.payout)}`
                        : b.status === 'void' || b.status === 'cancelled'
                            ? `Reembolso ${formatMoney(b.payout)}`
                            : `-${formatMoney(b.stake)}`;
                    txt += `• ${icon} *#${b.id}* ${b.matchTitle} (${b.pickLabel}) ➔ *${resTxt}*\n`;
                }
            }

            return sock.sendMessage(from, {
                text: txt.trim(),
                mentions: tag.mentionJid ? [tag.mentionJid] : []
            }, { quoted: msg });
        }

        if (['ranking', 'top', 'tabla', 'lideres'].includes(sub)) {
            const sbDb = loadSportsbookDB();
            const entries = Object.entries(sbDb.stats || {})
                .map(([key, s]) => ({
                    key,
                    wins: s.wins || 0,
                    losses: s.losses || 0,
                    net: (s.returned || 0) - (s.staked || 0),
                    returned: s.returned || 0
                }))
                .filter(e => e.wins + e.losses > 0)
                .sort((a, b) => b.net - a.net || b.wins - a.wins)
                .slice(0, 10);

            if (entries.length === 0) {
                return sock.sendMessage(from, {
                    text: `🏆 Aún no hay apuestas liquidadas para armar el ranking.\nUsa \`${prefix}apostar\` para estrenar la casa de apuestas.`
                }, { quoted: msg });
            }

            const mentionsSet = new Set();
            let txt = `🏆 | *${styleText('TOP APOSTADORES BDN')}* | 🏆\n\n`;
            entries.forEach((e, i) => {
                const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}.`;
                const tag = formatMentionTag({ jid: `${e.key}@lid`, participants, isGroup });
                if (tag.mentionJid) mentionsSet.add(tag.mentionJid);
                txt += `${medal} ${tag.text} — *${e.net >= 0 ? '+' : ''}${formatMoney(e.net)}* monedas _(${e.wins}G-${e.losses}P)_\n`;
            });

            return sock.sendMessage(from, {
                text: txt.trim(),
                mentions: Array.from(mentionsSet)
            }, { quoted: msg });
        }

        if (['info', 'stats', 'estadisticas', 'estadísticas', 'analizar', 'ver'].includes(sub)) {
            const targetText = args.slice(1).join(' ').trim();
            if (!targetText) {
                return sock.sendMessage(from, {
                    text: `⚠️ Indica el número de cartelera o el equipo.\nEjemplo: \`${prefix}apostar info 1\` o \`${prefix}apostar info Lakers\``
                }, { quoted: msg });
            }

            await sock.sendMessage(from, { react: { text: '📊', key: msg.key } });
            let match = null;
            let indexHint = null;

            if (/^\d{1,2}$/.test(targetText)) {
                const idx = Number(targetText);
                match = getChatBoardMatch(from, idx);
                if (!match) {
                    const slate = await fetchSlate({ includeDays: 1 });
                    const board = buildCuratedBoard(slate);
                    saveChatBoard(from, board);
                    match = board[idx - 1] || null;
                }
                indexHint = match ? idx : null;
            } else {
                const { matchesFound: found } = await findTeamMatchesWide(targetText);
                if (found.length === 0) {
                    return sock.sendMessage(from, {
                        text: `❌ No encontré partidos cercanos para *"${targetText}"*. Usa \`${prefix}apostar\` para ver la cartelera disponible.`
                    }, { quoted: msg });
                }
                match = found[0].match;
            }

            if (!match) {
                return sock.sendMessage(from, {
                    text: `❌ No encontré el partido #${targetText} en la cartelera. Usa \`${prefix}apostar\` para actualizar los números.`
                }, { quoted: msg });
            }

            const enriched = await enrichMatchWithSummary(match);
            return sock.sendMessage(from, {
                text: formatMatchInfoCard({ match: enriched, styleText, prefix, indexHint })
            }, { quoted: msg });
        }

        const filterHeaderWords = new Set(['partidos', 'cartelera', 'lista', 'juegos', 'hoy', 'ver']);
        const nonHeaderFilterText = args.filter(a => !filterHeaderWords.has(a.toLowerCase())).join(' ').toLowerCase();
        const isPureFilterWords = args.length <= 2 && FILTER_KEYWORDS.has(sub) && (!args[1] || FILTER_KEYWORDS.has(args[1].toLowerCase()));
        if (args.length === 0 || isPureFilterWords || (nonHeaderFilterText && FILTER_KEYWORDS.has(nonHeaderFilterText))) {
            await sock.sendMessage(from, { react: { text: '🎰', key: msg.key } });
            const rawFilter = FILTER_KEYWORDS.has(nonHeaderFilterText)
                ? nonHeaderFilterText
                : (args.find(a => !filterHeaderWords.has(a.toLowerCase())) || '');
            const isFilter = Boolean(rawFilter);
            const slate = await fetchSlate({ filterQuery: rawFilter, includeDays: isFilter ? 3 : 1 });
            const board = buildCuratedBoard(slate, { filtered: isFilter, maxTotal: 16 });
            saveChatBoard(from, board);

            return sock.sendMessage(from, {
                text: formatCarteleraText({
                    matches: board,
                    balance: econUser.coins,
                    filterLabel: isFilter ? rawFilter.toUpperCase() : '',
                    styleText,
                    prefix
                })
            }, { quoted: msg });
        }

        if (args.length === 1 && /^\d{1,2}$/.test(args[0])) {
            const idx = Number(args[0]);
            let match = getChatBoardMatch(from, idx);
            if (!match) {
                const slate = await fetchSlate({ includeDays: 1 });
                const board = buildCuratedBoard(slate);
                saveChatBoard(from, board);
                match = board[idx - 1] || null;
            }
            if (!match) {
                return sock.sendMessage(from, {
                    text: `❌ No encontré el partido #${idx}. Escribe \`${prefix}apostar\` para ver la cartelera actual.`
                }, { quoted: msg });
            }
            const enriched = await enrichMatchWithSummary(match);
            return sock.sendMessage(from, {
                text: formatMatchInfoCard({ match: enriched, styleText, prefix, indexHint: idx })
            }, { quoted: msg });
        }

        let stake = null;
        let amountIdx = -1;

        for (let i = args.length - 1; i >= 0; i--) {
            const tok = args[i];
            if (/^(todo|all|allin|all-in|max|mitad|half|medio)$/i.test(tok) || /\d+[km]$/i.test(tok) || /[,$]/.test(tok)) {
                const parsed = parseBetAmountToken(tok, econUser.coins);
                if (parsed !== null) {
                    stake = parsed;
                    amountIdx = i;
                    break;
                }
            }
        }

        if (amountIdx === -1) {
            for (let i = args.length - 1; i >= 0; i--) {
                const tok = args[i];
                if (!/^\d+$/.test(tok) || /^0/.test(tok)) continue;
                const val = Number(tok);

                const isBoardSideShortcut = args.length === 2 && /^\d{1,2}$/.test(args[0]) && i === 1 && (val === 1 || val === 2);
                if (isBoardSideShortcut) continue;
                if (val >= 100 || (i > 0 && val >= MIN_BET_COINS)) {
                    stake = val;
                    amountIdx = i;
                    break;
                }
            }
        }

        const remTokens = args.filter((_, i) => i !== amountIdx);

        if (stake === null) {
            if (remTokens.length > 0 && /^\d{1,2}$/.test(remTokens[0])) {
                return sock.sendMessage(from, {
                    text: `⚠️ Indica cuánto quieres apostar en el partido *#${remTokens[0]}*.\nEjemplo: \`${prefix}apostar ${remTokens[0]} local 1000\``
                }, { quoted: msg });
            }
            const queryOnly = cleanFillerTokens(remTokens).filter(t => parsePickToken(t) === null).join(' ').trim();
            if (!queryOnly) {
                return sock.sendMessage(from, {
                    text: `⚠️ Indica cuánto quieres apostar.\nEjemplo: \`${prefix}apostar 1 local 5000\` o \`${prefix}apostar Lakers 5000\``
                }, { quoted: msg });
            }
            const { matchesFound: found } = await findTeamMatchesWide(queryOnly);
            if (found.length === 0) {
                return sock.sendMessage(from, {
                    text: `❌ No encontré un partido para *"${queryOnly}"* ni detecté un monto válido.\nUsa \`${prefix}apostar\` para ver los juegos y ejemplos.`
                }, { quoted: msg });
            }
            const enriched = await enrichMatchWithSummary(found[0].match);
            return sock.sendMessage(from, {
                text: formatMatchInfoCard({ match: enriched, styleText, prefix })
            }, { quoted: msg });
        }

        if (stake < MIN_BET_COINS) {
            return sock.sendMessage(from, {
                text: econUser.coins < MIN_BET_COINS && /^(todo|all|allin|mitad|half)$/i.test(args[amountIdx] || '')
                    ? `💸 Necesitas al menos *${formatMoney(MIN_BET_COINS)} monedas* para apostar (tienes ${formatMoney(econUser.coins)}). Usa \`${prefix}tarea\` o \`${prefix}diario\`.`
                    : `⚠️ La apuesta mínima es de *${formatMoney(MIN_BET_COINS)} monedas*.`
            }, { quoted: msg });
        }

        let targetMatch = null;
        let pickSide = null;
        let workTokens = [...remTokens];

        if (workTokens.length > 0 && /^\d{1,2}$/.test(workTokens[0])) {
            const idx = Number(workTokens[0]);
            targetMatch = getChatBoardMatch(from, idx);
            if (!targetMatch) {
                const slate = await fetchSlate({ includeDays: 1 });
                const board = buildCuratedBoard(slate);
                saveChatBoard(from, board);
                targetMatch = board[idx - 1] || null;
            }
            if (!targetMatch) {
                return sock.sendMessage(from, {
                    text: `❌ El partido *#${idx}* no existe en la cartelera actual. Escribe \`${prefix}apostar\` para ver la lista actualizada.`
                }, { quoted: msg });
            }
            workTokens = workTokens.slice(1);
        }

        const restAfterPick = [];
        for (const tok of workTokens) {
            const p = parsePickToken(tok);
            if (p && !pickSide) {
                pickSide = p;
            } else {
                restAfterPick.push(tok);
            }
        }

        const teamQuery = cleanFillerTokens(restAfterPick).join(' ').trim();

        if (!targetMatch) {
            if (!teamQuery) {
                return sock.sendMessage(from, {
                    text: `⚠️ Indica el número de cartelera o el equipo.\nEjemplo: \`${prefix}apostar 1 local ${formatMoney(stake)}\` o \`${prefix}apostar Lakers ${formatMoney(stake)}\``
                }, { quoted: msg });
            }
            const { slate, matchesFound } = await findTeamMatchesWide(teamQuery, { onlyBettable: true });
            if (matchesFound.length === 0) {
                const anyMatches = findMatchesByTeamQuery(slate, teamQuery, { onlyBettable: false });
                if (anyMatches.length > 0) {
                    const st = anyMatches[0].match;
                    return sock.sendMessage(from, {
                        text: st.state === 'in'
                            ? `⏳ *${st.matchTitle}* ya comenzó (*EN VIVO* — ${st.detail}). Solo se aceptan apuestas antes del inicio.`
                            : `🔒 *${st.matchTitle}* ya terminó (${st.detail}). Revisa \`${prefix}apostar\` para próximos partidos.`
                    }, { quoted: msg });
                }
                return sock.sendMessage(from, {
                    text: `❌ No encontré partidos próximos disponibles para *"${teamQuery}"*.\nUsa \`${prefix}apostar\` para ver los juegos abiertos.`
                }, { quoted: msg });
            }

            if (matchesFound.length > 1 && matchesFound[0].score === matchesFound[1].score && matchesFound[0].match.matchKey !== matchesFound[1].match.matchKey && !pickSide) {
                const opts = matchesFound.slice(0, 4).map((f, i) => `• *${f.match.matchTitle}* (${f.match.leagueLabel} — ${formatKickoffLocal(f.match.kickoffIso)})`).join('\n');
                return sock.sendMessage(from, {
                    text: `🔎 Encontré varios partidos parecidos para *"${teamQuery}"*. Usa el número de cartelera con \`${prefix}apostar\`:\n\n${opts}`
                }, { quoted: msg });
            }

            targetMatch = matchesFound[0].match;
            if (!pickSide) pickSide = matchesFound[0].matchedSide;
        } else if (!pickSide && teamQuery) {

            const singleScored = findMatchesByTeamQuery([targetMatch], teamQuery);
            if (singleScored.length > 0) {
                pickSide = singleScored[0].matchedSide;
            }
        }

        if (!pickSide) {
            return sock.sendMessage(from, {
                text: `⚠️ Indica a quién o qué apuestas en *${targetMatch.matchTitle}*:\n` +
                      `• \`${prefix}apostar ... local\` (${targetMatch.home.shortName})\n` +
                      (targetMatch.allowDraw ? `• \`${prefix}apostar ... empate\`\n` : '') +
                      `• \`${prefix}apostar ... visita\` (${targetMatch.away.shortName})\n` +
                      `• \`${prefix}apostar ... altas\` o \`bajas\``
            }, { quoted: msg });
        }

        await sock.sendMessage(from, { react: { text: '🎟️', key: msg.key } });
        const betRes = await placeSportsBet({
            sock,
            msg,
            sender,
            from,
            participants,
            match: targetMatch,
            pickSide,
            stake
        });

        if (!betRes.ok) {
            return sock.sendMessage(from, { text: betRes.error }, { quoted: msg });
        }

        const { ticket, remainingCoins } = betRes;
        const tag = formatMentionTag({ jid: sender, participants, isGroup });
        const gananciaNeta = ticket.potentialPayout - ticket.stake;

        let slip = `🎟️ | *${styleText('BOLETO DE APUESTA CONFIRMADO')}* | 🎟️\n\n`;
        slip += `🧾 *Boleto ID:* #${ticket.id}\n`;
        slip += `👤 *Apostador:* ${tag.text}\n`;
        slip += `${ticket.emoji} *Partido:* ${ticket.matchTitle} _(${ticket.leagueLabel})_\n`;
        slip += `🕒 *Inicio:* ${formatKickoffLocal(ticket.kickoffIso)}\n`;
        slip += `🎯 *Tu Apuesta:* *${ticket.pickLabel}*\n`;
        slip += `📈 *Cuota / Momio:* *${ticket.odds.toFixed(2)}x* _(${formatAmericanOdds(ticket.odds)} • ${ticket.oddsSource})_\n`;
        slip += `────────────────────────\n`;
        slip += `🪙 *Apostado:* ${formatMoney(ticket.stake)} monedas\n`;
        slip += `🏆 *Pago Potencial:* *${formatMoney(ticket.potentialPayout)} monedas* _(+${formatMoney(gananciaNeta)} netos)_\n`;
        slip += `💰 *Saldo restante:* ${formatMoney(remainingCoins)} monedas\n\n`;
        slip += `🤖 _James revisará las estadísticas al terminar el partido y pagará automáticamente a los ganadores._\n`;
        slip += `_Cancelar antes de 15m del inicio: \`${prefix}apostar cancelar ${ticket.id}\`_`;

        return sock.sendMessage(from, {
            text: slip,
            mentions: tag.mentionJid ? [tag.mentionJid] : []
        }, { quoted: msg });
    }
};

