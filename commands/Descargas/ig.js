import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import axios from 'axios';
import * as cheerio from 'cheerio';
import {
    cleanupFiles,
    DEFAULT_BROWSER_UA,
    ensureTmpDir,
    ensureWhatsappMp4,
    extractCommandInput,
    extractFirstUrl,
    fetchBuffer,
    runYtDlp,
    sendVideoSafe
} from '../../lib/media_dl.js';

const REGEX_IG = /https?:\/\/(?:www\.|m\.)?instagram\.com\/(?:p|reel|reels|tv|stories)\/[^\s"'<>]+/i;

const decodeEscapedUrl = (raw) =>
    String(raw || '')
        .replace(/\\u0026/gi, '&')
        .replace(/\\u002F/gi, '/')
        .replace(/\\\//g, '/')
        .replace(/&amp;/g, '&')
        .trim();

async function extractFromInstagramWeb(cleanUrl) {
    const shortcodeMatch = cleanUrl.match(/\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i);
    const urlsToInspect = [cleanUrl];
    if (shortcodeMatch) {
        const sc = shortcodeMatch[1];
        urlsToInspect.unshift(`https://www.instagram.com/p/${sc}/embed/captioned/`);
        urlsToInspect.push(`https://www.instagram.com/reel/${sc}/embed/captioned/`);
    }

    const found = [];
    const seen = new Set();
    const pushUrl = (u, kind = 'image') => {
        const dec = decodeEscapedUrl(u);
        if (!dec || !dec.startsWith('http') || seen.has(dec)) return;
        if (/static\.cdninstagram\.com|rsrc\.php|profile_pic/i.test(dec)) return;
        seen.add(dec);
        found.push({ url: dec, isVideo: kind === 'video' || /\.mp4(\?|$)/i.test(dec) });
    };

    for (const pageUrl of urlsToInspect) {
        try {
            const { data: html } = await axios.get(pageUrl, {
                timeout: 12000,
                headers: {
                    'User-Agent': DEFAULT_BROWSER_UA,
                    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                    'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8'
                }
            });
            if (typeof html !== 'string' || !html.length) continue;

            const $ = cheerio.load(html);
            $('video, video source').each((_, el) => pushUrl($(el).attr('src'), 'video'));
            $('img.EmbeddedMediaImage').each((_, el) => pushUrl($(el).attr('src'), 'image'));
            const ogVid = $('meta[property="og:video"], meta[property="og:video:secure_url"]').attr('content');
            const ogImg = $('meta[property="og:image"]').attr('content');
            if (ogVid) pushUrl(ogVid, 'video');
            if (ogImg && !ogVid) pushUrl(ogImg, 'image');

            for (const m of html.matchAll(/"video_url"\\?\s*:\s*\\?"([^"\\]+)"/g)) {
                pushUrl(m[1], 'video');
            }
            if (found.length === 0) {
                for (const m of html.matchAll(/"display_url"\\?\s*:\s*\\?"([^"\\]+)"/g)) {
                    pushUrl(m[1], 'image');
                }
            }
            if (found.length > 0) return found;
        } catch {}
    }

    return found;
}

