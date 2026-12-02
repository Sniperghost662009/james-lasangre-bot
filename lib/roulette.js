import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
    loadEconomyDB,
    saveEconomyDB,
    formatCoins,
    parseBetAmountToken,
    normalizeCoinTokens,
    resolveLinkedEconomyUser
} from './economy.js';

const RULETA_DB_PATH = path.join(process.cwd(), 'ruleta.json');
const HISTORY_LIMIT = 60;
const MAX_BETS_PER_SPIN = 6;
export const MIN_ROULETTE_STAKE = 1;

export const ROULETTE_WHEEL = [
    0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13,
    36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14,
    31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26
];

export const RED_NUMBERS = new Set([
    1, 3, 5, 7, 9, 12, 14, 16, 18,
    19, 21, 23, 25, 27, 30, 32, 34, 36
]);

export { formatCoins, parseBetAmountToken };

export function getPocketMeta(n) {
    const num = Number(n);
    if (!Number.isInteger(num) || num < 0 || num > 36) return null;
    if (num === 0) {
        return {
            number: 0,
            color: 'green',
            colorLabel: 'Verde',
            emoji: '🟢',
            parity: null,
            half: null,
            dozen: null,
            column: null
        };
    }
    const isRed = RED_NUMBERS.has(num);
    return {
        number: num,
        color: isRed ? 'red' : 'black',
        colorLabel: isRed ? 'Rojo' : 'Negro',
        emoji: isRed ? '🔴' : '⚫',
        parity: num % 2 === 0 ? 'even' : 'odd',
        half: num <= 18 ? 'low' : 'high',
        dozen: num <= 12 ? 1 : num <= 24 ? 2 : 3,
        column: ((num - 1) % 3) + 1
    };
}

export function formatWheelStrip(winningNumber, radius = 2) {
    const idx = ROULETTE_WHEEL.indexOf(winningNumber);
    if (idx === -1) return '';
    const len = ROULETTE_WHEEL.length;
    const parts = [];
    for (let offset = -radius; offset <= radius; offset++) {
        const pocketNum = ROULETTE_WHEEL[(idx + offset + len) % len];
        const meta = getPocketMeta(pocketNum);
        if (offset === 0) {
            parts.push(`🎯 *${meta.emoji} ${meta.number}*`);
        } else {
            parts.push(`${meta.emoji}${meta.number}`);
        }
    }
    return parts.join(' │ ');
}

function makeStraightSpec(num) {
    const meta = getPocketMeta(num);
    if (!meta) return null;
    return {
        type: 'straight',
        key: `num:${num}`,
        label: `Pleno ${meta.emoji} ${num}`,
        oddsText: '35:1',
        multiplier: 36,
        matches: (p) => p.number === num
    };
}

