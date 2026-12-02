import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import yts from 'yt-search';
import axios from 'axios';
import { cleanupFiles, ensureTmpDir, extractCommandInput, runYtDlp } from '../../lib/media_dl.js';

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

const downloadAndConvertToMp3 = async (mediaUrl, tempInputPath, tempMp3Path) => {
    const { family, userAgent } = getGoogleVideoRequestConfig(mediaUrl);

    const userAgentsToTry = [
        userAgent,
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
    ];

    let downloaded = false;
    let lastErr = null;

    for (const ua of userAgentsToTry) {
        try {
            const res = await axios.get(mediaUrl, {
                responseType: 'arraybuffer',
                timeout: 45000,
                maxContentLength: 80 * 1024 * 1024,
                ...(family ? { family } : {}),
                headers: {
                    'User-Agent': ua,
                    'Accept': '*/*'
                }
            });

            if (res.data && res.data.byteLength > 5000) {
                fs.writeFileSync(tempInputPath, Buffer.from(res.data));
                downloaded = true;
                break;
            }
        } catch (err) {
            lastErr = err;
        }
    }

    if (!downloaded) {
        throw lastErr || new Error('No se pudo descargar el stream de googlevideo');
    }

    return new Promise((resolve, reject) => {
        const proc = spawn('ffmpeg', [
            '-y',
            '-i', tempInputPath,
            '-vn',
            '-acodec', 'libmp3lame',
            '-ab', '128k',
            '-ar', '44100',
            tempMp3Path
        ], { windowsHide: true });

        const timer = setTimeout(() => {
            proc.kill('SIGKILL');
            reject(new Error('Timeout convirtiendo a MP3 en FFmpeg'));
        }, 45000);

        proc.on('error', () => {
            clearTimeout(timer);
            resolve(fs.readFileSync(tempInputPath));
        });

        proc.on('close', (code) => {
            clearTimeout(timer);
            if (code === 0 && fs.existsSync(tempMp3Path) && fs.statSync(tempMp3Path).size > 1000) {
                resolve(fs.readFileSync(tempMp3Path));
            } else {
                resolve(fs.readFileSync(tempInputPath));
            }
        });
    });
};

const downloadAudioWithYtDlp = async (videoUrl, tmpDir, outputPrefix) => {
    const baseArgs = [
        videoUrl,
        '-f', 'bestaudio[ext=m4a]/bestaudio/18/best',
        '-x',
        '--audio-format', 'mp3',
        '--audio-quality', '128K',
        '-o', path.join(tmpDir, `${outputPrefix}.%(ext)s`),
        '--no-playlist',
        '--max-filesize', '50M',
        '--print', 'after_move:filepath'
    ];

    const attempts = [
        baseArgs,
        ['--extractor-args', 'youtube:player_client=android_vr', ...baseArgs]
    ];

    let lastErr = null;
    for (const args of attempts) {
        try {
            const { files } = await runYtDlp(args, { timeoutMs: 90_000, outputDir: tmpDir, outputPrefix });
            const mp3File = files.find(f => f.endsWith('.mp3')) || files[0];
            if (mp3File && fs.existsSync(mp3File)) {
                return fs.readFileSync(mp3File);
            }
        } catch (err) {
            lastErr = err;
        }
    }
    throw lastErr || new Error('yt-dlp no pudo extraer el audio');
};

