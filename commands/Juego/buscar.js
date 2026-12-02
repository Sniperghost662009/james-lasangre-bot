import fs from 'fs';
import path from 'path';
import axios from 'axios';
import gis from 'g-i-s';

const normalizeStr = (str) =>
    String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

const phoneticKey = (str) =>
    normalizeStr(str)
        .replace(/nh/g, 'n')
        .replace(/ph/g, 'f')
        .replace(/sh|ch/g, 'x')
        .replace(/ll/g, 'y')
        .replace(/v/g, 'b')
        .replace(/z/g, 's')
        .replace(/ce/g, 'se')
        .replace(/ci/g, 'si')
        .replace(/qu/g, 'k')
        .replace(/c(?=[aou])/g, 'k')
        .replace(/h/g, '')
        .replace(/ie\b/g, 'i')
        .replace(/y\b/g, 'i')
        .replace(/([a-z])\1+/g, '$1');

const diceSimilarity = (a, b) => {
    const s1 = a.replace(/\s+/g, '');
    const s2 = b.replace(/\s+/g, '');
    if (!s1 || !s2) return 0;
    if (s1 === s2) return 1;
    if (s1.length < 2 || s2.length < 2) return s1 === s2 ? 1 : 0;

    const bigrams1 = new Map();
    for (let i = 0; i < s1.length - 1; i++) {
        const bg = s1.slice(i, i + 2);
        bigrams1.set(bg, (bigrams1.get(bg) || 0) + 1);
    }

    let intersection = 0;
    for (let i = 0; i < s2.length - 1; i++) {
        const bg = s2.slice(i, i + 2);
        const count = bigrams1.get(bg) || 0;
        if (count > 0) {
            bigrams1.set(bg, count - 1);
            intersection++;
        }
    }

    return (2 * intersection) / ((s1.length - 1) + (s2.length - 1));
};

const levenshteinSimilarity = (a, b) => {
    if (!a || !b) return 0;
    if (a === b) return 1;
    const m = a.length;
    const n = b.length;
    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 0; i <= m; i++) dp[i][0] = i;
    for (let j = 0; j <= n; j++) dp[0][j] = j;

    for (let i = 1; i <= m; i++) {
        for (let j = 1; j <= n; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            dp[i][j] = Math.min(
                dp[i - 1][j] + 1,
                dp[i][j - 1] + 1,
                dp[i - 1][j - 1] + cost
            );
        }
    }
    return 1 - dp[m][n] / Math.max(m, n);
};

const computeMatchScore = (queryRaw, candidateRaw) => {
    const qNorm = normalizeStr(queryRaw);
    const cNorm = normalizeStr(candidateRaw);
    if (!qNorm || !cNorm) return 0;

    if (cNorm === qNorm) return 1.0;

    const qPhon = phoneticKey(queryRaw);
    const cPhon = phoneticKey(candidateRaw);
    if (cPhon === qPhon && qPhon.length >= 2) return 0.98;

    if (cNorm.startsWith(qNorm)) return 0.95;
    if (cNorm.includes(qNorm)) return 0.90;
    if (cPhon.includes(qPhon) && qPhon.length >= 3) return 0.88;

    const qWords = qNorm.split(' ').filter(Boolean);
    const cWords = cNorm.split(' ').filter(Boolean);
    const qPhonWords = qPhon.split(' ').filter(Boolean);
    const cPhonWords = cPhon.split(' ').filter(Boolean);

    let bestWordScore = 0;
    for (const qw of qWords) {
        for (const cw of cWords) {
            if (cw.startsWith(qw) || qw.startsWith(cw)) {
                const ratio = Math.min(qw.length, cw.length) / Math.max(qw.length, cw.length);
                bestWordScore = Math.max(bestWordScore, 0.75 + ratio * 0.2);
            }
            bestWordScore = Math.max(
                bestWordScore,
                levenshteinSimilarity(qw, cw),
                diceSimilarity(qw, cw)
            );
        }
    }

    for (const qpw of qPhonWords) {
        for (const cpw of cPhonWords) {
            bestWordScore = Math.max(
                bestWordScore,
                levenshteinSimilarity(qpw, cpw) * 0.98,
                diceSimilarity(qpw, cpw) * 0.98
            );
        }
    }

    const fullScore = Math.max(
        diceSimilarity(qNorm, cNorm),
        levenshteinSimilarity(qNorm, cNorm),
        diceSimilarity(qPhon, cPhon),
        levenshteinSimilarity(qPhon, cPhon)
    );

    return Math.max(fullScore, bestWordScore * 0.92);
};

