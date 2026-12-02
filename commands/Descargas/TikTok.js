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

const REGEX_TIKTOK = /https?:\/\/(?:www\.|m\.|v[mt]\.|t\.)?tiktok\.com\/[^\s"'<>]+/i;

export default {
    name: 'tiktok',
    alias: ['tt', 'tik', 'tiktokdl'],
    category: 'Descargas',
    desc: 'Descarga videos o galerías de TikTok sin marca de agua.',

    run: async (sock, msg, args, { styleText, from }) => {
        const text = extractCommandInput(msg, args);
        const urlLimpia = extractFirstUrl(text, REGEX_TIKTOK);

        if (!urlLimpia) {
            return sock.sendMessage(from, { text: `⚠️ ${styleText('Link inválido.')}\nNecesito un enlace de TikTok.` }, { quoted: msg });
        }

        console.log(`[TIKTOK] Procesando: ${urlLimpia}`);
        await sock.sendMessage(from, { react: { text: '🎵', key: msg.key } }).catch(() => {});

        const tmpDir = ensureTmpDir();
        const randomId = crypto.randomBytes(5).toString('hex');
        const outputPrefix = `tt_${randomId}`;
        const h264Path = path.join(tmpDir, `${outputPrefix}_h264.mp4`);

        try {

            try {
                const params = new URLSearchParams();
                params.append('url', urlLimpia);
                params.append('count', '12');
                params.append('cursor', '0');
                params.append('web', '1');
                params.append('hd', '1');

                const { data: resData } = await axios.post('https://www.tikwm.com/api/', params, {
                    headers: {
                        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                        'User-Agent': DEFAULT_BROWSER_UA,
                        'Accept': 'application/json, text/javascript, */*; q=0.01',
                        'X-Requested-With': 'XMLHttpRequest'
                    },
                    timeout: 12000
                });

                if (resData?.code === 0 && resData.data) {
                    const data = resData.data;
                    const caption = `📦 *TIKTOK SIN MARCA*\n` +
                                    `👤 ${styleText(data.author?.nickname || 'Usuario')}\n` +
                                    `📝 ${data.title || 'Sin descripción'}`;

                    if (Array.isArray(data.images) && data.images.length > 0) {
                        for (let i = 0; i < Math.min(data.images.length, 10); i++) {
                            const { buffer } = await fetchBuffer(data.images[i], { timeoutMs: 25000 });
                            await sock.sendMessage(from, {
                                image: buffer,
                                caption: i === 0 ? caption : ''
                            }, { quoted: msg });
                        }
                        if (data.music) {
                            try {
                                const { buffer: musicBuf } = await fetchBuffer(data.music, { timeoutMs: 25000 });
                                await sock.sendMessage(from, { audio: musicBuf, mimetype: 'audio/mpeg' }, { quoted: msg });
                            } catch {}
                        }
                        await sock.sendMessage(from, { react: { text: '✅', key: msg.key } }).catch(() => {});
                        return;
                    }

                    let videoUrl = data.hdplay || data.play;
                    if (videoUrl) {
                        if (!videoUrl.startsWith('http')) videoUrl = `https://www.tikwm.com${videoUrl}`;
                        const { buffer } = await fetchBuffer(videoUrl, { timeoutMs: 40000 });
                        await sendVideoSafe(sock, from, buffer, { caption, fileName: 'tiktok.mp4', quoted: msg });
                        await sock.sendMessage(from, { react: { text: '✅', key: msg.key } }).catch(() => {});
                        return;
                    }
                }
            } catch (tikErr) {
                console.log(`[TIKTOK] ⚠️ TikWM falló (${tikErr.message}). Probando yt-dlp...`);
            }

            const { files, lines } = await runYtDlp(
                [
                    urlLimpia,
                    '-S', 'vcodec:h264,ext:mp4:m4a',
                    '--merge-output-format', 'mp4',
                    '--max-filesize', '55M',
                    '-o', path.join(tmpDir, `${outputPrefix}.%(ext)s`),
                    '--print', 'after_move:filepath',
                    '--print', 'title'
                ],
                { timeoutMs: 90_000, outputDir: tmpDir, outputPrefix }
            );

            const rawFile = files.find(f => /\.(mp4|mov|webm)$/i.test(f)) || files[0];
            if (!rawFile || !fs.existsSync(rawFile)) {
                throw new Error('No se pudo descargar el video de TikTok.');
            }

            const titleLine = lines.find(l => l !== rawFile && !l.startsWith('http')) || 'TikTok';
            const readyPath = await ensureWhatsappMp4(rawFile, h264Path);
            await sendVideoSafe(sock, from, readyPath, {
                caption: `📦 *TIKTOK*\n📝 ${titleLine}`,
                fileName: 'tiktok.mp4',
                quoted: msg
            });

            await sock.sendMessage(from, { react: { text: '✅', key: msg.key } }).catch(() => {});
        } catch (e) {
            console.error(`[TIKTOK ERROR]: ${e.message}`);
            await sock.sendMessage(from, { react: { text: '❌', key: msg.key } }).catch(() => {});
            await sock.sendMessage(from, { text: styleText(`❌ Error: ${e.message}`) }, { quoted: msg });
        } finally {
            cleanupFiles([h264Path], tmpDir, outputPrefix);
        }
    }
};

