import axios from 'axios';
import fs from 'fs';
import path from 'path';
import {
    loadEconomyDB,
    saveEconomyDB,
    getUserEconomy,
    formatCoins as formatMoney,
    parseBetAmountToken,
    resolveLinkedEconomyUser as resolveBettorEconomy
} from './economy.js';

export { formatMoney, parseBetAmountToken, resolveBettorEconomy };
import {
    getCleanId,
    stripDeviceFromJid,
    getLinkedCleanIds,
    resolveMentionForChat,
    getPreferredName,
    normalizeText
} from './profiles.js';

const BETS_DB_PATH = path.join(process.cwd(), 'apuestas.json');
const ESPN_BASE = 'https://site.api.espn.com/apis/site/v2/sports';
const SLATE_CACHE_TTL_MS = 90_000;
const BOARD_CACHE_TTL_MS = 25 * 60_000;
const MONITOR_INTERVAL_MS = 2 * 60_000;
const SETTLED_HISTORY_LIMIT = 400;

export const MIN_BET_COINS = 1;
export const CANCEL_MIN_LEAD_MS = 15 * 60_000;

const calcWinningPayout = (stake, odds) => Math.max(stake + 1, Math.round(stake * odds));

export const SPORTS_LEAGUES = [

    {
        id: 'mex.1', sport: 'soccer', league: 'mex.1', type: 'team',
        label: 'Liga MX', emoji: '⚽', allowDraw: true, defaultOU: 2.5, priority: 1,
        aliases: ['futbol', 'fútbol', 'soccer', 'ligamx', 'liga mx', 'mx', 'mexico']
    },
    {
        id: 'uefa.champions', sport: 'soccer', league: 'uefa.champions', type: 'team',
        label: 'Champions League', emoji: '🏆', allowDraw: true, defaultOU: 2.5, priority: 1,
        aliases: ['futbol', 'fútbol', 'soccer', 'champions', 'ucl', 'europa']
    },
    {
        id: 'esp.1', sport: 'soccer', league: 'esp.1', type: 'team',
        label: 'La Liga', emoji: '⚽', allowDraw: true, defaultOU: 2.5, priority: 2,
        aliases: ['futbol', 'fútbol', 'soccer', 'laliga', 'la liga', 'espana', 'españa']
    },
    {
        id: 'eng.1', sport: 'soccer', league: 'eng.1', type: 'team',
        label: 'Premier League', emoji: '⚽', allowDraw: true, defaultOU: 2.5, priority: 2,
        aliases: ['futbol', 'fútbol', 'soccer', 'premier', 'inglaterra', 'epl']
    },
    {
        id: 'ita.1', sport: 'soccer', league: 'ita.1', type: 'team',
        label: 'Serie A', emoji: '⚽', allowDraw: true, defaultOU: 2.5, priority: 3,
        aliases: ['futbol', 'fútbol', 'soccer', 'seriea', 'serie a', 'italia']
    },
    {
        id: 'ger.1', sport: 'soccer', league: 'ger.1', type: 'team',
        label: 'Bundesliga', emoji: '⚽', allowDraw: true, defaultOU: 2.5, priority: 3,
        aliases: ['futbol', 'fútbol', 'soccer', 'bundesliga', 'alemania']
    },
    {
        id: 'fra.1', sport: 'soccer', league: 'fra.1', type: 'team',
        label: 'Ligue 1', emoji: '⚽', allowDraw: true, defaultOU: 2.5, priority: 4,
        aliases: ['futbol', 'fútbol', 'soccer', 'ligue1', 'ligue 1', 'francia']
    },
    {
        id: 'uefa.nations', sport: 'soccer', league: 'uefa.nations', type: 'team',
        label: 'UEFA Nations League', emoji: '🌍', allowDraw: true, defaultOU: 2.5, priority: 2,
        aliases: ['futbol', 'fútbol', 'soccer', 'nations', 'selecciones', 'europa']
    },
    {
        id: 'fifa.friendly', sport: 'soccer', league: 'fifa.friendly', type: 'team',
        label: 'Amistosos FIFA', emoji: '🌍', allowDraw: true, defaultOU: 2.5, priority: 3,
        aliases: ['futbol', 'fútbol', 'soccer', 'amistosos', 'selecciones', 'fifa']
    },
    {
        id: 'conmebol.libertadores', sport: 'soccer', league: 'conmebol.libertadores', type: 'team',
        label: 'Copa Libertadores', emoji: '🏆', allowDraw: true, defaultOU: 2.5, priority: 2,
        aliases: ['futbol', 'fútbol', 'soccer', 'libertadores', 'conmebol']
    },
    {
        id: 'bra.1', sport: 'soccer', league: 'bra.1', type: 'team',
        label: 'Brasileirão', emoji: '⚽', allowDraw: true, defaultOU: 2.5, priority: 4,
        aliases: ['futbol', 'fútbol', 'soccer', 'brasil', 'brasileirao']
    },
    {
        id: 'arg.1', sport: 'soccer', league: 'arg.1', type: 'team',
        label: 'Liga Argentina', emoji: '⚽', allowDraw: true, defaultOU: 2.5, priority: 4,
        aliases: ['futbol', 'fútbol', 'soccer', 'argentina', 'lpf']
    },
    {
        id: 'usa.1', sport: 'soccer', league: 'usa.1', type: 'team',
        label: 'MLS', emoji: '⚽', allowDraw: true, defaultOU: 2.5, priority: 5,
        aliases: ['futbol', 'fútbol', 'soccer', 'mls']
    },

    {
        id: 'nba', sport: 'basketball', league: 'nba', type: 'team',
        label: 'NBA', emoji: '🏀', allowDraw: false, defaultOU: null, priority: 1,
        aliases: ['nba', 'basket', 'basquet', 'basquetbol', 'baloncesto']
    },
    {
        id: 'nfl', sport: 'football', league: 'nfl', type: 'team',
        label: 'NFL', emoji: '🏈', allowDraw: false, defaultOU: null, priority: 1,
        aliases: ['nfl', 'americano', 'futbol americano']
    },
    {
        id: 'ufc', sport: 'mma', league: 'ufc', type: 'fight',
        label: 'UFC / MMA', emoji: '🥊', allowDraw: false, defaultOU: null, priority: 2,
        aliases: ['ufc', 'mma', 'pelea', 'peleas', 'lucha', 'combate']
    },
    {
        id: 'mlb', sport: 'baseball', league: 'mlb', type: 'team',
        label: 'MLB', emoji: '⚾', allowDraw: false, defaultOU: 8.5, priority: 3,
        aliases: ['mlb', 'beisbol', 'béisbol', 'baseball']
    },
    {
        id: 'nhl', sport: 'hockey', league: 'nhl', type: 'team',
        label: 'NHL', emoji: '🏒', allowDraw: false, defaultOU: 5.5, priority: 4,
        aliases: ['nhl', 'hockey']
    },
    {
        id: 'atp', sport: 'tennis', league: 'atp', type: 'tennis',
        label: 'Tenis ATP', emoji: '🎾', allowDraw: false, defaultOU: null, priority: 4,
        aliases: ['tenis', 'tennis', 'atp']
    },
    {
        id: 'wta', sport: 'tennis', league: 'wta', type: 'tennis',
        label: 'Tenis WTA', emoji: '🎾', allowDraw: false, defaultOU: null, priority: 5,
        aliases: ['tenis', 'tennis', 'wta']
    }
];

