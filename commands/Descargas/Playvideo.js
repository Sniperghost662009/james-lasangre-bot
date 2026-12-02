import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import yts from 'yt-search';
import axios from 'axios';
import {
    cleanupFiles,
    ensureTmpDir,
    ensureWhatsappMp4,
    extractCommandInput,
    runYtDlp,
    sendVideoSafe
} from '../../lib/media_dl.js';

const getGoogleVideoRequestConfig = (mediaUrl) => {
    let family = undefined;
    const ipMatch = mediaUrl.match(/[?&]ip=([^&]+)/i);
    if (ipMatch) {
        const decodedIp = decodeURIComponent(ipMatch[1]);
        if (decodedIp.includes(':')) family = 6;
        else if (/^\d+\.\d+\.\d+\.\d+$/.test(decodedIp)) family = 4;
    }

    let userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
    if (/[?&]c=ANDROID_VR/i.test(mediaUrl)) {
        userAgent = 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip';
    } else if (/[?&]c=IOS/i.test(mediaUrl)) {
        userAgent = 'com.google.ios.youtube/19.45.4 (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X;)';
    } else if (/[?&]c=ANDROID/i.test(mediaUrl)) {
        userAgent = 'com.google.android.youtube/19.44.38 (Linux; U; Android 14) gzip';
    }

    return { family, userAgent };
};

const downloadVideoBuffer = async (mediaUrl) => {
    const { family, userAgent } = getGoogleVideoRequestConfig(mediaUrl);
    const userAgentsToTry = [
        userAgent,
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
    ];

    let lastErr = null;
    for (const ua of userAgentsToTry) {
        try {
            const res = await axios.get(mediaUrl, {
                responseType: 'arraybuffer',
                timeout: 60000,
                maxContentLength: 90 * 1024 * 1024,
                ...(family ? { family } : {}),
                headers: { 'User-Agent': ua, 'Accept': '*/*' }
            });
            if (res.data && res.data.byteLength > 10000) {
                return Buffer.from(res.data);
            }
        } catch (err) {
            lastErr = err;
        }
    }
    throw lastErr || new Error('No se pudo descargar el stream de video');
};

const downloadVideoWithYtDlp = async (videoUrl, tmpDir, outputPrefix) => {
    const baseArgs = [
        videoUrl,
        '-S', 'vcodec:h264,res:720,ext:mp4:m4a',
        '-f', 'bestvideo[height<=720][vcodec^=avc]+bestaudio[ext=m4a]/best[height<=720][ext=mp4]/18/best[height<=480]/best',
        '--merge-output-format', 'mp4',
        '-o', path.join(tmpDir, `${outputPrefix}.%(ext)s`),
        '--no-playlist',
        '--max-filesize', '60M',
        '--print', 'after_move:filepath'
    ];

    const attempts = [
        baseArgs,
        ['--extractor-args', 'youtube:player_client=android_vr', ...baseArgs]
    ];

    let lastErr = null;
    for (const args of attempts) {
        try {
            const { files } = await runYtDlp(args, { timeoutMs: 95_000, outputDir: tmpDir, outputPrefix });
            const mp4File = files.find(f => f.endsWith('.mp4')) || files[0];
            if (mp4File && fs.existsSync(mp4File)) return mp4File;
        } catch (err) {
            lastErr = err;
        }
    }
    throw lastErr || new Error('yt-dlp no pudo descargar el video');
};