const OUTSIDE_BETS = [
    {
        type: 'outside',
        key: 'red',
        label: '🔴 Rojo',
        oddsText: '1:1',
        multiplier: 2,
        aliases: ['rojo', 'roja', 'rojos', 'rojas', 'red', 'colorado'],
        matches: (p) => p.color === 'red'
    },
    {
        type: 'outside',
        key: 'black',
        label: '⚫ Negro',
        oddsText: '1:1',
        multiplier: 2,
        aliases: ['negro', 'negra', 'negros', 'negras', 'black'],
        matches: (p) => p.color === 'black'
    },
    {
        type: 'outside',
        key: 'even',
        label: '🔢 Par',
        oddsText: '1:1',
        multiplier: 2,
        aliases: ['par', 'pares', 'even'],
        matches: (p) => p.parity === 'even'
    },
    {
        type: 'outside',
        key: 'odd',
        label: '🔢 Impar',
        oddsText: '1:1',
        multiplier: 2,
        aliases: ['impar', 'impares', 'odd', 'nones'],
        matches: (p) => p.parity === 'odd'
    },
    {
        type: 'outside',
        key: 'low',
        label: '⬇️ Bajos (1-18)',
        oddsText: '1:1',
        multiplier: 2,
        aliases: ['bajo', 'bajos', 'baja', 'bajas', 'low', 'chico', 'chicos', 'falta', '1-18', '1a18'],
        matches: (p) => p.half === 'low'
    },
    {
        type: 'outside',
        key: 'high',
        label: '⬆️ Altos (19-36)',
        oddsText: '1:1',
        multiplier: 2,
        aliases: ['alto', 'altos', 'alta', 'altas', 'high', 'grande', 'grandes', 'pasa', '19-36', '19a36'],
        matches: (p) => p.half === 'high'
    },
    {
        type: 'outside',
        key: 'dozen1',
        label: '📦 1ra Docena (1-12)',
        oddsText: '2:1',
        multiplier: 3,
        aliases: ['docena1', '1docena', '1radocena', 'd1', '1-12', '1a12', 'primera'],
        matches: (p) => p.dozen === 1
    },
    {
        type: 'outside',
        key: 'dozen2',
        label: '📦 2da Docena (13-24)',
        oddsText: '2:1',
        multiplier: 3,
        aliases: ['docena2', '2docena', '2dadocena', 'd2', '13-24', '13a24', 'segunda'],
        matches: (p) => p.dozen === 2
    },
    {
        type: 'outside',
        key: 'dozen3',
        label: '📦 3ra Docena (25-36)',
        oddsText: '2:1',
        multiplier: 3,
        aliases: ['docena3', '3docena', '3radocena', 'd3', '25-36', '25a36', 'tercera'],
        matches: (p) => p.dozen === 3
    },
    {
        type: 'outside',
        key: 'col1',
        label: '📊 Columna 1 (1,4..34)',
        oddsText: '2:1',
        multiplier: 3,
        aliases: ['col1', 'columna1', 'c1'],
        matches: (p) => p.column === 1
    },
    {
        type: 'outside',
        key: 'col2',
        label: '📊 Columna 2 (2,5..35)',
        oddsText: '2:1',
        multiplier: 3,
        aliases: ['col2', 'columna2', 'c2'],
        matches: (p) => p.column === 2
    },
    {
        type: 'outside',
        key: 'col3',
        label: '📊 Columna 3 (3,6..36)',
        oddsText: '2:1',
        multiplier: 3,
        aliases: ['col3', 'columna3', 'c3'],
        matches: (p) => p.column === 3
    }
];

const OUTSIDE_LOOKUP = new Map();
for (const spec of OUTSIDE_BETS) {
    for (const alias of spec.aliases) OUTSIDE_LOOKUP.set(alias, spec);
}

const ORDINAL_INDEX = {
    '1': '1', '1ra': '1', primera: '1', primer: '1',
    '2': '2', '2da': '2', segunda: '2', segundo: '2',
    '3': '3', '3ra': '3', tercera: '3', tercer: '3'
};

const ROULETTE_FILLER = new Set([
    'a', 'al', 'en', 'la', 'el', 'los', 'las', 'lo', 'por', 'para', 'con', 'de', 'del', 'que', 'mi',
    'ruleta', 'roulette', 'casino', 'rl', 'gira', 'girar', 'juega', 'jugar', 'apuesta', 'apostar', 'apuestale',
    'cae', 'caiga', 'sale', 'salga', 'gana', 'gane', 'ficha', 'fichas', 'color', 'casilla',
    'moneda', 'monedas', 'coin', 'coins', 'peso', 'pesos', 'dolar', 'dolares', 'varo', 'varos'
]);