const TEAM_ALIASES = {

    america: 'club america',
    aguilas: 'club america',
    chivas: 'guadalajara',
    pumas: 'pumas unam',
    rayados: 'monterrey',
    maquina: 'cruz azul',
    barca: 'barcelona',
    madrid: 'real madrid',
    atleti: 'atletico madrid',
    manutd: 'manchester united',
    mancity: 'manchester city',
    spurs: 'tottenham',
    psg: 'paris saint germain',
    bayern: 'bayern munich',
    inter: 'internazionale',
    pats: 'new england patriots',
    niners: 'san francisco 49ers',
    sixers: 'philadelphia 76ers',

    italia: 'italy',
    suiza: 'switzerland',
    alemania: 'germany',
    francia: 'france',
    espana: 'spain',
    inglaterra: 'england',
    belgica: 'belgium',
    escocia: 'scotland',
    gales: 'wales',
    irlanda: 'ireland',
    'irlanda del norte': 'northern ireland',
    'paises bajos': 'netherlands',
    holanda: 'netherlands',
    dinamarca: 'denmark',
    suecia: 'sweden',
    noruega: 'norway',
    finlandia: 'finland',
    islandia: 'iceland',
    polonia: 'poland',
    hungria: 'hungary',
    croacia: 'croatia',
    eslovenia: 'slovenia',
    eslovaquia: 'slovakia',
    chequia: 'czechia',
    'republica checa': 'czechia',
    ucrania: 'ukraine',
    rumania: 'romania',
    turquia: 'turkey',
    grecia: 'greece',
    chipre: 'cyprus',
    rusia: 'russia',
    brasil: 'brazil',
    'estados unidos': 'united states',
    eeuu: 'united states',
    japon: 'japan',
    'corea del sur': 'south korea',
    'arabia saudita': 'saudi arabia',
    'emiratos arabes': 'uae',
    singapur: 'singapore',
    marruecos: 'morocco',
    egipto: 'egypt',
    argelia: 'algeria',
    tunez: 'tunisia',
    camerun: 'cameroon',
    'costa de marfil': 'ivory coast',
    sudafrica: 'south africa',
    'nueva zelanda': 'new zealand',
    bosnia: 'bosnia herzegovina',
    'bosnia y herzegovina': 'bosnia herzegovina',
    lituania: 'lithuania',
    letonia: 'latvia',
    luxemburgo: 'luxembourg',
    bielorrusia: 'belarus',
    moldavia: 'moldova',
    azerbaiyan: 'azerbaijan',
    kazajistan: 'kazakhstan',
    macedonia: 'north macedonia',
    'macedonia del norte': 'north macedonia',
    chivas: 'guadalajara',
    rayados: 'monterrey',
    xolos: 'tijuana',
    pumas: 'unam',
    barca: 'barcelona',
    bayern: 'bayern munich'
};

const STAT_LABELS_ES = {
    possessionPct: 'Posesión %',
    totalShots: 'Tiros totales',
    shotsOnTarget: 'Tiros al arco',
    wonCorners: 'Tiros de esquina',
    foulsCommitted: 'Faltas',
    yellowCards: 'Tarjetas amarillas',
    redCards: 'Tarjetas rojas',
    offsides: 'Fueras de lugar',
    saves: 'Atajadas',
    accuratePasses: 'Pases precisos',
    fieldGoalPct: '% Tiros de campo',
    threePointFieldGoalPct: '% Triples',
    freeThrowPct: '% Tiros libres',
    totalRebounds: 'Rebotes',
    assists: 'Asistencias',
    steals: 'Robos',
    blocks: 'Tapones',
    turnovers: 'Pérdidas',
    totalYards: 'Yardas totales',
    netPassingYards: 'Yardas por pase',
    rushingYards: 'Yardas por tierra',
    firstDowns: '1ro y Diez',
    possessionTime: 'Posesión',
    shots: 'Tiros a puerta',
    hits: 'Hits / Golpes',
    powerPlayPct: '% Power Play',
    faceOffWinPercent: '% Faceoffs',
    homeRuns: 'Jonrones',
    errors: 'Errores',
    strikeouts: 'Ponches'
};

const slateCache = new Map();
const boardCacheByChat = new Map();
let activeSettlementPromise = null;

const clamp = (val, min, max) => Math.min(Math.max(val, min), max);
const roundOdds = (val) => Number(clamp(val, 1.08, 12.0).toFixed(2));

export function formatAmericanOdds(decimal) {
    const d = Number(decimal);
    if (!Number.isFinite(d) || d <= 1.01) return '+100';
    if (d >= 2.0) return `+${Math.round((d - 1) * 100)}`;
    return `-${Math.round(100 / (d - 1))}`;
}

export function americanToDecimal(ml) {
    const n = Number(ml);
    if (!Number.isFinite(n) || n === 0) return null;
    const dec = n > 0 ? 1 + n / 100 : 1 + 100 / Math.abs(n);
    return roundOdds(dec);
}

export function loadSportsbookDB() {
    try {
        if (!fs.existsSync(BETS_DB_PATH)) {
            const empty = { nextSeq: 1001, bets: [], stats: {} };
            fs.writeFileSync(BETS_DB_PATH, JSON.stringify(empty, null, 2));
            return empty;
        }
        const raw = JSON.parse(fs.readFileSync(BETS_DB_PATH, 'utf-8'));
        return {
            nextSeq: Number(raw?.nextSeq) || 1001,
            bets: Array.isArray(raw?.bets) ? raw.bets : [],
            stats: raw?.stats && typeof raw.stats === 'object' ? raw.stats : {}
        };
    } catch (e) {
        console.error('[SPORTSBOOK] Error leyendo apuestas.json:', e.message);
        return { nextSeq: 1001, bets: [], stats: {} };
    }
}

export function saveSportsbookDB(db) {
    try {

        const pending = db.bets.filter(b => b.status === 'pending');
        const settled = db.bets.filter(b => b.status !== 'pending').slice(-SETTLED_HISTORY_LIMIT);
        const pruned = {
            nextSeq: db.nextSeq,
            bets: [...settled, ...pending].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)),
            stats: db.stats || {}
        };
        fs.writeFileSync(BETS_DB_PATH, JSON.stringify(pruned, null, 2));
    } catch (e) {
        console.error('[SPORTSBOOK] Error guardando apuestas.json:', e.message);
    }
}

function recordUserBetStat(db, userKey, outcome, stake, payout) {
    if (!db.stats[userKey]) {
        db.stats[userKey] = { wins: 0, losses: 0, pushes: 0, staked: 0, returned: 0, bestWin: 0 };
    }
    const s = db.stats[userKey];
    if (outcome === 'won') {
        s.wins++;
        s.staked += stake;
        s.returned += payout;
        const net = payout - stake;
        if (net > (s.bestWin || 0)) s.bestWin = net;
    } else if (outcome === 'lost') {
        s.losses++;
        s.staked += stake;
    } else if (outcome === 'void') {
        s.pushes++;
    }
}