export default {
    name: 'playvideo',
    alias: ['ytvideo', 'mp4', 'play2', 'ytmp4', 'video'],
    category: 'Descargas',
    desc: 'Descarga video de YouTube (Soporta Link y Búsqueda).',

    run: async (sock, msg, args, { styleText, from }) => {
        const text = extractCommandInput(msg, args);

        if (!text) {
            return sock.sendMessage(from, {
                text: `📽️ ${styleText('Corte.')}\nNecesito un link o un nombre.\nEj: *#ytmp4 Radiohead Creep*`
            }, { quoted: msg });
        }

        console.log(`[VIDEO] Procesando solicitud: "${text}"`);
        await sock.sendMessage(from, { react: { text: '🎞️', key: msg.key } }).catch(() => {});

        const tmpDir = ensureTmpDir();
        const randomId = crypto.randomBytes(5).toString('hex');
        const outputPrefix = `ytv_${randomId}`;
        const h264Path = path.join(tmpDir, `${outputPrefix}_h264.mp4`);
        const apiMp4Path = path.join(tmpDir, `${outputPrefix}_api.mp4`);

        try {
            let video = null;
            const ytIdMatch = text.match(/(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?|shorts)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/);

            if (ytIdMatch) {
                video = await yts({ videoId: ytIdMatch[1] });
            } else {
                const search = await yts(text);
                video = search?.videos?.[0];
            }

            if (!video) {
                return sock.sendMessage(from, { text: styleText('❌ El algoritmo dice que ese video no existe.') }, { quoted: msg });
            }

            let infoText = `🎬 *YOUTUBE VIDEO*\n\n`;
            infoText += `🎞️ *Título:* ${video.title}\n`;
            infoText += `⏱️ *Duración:* ${video.timestamp || video.duration?.timestamp || 'N/A'}\n`;
            infoText += `👁️ *Vistas:* ${video.views || 'N/A'}\n\n`;
            infoText += `_Descargando bits..._`;

            try {
                const thumbRes = await axios.get(video.thumbnail, { responseType: 'arraybuffer', timeout: 5000 });
                await sock.sendMessage(from, {
                    image: Buffer.from(thumbRes.data),
                    caption: infoText
                }, { quoted: msg });
            } catch {
                await sock.sendMessage(from, { text: infoText }, { quoted: msg }).catch(() => {});
            }

            const targetUrl = encodeURIComponent(video.url);
            let finalVideo = null;

            try {
                console.log('[VIDEO] Extrayendo MP4 con yt-dlp...');
                const downloadedPath = await downloadVideoWithYtDlp(video.url, tmpDir, outputPrefix);
                finalVideo = await ensureWhatsappMp4(downloadedPath, h264Path);
                console.log(`[VIDEO] ✅ MP4 listo (${(fs.statSync(finalVideo).size / 1024 / 1024).toFixed(2)} MB).`);
            } catch (ytErr) {
                console.log(`[VIDEO] ⚠️ yt-dlp falló: ${ytErr.message.split('\n')[0]}. Probando respaldo...`);
            }

            if (!finalVideo) {
                const apis = [
                    {
                        name: 'James Core (Local/Python)',
                        url: `http://127.0.0.1:8000/extract?url=${targetUrl}`,
                        extract: (data) => data.direct_url
                    },
                    {
                        name: 'Siputzx MP4',
                        url: `https://api.siputzx.my.id/api/d/ytmp4?url=${targetUrl}`,
                        extract: (data) => data.data?.dl
                    }
                ];

                for (const api of apis) {
                    try {
                        const { data } = await axios.get(api.url, { timeout: 15000 });
                        const link = api.extract(data);
                        if (link && typeof link === 'string' && link.startsWith('http')) {
                            console.log(`[VIDEO] ✅ ${api.name} entregó URL. Descargando...`);
                            const buf = await downloadVideoBuffer(link);
                            fs.writeFileSync(apiMp4Path, buf);
                            finalVideo = await ensureWhatsappMp4(apiMp4Path, h264Path);
                            break;
                        }
                    } catch (e) {
                        console.log(`[VIDEO] ⚠️ ${api.name} falló: ${e.message}`);
                    }
                }
            }

            if (!finalVideo) {
                return sock.sendMessage(from, { text: styleText('❌ No se pudo descargar el video.') }, { quoted: msg });
            }

            await sock.sendMessage(from, { react: { text: '⬆️', key: msg.key } }).catch(() => {});
            await sendVideoSafe(sock, from, finalVideo, {
                caption: `🎥 *${video.title}*`,
                fileName: `${(video.title || 'video').replace(/[<>:"/\\|?*]+/g, '').trim().slice(0, 60) || 'video'}.mp4`,
                quoted: msg
            });
            await sock.sendMessage(from, { react: { text: '✅', key: msg.key } }).catch(() => {});

        } catch (e) {
            console.error('[VIDEO ERROR]:', e);
            await sock.sendMessage(from, { text: styleText(`❌ Algo explotó internamente: ${e.message}`) }, { quoted: msg });
        } finally {
            cleanupFiles([h264Path, apiMp4Path], tmpDir, outputPrefix);
        }
    }
};