export default {
    name: 'play',
    alias: ['ytmp3', 'music', 'audio', 'mp3', 'cancion', 'musica'],
    category: 'Descargas',
    desc: 'Busca y descarga música/audio MP3 de YouTube.',

    run: async (sock, msg, args, { styleText, from }) => {
        const text = extractCommandInput(msg, args);

        if (!text) {
            return sock.sendMessage(from, {
                text: `🎧 ${styleText('Silencio vacío.')}\nDame el nombre de una canción o un link.\nEj: *#play Radiohead Creep*`
            }, { quoted: msg });
        }

        console.log(`[AUDIO] Analizando búsqueda: "${text}"`);
        await sock.sendMessage(from, { react: { text: '💀', key: msg.key } }).catch(() => {});

        const tmpDir = ensureTmpDir();
        const randomId = crypto.randomBytes(5).toString('hex');
        const outputPrefix = `ytdlp_${randomId}`;
        const tempInputPath = path.join(tmpDir, `raw_${randomId}.mp4`);
        const tempMp3Path = path.join(tmpDir, `play_${randomId}.mp3`);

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
                return sock.sendMessage(from, { text: styleText('❌ Nada. YouTube no encontró esa canción.') }, { quoted: msg });
            }

            let infoText = `📻 *JAMES MUSIC YT STATION*\n\n`;
            infoText += `🎼 *Título:* ${video.title}\n`;
            infoText += `⏳ *Duración:* ${video.timestamp || video.duration?.timestamp || 'N/A'}\n`;
            infoText += `👤 *Autor:* ${video.author?.name || video.author || 'Desconocido'}\n\n`;
            infoText += `_Expropiando bits..._`;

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
            let audioBuffer = null;

            try {
                console.log('[AUDIO] Extrayendo MP3 con yt-dlp...');
                audioBuffer = await downloadAudioWithYtDlp(video.url, tmpDir, outputPrefix);
                console.log(`[AUDIO] ✅ MP3 extraído en local (${(audioBuffer.length / 1024 / 1024).toFixed(2)} MB).`);
            } catch (ytErr) {
                console.log(`[AUDIO] ⚠️ yt-dlp falló: ${ytErr.message.split('\n')[0]}. Probando respaldo...`);
            }

            if (!audioBuffer) {
                const apis = [
                    {
                        name: 'James Core (Local/Python)',
                        url: `http://127.0.0.1:8000/extract?url=${targetUrl}`,
                        extract: (data) => data.direct_url
                    },
                    {
                        name: 'Siputzx API',
                        url: `https://api.siputzx.my.id/api/d/ytmp3?url=${targetUrl}`,
                        extract: (data) => data.data?.dl
                    }
                ];

                for (const api of apis) {
                    try {
                        console.log(`[AUDIO] Probando respaldo con: ${api.name}...`);
                        const { data } = await axios.get(api.url, {
                            timeout: 15000,
                            headers: { 'User-Agent': 'Mozilla/5.0' }
                        });

                        const link = api.extract(data);
                        if (link && typeof link === 'string' && link.startsWith('http')) {
                            console.log(`[AUDIO] ✅ ${api.name} entregó URL. Descargando y convirtiendo a MP3...`);
                            audioBuffer = await downloadAndConvertToMp3(link, tempInputPath, tempMp3Path);
                            console.log(`[AUDIO] ✅ Audio convertido a MP3 (${(audioBuffer.length / 1024 / 1024).toFixed(2)} MB).`);
                            break;
                        }
                    } catch (e) {
                        console.log(`[AUDIO] ⚠️ ${api.name} falló: ${e.message}`);
                    }
                }
            }

            if (!audioBuffer) {
                return sock.sendMessage(from, { text: styleText('❌ Fallo total al descargar el audio.') }, { quoted: msg });
            }

            const normInPath = path.join(tmpDir, `norm_in_${randomId}.tmp`);
            const normOutPath = path.join(tmpDir, `norm_out_${randomId}.mp3`);
            try {
                fs.writeFileSync(normInPath, audioBuffer);
                await new Promise((resolve, reject) => {
                    const ff = spawn('ffmpeg', [
                        '-y',
                        '-i', normInPath,
                        '-vn',
                        '-c:a', 'libmp3lame',
                        '-b:a', '128k',
                        '-ar', '44100',
                        '-ac', '2',
                        '-map_metadata', '-1',
                        '-write_xing', '0',
                        '-avoid_negative_ts', 'make_zero',
                        normOutPath
                    ], { windowsHide: true });
                    ff.on('close', code => (code === 0 ? resolve() : reject(new Error(`ffmpeg code ${code}`))));
                    ff.on('error', reject);
                });
                if (fs.existsSync(normOutPath) && fs.statSync(normOutPath).size > 1024) {
                    audioBuffer = fs.readFileSync(normOutPath);
                }
            } catch (normErr) {
                console.warn(`[AUDIO] Aviso normalizando MP3: ${normErr.message}`);
            } finally {
                cleanupFiles([normInPath, normOutPath]);
            }

            let durationSeconds = Number(video.seconds) > 0 ? Math.round(Number(video.seconds)) : undefined;
            if (!durationSeconds) {
                try {
                    const mm = await import('music-metadata');
                    const meta = await mm.parseBuffer(audioBuffer, { mimeType: 'audio/mpeg' }, { duration: true });
                    if (meta?.format?.duration > 0) {
                        durationSeconds = Math.max(1, Math.round(meta.format.duration));
                    }
                } catch {}
            }

            const sizeMB = audioBuffer.length / (1024 * 1024);
            const safeFileName = `${(video.title || 'audio').replace(/[<>:"/\\|?*]+/g, '').trim().slice(0, 60) || 'audio'}.mp3`;
            console.log(`[AUDIO] Subiendo y enviando a WhatsApp (${sizeMB.toFixed(2)} MB, ${durationSeconds || '?'}s)...`);

            let sentAudioMsg;
            if (sizeMB > 16) {
                sentAudioMsg = await sock.sendMessage(from, {
                    document: audioBuffer,
                    mimetype: 'audio/mpeg',
                    fileName: safeFileName,
                    caption: `🎵 *${video.title}*`
                }, { quoted: msg });
            } else {
                const audioPayload = {
                    audio: audioBuffer,
                    mimetype: 'audio/mpeg',
                    ptt: false
                };
                if (Number.isInteger(durationSeconds) && durationSeconds > 0) {
                    audioPayload.seconds = durationSeconds;
                }
                sentAudioMsg = await sock.sendMessage(from, audioPayload, { quoted: msg });
            }

            console.log(`[AUDIO] ✅ Audio enviado a WhatsApp (ID: ${sentAudioMsg?.key?.id || 'N/A'}).`);
            await sock.sendMessage(from, { react: { text: '🎧', key: msg.key } }).catch(() => {});

        } catch (e) {
            console.error('[PLAY ERROR]:', e);
            await sock.sendMessage(from, { text: styleText(`💥 Error: ${e.message}`) }, { quoted: msg });
        } finally {
            cleanupFiles([tempInputPath, tempMp3Path], tmpDir, outputPrefix);
        }
    }
};