export default {
    name: 'buscar',
    alias: ['ver', 'char', 'charinfo', 'buscarc', 'personaje', 'infochar', 'catalogo'],
    category: 'Juego',
    desc: 'Busca y visualiza cualquier personaje de la base de datos sin tiempo de espera (solo vista, no reclamable).',

    run: async (sock, msg, args, { from, styleText, prefix = '#' }) => {
        const query = args.join(' ').trim();

        if (!query) {
            return sock.sendMessage(from, {
                text: `🔎 *${styleText("BUSCADOR DE PERSONAJES")}*\n\n` +
                      `Escribe el nombre (o algo parecido) del personaje que quieres ver.\n` +
                      `📌 *Ejemplo:* \`${prefix}buscar Mbappe\`\n\n` +
                      `_Nota: Es solo para consultar el catálogo, no se pueden reclamar desde aquí._`
            }, { quoted: msg });
        }

        const dbPath = path.join(process.cwd(), 'personajes.json');
        if (!fs.existsSync(dbPath)) {
            return sock.sendMessage(from, { text: styleText('❌ No existe la base de datos de personajes.') }, { quoted: msg });
        }

        const personajes = JSON.parse(fs.readFileSync(dbPath, 'utf-8'));
        if (personajes.length === 0) {
            return sock.sendMessage(from, { text: '📂 Base de datos vacía.' }, { quoted: msg });
        }

        const scored = personajes
            .map(p => ({
                personaje: p,
                score: computeMatchScore(query, p.nombre)
            }))
            .filter(item => item.score >= 0.42)
            .sort((a, b) => b.score - a.score);

        if (scored.length === 0) {
            return sock.sendMessage(from, {
                text: `🔎 *${styleText("SIN COINCIDENCIAS")}*\nNo encontré ningún personaje que se parezca a *"${query}"* en la base de datos.`
            }, { quoted: msg });
        }

        const personaje = scored[0].personaje;
        const otrosSimilares = scored.slice(1, 5).filter(item => item.score >= 0.50);

        let estado = '🟢 LIBRE';
        let ownerTag = '';
        const mentions = [];

        if (personaje.owner) {
            estado = '🔴 RECLAMADO';
            const ownerClean = personaje.owner.split('@')[0].split(':')[0];
            ownerTag = `por @${ownerClean}`;
            mentions.push(personaje.owner);
        }

        const safeName = personaje.nombre.trim().replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
        const filesDir = path.join(process.cwd(), 'files');
        const extensiones = ['.jpg', '.jpeg', '.png', '.webp'];
        let bufferImagen = null;

        if (fs.existsSync(filesDir)) {
            for (const ext of extensiones) {
                const ruta = path.join(filesDir, `${safeName}${ext}`);
                if (fs.existsSync(ruta)) {
                    bufferImagen = fs.readFileSync(ruta);
                    break;
                }
            }
        }

        if (!bufferImagen) {
            await sock.sendMessage(from, { react: { text: '🔍', key: msg.key } });
            try {
                bufferImagen = await new Promise((resolve) => {
                    const searchImgQuery = `${personaje.nombre} anime aesthetic icon`;
                    gis(searchImgQuery, async (error, results) => {
                        if (error || !results || results.length === 0) return resolve(null);
                        for (const img of results.slice(0, 5)) {
                            try {
                                const res = await axios.get(img.url, {
                                    responseType: 'arraybuffer',
                                    timeout: 4000,
                                    headers: {
                                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/110.0.0.0 Safari/537.36'
                                    }
                                });
                                if (!fs.existsSync(filesDir)) fs.mkdirSync(filesDir);
                                fs.writeFileSync(path.join(filesDir, `${safeName}.jpg`), res.data);
                                return resolve(res.data);
                            } catch {
                                continue;
                            }
                        }
                        resolve(null);
                    });
                });
            } catch {}
        }

        let texto = `🔎 | *CATÁLOGO DE PERSONAJES (SOLO VISTA)* | 🔎\n\n`;
        texto += `👤 *Nombre:* ${personaje.nombre}\n`;
        texto += `💎 *Puntos:* ${(Number(personaje.valor) || 100).toLocaleString('en-US')}\n`;
        texto += `📊 *Estado:* ${estado} ${ownerTag}\n`;

        if (otrosSimilares.length > 0) {
            texto += `\n📋 *Otros parecidos en la DB:*\n`;
            otrosSimilares.forEach(item => {
                const st = item.personaje.owner ? '🔴' : '🟢';
                texto += `• ${st} ${item.personaje.nombre} (${(Number(item.personaje.valor) || 0).toLocaleString('en-US')} pts)\n`;
            });
        }

        texto += `\n_👁️ Modo consulta: No se puede reclamar desde aquí._`;

        await sock.sendMessage(from, { react: { text: '', key: msg.key } });

        if (bufferImagen) {
            await sock.sendMessage(from, {
                image: bufferImagen,
                caption: texto,
                mentions
            }, { quoted: msg });
        } else {
            await sock.sendMessage(from, {
                text: texto,
                mentions
            }, { quoted: msg });
        }
    }
};