const foldLower = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function combineRouletteMultiTokens(tokens) {
    const out = [];
    for (let i = 0; i < tokens.length; i++) {
        const cur = foldLower(tokens[i]);
        const next = foldLower(tokens[i + 1] || '');
        const third = foldLower(tokens[i + 2] || '');

        if (/^(docena|doc)$/.test(cur) && ORDINAL_INDEX[next]) {
            out.push(`docena${ORDINAL_INDEX[next]}`);
            i++;
            continue;
        }
        if (ORDINAL_INDEX[cur] && /^(docena|doc)$/.test(next)) {
            out.push(`docena${ORDINAL_INDEX[cur]}`);
            i++;
            continue;
        }
        if (/^(columna|col)$/.test(cur) && ORDINAL_INDEX[next]) {
            out.push(`col${ORDINAL_INDEX[next]}`);
            i++;
            continue;
        }
        if (ORDINAL_INDEX[cur] && /^(columna|col)$/.test(next)) {
            out.push(`col${ORDINAL_INDEX[cur]}`);
            i++;
            continue;
        }
        if ((cur === '1' && next === 'a' && (third === '18' || third === '12')) ||
            (cur === '13' && next === 'a' && third === '24') ||
            (cur === '25' && next === 'a' && third === '36') ||
            (cur === '19' && next === 'a' && third === '36')) {
            out.push(`${cur}-${third}`);
            i += 2;
            continue;
        }
        if (/^(numero|num|pleno|directo)$/.test(cur)) {
            if (/^(verde|cero)$/.test(next)) {
                out.push('p:0');
                i++;
                continue;
            }
            if (/^\d+$/.test(next)) {
                out.push(`p:${Number(next)}`);
                i++;
                continue;
            }
        }
        out.push(tokens[i]);
    }
    return out;
}

function resolveExplicitMarketToken(tok) {
    const low = foldLower(tok);
    if (low === 'verde' || low === 'cero' || low === 'green' || low === '0') {
        return { spec: makeStraightSpec(0) };
    }
    if (/^p:\d+$/.test(low)) {
        const n = Number(low.slice(2));
        const spec = makeStraightSpec(n);
        return spec ? { spec } : { error: `⚠️ En la ruleta europea solo existen números del *0 al 36* (recibí *${n}*).` };
    }
    if (OUTSIDE_LOOKUP.has(low)) {
        return { spec: OUTSIDE_LOOKUP.get(low) };
    }
    return null;
}

function isExplicitAmountFormat(tok) {
    return /^(todo|all|allin|all-in|max|mitad|half|medio)$/i.test(tok) || /\d+[km]\$?$/i.test(tok) || /[,$]/.test(tok);
}

