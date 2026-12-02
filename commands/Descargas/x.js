import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import axios from 'axios';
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

const REGEX_TW = /https?:\/\/(?:www\.|mobile\.)?(?:twitter\.com|x\.com|fxtwitter\.com|vxtwitter\.com|fixupx\.com)\/(?:i|[a-zA-Z0-9_]+)\/status\/\d+/i;

async function fetchTweetViaApi(cleanTweetUrl) {
    const pathPart = cleanTweetUrl.replace(/^https?:\/\/[^/]+/i, '');

    try {
        const { data } = await axios.get(`https://api.vxtwitter.com${pathPart}`, {
            timeout: 10000,
            headers: { 'User-Agent': DEFAULT_BROWSER_UA, 'Accept': 'application/json' }
        });
        if (data && typeof data === 'object' && Array.isArray(data.media_extended)) {
            return {
                authorName: data.user_name || 'Usuario',
                authorHandle: data.user_screen_name || 'x',
                likes: data.likes ?? 0,
                retweets: data.retweets ?? 0,
                text: data.text || '',
                media: data.media_extended.map(m => ({ type: m.type, url: m.url })).filter(m => m.url)
            };
        }
    } catch {}

    try {
        const { data } = await axios.get(`https://api.fxtwitter.com${pathPart}`, {
            timeout: 10000,
            headers: { 'User-Agent': DEFAULT_BROWSER_UA, 'Accept': 'application/json' }
        });
        const tweet = data?.tweet;
        if (tweet && tweet.media?.all?.length) {
            return {
                authorName: tweet.author?.name || 'Usuario',
                authorHandle: tweet.author?.screen_name || 'x',
                likes: tweet.likes ?? 0,
                retweets: tweet.retweets ?? 0,
                text: tweet.text || '',
                media: tweet.media.all.map(m => ({
                    type: m.type === 'photo' ? 'image' : (m.type || 'video'),
                    url: m.url
                })).filter(m => m.url)
            };
        }
        if (tweet && !tweet.media?.all?.length) {
            return { textOnly: true };
        }
    } catch {}

    return null;
}

export default {
    name: 'twitter',
    alias: ['tw', 'x', 'twt', 'xvideo'],
    category: 'Descargas',
    desc: 'Descarga multimedia de X (Twitter).',

    run: async (sock, msg, args, { styleText, from }) => {
        const rawInput = extractCommandInput(msg, args);
        const url = extractFirstUrl(rawInput, REGEX_TW);

        if (!url) {
            return sock.sendMessage(from, { text: `⚠️ ${styleText('Enlace inválido.')}\nNecesito un link de un Tweet real.` }, { quoted: msg });
        }

        const cleanUrl = url.split('?')[0].replace(/\/\/(?:fxtwitter|vxtwitter|fixupx)\.com/i, '//x.com');
        await sock.sendMessage(from, { react: { text: '🐦', key: msg.key } }).catch(() => {});

        const tmpDir = ensureTmpDir();
        const randomId = crypto.randomBytes(5).toString('hex');
        const outputPrefix = `tw_${randomId}`;
        const h264Path = path.join(tmpDir, `${outputPrefix}_h264.mp4`);

        try {
            console.log(`[TWITTER] Extrayendo: ${cleanUrl}`);
            const apiResult = await fetchTweetViaApi(cleanUrl);

            if (apiResult?.textOnly) {
                return sock.sendMessage(from, { text: styleText('❌ Texto puro. Nada que descargar aquí.') }, { quoted: msg });
            }

            if (apiResult && apiResult.media.length > 0) {
                const caption = `🐦 *X (TWITTER)*\n\n` +
                                `👤 ${styleText('Autor:')} ${apiResult.authorName} (@${apiResult.authorHandle})\n` +
                                `❤️ ${styleText('Likes:')} ${apiResult.likes} | 🔁 ${styleText('RTs:')} ${apiResult.retweets}\n\n` +
                                `${apiResult.text ? `📝 ${apiResult.text}` : ''}`.trim();

                let sentCount = 0;
                for (let i = 0; i < apiResult.media.length; i++) {
                    const item = apiResult.media[i];
                    try {
                        const { buffer, contentType } = await fetchBuffer(item.url, { timeoutMs: 35000 });
                        const isVideo = item.type === 'video' || item.type === 'gif' || contentType.includes('video');
                        if (isVideo) {
                            await sendVideoSafe(sock, from, buffer, {
                                caption: sentCount === 0 ? caption : '',
                                fileName: `x_${i + 1}.mp4`,
                                quoted: msg
                            });
                        } else {
                            await sock.sendMessage(from, {
                                image: buffer,
                                caption: sentCount === 0 ? caption : '',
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

            const { files, lines } = await runYtDlp(
                [
                    cleanUrl,
                    '-S', 'vcodec:h264,ext:mp4:m4a',
                    '--merge-output-format', 'mp4',
                    '--max-filesize', '60M',
                    '-o', path.join(tmpDir, `${outputPrefix}_%(autonumber)s.%(ext)s`),
                    '--print', 'after_move:filepath',
                    '--print', 'title'
                ],
                { timeoutMs: 85_000, outputDir: tmpDir, outputPrefix }
            );

            const videoFile = files.find(f => /\.(mp4|mov|webm)$/i.test(f)) || files[0];
            if (!videoFile || !fs.existsSync(videoFile)) {
                throw new Error('No se encontró multimedia descargable en el tweet.');
            }
            const titleLine = lines.find(l => l !== videoFile && !l.startsWith('http')) || 'X (Twitter)';
            const readyPath = await ensureWhatsappMp4(videoFile, h264Path);
            await sendVideoSafe(sock, from, readyPath, {
                caption: `🐦 *X (TWITTER)*\n📝 ${titleLine}`,
                fileName: 'twitter.mp4',
                quoted: msg
            });
            await sock.sendMessage(from, { react: { text: '✅', key: msg.key } }).catch(() => {});
        } catch (e) {
            console.error('[TWITTER ERROR]:', e.message);
            await sock.sendMessage(from, { react: { text: '❌', key: msg.key } }).catch(() => {});
            await sock.sendMessage(from, { text: styleText(`❌ Algo murió: ${e.message}`) }, { quoted: msg });
        } finally {
            cleanupFiles([h264Path], tmpDir, outputPrefix);
        }
    }
};

