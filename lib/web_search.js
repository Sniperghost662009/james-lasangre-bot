import axios from 'axios';
import * as cheerio from 'cheerio';

const SEARCH_CACHE = new Map();
const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 50;

const BROWSER_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Accept-Language': 'es-MX,es;q=0.9,en;q=0.8'
};

const SKIP_PAGE_DOMAINS = /(youtube\.com|youtu\.be|facebook\.com|instagram\.com|tiktok\.com|twitter\.com|x\.com|linkedin\.com|pinterest\.|reddit\.com|\.pdf($|\?))/i;

const WMO_WEATHER_ES = {
    0: 'Despejado',
    1: 'Mayormente despejado',
    2: 'Parcialmente nublado',
    3: 'Nublado',
    45: 'Neblina',
    48: 'Niebla con escarcha',
    51: 'Llovizna ligera',
    53: 'Llovizna moderada',
    55: 'Llovizna intensa',
    61: 'Lluvia ligera',
    63: 'Lluvia moderada',
    65: 'Lluvia fuerte',
    71: 'Nieve ligera',
    73: 'Nieve moderada',
    75: 'Nieve fuerte',
    80: 'Chubascos ligeros',
    81: 'Chubascos moderados',
    82: 'Chubascos fuertes',
    95: 'Tormenta eléctrica',
    96: 'Tormenta con granizo',
    99: 'Tormenta fuerte con granizo'
};

const CRYPTO_ALIASES = {
    bitcoin: 'bitcoin', btc: 'bitcoin',
    ethereum: 'ethereum', eth: 'ethereum',
    solana: 'solana', sol: 'solana',
    ripple: 'ripple', xrp: 'ripple',
    dogecoin: 'dogecoin', doge: 'dogecoin',
    cardano: 'cardano', ada: 'cardano',
    binance: 'binancecoin', bnb: 'binancecoin',
    litecoin: 'litecoin', ltc: 'litecoin',
    toncoin: 'the-open-network', ton: 'the-open-network',
    tether: 'tether', usdt: 'tether',
    pepe: 'pepe', shiba: 'shiba-inu'
};