function formatYyyymmddUtc(offsetDays = 0, baseMs = Date.now()) {
    const d = new Date(baseMs + offsetDays * 86_400_000);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}${m}${day}`;
}

export function formatKickoffLocal(iso) {
    if (!iso) return 'Horario por confirmar';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'Horario por confirmar';
    const diffMs = d.getTime() - Date.now();

    let rel = '';
    if (diffMs > 0) {
        const mins = Math.round(diffMs / 60_000);
        if (mins < 60) rel = `en ${mins}m`;
        else if (mins < 24 * 60) rel = `en ${Math.floor(mins / 60)}h ${mins % 60}m`;
        else rel = `en ${Math.floor(mins / (24 * 60))}d`;
    }

    const fmt = new Intl.DateTimeFormat('es-MX', {
        timeZone: 'America/Mexico_City',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
    }).format(d);

    return rel ? `${fmt} (${rel})` : fmt;
}

function findEconomyAccountByTicket(db, ticket) {
    const keys = [ticket.userKey, ...(ticket.linkedIds || [])].map(getCleanId).filter(Boolean);
    const existing = keys.find(k => db[k]);
    return getUserEconomy(db, existing ? (db[existing].jid || existing) : (ticket.userJid || ticket.userKey));
}

function parseRecordStrength(summary = '', allowDraw = false) {
    const parts = String(summary).split('-').map(Number);
    if (parts.length < 2 || parts.some(n => !Number.isFinite(n))) return null;
    const wins = parts[0];
    let draws = 0;
    let losses = 0;
    if (parts.length >= 3) {

        if (allowDraw) {
            draws = parts[1];
            losses = parts[2];
        } else {
            losses = parts[1];
            draws = parts[2];
        }
    } else {
        losses = parts[1];
    }
    const total = wins + draws + losses;
    if (total <= 0) return null;
    const winRatio = (wins + draws * 0.45) / total;
    const drawRate = draws / total;
    return { wins, draws, losses, total, winRatio, drawRate };
}

function parseFormStrength(form = '') {
    const chars = String(form || '').toUpperCase().replace(/[^WDL]/g, '');
    if (!chars) return null;
    let pts = 0;
    for (let i = 0; i < chars.length; i++) {
        const w = 1 + i * 0.15;
        if (chars[i] === 'W') pts += 1 * w;
        else if (chars[i] === 'D') pts += 0.42 * w;
    }
    const maxPts = Array.from({ length: chars.length }, (_, i) => 1 + i * 0.15).reduce((a, b) => a + b, 0);
    return maxPts > 0 ? pts / maxPts : 0.5;
}

export function buildMatchOdds({ home, away, allowDraw, defaultOU = null, espnOddsList = [], predictor = null, sport = 'soccer' }) {
    const validOdds = (espnOddsList || []).find(o => o && (o.homeTeamOdds?.moneyLine || o.moneyline?.home || o.overUnder));
    if (validOdds) {
        const rawHomeML = validOdds.homeTeamOdds?.moneyLine ?? validOdds.moneyline?.home?.close?.odds ?? validOdds.moneyline?.home?.open?.odds;
        const rawAwayML = validOdds.awayTeamOdds?.moneyLine ?? validOdds.moneyline?.away?.close?.odds ?? validOdds.moneyline?.away?.open?.odds;
        const rawDrawML = allowDraw
            ? (validOdds.drawOdds?.moneyLine ?? validOdds.moneyline?.draw?.close?.odds ?? validOdds.moneyline?.draw?.open?.odds)
            : null;

        const homeOdds = americanToDecimal(rawHomeML);
        const awayOdds = americanToDecimal(rawAwayML);
        let drawOdds = americanToDecimal(rawDrawML);
        const ouLine = Number(validOdds.overUnder) || defaultOU;
        const overOdds = americanToDecimal(validOdds.overOdds ?? validOdds.total?.over?.close?.odds) || 1.91;
        const underOdds = americanToDecimal(validOdds.underOdds ?? validOdds.total?.under?.close?.odds) || 1.91;

        if (homeOdds && awayOdds) {
            if (allowDraw && !drawOdds) {
                const pH = 1 / homeOdds;
                const pA = 1 / awayOdds;
                const rem = Math.max(0.18, Math.min(0.34, 1.06 - (pH + pA) * 0.72));
                drawOdds = roundOdds(1 / rem);
            }
            return {
                source: validOdds.provider?.name || 'ESPN Bet / DraftKings',
                homeOdds,
                awayOdds,
                drawOdds: allowDraw ? drawOdds : null,
                overUnderLine: ouLine || null,
                overOdds: ouLine ? overOdds : null,
                underOdds: ouLine ? underOdds : null,
                spread: validOdds.details || null
            };
        }
    }

    let homeScore = 0.52;
    let awayScore = 0.48;
    let drawBoost = 0;

    if (predictor?.homeTeam?.gameProjection && predictor?.awayTeam?.gameProjection) {
        const hp = Number(predictor.homeTeam.gameProjection) / 100;
        const ap = Number(predictor.awayTeam.gameProjection) / 100;
        if (Number.isFinite(hp) && Number.isFinite(ap) && hp + ap > 0.2) {
            homeScore = hp;
            awayScore = ap;
        }
    } else {
        const hRec = parseRecordStrength(home.record, allowDraw);
        const aRec = parseRecordStrength(away.record, allowDraw);
        const hForm = parseFormStrength(home.form);
        const aForm = parseFormStrength(away.form);

        let hIdx = 0.5 + (sport === 'mma' || sport === 'tennis' ? 0 : 0.045);
        let aIdx = 0.5;
        if (hRec) hIdx = hIdx * 0.4 + hRec.winRatio * 0.6;
        if (aRec) aIdx = aIdx * 0.4 + aRec.winRatio * 0.6;
        if (hForm !== null) hIdx = hIdx * 0.65 + hForm * 0.35;
        if (aForm !== null) aIdx = aIdx * 0.65 + aForm * 0.35;

        const sum = Math.max(0.1, hIdx + aIdx);
        homeScore = clamp(hIdx / sum, 0.14, 0.86);
        awayScore = clamp(aIdx / sum, 0.14, 0.86);
        if (hRec && aRec) {
            drawBoost = ((hRec.drawRate + aRec.drawRate) / 2) * 0.35;
        }
    }

    const vig = 1.06;
    if (allowDraw) {
        const closeness = 1 - Math.min(1, Math.abs(homeScore - awayScore) * 1.4);
        const pDraw = clamp(0.22 + closeness * 0.08 + drawBoost, 0.18, 0.34);
        const rem = 1 - pDraw;
        const normSum = homeScore + awayScore;
        const pHome = rem * (homeScore / normSum);
        const pAway = rem * (awayScore / normSum);

        return {
            source: predictor?.homeTeam ? 'Predictor ESPN + Estadística' : 'Modelo Estadístico BDN',
            homeOdds: roundOdds(1 / (pHome * vig)),
            drawOdds: roundOdds(1 / (pDraw * vig)),
            awayOdds: roundOdds(1 / (pAway * vig)),
            overUnderLine: defaultOU || null,
            overOdds: defaultOU ? 1.91 : null,
            underOdds: defaultOU ? 1.91 : null,
            spread: null
        };
    }

    const totalP = homeScore + awayScore;
    const pHome = homeScore / totalP;
    const pAway = awayScore / totalP;
    return {
        source: predictor?.homeTeam ? 'Predictor ESPN + Estadística' : 'Modelo Estadístico BDN',
        homeOdds: roundOdds(1 / (pHome * vig)),
        drawOdds: null,
        awayOdds: roundOdds(1 / (pAway * vig)),
        overUnderLine: defaultOU || null,
        overOdds: defaultOU ? 1.91 : null,
        underOdds: defaultOU ? 1.91 : null,
        spread: null
    };
}

function normalizeSide(compObj, fallbackIdx, isIndividualSport) {
    if (!compObj) return null;
    const entity = isIndividualSport ? (compObj.athlete || compObj.team) : (compObj.team || compObj.athlete);
    const name = entity?.displayName || entity?.fullName || entity?.name || '';
    const shortName = entity?.shortDisplayName || entity?.shortName || name;
    const abbr = entity?.abbreviation || shortName.slice(0, 4).toUpperCase();
    const rawScore = compObj.score;
    const score = rawScore !== undefined && rawScore !== null && rawScore !== '' ? Number(rawScore) : null;
    const linescores = Array.isArray(compObj.linescores)
        ? compObj.linescores.map(l => l.displayValue ?? l.value).filter(v => v !== undefined)
        : [];

    return {
        id: String(compObj.id || entity?.id || fallbackIdx),
        homeAway: compObj.homeAway || (fallbackIdx === 0 ? 'home' : 'away'),
        name,
        shortName,
        abbr,
        score: Number.isFinite(score) ? score : null,
        winner: Boolean(compObj.winner),
        record: compObj.records?.[0]?.summary || '',
        form: compObj.form || '',
        linescores,
        flag: compObj.athlete?.flag?.alt || ''
    };
}

function normalizeCompetition({ comp, event, leagueCfg, grouping = null }) {
    const rawComps = Array.isArray(comp.competitors) ? comp.competitors : [];
    if (rawComps.length < 2) return null;

    const isInd = leagueCfg.type !== 'team';
    const rawHome = rawComps.find(c => c.homeAway === 'home') || rawComps[0];
    const rawAway = rawComps.find(c => c.homeAway === 'away' && c !== rawHome) || rawComps.find(c => c !== rawHome);

    const home = normalizeSide(rawHome, 0, isInd);
    const away = normalizeSide(rawAway, 1, isInd);
    if (!home?.name || !away?.name) return null;
    if (/^(tbd|to be determined|por definir)$/i.test(home.name) || /^(tbd|to be determined|por definir)$/i.test(away.name)) {
        return null;
    }

    const st = comp.status?.type || event.status?.type || {};
    const state = st.state || 'pre';
    const kickoffIso = comp.date || comp.startDate || event.date || '';

    const odds = buildMatchOdds({
        home,
        away,
        allowDraw: leagueCfg.allowDraw,
        defaultOU: leagueCfg.defaultOU,
        espnOddsList: comp.odds || [],
        sport: leagueCfg.sport
    });

    const subLabel = grouping?.grouping?.displayName || comp.type?.abbreviation || '';
    const noteText = comp.notes?.[0]?.text || '';

    return {
        matchKey: `${leagueCfg.sport}:${leagueCfg.league}:${comp.id || event.id}`,
        eventId: String(event.id),
        compId: String(comp.id || event.id),
        sport: leagueCfg.sport,
        league: leagueCfg.league,
        leagueLabel: subLabel ? `${leagueCfg.label} (${subLabel})` : leagueCfg.label,
        emoji: leagueCfg.emoji,
        type: leagueCfg.type,
        allowDraw: leagueCfg.allowDraw,
        priority: leagueCfg.priority,
        kickoffIso,
        kickoffMs: Date.parse(kickoffIso) || 0,
        state,
        completed: Boolean(st.completed),
        statusName: st.name || '',
        detail: st.shortDetail || st.detail || '',
        venue: comp.venue?.fullName || '',
        home,
        away,
        odds,
        noteText,
        matchTitle: `${home.name} vs ${away.name}`
    };
}

async function fetchLeagueScoreboard(leagueCfg, dateQuery = '') {
    const suffix = dateQuery ? `?dates=${dateQuery}` : '';
    const url = `${ESPN_BASE}/${leagueCfg.sport}/${leagueCfg.league}/scoreboard${suffix}`;
    const cacheKey = `${leagueCfg.sport}:${leagueCfg.league}:${dateQuery || 'default'}`;
    const cached = slateCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
        return cached.matches;
    }

    const { data } = await axios.get(url, { timeout: 6500 });
    const matches = [];
    for (const ev of (data?.events || [])) {
        if (Array.isArray(ev.groupings)) {
            for (const g of ev.groupings) {
                for (const c of (g.competitions || [])) {
                    const norm = normalizeCompetition({ comp: c, event: ev, leagueCfg, grouping: g });
                    if (norm) matches.push(norm);
                }
            }
        } else {
            for (const c of (ev.competitions || [])) {
                const norm = normalizeCompetition({ comp: c, event: ev, leagueCfg });
                if (norm) matches.push(norm);
            }
        }
    }

    slateCache.set(cacheKey, { matches, expiresAt: Date.now() + SLATE_CACHE_TTL_MS });
    return matches;
}

export async function fetchSlate({ filterQuery = '', includeDays = 2 } = {}) {
    const normFilter = normalizeText(filterQuery);
    let targetLeagues = SPORTS_LEAGUES;

    if (normFilter) {
        const matched = SPORTS_LEAGUES.filter(lg =>
            normalizeText(lg.label).includes(normFilter) ||
            normalizeText(lg.id).includes(normFilter) ||
            lg.aliases.some(a => normalizeText(a) === normFilter || normFilter.includes(normalizeText(a)))
        );
        if (matched.length > 0) targetLeagues = matched;
    }

    const dateQueries = [''];
    for (let i = 0; i <= includeDays; i++) {
        dateQueries.push(formatYyyymmddUtc(i));
    }

    const taskFns = [];
    for (const lg of targetLeagues) {
        for (const dq of dateQueries) {
            taskFns.push(() => fetchLeagueScoreboard(lg, dq).catch(() => []));
        }
    }

    const chunks = [];
    const poolSize = 12;
    let cursor = 0;
    const workers = Array.from({ length: Math.min(poolSize, taskFns.length) }, async () => {
        while (cursor < taskFns.length) {
            const idx = cursor++;
            chunks[idx] = await taskFns[idx]();
        }
    });
    await Promise.all(workers);
    const dedup = new Map();
    for (const arr of chunks) {
        for (const m of arr) {
            const existing = dedup.get(m.matchKey);
            if (!existing || (existing.state === 'pre' && m.state !== 'pre') || (!existing.odds?.spread && m.odds?.spread)) {
                dedup.set(m.matchKey, m);
            }
        }
    }

    return Array.from(dedup.values());
}

export function buildCuratedBoard(allMatches, { filtered = false, maxTotal = 16 } = {}) {
    const now = Date.now();
    const upcoming = allMatches
        .filter(m => m.state === 'pre' && (m.kickoffMs === 0 || m.kickoffMs > now - 15 * 60_000))
        .sort((a, b) => {
            if (!filtered) {
                const bucketA = a.kickoffMs ? Math.floor(Math.max(0, a.kickoffMs - now) / (18 * 3600_000)) : 3;
                const bucketB = b.kickoffMs ? Math.floor(Math.max(0, b.kickoffMs - now) / (18 * 3600_000)) : 3;
                if (bucketA !== bucketB) return bucketA - bucketB;
                if (a.priority !== b.priority) return a.priority - b.priority;
            }
            return (a.kickoffMs || Infinity) - (b.kickoffMs || Infinity) || a.priority - b.priority;
        });

    const live = allMatches
        .filter(m => m.state === 'in')
        .sort((a, b) => a.priority - b.priority);

    if (filtered) {
        return [...live.slice(0, 4), ...upcoming].slice(0, maxTotal);
    }

    const selected = [...live.slice(0, 3)];
    const perLeagueCount = new Map();
    const sportCap = { tennis: 1, hockey: 2, soccer: 7, basketball: 4, football: 3, mma: 3, baseball: 2 };
    const perSportCount = new Map();

    for (const m of upcoming) {
        if (selected.length >= maxTotal) break;
        const lCount = perLeagueCount.get(m.league) || 0;
        const sCount = perSportCount.get(m.sport) || 0;
        const maxForLeague = (m.league === 'fifa.friendly' || m.sport === 'tennis') ? 2 : 3;
        if (lCount >= maxForLeague) continue;
        if (sCount >= (sportCap[m.sport] || 3)) continue;
        selected.push(m);
        perLeagueCount.set(m.league, lCount + 1);
        perSportCount.set(m.sport, sCount + 1);
    }

    return selected;
}

export function saveChatBoard(chatJid, matches) {
    boardCacheByChat.set(chatJid, { matches, updatedAt: Date.now() });
}

export function getChatBoardMatch(chatJid, index1Based) {
    const entry = boardCacheByChat.get(chatJid);
    if (!entry || Date.now() - entry.updatedAt > BOARD_CACHE_TTL_MS) return null;
    return entry.matches[index1Based - 1] || null;
}

function extractSummaryStatsBlock(summary, match) {
    const lines = [];
    const headerComp = summary?.header?.competitions?.[0];
    const competitors = headerComp?.competitors || [];

    if (match.type === 'team' && Array.isArray(summary?.boxscore?.teams) && summary.boxscore.teams.length >= 2) {
        const t1 = summary.boxscore.teams[0];
        const t2 = summary.boxscore.teams[1];
        const map2 = new Map((t2.statistics || []).map(s => [s.name, s.displayValue]));
        const statRows = [];
        for (const s1 of (t1.statistics || [])) {
            const labelEs = STAT_LABELS_ES[s1.name];
            if (!labelEs) continue;
            const v2 = map2.get(s1.name);
            if (v2 === undefined) continue;
            statRows.push(`• ${labelEs}: ${s1.displayValue} vs ${v2}`);
            if (statRows.length >= 6) break;
        }
        if (statRows.length > 0) {
            lines.push(`📊 *Estadísticas reales (${t1.team?.abbreviation || 'EQ1'} vs ${t2.team?.abbreviation || 'EQ2'}):*\n${statRows.join('\n')}`);
        }
    }

    if (Array.isArray(summary?.keyEvents) && summary.keyEvents.length > 0) {
        const goals = summary.keyEvents
            .filter(k => k.scoringPlay || /goal|gol|penalty/i.test(k.type?.text || ''))
            .slice(0, 6)
            .map(k => `⚽ ${k.clock?.displayValue || ''} ${k.text || k.shortText || ''}`.trim());
        if (goals.length > 0) {
            lines.push(`🎯 *Goles / Jugadas clave:*\n${goals.join('\n')}`);
        }
    }

    if (competitors.length >= 2) {
        const ls1 = competitors[0]?.linescores?.map(l => l.displayValue).filter(Boolean);
        const ls2 = competitors[1]?.linescores?.map(l => l.displayValue).filter(Boolean);
        if (ls1?.length > 1 && ls2?.length > 1) {
            lines.push(`📋 *Parciales:* ${competitors[0].team?.abbreviation || match.home.abbr} [${ls1.join('-')}] | ${competitors[1].team?.abbreviation || match.away.abbr} [${ls2.join('-')}]`);
        }
    }

    if (match.state === 'pre' && Array.isArray(summary?.lastFiveGames) && summary.lastFiveGames.length >= 2) {
        const l5Lines = summary.lastFiveGames.slice(0, 2).map(teamBlock => {
            const res = (teamBlock.events || []).slice(0, 5).map(e => {
                const g = e.gameResult === 'W' ? 'G' : e.gameResult === 'D' ? 'E' : 'P';
                return `${g}(${e.score || '?'})`;
            }).join(' ');
            return `• *${teamBlock.team?.shortDisplayName || teamBlock.team?.displayName}:* ${res}`;
        });
        if (l5Lines.length > 0) {
            lines.push(`📈 *Últimos 5 partidos:*\n${l5Lines.join('\n')}`);
        }
    }

    if (match.state === 'pre' && summary?.predictor?.homeTeam?.gameProjection) {
        const hp = summary.predictor.homeTeam.gameProjection;
        const ap = summary.predictor.awayTeam?.gameProjection || (100 - Number(hp)).toFixed(1);
        lines.push(`🔮 *Predictor Estadístico:* ${match.home.shortName} ${hp}% vs ${match.away.shortName} ${ap}%`);
    }

    if (match.state === 'pre' && Array.isArray(summary?.injuries)) {
        const injSummary = [];
        for (const teamInj of summary.injuries.slice(0, 2)) {
            const outList = (teamInj.injuries || [])
                .filter(i => /out|doubtful|questionable/i.test(i.status || ''))
                .slice(0, 2)
                .map(i => `${i.athlete?.shortName || 'Jugador'} (${i.status})`);
            if (outList.length > 0) {
                injSummary.push(`• ${teamInj.team?.abbreviation || teamInj.team?.displayName}: ${outList.join(', ')}`);
            }
        }
        if (injSummary.length > 0) {
            lines.push(`🏥 *Reporte médico:*\n${injSummary.join('\n')}`);
        }
    }

    if (match.noteText && lines.length === 0) {
        lines.push(`📝 *Detalle oficial:* ${match.noteText}`);
    }

    return lines;
}

export async function enrichMatchWithSummary(match) {
    if (!match) return null;
    if (match.type !== 'team') {
        return {
            ...match,
            statsBlocks: extractSummaryStatsBlock(null, match)
        };
    }

    try {
        const url = `${ESPN_BASE}/${match.sport}/${match.league}/summary?event=${match.eventId}`;
        const { data: summary } = await axios.get(url, { timeout: 6500 });
        const headerComp = summary?.header?.competitions?.[0];
        const st = headerComp?.status?.type;

        let updatedHome = match.home;
        let updatedAway = match.away;
        if (Array.isArray(headerComp?.competitors) && headerComp.competitors.length >= 2) {
            const rawH = headerComp.competitors.find(c => c.homeAway === 'home') || headerComp.competitors[0];
            const rawA = headerComp.competitors.find(c => c.homeAway === 'away' && c !== rawH) || headerComp.competitors[1];
            const nh = normalizeSide(rawH, 0, false);
            const na = normalizeSide(rawA, 1, false);
            if (nh) updatedHome = { ...match.home, ...nh, record: nh.record || match.home.record, form: nh.form || match.home.form };
            if (na) updatedAway = { ...match.away, ...na, record: na.record || match.away.record, form: na.form || match.away.form };
        }

        const updatedOdds = buildMatchOdds({
            home: updatedHome,
            away: updatedAway,
            allowDraw: match.allowDraw,
            defaultOU: match.odds?.overUnderLine ?? SPORTS_LEAGUES.find(l => l.league === match.league)?.defaultOU ?? null,
            espnOddsList: summary?.pickcenter || summary?.odds || [],
            predictor: summary?.predictor || null,
            sport: match.sport
        });

        const enriched = {
            ...match,
            state: st?.state || match.state,
            completed: st?.completed ?? match.completed,
            statusName: st?.name || match.statusName,
            detail: st?.shortDetail || st?.detail || match.detail,
            home: updatedHome,
            away: updatedAway,
            odds: updatedOdds,
            statsBlocks: extractSummaryStatsBlock(summary, { ...match, state: st?.state || match.state, home: updatedHome, away: updatedAway })
        };
        return enriched;
    } catch {
        return {
            ...match,
            statsBlocks: extractSummaryStatsBlock(null, match)
        };
    }
}

function expandAliasQuery(rawQuery) {
    const norm = normalizeText(rawQuery);
    if (TEAM_ALIASES[norm]) {
        return { norm, expanded: TEAM_ALIASES[norm] };
    }
    const words = norm.split(/\s+/).filter(Boolean);
    const expanded = words.map(w => TEAM_ALIASES[w] || w).join(' ');
    return { norm, expanded };
}

function scoreTeamMatch(team, normQuery, expandedQuery) {
    if (!team) return 0;
    const candidates = [team.name, team.shortName, team.abbr].map(normalizeText).filter(Boolean);
    let best = 0;
    for (const c of candidates) {
        if (!c) continue;
        if (c === normQuery || c === expandedQuery) return 100;
        if (normQuery.length >= 3 && c.split(/\s+/).includes(normQuery)) best = Math.max(best, 90);
        if (expandedQuery.length >= 3 && c.includes(expandedQuery)) best = Math.max(best, 85);
        if (normQuery.length >= 3 && c.includes(normQuery)) best = Math.max(best, 80);
    }
    return best;
}

export function findMatchesByTeamQuery(allMatches, teamQuery, { onlyBettable = false } = {}) {
    const { norm, expanded } = expandAliasQuery(teamQuery);
    if (!norm || norm.length < 2) return [];

    const scored = [];
    for (const m of allMatches) {
        if (onlyBettable && m.state !== 'pre') continue;
        const hs = scoreTeamMatch(m.home, norm, expanded);
        const as = scoreTeamMatch(m.away, norm, expanded);
        const top = Math.max(hs, as);
        if (top >= 80) {
            scored.push({
                match: m,
                score: top,
                matchedSide: hs > as ? 'home' : as > hs ? 'away' : null
            });
        }
    }

    scored.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const stateRank = (s) => (s === 'pre' ? 0 : s === 'in' ? 1 : 2);
        if (stateRank(a.match.state) !== stateRank(b.match.state)) {
            return stateRank(a.match.state) - stateRank(b.match.state);
        }
        return (a.match.kickoffMs || Infinity) - (b.match.kickoffMs || Infinity);
    });

    return scored;
}

export async function placeSportsBet({ sock, msg, sender, from, participants = [], match, pickSide, stake }) {
    const freshMatch = await enrichMatchWithSummary(match);
    if (!freshMatch) {
        return { ok: false, error: 'No pude verificar la información actualizada de ese partido.' };
    }
    if (freshMatch.state !== 'pre') {
        const msgEstado = freshMatch.state === 'in'
            ? `⏳ *${freshMatch.matchTitle}* ya comenzó (*EN VIVO* — ${freshMatch.detail}). Solo se aceptan apuestas antes de que arranque el partido.`
            : `🔒 *${freshMatch.matchTitle}* ya finalizó (${freshMatch.detail}).`;
        return { ok: false, error: msgEstado };
    }
    if (!Number.isFinite(stake) || stake < MIN_BET_COINS) {
        return { ok: false, error: `⚠️ La apuesta mínima es de *${formatMoney(MIN_BET_COINS)} monedas*.` };
    }

    let odds = null;
    let pickLabel = '';
    let market = 'moneyline';
    let line = null;

    if (pickSide === 'home') {
        odds = freshMatch.odds.homeOdds;
        pickLabel = freshMatch.home.name;
    } else if (pickSide === 'away') {
        odds = freshMatch.odds.awayOdds;
        pickLabel = freshMatch.away.name;
    } else if (pickSide === 'draw') {
        if (!freshMatch.allowDraw || !freshMatch.odds.drawOdds) {
            return { ok: false, error: `⚠️ En *${freshMatch.leagueLabel}* no existe el mercado de Empate (en caso de igualdad se define ganador en tiempo extra/rondas).` };
        }
        odds = freshMatch.odds.drawOdds;
        pickLabel = 'Empate (90 min)';
    } else if (pickSide === 'over' || pickSide === 'under') {
        if (!freshMatch.odds.overUnderLine) {
            return { ok: false, error: `⚠️ Aún no hay línea oficial de Altas/Bajas (Over/Under) publicada para *${freshMatch.matchTitle}*.` };
        }
        market = 'total';
        line = freshMatch.odds.overUnderLine;
        odds = pickSide === 'over' ? (freshMatch.odds.overOdds || 1.91) : (freshMatch.odds.underOdds || 1.91);
        pickLabel = pickSide === 'over' ? `Altas (+${line})` : `Bajas (-${line})`;
    } else {
        return { ok: false, error: '❌ Selección no válida. Elige Local (`1`), Empate (`X`), Visitante (`2`), `altas` o `bajas`.' };
    }

    const econDb = loadEconomyDB();
    const { econUser, linked } = await resolveBettorEconomy(econDb, sock, sender, participants);
    if ((econUser.coins || 0) < stake) {
        return {
            ok: false,
            error: `💸 Saldo insuficiente.\n• *Tu saldo:* ${formatMoney(econUser.coins)} monedas\n• *Intentaste apostar:* ${formatMoney(stake)} monedas\n💡 _Usa \`#tarea\` o \`#diario\` para conseguir más monedas._`
        };
    }

    const sbDb = loadSportsbookDB();
    const userOpenBets = sbDb.bets.filter(b => b.status === 'pending' && linked.includes(b.userKey));
    if (userOpenBets.length >= 12) {
        return { ok: false, error: '⚠️ Ya tienes 12 boletos activos pendientes. Espera a que terminen algunos partidos antes de abrir más.' };
    }

    econUser.coins -= stake;
    saveEconomyDB(econDb);

    const ticketId = `B${sbDb.nextSeq++}`;
    const potentialPayout = calcWinningPayout(stake, odds);

    const ticket = {
        id: ticketId,
        userKey: econUser.cleanId,
        userJid: stripDeviceFromJid(sender),
        linkedIds: linked,
        chatJid: from,
        sport: freshMatch.sport,
        league: freshMatch.league,
        leagueLabel: freshMatch.leagueLabel,
        emoji: freshMatch.emoji,
        type: freshMatch.type,
        allowDraw: freshMatch.allowDraw,
        eventId: freshMatch.eventId,
        compId: freshMatch.compId,
        matchTitle: freshMatch.matchTitle,
        homeName: freshMatch.home.name,
        awayName: freshMatch.away.name,
        kickoffIso: freshMatch.kickoffIso,
        market,
        pick: pickSide,
        pickLabel,
        line,
        odds,
        oddsSource: freshMatch.odds.source,
        stake,
        potentialPayout,
        status: 'pending',
        createdAt: Date.now(),
        settledAt: null,
        payout: 0,
        resultSummary: null
    };

    sbDb.bets.push(ticket);
    saveSportsbookDB(sbDb);

    return {
        ok: true,
        ticket,
        remainingCoins: econUser.coins,
        match: freshMatch
    };
}