function parseSingleRouletteChunk(chunkStr, userCoins) {

    const rawPieces = chunkStr
        .trim()
        .split(/\s+/)
        .flatMap(w => (w.includes(':') && !/^p:/i.test(w) ? w.split(':') : [w]))
        .filter(Boolean);

    const normalized = combineRouletteMultiTokens(normalizeCoinTokens(rawPieces));
    const tokens = normalized.filter(t => !ROULETTE_FILLER.has(foldLower(t)));
    if (tokens.length === 0) {
        return { error: '⚠️ Especifica una jugada de ruleta y un monto. Ejemplo: `#ruleta rojo 1000` o `#ruleta 17 500`.' };
    }

    let marketSpec = null;
    const candidates = [];

    for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i];
        const low = foldLower(tok);

        if (isExplicitAmountFormat(tok)) {
            candidates.push({ i, tok, kind: 'explicitAmount', val: parseBetAmountToken(tok, userCoins) });
            continue;
        }
        if (/^p:\d+$/.test(low) || low === 'verde' || low === 'cero' || low === 'green' || OUTSIDE_LOOKUP.has(low)) {
            const resolved = resolveExplicitMarketToken(tok);
            if (resolved?.error) return { error: resolved.error };
            if (resolved?.spec) {
                if (marketSpec) {
                    return { error: `⚠️ Separa múltiples jugadas con coma (\`,\`), por ejemplo: \`#ruleta rojo 2000, 17 500\`.` };
                }
                marketSpec = resolved.spec;
                candidates.push({ i, tok, kind: 'market' });
                continue;
            }
        }
        if (/^\d+$/.test(tok)) {
            const num = Number(tok);
            candidates.push({ i, tok, kind: 'plainInt', val: num });
            continue;
        }
        return { error: `❌ No reconocí la jugada *"${tok}"* en la ruleta.\nUsa \`rojo\`, \`negro\`, \`par\`, \`impar\`, \`bajos\`, \`altos\`, \`docena1/2/3\`, \`col1/2/3\` o un número del \`0\` al \`36\`.` };
    }

    const explicitAmounts = candidates.filter(c => c.kind === 'explicitAmount');
    const plainInts = candidates.filter(c => c.kind === 'plainInt');

    let stake = null;
    if (marketSpec) {
        if (explicitAmounts.length > 0) {
            stake = explicitAmounts[explicitAmounts.length - 1].val;
        } else if (plainInts.length > 0) {
            stake = plainInts[plainInts.length - 1].val;
        } else {
            return { error: `⚠️ Indica cuánto quieres apostar en *${marketSpec.label}*. Ejemplo: \`#ruleta ${marketSpec.key === 'straight' ? '0' : tokens[0]} 1000\`` };
        }
    } else if (explicitAmounts.length > 0) {
        stake = explicitAmounts[explicitAmounts.length - 1].val;
        if (plainInts.length === 1) {
            const pNum = plainInts[0].val;
            marketSpec = makeStraightSpec(pNum);
            if (!marketSpec) {
                return { error: `⚠️ En la ruleta europea solo existen números del *0 al 36* (recibí *${pNum}*).` };
            }
        } else {
            return { error: '⚠️ Falta indicar a qué apuestas en la ruleta (`rojo`, `negro`, `par`, `impar`, `docena1`, `col1` o número `0-36`).' };
        }
    } else if (plainInts.length === 1) {
        const pNum = plainInts[0].val;
        if (pNum > 36) {
            return { error: '⚠️ Indica también tu jugada (`rojo`, `negro`, `par`, `impar`, `docena1`, `col1` o un número `0-36`).' };
        }
        return { error: `⚠️ Indica cuánto quieres apostar al número *${pNum}*. Ejemplo: \`#ruleta ${pNum} 1000\`` };
    } else if (plainInts.length === 2) {
        const [a, b] = plainInts;
        const aIsPocket = a.val >= 0 && a.val <= 36;
        const bIsPocket = b.val >= 0 && b.val <= 36;
        if (aIsPocket && !bIsPocket) {
            marketSpec = makeStraightSpec(a.val);
            stake = b.val;
        } else if (!aIsPocket && bIsPocket) {
            marketSpec = makeStraightSpec(b.val);
            stake = a.val;
        } else if (aIsPocket && bIsPocket) {

            marketSpec = makeStraightSpec(a.val);
            stake = b.val;
        } else {
            return { error: `⚠️ En la ruleta europea solo existen números del *0 al 36* (recibí *${a.val}* y *${b.val}*).` };
        }
    } else {
        return { error: '⚠️ Usa `#ruleta <jugada> <monto>` o separa varias fichas con coma (ej. `#ruleta rojo 2000, 17 500`).' };
    }

    if (!Number.isFinite(stake) || stake < MIN_ROULETTE_STAKE) {
        if (userCoins < MIN_ROULETTE_STAKE && explicitAmounts.some(a => /^(todo|all|allin|all-in|max|mitad|half|medio)$/i.test(a.tok))) {
            return { error: `💸 No tienes monedas disponibles para apostar (saldo: *${formatCoins(userCoins)}*). Usa \`#tarea\` o \`#diario\`.` };
        }
        return { error: `⚠️ La apuesta mínima por ficha es de *${MIN_ROULETTE_STAKE} moneda*.` };
    }

    return { bet: { spec: marketSpec, stake } };
}

export function parseRouletteBets(rawArgs = [], userCoins = 0) {
    const joined = rawArgs.map(a => String(a || '').trim()).filter(Boolean).join(' ').trim();
    if (!joined) return { ok: false, error: '⚠️ Indica tu jugada y el monto.' };

    const chunks = joined
        .split(/(?:;\s*|\+\s*|,(?!\d{3}\b)\s*)/)
        .map(s => s.trim())
        .filter(Boolean);

    if (chunks.length > MAX_BETS_PER_SPIN) {
        return { ok: false, error: `⚠️ Máximo *${MAX_BETS_PER_SPIN} fichas* por giro para mantener clara la mesa.` };
    }

    const bets = [];
    for (const chunk of chunks) {
        const res = parseSingleRouletteChunk(chunk, userCoins);
        if (res.error) return { ok: false, error: res.error };
        bets.push(res.bet);
    }

    return { ok: true, bets };
}

