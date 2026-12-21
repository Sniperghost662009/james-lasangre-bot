const SPANISH_NUM_WORDS = {
    medio: 0.5, media: 0.5, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5,
    seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, quince: 15, veinte: 20,
    treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80,
    noventa: 90, cien: 100, ciento: 100, doscientos: 200, trescientos: 300, quinientos: 500
};

export function extractCoinAmountToken(rawText = '') {
    const clean = String(rawText).replace(/@\d+/g, '');
    const scaledDigits = clean.match(/(\d+(?:[.,]\d+)?)\s*(mill[oó]n(?:es)?|mil)\b(?=\s*(?:de\s+)?(?:monedas?|coins?|dinero|cr[eé]ditos?))/i);
    if (scaledDigits) {
        const base = Number(scaledDigits[1].replace(',', '.'));
        const mult = /^mil$/i.test(scaledDigits[2]) ? 1000 : 1_000_000;
        if (Number.isFinite(base) && base > 0) return String(Math.floor(base * mult));
    }

    const coinMatch =
        clean.match(/(\d[\d,.]*(?:\s*[km])?)\s*(?:monedas?|coins?|dinero|cr[eé]ditos?)\b/i) ||
        clean.match(/\b(?:monedas?|coins?|dinero|cr[eé]ditos?)\b(?:\s+(?:de|por))?\s*(\d[\d,.]*(?:\s*[km])?)\b/i);
    if (coinMatch?.[1]) return coinMatch[1].replace(/\s+/g, '');

    const wordsMatch = clean.match(/\b(medi[oa]|un[oa]?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|quince|veinte|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien(?:to)?|doscientos|trescientos|quinientos)\s+(mill[oó]n(?:es)?|mil)\b(?=\s*(?:de\s+)?(?:monedas?|coins?|dinero|cr[eé]ditos?))/i);
    if (wordsMatch) {
        const base = SPANISH_NUM_WORDS[wordsMatch[1].toLowerCase()];
        const mult = /^mil$/i.test(wordsMatch[2]) ? 1000 : 1_000_000;
        if (base) return String(Math.floor(base * mult));
    }
    return null;
}