export async function cancelSportsBet({ sock, sender, participants = [], ticketIdRaw }) {
    const targetId = String(ticketIdRaw || '').trim().replace(/^#/, '').toUpperCase();
    if (!targetId) return { ok: false, error: '⚠️ Indica el ID del boleto a cancelar. Ej: `#apostar cancelar B1001`' };

    const sbDb = loadSportsbookDB();
    const linked = getLinkedCleanIds(sender, participants);
    const ticket = sbDb.bets.find(b => b.id.toUpperCase() === targetId);
    if (!ticket) return { ok: false, error: `❌ No existe ningún boleto con el ID *#${targetId}*.` };
    if (!linked.includes(ticket.userKey) && ticket.userKey !== getCleanId(sender)) {
        return { ok: false, error: '🚫 Ese boleto no te pertenece.' };
    }
    if (ticket.status !== 'pending') {
        return { ok: false, error: `🔒 El boleto *#${ticket.id}* ya fue liquidado (${ticket.status.toUpperCase()}).` };
    }

    const kickoffMs = Date.parse(ticket.kickoffIso) || 0;
    if (kickoffMs && kickoffMs - Date.now() < CANCEL_MIN_LEAD_MS) {
        return { ok: false, error: `⏳ Faltan menos de 15 minutos para el inicio de *${ticket.matchTitle}* (o ya inició). Ya no se puede cancelar.` };
    }

    const latest = await fetchMatchStateByTicket(ticket);
    if (latest && latest.state !== 'pre') {
        return { ok: false, error: `⏳ *${ticket.matchTitle}* ya inició o finalizó. Usa \`#apostar revisar\` si ya terminó.` };
    }

    ticket.status = 'cancelled';
    ticket.settledAt = Date.now();
    ticket.payout = ticket.stake;
    ticket.resultSummary = 'Cancelado por el usuario antes del partido';
    saveSportsbookDB(sbDb);

    const econDb = loadEconomyDB();
    const econUser = findEconomyAccountByTicket(econDb, ticket);
    econUser.coins += ticket.stake;
    saveEconomyDB(econDb);

    return { ok: true, ticket, newBalance: econUser.coins };
}

async function fetchMatchStateByTicket(ticket) {
    try {
        if (ticket.type === 'team') {
            const url = `${ESPN_BASE}/${ticket.sport}/${ticket.league}/summary?event=${ticket.eventId}`;
            const { data: summary } = await axios.get(url, { timeout: 6500 });
            const comp = summary?.header?.competitions?.[0];
            if (!comp) return null;

            const leagueCfg = SPORTS_LEAGUES.find(l => l.league === ticket.league) || {
                sport: ticket.sport, league: ticket.league, label: ticket.leagueLabel, emoji: ticket.emoji || '🏅', type: 'team', allowDraw: Boolean(ticket.allowDraw), priority: 3
            };
            const rawComps = comp.competitors || [];
            const rawH = rawComps.find(c => c.homeAway === 'home') || rawComps[0];
            const rawA = rawComps.find(c => c.homeAway === 'away' && c !== rawH) || rawComps[1];
            const home = normalizeSide(rawH, 0, false);
            const away = normalizeSide(rawA, 1, false);
            const st = comp.status?.type || {};

            const baseMatch = {
                eventId: ticket.eventId,
                compId: ticket.compId,
                sport: ticket.sport,
                league: ticket.league,
                leagueLabel: ticket.leagueLabel,
                emoji: ticket.emoji || '🏅',
                type: 'team',
                allowDraw: Boolean(ticket.allowDraw),
                state: st.state || 'pre',
                completed: Boolean(st.completed),
                statusName: st.name || '',
                detail: st.shortDetail || st.detail || '',
                home,
                away
            };
            return {
                ...baseMatch,
                statsBlocks: extractSummaryStatsBlock(summary, baseMatch)
            };
        }

        const leagueCfg = SPORTS_LEAGUES.find(l => l.league === ticket.league);
        if (!leagueCfg) return null;
        const baseMs = Date.parse(ticket.kickoffIso) || Date.now();
        const dateQueries = ['', formatYyyymmddUtc(0, baseMs), formatYyyymmddUtc(-1, baseMs), formatYyyymmddUtc(1, baseMs)];
        for (const dq of dateQueries) {
            const list = await fetchLeagueScoreboard(leagueCfg, dq).catch(() => []);
            const found = list.find(m => m.compId === ticket.compId || m.eventId === ticket.eventId);
            if (found) {
                return {
                    ...found,
                    statsBlocks: extractSummaryStatsBlock(null, found)
                };
            }
        }
        return null;
    } catch {
        return null;
    }
}

export function evaluateTicketOutcome(ticket, matchState) {
    if (!matchState) return null;

    if (/POSTPONED|CANCELED|CANCELLED|SUSPENDED|ABANDONED/i.test(matchState.statusName || '')) {
        return { outcome: 'void', payout: ticket.stake, reason: `Evento ${matchState.detail || 'pospuesto/cancelado'} (Reembolso)` };
    }
    if (!matchState.completed || matchState.state !== 'post') {
        return null;
    }

    const hScore = matchState.home?.score;
    const aScore = matchState.away?.score;

    if (ticket.market === 'total') {
        if (!Number.isFinite(hScore) || !Number.isFinite(aScore)) {
            return { outcome: 'void', payout: ticket.stake, reason: 'Marcador final no disponible para Altas/Bajas (Reembolso)' };
        }
        const total = hScore + aScore;
        if (total === ticket.line) {
            return { outcome: 'void', payout: ticket.stake, reason: `Total exacto ${total} = línea ${ticket.line} (Push/Reembolso)` };
        }
        const won = ticket.pick === 'over' ? total > ticket.line : total < ticket.line;
        return {
            outcome: won ? 'won' : 'lost',
            payout: won ? calcWinningPayout(ticket.stake, ticket.odds) : 0,
            reason: `Total combinado: ${total} vs línea ${ticket.line}`
        };
    }

    let officialSide = null;
    if (ticket.allowDraw) {

        if (Number.isFinite(hScore) && Number.isFinite(aScore)) {
            if (hScore > aScore) officialSide = 'home';
            else if (aScore > hScore) officialSide = 'away';
            else officialSide = 'draw';
        }
    } else {
        if (matchState.home?.winner && !matchState.away?.winner) officialSide = 'home';
        else if (matchState.away?.winner && !matchState.home?.winner) officialSide = 'away';
        else if (Number.isFinite(hScore) && Number.isFinite(aScore)) {
            if (hScore > aScore) officialSide = 'home';
            else if (aScore > hScore) officialSide = 'away';
            else return { outcome: 'void', payout: ticket.stake, reason: `Empate oficial ${hScore}-${aScore} sin mercado de empate (Push/Reembolso)` };
        }
    }

    if (!officialSide) {
        return { outcome: 'void', payout: ticket.stake, reason: 'Sin ganador oficial verificable (Reembolso)' };
    }

    const won = ticket.pick === officialSide;
    const winnerLabel = officialSide === 'draw' ? 'Empate' : officialSide === 'home' ? matchState.home.name : matchState.away.name;
    return {
        outcome: won ? 'won' : 'lost',
        payout: won ? calcWinningPayout(ticket.stake, ticket.odds) : 0,
        reason: `Ganador oficial: ${winnerLabel}`
    };
}

function formatSettlementCard({ matchState, settledItems, participantNamesAndTags }) {
    const scoreLine = (Number.isFinite(matchState.home?.score) && Number.isFinite(matchState.away?.score))
        ? `${matchState.home.name} *${matchState.home.score} - ${matchState.away.score}* ${matchState.away.name}`
        : `${matchState.home.name} vs ${matchState.away.name}`;

    let officialWinner = 'Por definir';
    if (/POSTPONED|CANCELED|CANCELLED|SUSPENDED|ABANDONED/i.test(matchState.statusName || '')) {
        officialWinner = '🚫 Partido pospuesto/cancelado (Apuestas reembolsadas)';
    } else if (matchState.allowDraw && Number.isFinite(matchState.home?.score) && Number.isFinite(matchState.away?.score)) {
        if (matchState.home.score > matchState.away.score) officialWinner = `🏆 Ganó *${matchState.home.name}*`;
        else if (matchState.away.score > matchState.home.score) officialWinner = `🏆 Ganó *${matchState.away.name}*`;
        else officialWinner = `🤝 *Empate* en tiempo reglamentario${/PEN/i.test(matchState.detail || '') ? ` (${matchState.detail})` : ''}`;
    } else if (matchState.home?.winner) {
        officialWinner = `🏆 Ganó *${matchState.home.name}*`;
    } else if (matchState.away?.winner) {
        officialWinner = `🏆 Ganó *${matchState.away.name}*`;
    } else if (Number.isFinite(matchState.home?.score) && Number.isFinite(matchState.away?.score)) {
        officialWinner = matchState.home.score > matchState.away.score
            ? `🏆 Ganó *${matchState.home.name}*`
            : matchState.away.score > matchState.home.score
                ? `🏆 Ganó *${matchState.away.name}*`
                : '🤝 Empate oficial';
    }

    let text = `🏟️ | *RESULTADO OFICIAL Y LIQUIDACIÓN* | 🏟️\n\n`;
    text += `${matchState.emoji || '🏅'} *Liga:* ${matchState.leagueLabel}\n`;
    text += `📌 *Marcador Final:* ${scoreLine} _(${matchState.detail || 'Final'})_\n`;
    text += `${officialWinner}\n`;

    if (matchState.statsBlocks && matchState.statsBlocks.length > 0) {
        text += `\n${matchState.statsBlocks.join('\n\n')}\n`;
    }

    const winners = settledItems.filter(i => i.outcome === 'won');
    const losers = settledItems.filter(i => i.outcome === 'lost');
    const voids = settledItems.filter(i => i.outcome === 'void');

    const tagOf = (userJid) => participantNamesAndTags.get(userJid)?.tagText || '*Apostador*';

    text += `\n────────────────────────\n`;
    if (winners.length > 0) {
        text += `🤑 *GANADORES (Dinero acreditado):*\n`;
        for (const w of winners) {
            const net = w.payout - w.ticket.stake;
            text += `• ${tagOf(w.ticket.userJid)} [${w.ticket.pickLabel} @${w.ticket.odds}x] ➔ *+${formatMoney(w.payout)}* monedas _(ganancia +${formatMoney(net)})_\n`;
        }
    }
    if (losers.length > 0) {
        text += `\n💀 *PERDEDORES (Se fueron en ceros):*\n`;
        for (const l of losers) {
            text += `• ${tagOf(l.ticket.userJid)} [${l.ticket.pickLabel} @${l.ticket.odds}x] ➔ Perdió *${formatMoney(l.ticket.stake)}* monedas *(Pago: 0)*\n`;
        }
    }
    if (voids.length > 0) {
        text += `\n♻️ *REEMBOLSOS (Push / Cancelado):*\n`;
        for (const v of voids) {
            text += `• ${tagOf(v.ticket.userJid)} [#${v.ticket.id}] ➔ Reembolso *+${formatMoney(v.payout)}* monedas\n`;
        }
    }

    const mentionsSet = new Set();
    for (const item of settledItems) {
        const info = participantNamesAndTags.get(item.ticket.userJid);
        if (info?.mentionJid) mentionsSet.add(info.mentionJid);
    }

    return { text: text.trim(), mentions: Array.from(mentionsSet) };
}

export async function settlePendingBets({ sock = null, forceCheckAll = false, notifyChats = true } = {}) {
    if (activeSettlementPromise) return activeSettlementPromise;

    activeSettlementPromise = (async () => {
        const sbDb = loadSportsbookDB();
        const now = Date.now();
        const dueBets = sbDb.bets.filter(b => {
            if (b.status !== 'pending') return false;
            if (forceCheckAll) return true;
            const kickoffMs = Date.parse(b.kickoffIso) || 0;

            return !kickoffMs || now >= kickoffMs + 45 * 60_000;
        });

        if (dueBets.length === 0) {
            return { checkedCount: 0, settledCount: 0, reports: [] };
        }

        const eventCache = new Map();
        const uniqueEvents = new Map();
        for (const bet of dueBets) {
            const evKey = `${bet.sport}:${bet.league}:${bet.compId}`;
            if (!uniqueEvents.has(evKey)) uniqueEvents.set(evKey, bet);
        }

        await Promise.all(Array.from(uniqueEvents.entries()).map(async ([evKey, sampleTicket]) => {
            const state = await fetchMatchStateByTicket(sampleTicket);
            if (state) eventCache.set(evKey, state);
        }));

        const econDb = loadEconomyDB();
        let econModified = false;
        let sbModified = false;
        const settledByChatAndEvent = new Map();

        for (const bet of sbDb.bets) {
            if (bet.status !== 'pending') continue;
            const evKey = `${bet.sport}:${bet.league}:${bet.compId}`;
            const matchState = eventCache.get(evKey);
            if (!matchState) continue;

            const evaluation = evaluateTicketOutcome(bet, matchState);
            if (!evaluation) continue;

            bet.status = evaluation.outcome;
            bet.settledAt = now;
            bet.payout = evaluation.payout;
            bet.resultSummary = evaluation.reason;
            sbModified = true;

            recordUserBetStat(sbDb, bet.userKey, evaluation.outcome, bet.stake, evaluation.payout);

            if (evaluation.payout > 0) {
                const econUser = findEconomyAccountByTicket(econDb, bet);
                econUser.coins += evaluation.payout;
                econModified = true;
            }

            const groupKey = `${bet.chatJid}::${evKey}`;
            if (!settledByChatAndEvent.has(groupKey)) {
                settledByChatAndEvent.set(groupKey, { chatJid: bet.chatJid, matchState, items: [] });
            }
            settledByChatAndEvent.get(groupKey).items.push({ ticket: bet, ...evaluation });
        }

        if (econModified) saveEconomyDB(econDb);
        if (sbModified) saveSportsbookDB(sbDb);

        const reports = [];
        for (const bundle of settledByChatAndEvent.values()) {
            const isGroup = String(bundle.chatJid || '').endsWith('@g.us');
            let participants = [];
            if (isGroup && sock) {
                participants = global.metadataCache?.[bundle.chatJid]?.data?.participants
                    || (await sock.groupMetadata(bundle.chatJid).catch(() => null))?.participants
                    || [];
            }

            const tagMap = new Map();
            for (const item of bundle.items) {
                const uJid = item.ticket.userJid;
                if (tagMap.has(uJid)) continue;
                const displayName = getPreferredName(uJid, null, participants);
                const resolved = resolveMentionForChat({ jid: uJid, participants, isGroup });
                tagMap.set(uJid, {
                    tagText: (resolved.inChat && resolved.tagClean) ? `@${resolved.tagClean}` : `*${displayName}*`,
                    mentionJid: resolved.inChat ? resolved.mentionJid : null
                });
            }

            const payload = formatSettlementCard({
                matchState: bundle.matchState,
                settledItems: bundle.items,
                participantNamesAndTags: tagMap
            });
            reports.push({ chatJid: bundle.chatJid, ...payload });

            if (notifyChats && sock && bundle.chatJid) {
                try {
                    await sock.sendMessage(
                        bundle.chatJid,
                        payload.mentions.length > 0 ? { text: payload.text, mentions: payload.mentions } : { text: payload.text }
                    );
                } catch (e) {
                    console.error(`[SPORTSBOOK] Error enviando liquidación a ${bundle.chatJid}:`, e.message);
                }
            }
        }

        const totalSettled = Array.from(settledByChatAndEvent.values()).reduce((sum, b) => sum + b.items.length, 0);
        return {
            checkedCount: uniqueEvents.size,
            settledCount: totalSettled,
            reports
        };
    })().finally(() => {
        activeSettlementPromise = null;
    });

    return activeSettlementPromise;
}

export async function getTicketLiveStatus(ticket) {
    return fetchMatchStateByTicket(ticket);
}

export function startSportsbookMonitor(sock) {
    if (sock) global.__jamesSock = sock;

    global.__sportsbookTick = async () => {
        try {
            const activeSock = global.__jamesSock || sock;
            const res = await settlePendingBets({ sock: activeSock, forceCheckAll: false, notifyChats: true });
            if (res.settledCount > 0) {
                console.log(`🎰 [SPORTSBOOK] Liquidación automática completada: ${res.settledCount} apuesta(s) resuelta(s).`);
            }
        } catch (e) {
            console.error('[SPORTSBOOK] Error en monitor automático:', e.message);
        }
    };

    if (!global.__sportsbookTimer) {
        global.__sportsbookTimer = setInterval(() => {
            global.__sportsbookTick?.();
        }, MONITOR_INTERVAL_MS);
        setTimeout(() => {
            global.__sportsbookTick?.();
        }, 12_000);
    }
}

