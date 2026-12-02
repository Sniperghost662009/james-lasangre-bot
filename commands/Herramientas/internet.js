import { searchWeb } from '../../lib/web_search.js';
import { summarizeWebSearch } from '../../lib/ai_agent.js';

export default {
    name: 'internet',
    alias: ['google', 'web', 'investigar', 'noticias', 'clima'],
    category: 'Herramientas',
    desc: 'Busca información actualizada en internet en tiempo real.',

    run: async (sock, msg, args, { from, command, styleText }) => {
        const rawQuoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        const quotedMsg = rawQuoted?.ephemeralMessage?.message || rawQuoted;
        const quotedText = quotedMsg?.conversation ||
                           quotedMsg?.extendedTextMessage?.text ||
                           quotedMsg?.imageMessage?.caption ||
                           quotedMsg?.videoMessage?.caption || '';

        let query = args.join(' ').trim() || quotedText.trim();
        if (!query) {
            return sock.sendMessage(from, {
                text: `🌐 ${styleText('Dime qué buscar.')}\nEjemplos:\n• *#google precio dólar hoy*\n• *#clima Monterrey*\n• *#noticias México hoy*`
            }, { quoted: msg });
        }

        if (command === 'clima' && !/\b(clima|tiempo|temperatura|lluvia|pron[oó]stico)\b/i.test(query)) {
            query = `clima en ${query}`;
        } else if (command === 'noticias' && !/\bnoticias\b/i.test(query)) {
            query = `noticias ${query}`;
        }

        await sock.sendMessage(from, { react: { text: '🌐', key: msg.key } }).catch(() => {});

        const searchResult = await searchWeb(query);
        if (searchResult.instantFacts.length === 0 && searchResult.results.length === 0) {
            return sock.sendMessage(from, {
                text: styleText(`❌ No encontré datos verificables en la red para "${query}".`)
            }, { quoted: msg });
        }

        const summary = await summarizeWebSearch(query, searchResult);
        const topSources = searchResult.results
            .filter(r => r.url && !r.url.includes('news.google.com/rss/'))
            .slice(0, 3)
            .map((r, i) => `${i + 1}. ${r.title.slice(0, 55)}\n   ${r.url}`);

        let responseText = `🌐 *JAMES LIVE SEARCH*\n\n${summary}`;
        if (topSources.length > 0) {
            responseText += `\n\n🔗 *Fuentes:*\n${topSources.join('\n')}`;
        }

        await sock.sendMessage(from, { text: responseText }, { quoted: msg });
    }
};