export default {
    name: 'instagram',
    alias: ['ig', 'insta', 'reel', 'igdl'],
    category: 'Descargas',
    desc: 'Descarga Posts, Reels y Álbumes de Instagram.',

    run: async (sock, msg, args, { styleText, from }) => {
        const text = extractCommandInput(msg, args);
        const rawUrl = extractFirstUrl(text, REGEX_IG);

        if (!rawUrl) {
            return sock.sendMessage(from, { text: `⚠️ ${styleText('Enlace inválido.')}\nDame un link de Instagram (Reel, Post o TV).` }, { quoted: msg });
        }

        const cleanUrl = rawUrl.split('?')[0];
        const tmpDir = ensureTmpDir();
        const randomId = crypto.randomBytes(5).toString('hex');
        const outputPrefix = `ig_${randomId}`;
        const createdExtras = [];

        await sock.sendMessage(from, { react: { text: '📸', key: msg.key } }).catch(() => {});

        try {

            let files = [];
            try {
                const res = await runYtDlp(
                    [
                        cleanUrl,
                        '-S', 'vcodec:h264,ext:mp4:m4a',
                        '--merge-output-format', 'mp4',
                        '--max-filesize', '55M',
                        '-o', path.join(tmpDir, `${outputPrefix}_%(autonumber)s.%(ext)s`),
                        '--print', 'after_move:filepath'
                    ],
                    { timeoutMs: 85_000, outputDir: tmpDir, outputPrefix }
                );
                files = res.files;
            } catch (ytErr) {
                console.log(`[INSTAGRAM] yt-dlp no extrajo directo (${ytErr.message.split('\n')[0]}). Probando extractor web...`);
            }

            if (files.length > 0) {
                for (let i = 0; i < files.length; i++) {
                    const filePath = files[i];
                    const isVideo = /\.(mp4|mov|webm|mkv)$/i.test(filePath);
                    if (isVideo) {
                        const h264Out = path.join(tmpDir, `${outputPrefix}_h264_${i}.mp4`);
                        createdExtras.push(h264Out);
                        const readyPath = await ensureWhatsappMp4(filePath, h264Out);
                        await sendVideoSafe(sock, from, readyPath, {
                            caption: i === 0 ? '📸 *Instagram*' : '',
                            fileName: `instagram_${i + 1}.mp4`,
                            quoted: msg
                        });
                    } else {
                        await sock.sendMessage(from, {
                            image: fs.readFileSync(filePath),
                            caption: i === 0 ? '📸 *Instagram*' : ''
                        }, { quoted: msg });
                    }
                }
                await sock.sendMessage(from, { react: { text: '✅', key: msg.key } }).catch(() => {});
                return;
            }

            const webItems = await extractFromInstagramWeb(cleanUrl);
            if (webItems.length > 0) {
                let sentCount = 0;
                for (let i = 0; i < Math.min(webItems.length, 10); i++) {
                    const item = webItems[i];
                    try {
                        const { buffer, contentType } = await fetchBuffer(item.url, { timeoutMs: 30000 });
                        const isVideo = item.isVideo || contentType.includes('video');
                        if (isVideo) {
                            await sendVideoSafe(sock, from, buffer, {
                                caption: sentCount === 0 ? '📸 *Instagram*' : '',
                                quoted: msg
                            });
                        } else {
                            await sock.sendMessage(from, {
                                image: buffer,
                                caption: sentCount === 0 ? '📸 *Instagram*' : '',
                                mimetype: 'image/jpeg'
                            }, { quoted: msg });
                        }
                        sentCount++;
                    } catch {}
                }
                if (sentCount > 0) {
                    await sock.sendMessage(from, { react: { text: '✅', key: msg.key } }).catch(() => {});
                    return;
                }
            }

            try {
                const { data } = await axios.get(`http://127.0.0.1:8000/extract?url=${encodeURIComponent(cleanUrl)}`, { timeout: 10000 });
                if (data?.direct_url) {
                    const { buffer, contentType } = await fetchBuffer(data.direct_url);
                    const isVideo = contentType.includes('video') || /\.mp4/i.test(data.direct_url);
                    if (isVideo) {
                        await sendVideoSafe(sock, from, buffer, { caption: '📸 *Instagram*', quoted: msg });
                    } else {
                        await sock.sendMessage(from, { image: buffer, caption: '📸 *Instagram*' }, { quoted: msg });
                    }
                    await sock.sendMessage(from, { react: { text: '✅', key: msg.key } }).catch(() => {});
                    return;
                }
            } catch {}

            throw new Error('No se pudo extraer multimedia de este enlace (¿cuenta privada o post eliminado?).');
        } catch (e) {
            console.error('[INSTAGRAM ERROR]:', e.message);
            await sock.sendMessage(from, { react: { text: '❌', key: msg.key } }).catch(() => {});
            await sock.sendMessage(from, { text: `❌ Error en Instagram: ${e.message}` }, { quoted: msg });
        } finally {
            cleanupFiles(createdExtras, tmpDir, outputPrefix);
        }
    }
};