function decodeYahooUrl(href = '') {
    const match = href.match(/\/RU=([^/]+)\//);
    if (match) {
        try {
            return decodeURIComponent(match[1]);
        } catch {}
    }
    return href;
}

export function cleanSearchQuery(rawText = '') {
    let q = String(rawText)
        .replace(/@\d{5,}/g, ' ')
        .replace(/\bjames\b[,:;.!?]*/gi, ' ')
        .replace(/\b(por favor|porfa|pls|please|oye|oiga|dime|disculpa|sabes|podrías|puedes|quiero saber|necesito saber|búscame|buscame|busca en internet|investiga en internet|investiga sobre|googlea|busca info(?:rmaci[oó]n)? (?:de|sobre)|busca)\b/gi, ' ')
        .replace(/[¿?¡!"]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    if (q.length < 2) {
        q = String(rawText).replace(/@\d{5,}/g, ' ').replace(/\bjames\b/gi, ' ').replace(/\s+/g, ' ').trim();
    }
    return q.slice(0, 140);
}

export function shouldPreSearch(body = '', hasMedia = null) {
    const text = String(body).trim();
    if (!text || text.length < 6) return false;
    if (hasMedia && !/\b(busca|qué es|que es|quién es|quien es|noticias|precio)\b/i.test(text)) return false;

    const clean = text.replace(/@\d{5,}/g, '').replace(/\bjames\b/gi, '').trim();
    if (clean.length < 4) return false;

    if (/^(hola+|hey+|buenas?( tardes| noches| días| dias)?|qué tal|que tal|cómo estás|como estas|gracias|jaja+|xd+|ok+|si|no|quién eres|quien eres|menu|menú|ayuda|comandos|ping)\??$/i.test(clean)) {
        return false;
    }

    if (/\b(saca|sacar|expulsa|expulsar|banear|banea|dale admin|quita(?:le)? admin|etiqueta(?:r)? a todos|menciona(?:r)? a todos|invoca(?:r)? a todos|dile(?:s)? a todos|decir(?:le|les)? a todos|av[ií]sa(?:r|le|les)? a todos|notifica(?:r|le|les)? a todos|h[aá]bla(?:r|le|les)? a todos|(?:etiqueta|menciona|avisa|notifica|dile(?:s)?|h[aá]bla(?:le|les)?) al? grupo|c[aá]same|casar|divorcio|registra|c[aá]mbia(?:me|le)?|ponme|ponle|apodo|perfil|tu creador|quién te creó|quien te creo|personajes?|gacha|reclama|regala|dinero|monedas|saldo|diario|tarea|apuesta|apuestas|apostar|apu[eé]sta(?:le)?|apuestale|momios?|boletos?|cartelera|ruleta|roulette|casino|akinator|saudio|audiosticker|stickeraudio|sticker(?:s)?\s+(?:con|de)\s+(?:audio|sonido)|sticker|pegatina|setwm|descarga(?:me)? (?:la |una )?(?:canci[oó]n|m[uú]sica|rola|tema|audio|video)|pon(?:me)? (?:la |una )?(?:canci[oó]n|m[uú]sica|rola))\b/i.test(clean)) {
        return false;
    }

    if (/\b(?:partidos?|juegos?|peleas?|cartelera|agenda|horarios?)\s+(?:de\s+)?(?:hoy|mañana|la\s+|los\s+)?(?:nba|nfl|ufc|f[uú]tbol|futbol|liga\s*mx|champions|la\s*liga|premier|nhl|mlb|tenis|apostar)\b/i.test(clean)) {
        return false;
    }

    if (/\b(mi|tu|su)\s+(nombre|edad|preferencia|orientaci[oó]n|pareja|espos[ao]|rango|dueñ[oa])\b|\b(quién soy|quien soy|cómo me llamo|como me llamo|cuántos años tienes|cuantos anos tienes|te gustan?|me quieres|me amas|me odias)\b/i.test(clean)) {
        return false;
    }

    if (/^(?:dile\s+|dime\s+)?(?:quién|quien|qué|que|cuál|cual)\s+(?:es|son|fue|significa)\s*(?:eso|esto|aquello|él|ella)?\??$/i.test(clean)) {
        return false;
    }

    if (/\b(busca(?:r)? en internet|investiga|googlea|noticias?|últim[ao]s?|reciente(?:s|mente)?|actual(?:mente|idad)?|hoy|ayer|mañana|este año|esta semana|202[4-9]|dólar|dolar|euro|tipo de cambio|bitcoin|btc|ethereum|eth|solana|cripto|precio|cuánto (?:cuesta|vale|está)|cuanto (?:cuesta|vale|esta)|clima|temperatura|pronóstico|pronostico|lluvia|marcador|resultado|quién ganó|quien gano|campeón|campeon|tabla|estreno|lanzamiento|versión|version|presidente actual|cuándo sale|cuando sale|cuándo juega|cuando juega|qué pasó|que paso)\b/i.test(clean)) {
        return true;
    }

    if (/\b(quién (?:es|fue|ganó|gano)|quien (?:es|fue|gano)|qué (?:es|significa|pasó|fue)|que (?:es|significa|paso|fue)|cuál es|cual es|cuándo (?:es|fue|será|sale)|cuando (?:es|fue|sera|sale)|dónde (?:está|queda)|donde (?:esta|queda)|cuántos?|cuantos?)\b/i.test(clean)) {
        return true;
    }

    return false;
}

async function searchYahoo(query, domain = 'espanol.search.yahoo.com') {
    const { data } = await axios.get(`https://${domain}/search?p=${encodeURIComponent(query)}`, {
        timeout: 6500,
        headers: BROWSER_HEADERS
    });
    const $ = cheerio.load(data);
    const items = [];

    $('div.dd.algo').each((_, el) => {
        const anchor = $(el).find('h3.title a, h3 a').first();
        const url = decodeYahooUrl(anchor.attr('href') || '');
        const clone = anchor.clone();
        clone.find('span').remove();
        const title = clone.text().replace(/\s+/g, ' ').trim() || anchor.text().replace(/\s+/g, ' ').trim();
        const snippet = $(el).find('.compText').text().replace(/\s+/g, ' ').trim();
        if (title && url.startsWith('http')) {
            items.push({ title, url, snippet: snippet.slice(0, 320), source: 'Web (Yahoo)' });
        }
    });

    return items.slice(0, 5);
}

async function searchGoogleNewsRss(query) {
    const { data } = await axios.get(
        `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=es-419&gl=MX&ceid=MX:es-419`,
        { timeout: 6000, headers: BROWSER_HEADERS }
    );
    const $ = cheerio.load(data, { xmlMode: true });
    const items = [];

    $('item').each((_, el) => {
        if (items.length >= 5) return false;
        const title = $(el).find('title').text().trim();
        const url = $(el).find('link').text().trim();
        const pubDate = $(el).find('pubDate').text().trim();
        const mediaSource = $(el).find('source').text().trim();
        if (title) {
            items.push({
                title,
                url,
                snippet: mediaSource ? `Fuente: ${mediaSource}` : '',
                date: pubDate,
                source: 'Google News'
            });
        }
    });

    return items;
}

async function searchBingNewsRss(query) {
    const { data } = await axios.get(
        `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss&mkt=es-MX`,
        { timeout: 6000, headers: BROWSER_HEADERS }
    );
    const $ = cheerio.load(data, { xmlMode: true });
    const items = [];

    $('item').each((_, el) => {
        if (items.length >= 4) return false;
        const title = $(el).find('title').text().trim();
        const rawDesc = $(el).find('description').text().trim();
        const desc = cheerio.load(rawDesc).text().replace(/\s+/g, ' ').trim();
        const url = $(el).find('link').text().trim();
        const pubDate = $(el).find('pubDate').text().trim();
        if (title) {
            items.push({
                title,
                url,
                snippet: desc.slice(0, 300),
                date: pubDate,
                source: 'Bing News'
            });
        }
    });

    return items;
}

async function searchWikipedia(query, lang = 'es') {
    const { data } = await axios.get(`https://${lang}.wikipedia.org/w/api.php`, {
        params: {
            action: 'query',
            generator: 'search',
            gsrsearch: query,
            gsrlimit: 2,
            prop: 'extracts|info',
            inprop: 'url',
            exintro: 1,
            explaintext: 1,
            exchars: 650,
            format: 'json',
            utf8: 1
        },
        timeout: 5500,
        headers: { 'User-Agent': 'JamesLaSangreBot/3.0' }
    });

    const pages = Object.values(data?.query?.pages || {});
    return pages
        .filter(p => p?.title && p?.extract)
        .map(p => ({
            title: `${p.title} (Wikipedia ${lang.toUpperCase()})`,
            url: p.fullurl || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(p.title)}`,
            snippet: String(p.extract).replace(/\s+/g, ' ').trim().slice(0, 550),
            source: `Wikipedia (${lang.toUpperCase()})`
        }));
}

async function fetchLiveForex(query) {
    if (!/\b(d[oó]lar|usd|euro|eur|peso|mxn|libra|gbp|yen|jpy|tipo de cambio|divisa|cotizaci[oó]n del d[oó]lar)\b/i.test(query)) {
        return null;
    }
    const { data } = await axios.get('https://open.er-api.com/v6/latest/USD', { timeout: 5000 });
    if (!data?.rates) return null;
    const r = data.rates;
    const eurInMxn = r.MXN && r.EUR ? (r.MXN / r.EUR).toFixed(2) : null;
    const gbpInMxn = r.MXN && r.GBP ? (r.MXN / r.GBP).toFixed(2) : null;
    const parts = [
        `1 USD = ${r.MXN?.toFixed(2)} MXN | ${r.EUR?.toFixed(4)} EUR | ${r.COP?.toFixed(2)} COP | ${r.ARS?.toFixed(2)} ARS | ${r.PEN?.toFixed(2)} PEN | ${r.CLP?.toFixed(2)} CLP`,
        eurInMxn ? `1 EUR = ${eurInMxn} MXN` : '',
        gbpInMxn ? `1 GBP = ${gbpInMxn} MXN` : ''
    ].filter(Boolean);

    return {
        label: `Tipo de cambio oficial en tiempo real (actualizado ${data.time_last_update_utc})`,
        value: parts.join(' | ')
    };
}

async function fetchLiveCrypto(query) {
    if (!/\b(bitcoin|btc|ethereum|eth|solana|sol|ripple|xrp|dogecoin|doge|cardano|ada|bnb|litecoin|ltc|toncoin|ton|tether|usdt|pepe|shiba|cripto|crypto|criptomoneda)\b/i.test(query)) {
        return null;
    }

    const coinIds = new Set();
    for (const [alias, id] of Object.entries(CRYPTO_ALIASES)) {
        if (new RegExp(`\\b${alias}\\b`, 'i').test(query)) {
            coinIds.add(id);
        }
    }
    if (coinIds.size === 0) {
        coinIds.add('bitcoin');
        coinIds.add('ethereum');
        coinIds.add('solana');
    }

    const idsParam = Array.from(coinIds).slice(0, 5).join(',');
    const { data } = await axios.get(
        `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(idsParam)}&vs_currencies=usd,mxn&include_24hr_change=true`,
        { timeout: 5500 }
    );
    if (!data || Object.keys(data).length === 0) return null;

    const lines = Object.entries(data).map(([id, vals]) => {
        const chg = typeof vals.usd_24h_change === 'number' ? ` (${vals.usd_24h_change >= 0 ? '+' : ''}${vals.usd_24h_change.toFixed(2)}% 24h)` : '';
        return `${id.toUpperCase()}: $${vals.usd?.toLocaleString('en-US')} USD / $${vals.mxn?.toLocaleString('en-US')} MXN${chg}`;
    });

    return {
        label: 'Cotización cripto en tiempo real (CoinGecko)',
        value: lines.join(' | ')
    };
}

async function fetchLiveWeather(query) {
    const match = query.match(/\b(?:clima|tiempo|temperatura|lluvia|pron[oó]stico)\b(?:\s+actual|\s+hoy|\s+mañana)?(?:\s+(?:que\s+)?hace)?(?:\s+(?:en|de|para))?\s+([a-záéíóúñ\s]{2,40})/i);
    if (!match || !match[1]) return null;

    let cityClean = match[1]
        .replace(/\b(hoy|ahora|mañana|actual|por favor|actualmente|esta semana)\b/gi, '')
        .trim();
    if (cityClean.length < 2) return null;

    const cityAliases = {
        cdmx: 'Ciudad de Mexico',
        df: 'Ciudad de Mexico',
        mty: 'Monterrey',
        gdl: 'Guadalajara',
        slp: 'San Luis Potosi',
        nyc: 'New York'
    };
    cityClean = cityAliases[cityClean.toLowerCase()] || cityClean;

    const geo = await axios.get(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityClean)}&count=1&language=es`,
        { timeout: 4500 }
    );
    const loc = geo.data?.results?.[0];
    if (!loc) return null;

    const w = await axios.get(
        `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=2&timezone=auto`,
        { timeout: 4500 }
    );
    const cur = w.data?.current;
    const daily = w.data?.daily;
    if (!cur) return null;

    const sky = WMO_WEATHER_ES[cur.weather_code] || `Código ${cur.weather_code}`;
    const minToday = daily?.temperature_2m_min?.[0];
    const maxToday = daily?.temperature_2m_max?.[0];
    const rainProb = daily?.precipitation_probability_max?.[0];

    return {
        label: `Clima actual en ${loc.name}${loc.admin1 ? `, ${loc.admin1}` : ''}, ${loc.country} (${cur.time})`,
        value: `${sky}, ${cur.temperature_2m}°C (sensación ${cur.apparent_temperature}°C), humedad ${cur.relative_humidity_2m}%, viento ${cur.wind_speed_10m} km/h. Hoy: mín ${minToday}°C / máx ${maxToday}°C, prob. lluvia ${rainProb ?? '?'}%.`
    };
}

async function fetchPageExcerpt(url) {
    if (!url || SKIP_PAGE_DOMAINS.test(url)) return '';
    const { data, headers } = await axios.get(url, {
        timeout: 3800,
        maxContentLength: 2 * 1024 * 1024,
        headers: BROWSER_HEADERS
    });
    const contentType = String(headers?.['content-type'] || '');
    if (!contentType.includes('text/html') && !contentType.includes('xhtml')) return '';

    const $ = cheerio.load(data);
    $('script, style, nav, footer, header, aside, noscript, form, .ads, .advertisement').remove();

    const paragraphs = [];
    let totalLen = 0;
    $('article p, main p, p').each((_, el) => {
        if (totalLen >= 450 || paragraphs.length >= 4) return false;
        const text = $(el).text().replace(/\s+/g, ' ').trim();
        if (text.length >= 45) {
            paragraphs.push(text);
            totalLen += text.length;
        }
    });

    return paragraphs.join(' ').slice(0, 450);
}

export async function searchWeb(rawQuery, { fetchTopPage = true } = {}) {
    const query = cleanSearchQuery(rawQuery) || String(rawQuery).trim().slice(0, 140);
    if (!query) {
        return { query: '', instantFacts: [], results: [], pageExcerpt: null };
    }

    const cacheKey = `${query.toLowerCase()}::${fetchTopPage ? '1' : '0'}`;
    const cached = SEARCH_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
        return cached.payload;
    }

    const [
        forexRes,
        cryptoRes,
        weatherRes,
        yahooEsRes,
        bingNewsRes,
        googleNewsRes,
        wikiEsRes
    ] = await Promise.allSettled([
        fetchLiveForex(query),
        fetchLiveCrypto(query),
        fetchLiveWeather(query),
        searchYahoo(query, 'espanol.search.yahoo.com'),
        searchBingNewsRss(query),
        searchGoogleNewsRss(query),
        searchWikipedia(query, 'es')
    ]);

    const instantFacts = [];
    for (const r of [forexRes, cryptoRes, weatherRes]) {
        if (r.status === 'fulfilled' && r.value) instantFacts.push(r.value);
    }

    let results = [];
    const seenUrls = new Set();
    const seenTitles = new Set();

    const pushUnique = (item) => {
        if (!item?.title) return;
        const normTitle = item.title.toLowerCase().slice(0, 65);
        const normUrl = (item.url || '').split('#')[0];
        if (seenTitles.has(normTitle) || (normUrl && seenUrls.has(normUrl))) return;
        seenTitles.add(normTitle);
        if (normUrl) seenUrls.add(normUrl);
        results.push(item);
    };

    const yahooItems = yahooEsRes.status === 'fulfilled' ? yahooEsRes.value : [];
    const bingItems = bingNewsRes.status === 'fulfilled' ? bingNewsRes.value : [];
    const gnewsItems = googleNewsRes.status === 'fulfilled' ? googleNewsRes.value : [];
    const wikiEsItems = wikiEsRes.status === 'fulfilled' ? wikiEsRes.value : [];

    if (yahooItems.length < 2 && wikiEsItems.length === 0) {
        const [yahooEnRes, wikiEnRes] = await Promise.allSettled([
            searchYahoo(query, 'search.yahoo.com'),
            searchWikipedia(query, 'en')
        ]);
        if (yahooEnRes.status === 'fulfilled') yahooItems.push(...yahooEnRes.value);
        if (wikiEnRes.status === 'fulfilled') wikiEsItems.push(...wikiEnRes.value);
    }

    yahooItems.slice(0, 3).forEach(pushUnique);
    bingItems.slice(0, 2).forEach(pushUnique);
    wikiEsItems.slice(0, 1).forEach(pushUnique);
    gnewsItems.slice(0, 3).forEach(pushUnique);
    yahooItems.slice(3).forEach(pushUnique);

    results = results.slice(0, 5);

    let pageExcerpt = null;
    if (fetchTopPage && instantFacts.length === 0) {
        const readableCandidate = yahooItems.find(item => item.url && !SKIP_PAGE_DOMAINS.test(item.url));
        if (readableCandidate) {
            try {
                const text = await fetchPageExcerpt(readableCandidate.url);
                if (text && text.length > 100) {
                    pageExcerpt = { url: readableCandidate.url, title: readableCandidate.title, text };
                }
            } catch {}
        }
    }

    const payload = { query, instantFacts, results, pageExcerpt };

    SEARCH_CACHE.set(cacheKey, { payload, expiresAt: Date.now() + CACHE_TTL_MS });
    if (SEARCH_CACHE.size > MAX_CACHE_ENTRIES) {
        const oldestKey = SEARCH_CACHE.keys().next().value;
        SEARCH_CACHE.delete(oldestKey);
    }

    return payload;
}

export function formatSearchContext(searchResult) {
    if (!searchResult) return '';
    const { query, instantFacts, results, pageExcerpt } = searchResult;
    if (instantFacts.length === 0 && results.length === 0 && !pageExcerpt) {
        return `[RESULTADOS DE INTERNET para "${query}"]: No se encontraron resultados verificables.`;
    }

    const lines = [`[RESULTADOS DE INTERNET EN TIEMPO REAL para "${query}"]`];

    for (const fact of instantFacts) {
        lines.push(`• ⚡ ${fact.label}: ${fact.value}`);
    }

    results.forEach((item, idx) => {
        const meta = [item.source, item.date].filter(Boolean).join(' | ');
        const snippetPart = item.snippet ? ` — ${item.snippet}` : '';
        lines.push(`${idx + 1}. [${meta}] ${item.title}${snippetPart}`);
    });

    if (pageExcerpt?.text) {
        lines.push(`\n[EXTRACTO DE PÁGINA (${pageExcerpt.title})]:\n${pageExcerpt.text}`);
    }

    return lines.join('\n').slice(0, 1900);
}