export function loadRouletteDB() {
    try {
        if (!fs.existsSync(RULETA_DB_PATH)) {
            const empty = { totalSpins: 0, history: [], stats: {} };
            fs.writeFileSync(RULETA_DB_PATH, JSON.stringify(empty, null, 2));
            return empty;
        }
        const raw = JSON.parse(fs.readFileSync(RULETA_DB_PATH, 'utf-8'));
        return {
            totalSpins: Number(raw?.totalSpins) || 0,
            history: Array.isArray(raw?.history) ? raw.history : [],
            stats: raw?.stats && typeof raw.stats === 'object' ? raw.stats : {}
        };
    } catch (e) {
        console.error('[ROULETTE] Error leyendo ruleta.json:', e.message);
        return { totalSpins: 0, history: [], stats: {} };
    }
}

export function saveRouletteDB(db) {
    try {
        const clean = {
            totalSpins: Number(db.totalSpins) || 0,
            history: (db.history || []).slice(-HISTORY_LIMIT),
            stats: db.stats || {}
        };
        fs.writeFileSync(RULETA_DB_PATH, JSON.stringify(clean, null, 2));
    } catch (e) {
        console.error('[ROULETTE] Error guardando ruleta.json:', e.message);
    }
}

export function computeRouletteAnalytics(history = []) {
    const counts = new Map();
    let red = 0;
    let black = 0;
    let green = 0;
    for (const h of history) {
        const n = Number(h.number);
        counts.set(n, (counts.get(n) || 0) + 1);
        if (h.color === 'red') red++;
        else if (h.color === 'black') black++;
        else green++;
    }
    const hotNumbers = Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1] || a[0] - b[0])
        .slice(0, 4)
        .map(([num, count]) => ({ ...getPocketMeta(num), count }));
    return { red, black, green, total: history.length, hotNumbers };
}

export async function playRouletteRound({ sock, sender, participants = [], bets, forcedNumber = null }) {
    const econDb = loadEconomyDB();
    const { econUser } = await resolveLinkedEconomyUser(econDb, sock, sender, participants);

    const totalStake = bets.reduce((s, b) => s + b.stake, 0);
    if ((econUser.coins || 0) < totalStake) {
        return {
            ok: false,
            error: `💸 Saldo insuficiente en la mesa.\n• *Tu saldo:* ${formatCoins(econUser.coins)} monedas\n• *Total apostado:* ${formatCoins(totalStake)} monedas\n💡 _Usa \`#tarea\` o \`#diario\` para conseguir más monedas._`
        };
    }

    const winningNumber = Number.isInteger(forcedNumber) && forcedNumber >= 0 && forcedNumber <= 36
        ? forcedNumber
        : crypto.randomInt(0, 37);
    const pocket = getPocketMeta(winningNumber);

    let totalPayout = 0;
    const outcomes = bets.map(({ spec, stake }) => {
        const won = spec.matches(pocket);
        const payout = won ? stake * spec.multiplier : 0;
        totalPayout += payout;
        return { spec, stake, won, payout };
    });

    econUser.coins = Math.max(0, (econUser.coins || 0) - totalStake + totalPayout);
    saveEconomyDB(econDb);

    const rDb = loadRouletteDB();
    rDb.totalSpins++;
    rDb.history.push({
        number: pocket.number,
        color: pocket.color,
        emoji: pocket.emoji,
        at: Date.now()
    });
    if (!rDb.stats[econUser.cleanId]) {
        rDb.stats[econUser.cleanId] = { spins: 0, wins: 0, staked: 0, returned: 0, bestWin: 0 };
    }
    const st = rDb.stats[econUser.cleanId];
    st.spins++;
    st.staked += totalStake;
    st.returned += totalPayout;
    const netProfit = totalPayout - totalStake;
    if (netProfit > 0) st.wins++;
    if (netProfit > (st.bestWin || 0)) st.bestWin = netProfit;
    saveRouletteDB(rDb);

    return {
        ok: true,
        pocket,
        wheelStrip: formatWheelStrip(winningNumber),
        outcomes,
        totalStake,
        totalPayout,
        netProfit,
        newBalance: econUser.coins,
        history: rDb.history,
        userKey: econUser.cleanId
    };
}