export const extractTagAllDirective = (rawBody, botIds = [], quotedText = '') => {
    let clean = String(rawBody || '');
    for (const id of (botIds || [])) {
        const cleanBot = String(id || '').replace(/\D/g, '');
        if (cleanBot) {
            clean = clean.replace(new RegExp(`@${cleanBot}(?:@[a-z0-9._-]+)?\\b`, 'gi'), ' ');
        }
    }
    clean = clean.replace(/\bjames\b/gi, ' ').replace(/\s+/g, ' ').trim();
    if (!clean) return { isTagAllRequest: false, message: '' };

    if (/\b(?:c[oó]mo\s+(?:funciona|se\s+usa)|qu[eé]\s+(?:hace|es|significa)|para\s+qu[eé]\s+sirve|explica(?:me)?|tienes\s+(?:un\s+|alg[uú]n\s+)?comando|cu[aá]l\s+es\s+el\s+comando|existe\s+(?:un\s+)?comando)\b/i.test(clean)) {
        return { isTagAllRequest: false, message: '' };
    }
    if (/\bno\s+(?:les?\s+)?(?:digas|avises|notifiques|comuniques|mandes|etiquetes|menciones|invoques|hables|llames)\b/i.test(clean)) {
        return { isTagAllRequest: false, message: '' };
    }

    const explicitTagAll = clean.match(/(?:^|[\s,!.:;-])#?tagall\b([\s\S]*)$/i);
    const naturalMatch = !explicitTagAll && clean.match(
        /(?:^|[\s,!.:;-])(?:dile(?:s)?|decir(?:le|les)?|digan(?:le|les)?|di|av[ií]sa(?:r(?:le|les)?|le|les)?|notifica(?:r(?:le|les)?|le|les)?|comunica(?:r(?:le|les)?|le|les)?|m[aá]nda(?:r(?:le|les)?|le|les)?\s+(?:un\s+)?(?:aviso|mensaje)|h[aá]bla(?:r(?:le|les)?|le|les)?|etiqueta(?:r(?:los?|las?)?|los?|las?)?|menciona(?:r(?:los?|las?)?|los?|las?)?|invoca(?:r(?:los?|las?)?|los?|las?)?|ll[aá]ma(?:r(?:le|les|los?)?|le|les|los?)?)(?:\s+(?:esto|eso))?\s+(?:a\s+(?:tod[oa]s(?:\s+los\s+(?:del\s+grupo|miembros|integrantes))?|todo\s+el\s+(?:grupo|mundo|chat))|al\s+(?:grupo|chat)(?:\s+entero)?)(?:\s+en\s+(?:el\s+)?(?:grupo|chat))?\b([\s\S]*)$/i
    );

    const match = explicitTagAll || naturalMatch;
    if (!match) return { isTagAllRequest: false, message: '' };

    let extracted = (match[1] || '').trim();
    extracted = extracted.replace(/^[,:.\-–—\s]+/, '');
    extracted = extracted.replace(/^(?:(?:por\s+favor|de\s+favor|pls|please|ahorita|ahora)\b[\s,:-]*)+/i, '');
    extracted = extracted.replace(/^(?:y\s+)?(?:dile(?:s)?|av[ií]sa(?:le|les)?|notifica(?:les?)?|pon(?:le|les)?|escr[ií]be(?:le|les)?|diciendo|avisando|informando)\b[\s,:-]*/i, '');
    extracted = extracted.replace(/^para\s+(?:decir(?:les)?|avisar(?:les)?|informar(?:les)?)\b[\s,:-]*/i, '');
    extracted = extracted.replace(/^(?:para\s+que|(?:de\s+)?que)\b[\s,:-]*/i, '');
    extracted = extracted.replace(/^["'“”«»]+|["'“”«»]+$/g, '').trim();

    if ((!extracted || /^(?:esto|eso|este\s+mensaje|el\s+mensaje)$/i.test(extracted)) && String(quotedText || '').trim()) {
        extracted = String(quotedText).trim();
    }

    return { isTagAllRequest: true, message: extracted };
};

/**
 * Aplica heurísticas determinísticas de respaldo sobre la salida del agente IA
 * para corregir comandos faltantes o mal clasificados (moderación, apuestas, ruleta, tagall, etc.).
 */
export function applyIntentFallbacks({
    body,
    reply,
    aiCmdName,
    aiArgs,
    isGroup,
    isAdmin,
    esCreador,
    otherMentions = [],
    otherMentionsFull = [],
    quotedSender = null,
    quotedSenderNumber = null,
    isBotId = () => false,
    tagAllDirective = { isTagAllRequest: false, message: '' }
}) {
    let nextReply = reply;
    let nextCmd = aiCmdName;
    let nextArgs = Array.isArray(aiArgs) ? [...aiArgs] : [];
    let cleanTagAllArgs = null;

    if ((isAdmin || esCreador) && (otherMentionsFull.length > 0 || quotedSenderNumber)) {
        if (/\b(saca|sacar|expulsa|expulsar|echale|echa|echar|banea|banear)\s+(?:a\s+|al\s+|del\s+grupo\s+a\s+)?/i.test(body)) {
            nextCmd = 'kick';
            if (nextArgs.length === 0) nextArgs = [`@${otherMentions[0] || quotedSenderNumber}`];
        } else if (/\b(dale\s+admin|haz\s+admin|pon\s+de\s+admin|ascender|dar\s+admin)\b/i.test(body)) {
            nextCmd = 'promote';
            if (nextArgs.length === 0) nextArgs = [`@${otherMentions[0] || quotedSenderNumber}`];
        } else if (/\b(quitale\s+el\s+admin|quitale\s+admin|quita\s+admin|degrada|quitar\s+admin)\b/i.test(body)) {
            nextCmd = 'demote';
            if (nextArgs.length === 0) nextArgs = [`@${otherMentions[0] || quotedSenderNumber}`];
        }
    }

    if (!nextCmd) {
        const musicMatch = body.match(/\b(?:descarga(?:me)?|baja(?:me)?|pon(?:me)?|busca(?:me)?|reproduce)\s+(?:la\s+|una\s+|alguna\s+|el\s+)?(?:canci[oó]n|m[uú]sica|rola|tema|audio|mp3)\s*(?:de\s+|llamad[ao]\s+|que\s+se\s+llama\s+)?(.+)/i);
        if (musicMatch?.[1]) {
            nextCmd = 'play';
            nextArgs = [musicMatch[1].replace(/^["']|["']$/g, '').trim()];
        }
    }

    if (esCreador && !/\b(apuesta|apuestas|apostar|momios?|over|under|altas|bajas|boletos?|ruleta|roulette|casino)\b/i.test(body) && (!nextCmd || nextCmd === 'dinero' || (nextCmd === 'addmoney' && nextArgs.length === 0))) {
        const hasAddMoneyVerb = /\b(?:dale|darle|agrega(?:me|le)?|agr[eé]ga(?:me|le)?|a[ñn]ade(?:me|le)?|a[ñn][aá]de(?:me|le)?|pon(?:me|le)?|suma(?:me|le)?|s[uú]ma(?:me|le)?|dame|deposita(?:me|le)?|depos[ií]ta(?:me|le)?|mete(?:me|le)?|m[eé]te(?:me|le)?)\b/i.test(body);
        if (hasAddMoneyVerb) {
            const amountToken = extractCoinAmountToken(body);
            if (amountToken) {
                const wantsSelf = /\b(?:dame|agregame|agr[eé]game|a[ñn]ademe|a[ñn][aá]deme|ponme|sumame|s[uú]mame|depositame|depos[ií]tame|meteme|m[eé]teme|mi\s+cuenta)\b|\b(?:para|a)\s+m[ií](?![a-zA-Záéíóúñ])/i.test(body);
                const targetMention = otherMentions[0] || (!wantsSelf && quotedSender && !isBotId(quotedSender) ? quotedSenderNumber : null);
                nextCmd = 'addmoney';
                nextArgs = targetMention ? [`@${targetMention}`, amountToken] : [amountToken];
            }
        }
    }

    if (nextCmd && ['marry', 'casarse', 'boda', 'proponer', 'aceptar', 'rechazar', 'divorcio'].includes(nextCmd)) {
        if (!/\b(casar|casame|c[aá]same|c[aá]sate|marry|boda|matrimonio|divorci|acept|rechaz)\b/i.test(body)) {
            nextCmd = null;
            nextArgs = [];
        }
    }

    const hasRouletteCue = /\b(ruleta|roulette|casino)\b/i.test(body) || /\b(apuesta|apuestale|apu[eé]stale|apostar|juega|gira)\b.*\b(al?\s+(?:color\s+)?(?:rojo|negro|verde|par|impar)|docena\s*[123]|columna\s*[123])\b/i.test(body);
    if (nextCmd === 'apostar' && hasRouletteCue) {
        nextCmd = 'ruleta';
        nextArgs = nextArgs.filter(a => !/^(ruleta|roulette|casino)$/i.test(String(a).trim()));
    }

    const isSportsBetAsk = !hasRouletteCue && /\b(apuesta|apuestas|apostar|apostarle|apostemos|apu[eé]stale|apuestale|momios|boletos?\s+de\s+apuesta|mis\s+apuestas|revisa(?:r)?\s+(?:las\s+|mis\s+)?apuestas)\b/i.test(body);
    const sportsScheduleMatch = !hasRouletteCue && body.match(/\b(?:partidos|juegos|peleas|cartelera|agenda)\s+(?:de\s+(?:la\s+|los\s+|el\s+)?)?(nba|nfl|ufc|f[uú]tbol|futbol|liga\s*mx|champions|la\s*liga|premier|nhl|mlb|tenis|hoy)\b/i);

    if (!nextCmd && hasRouletteCue) {
        if (/\b(stats|estad[ií]sticas|historial|calientes)\b/i.test(body)) {
            nextCmd = 'ruleta';
            nextArgs = ['stats'];
            nextReply = '';
        } else if (/\b(ranking|top)\b/i.test(body)) {
            nextCmd = 'ruleta';
            nextArgs = ['ranking'];
            nextReply = '';
        } else if (/\b(mesa|tablero|ayuda|reglas|ver|abre|abrir|muestra)\b/i.test(body) && !/\d|rojo|negro|verde|par|impar|docena|columna|bajo|alto|todo|mitad|moneda/i.test(body)) {
            nextCmd = 'ruleta';
            nextArgs = [];
            nextReply = '';
        } else {
            nextArgs = body
                .replace(/\bjames\b/gi, ' ')
                .replace(/\b(en\s+la\s+|en\s+el\s+)?(ruleta|roulette|casino)\b/gi, ' ')
                .replace(/\b(apuesta(?:me|le)?|apu[eé]sta(?:me|le)?|apostar|apostarle|juega|jugar|gira|girar|ponle|metele|m[eé]tele)\b/gi, ' ')
                .trim()
                .split(/\s+/)
                .filter(Boolean);
            nextCmd = 'ruleta';
            nextReply = '';
        }
    }

    if (!nextCmd && (isSportsBetAsk || sportsScheduleMatch)) {
        if (/\b(mis\s+apuestas|mis\s+boletos|historial)\b/i.test(body)) {
            nextCmd = 'apostar';
            nextArgs = ['mis'];
            nextReply = '';
        } else if (/\b(revisa|revisar|cobra|cobrar|liquida|liquidar)\b/i.test(body)) {
            nextCmd = 'apostar';
            nextArgs = ['revisar'];
            nextReply = '';
        } else if (/\b(ranking|top)\b/i.test(body)) {
            nextCmd = 'apostar';
            nextArgs = ['ranking'];
            nextReply = '';
        } else if (sportsScheduleMatch) {
            const rawSport = sportsScheduleMatch[1].toLowerCase().replace(/\s+/g, '');
            nextCmd = 'apostar';
            nextArgs = rawSport === 'hoy' ? [] : [rawSport];
            nextReply = '';
        } else if (isSportsBetAsk) {
            nextArgs = body
                .replace(/\bjames\b/gi, ' ')
                .replace(/\b(apuesta(?:me|le)?|apu[eé]sta(?:me|le)?|apostar|apostarle|apostemos|ponle|metele|m[eé]tele)\b/gi, ' ')
                .trim()
                .split(/\s+/)
                .filter(Boolean);
            nextCmd = 'apostar';
            nextReply = '';
        }
    }

    if (nextCmd === 'apostar' || nextCmd === 'ruleta') {
        nextArgs = nextArgs.map(a => String(a).replace(/^#+/, '').trim()).filter(a => a && a.toLowerCase() !== 'pick');
        if (nextReply && nextReply.length > 140) nextReply = '';
    }

    const normalizedAiCmd = String(nextCmd || '').toLowerCase();
    const isTagAllCmd = ['tagall', 'todos', 'everyone', 'aviso', 'notificar', 'invocar'].includes(normalizedAiCmd);
    const isSpamRefusalReply = /\b((?:no\s+(?:quiero|puedo|voy\s+a|hago)|evito|prefiero\s+no)\s+(?:hacer\s+|mandar\s+)?spam|ser[ií]a\s+spam|hacer\s+spam|molestar\s+a\s+todos|no\s+(?:quiero|puedo|voy\s+a)\s+(?:etiquetar|mencionar|invocar)\s+a\s+todos)\b/i.test(nextReply || '');
    if (isGroup && (tagAllDirective.isTagAllRequest || isTagAllCmd)) {
        if (isAdmin || esCreador) {
            nextCmd = 'tagall';
            const extractedMsg = tagAllDirective.isTagAllRequest
                ? tagAllDirective.message
                : nextArgs.join(' ').trim();
            cleanTagAllArgs = extractedMsg ? [extractedMsg] : [];
            nextArgs = cleanTagAllArgs;
            nextReply = '';
        } else if (isSpamRefusalReply) {
            nextReply = 'Solo los admins del grupo o mi creador pueden usar #tagall.';
        }
    }

    const isMetaAudioStickerAsk = /^(?:qu[eé]\s+(?:es|hace)|c[oó]mo\s+(?:funciona|se\s+usa)|explica)/i.test(body.replace(/\bjames\b/gi, '').trim());
    const wantsAudioSticker = !isMetaAudioStickerAsk && /\b(saudio|audiosticker|stickeraudio|stickers?\s+(?:con|de)\s+(?:audio|sonido)|(?:haz|hazlo|hazme|crea|creame|convierte|convi[eé]rtelo|pasa|pasalo)\b[\s\S]{0,25}\bsticker\s+(?:con|de)\s+(?:audio|sonido))\b/i.test(body);
    if (wantsAudioSticker && (!nextCmd || ['sticker', 's', 'stiker', 'pegatina', 'robar', 'smsj'].includes(String(nextCmd).toLowerCase()))) {
        nextCmd = 'saudio';
        nextArgs = [];
        if (nextReply && nextReply.length > 140) nextReply = '';
    }

    return {
        reply: nextReply,
        command: nextCmd,
        args: nextArgs,
        cleanTagAllArgs
    };
}
