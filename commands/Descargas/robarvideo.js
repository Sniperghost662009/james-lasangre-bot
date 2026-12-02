import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import axios from 'axios';
import * as cheerio from 'cheerio';
import { pipeline } from 'stream/promises';
import {
    cleanupFiles,
    DEFAULT_BROWSER_UA,
    ensureTmpDir,
    ensureWhatsappMp4,
    extractCommandInput,
    extractFirstUrl,
    runYtDlp,
    sendVideoSafe
} from '../../lib/media_dl.js';

async function downloadWithYtDlp(targetUrl, tmpDir, outputPrefix) {
    const isYouTube = /(?:youtube\.com|youtu\.be)/i.test(targetUrl);
    const origin = new URL(targetUrl).origin;
    const formatSelector = isYouTube
        ? 'bestvideo[height<=720][vcodec^=avc]+bestaudio[ext=m4a]/best[height<=720][ext=mp4]/18/best[height<=480]/best'
        : 'best[height<=480][ext=mp4]/bestvideo[height<=480][ext=mp4]+bestaudio[ext=m4a]/best[height<=480]/best[ext=mp4]/best';

    const args = [
        targetUrl,
        '-S', 'vcodec:h264,ext:mp4:m4a',
        '-f', formatSelector,
        '--merge-output-format', 'mp4',
        '-o', path.join(tmpDir, `${outputPrefix}.%(ext)s`),
        '--no-playlist',
        '--max-filesize', '60M',
        '--print', 'after_move:filepath',
        '--print', 'title'
    ];

    if (!isYouTube) {
        args.push(
            '--user-agent', DEFAULT_BROWSER_UA,
            '--add-header', `Referer:${targetUrl}`,
            '--add-header', `Origin:${origin}`
        );
    }

    const { files, lines } = await runYtDlp(args, { timeoutMs: 90_000, outputDir: tmpDir, outputPrefix });
    const filePath = files.find(f => /\.(mp4|mov|webm|mkv)$/i.test(f)) || files[0];
    if (!filePath || !fs.existsSync(filePath)) {
        throw new Error('yt-dlp no generó archivo de salida');
    }
    const title = lines.find(l => l !== filePath && !fs.existsSync(l)) || 'Video';
    return { filePath, title };
}

function extractMediaUrlsFromHtml(html, baseUrl) {
    const $ = cheerio.load(html);
    const candidates = [];

    const addCandidate = (rawUrl, priority = 5) => {
        if (!rawUrl || typeof rawUrl !== 'string') return;
        const clean = rawUrl.trim()
            .replace(/\\u002F/gi, '/')
            .replace(/\\u0026/gi, '&')
            .replace(/\\\//g, '/')
            .replace(/&amp;/g, '&')
            .replace(/^['"]|['"]$/g, '');

        if (!clean || clean.startsWith('blob:') || clean.startsWith('data:')) return;

        try {
            const resolved = new URL(clean, baseUrl).href;
            if (!resolved.startsWith('http')) return;
            if (/\.(jpg|jpeg|png|gif|webp|svg|css|js|woff|ttf)(\?|$)/i.test(resolved)) return;
            if (/doubleclick|googlesyndication|exoclick|juicyads|popads|tsyndicate/i.test(resolved)) return;
            candidates.push({ url: resolved, priority });
        } catch {}
    };

    $('video, video source, source[type^="video/"], source[type*="mpegurl"]').each((_, el) => {
        addCandidate($(el).attr('src') || $(el).attr('data-src') || $(el).attr('data-video-src'), 1);
    });

    for (const sel of [
        'meta[property="og:video:secure_url"]',
        'meta[property="og:video:url"]',
        'meta[property="og:video"]',
        'meta[name="twitter:player:stream"]',
        'meta[itemprop="contentUrl"]',
        'link[itemprop="contentUrl"]'
    ]) {
        $(sel).each((_, el) => {
            const val = $(el).attr('content') || $(el).attr('href');
            if (val && (/\.(mp4|m3u8|webm|mov)(\?|$)/i.test(val) || !/\.(html|php|htm)(\?|$)/i.test(val))) {
                addCandidate(val, 2);
            }
        });
    }

    $('[data-video], [data-mp4], [data-url], [data-src], [data-file]').each((_, el) => {
        for (const attr of ['data-video', 'data-mp4', 'data-url', 'data-src', 'data-file']) {
            const val = $(el).attr(attr);
            if (val && /\.(mp4|m3u8|webm|mov)(\?|$)/i.test(val)) {
                addCandidate(val, 2);
            }
        }
    });

    const normalizedHtml = html
        .replace(/\\u002F/gi, '/')
        .replace(/\\\//g, '/')
        .replace(/&amp;/g, '&');

    const directVideoRegex = /https?:\/\/[^\s"'<>\\]+?\.(?:mp4|m3u8|webm|mov)(?:\?[^\s"'<>\\]*)?/gi;
    let match;
    while ((match = directVideoRegex.exec(normalizedHtml)) !== null) {
        const found = match[0].replace(/[),;]+$/, '');
        const isPreview = /preview|trailer|thumb|sample|_low|144p|240p/i.test(found);
        const isM3u8 = /\.m3u8/i.test(found);
        addCandidate(found, isPreview ? 6 : (isM3u8 ? 4 : 3));
    }

    const jsonFieldRegex = /"(?:video_url|contentUrl|videoUrl|mp4Url|streamUrl|file|src|url_high|url_low|720p|480p|1080p)"\s*:\s*"(https?:\/\/[^"]+)"/gi;
    while ((match = jsonFieldRegex.exec(normalizedHtml)) !== null) {
        const found = match[1];
        if (!/\.(jpg|jpeg|png|gif|webp|css|js|html)(\?|$)/i.test(found)) {
            addCandidate(found, 3);
        }
    }

    candidates.sort((a, b) => a.priority - b.priority);
    const seen = new Set();
    const uniqueUrls = [];
    for (const c of candidates) {
        if (!seen.has(c.url)) {
            seen.add(c.url);
            uniqueUrls.push(c.url);
        }
    }

    const iframes = [];
    $('iframe').each((_, el) => {
        const src = $(el).attr('src') || $(el).attr('data-src');
        if (src && !/google|facebook|disqus|chat|ads|banner|exoclick|juicyads/i.test(src)) {
            try { iframes.push(new URL(src, baseUrl).href); } catch {}
        }
    });

    const title = ($('meta[property="og:title"]').attr('content') || $('title').first().text() || 'Video').trim();
    return { urls: uniqueUrls, iframes, title };
}

async function scrapePageForVideo(targetUrl) {
    const res = await axios.get(targetUrl, {
        timeout: 15000,
        headers: {
            'User-Agent': DEFAULT_BROWSER_UA,
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
            'Referer': new URL(targetUrl).origin + '/'
        }
    });

    const contentType = res.headers['content-type'] || '';
    if (contentType.includes('video/') || /\.(mp4|webm|mov)(\?|$)/i.test(targetUrl)) {
        return { urls: [targetUrl], title: 'Video Directo', referer: targetUrl };
    }

    const html = typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
    const parsed = extractMediaUrlsFromHtml(html, targetUrl);
    if (parsed.urls.length > 0) {
        return { urls: parsed.urls, title: parsed.title, referer: targetUrl };
    }

    for (const iframeUrl of parsed.iframes.slice(0, 2)) {
        try {
            const iframeRes = await axios.get(iframeUrl, {
                timeout: 10000,
                headers: { 'User-Agent': DEFAULT_BROWSER_UA, 'Referer': targetUrl }
            });
            const iframeHtml = typeof iframeRes.data === 'string' ? iframeRes.data : '';
            const iframeParsed = extractMediaUrlsFromHtml(iframeHtml, iframeUrl);
            if (iframeParsed.urls.length > 0) {
                return {
                    urls: iframeParsed.urls,
                    title: parsed.title !== 'Video' ? parsed.title : iframeParsed.title,
                    referer: iframeUrl
                };
            }
        } catch {}
    }

    return { urls: [], title: parsed.title, referer: targetUrl };
}

async function downloadDirectMedia(mediaUrl, refererUrl, outputPath) {
    if (/\.m3u8(\?|$)/i.test(mediaUrl)) {
        return new Promise((resolve, reject) => {
            const args = [
                '-y',
                '-user_agent', DEFAULT_BROWSER_UA,
                '-headers', `Referer: ${refererUrl}\r\n`,
                '-i', mediaUrl,
                '-t', '00:15:00',
                '-c', 'copy',
                '-bsf:a', 'aac_adtstoasc',
                outputPath
            ];
            const proc = spawn('ffmpeg', args, { windowsHide: true });
            const timer = setTimeout(() => {
                proc.kill('SIGKILL');
                reject(new Error('Timeout descargando stream m3u8'));
            }, 90000);

            proc.on('error', (err) => { clearTimeout(timer); reject(err); });
            proc.on('close', (code) => {
                clearTimeout(timer);
                if (code === 0 && fs.existsSync(outputPath) && fs.statSync(outputPath).size > 10000) {
                    resolve(outputPath);
                } else {
                    reject(new Error('FFmpeg falló al ensamblar m3u8'));
                }
            });
        });
    }

    const response = await axios({
        url: mediaUrl,
        method: 'GET',
        responseType: 'stream',
        timeout: 45000,
        maxContentLength: 95 * 1024 * 1024,
        headers: {
            'User-Agent': DEFAULT_BROWSER_UA,
            'Referer': refererUrl,
            'Accept': '*/*'
        }
    });

    const cType = (response.headers['content-type'] || '').toLowerCase();
    if (cType.includes('text/html')) {
        response.data.destroy();
        throw new Error('El enlace devolvió HTML en lugar de video');
    }

    const writer = fs.createWriteStream(outputPath);
    await pipeline(response.data, writer);

    const stats = fs.statSync(outputPath);
    if (stats.size < 10240) {
        throw new Error('Archivo descargado demasiado pequeño o vacío');
    }
    return outputPath;
}

export default {
    name: 'robarvideo',
    alias: ['scrape', 'gore', 'tomarvideo'],
    category: 'Descargas',
    desc: 'Busca y extrae el video principal de casi cualquier enlace.',

    run: async (sock, msg, args, { from }) => {
        const rawInput = extractCommandInput(msg, args);
        const targetUrl = extractFirstUrl(rawInput);

        if (!targetUrl) {
            return sock.sendMessage(from, { text: 'Faltó el enlace.' }, { quoted: msg });
        }

        console.log(`[ROBAVIDEOS] 🔍 Extrayendo de: ${targetUrl}`);
        await sock.sendMessage(from, { react: { text: '⏳', key: msg.key } }).catch(() => {});
        await sock.sendMessage(from, { text: '⏳ Buscando...' }, { quoted: msg });

        const tmpDir = ensureTmpDir();
        const randomId = crypto.randomBytes(5).toString('hex');
        const outputPrefix = `scrape_${randomId}`;
        const h264Path = path.join(tmpDir, `${outputPrefix}_h264.mp4`);
        let finalFilePath = null;
        let videoTitle = 'Video';

        try {

            try {
                const ytResult = await downloadWithYtDlp(targetUrl, tmpDir, outputPrefix);
                finalFilePath = ytResult.filePath;
                videoTitle = ytResult.title || videoTitle;
            } catch (ytErr) {
                console.log(`[ROBAVIDEOS] yt-dlp no pudo (${ytErr.message.split('\n')[0]}). Activando Scraper HTML profundo...`);
            }

            if (!finalFilePath) {
                try {
                    const scraped = await scrapePageForVideo(targetUrl);
                    videoTitle = scraped.title || videoTitle;

                    for (const candidateUrl of scraped.urls.slice(0, 5)) {
                        const candidatePath = path.join(tmpDir, `${outputPrefix}_direct.mp4`);
                        try {
                            console.log(`[ROBAVIDEOS] Probando candidato: ${candidateUrl}`);
                            await downloadDirectMedia(candidateUrl, scraped.referer, candidatePath);
                            finalFilePath = candidatePath;
                            break;
                        } catch {
                            cleanupFiles([candidatePath]);
                            try {
                                const subResult = await downloadWithYtDlp(candidateUrl, tmpDir, `${outputPrefix}_sub`);
                                finalFilePath = subResult.filePath;
                                break;
                            } catch {}
                        }
                    }
                } catch (scrapeErr) {
                    console.log(`[ROBAVIDEOS] Scraper HTML falló: ${scrapeErr.message}`);
                }
            }

            if (!finalFilePath) {
                try {
                    const response = await fetch(`http://127.0.0.1:8000/extract?url=${encodeURIComponent(targetUrl)}`, { signal: AbortSignal.timeout(8000) });
                    if (response.ok) {
                        const data = await response.json();
                        if (data.direct_url) {
                            videoTitle = data.title || videoTitle;
                            const candidatePath = path.join(tmpDir, `${outputPrefix}_local.mp4`);
                            await downloadDirectMedia(data.direct_url, targetUrl, candidatePath);
                            finalFilePath = candidatePath;
                        }
                    }
                } catch {}
            }

            if (!finalFilePath || !fs.existsSync(finalFilePath)) {
                throw new Error('No se encontró ningún video descargable en la página.');
            }

            const readyPath = await ensureWhatsappMp4(finalFilePath, h264Path);
            console.log(`[ROBAVIDEOS] 📦 Video listo (${(fs.statSync(readyPath).size / 1024 / 1024).toFixed(2)} MB): "${videoTitle}".`);

            await sendVideoSafe(sock, from, readyPath, {
                caption: `> ${videoTitle}`,
                fileName: `${videoTitle.replace(/[^\w\s-]/g, '').trim() || 'video'}.mp4`,
                quoted: msg
            });
            await sock.sendMessage(from, { react: { text: '✅', key: msg.key } }).catch(() => {});
        } catch (e) {
            console.error('[ROBAVIDEOS - FALLO CRÍTICO]:', e.message);
            await sock.sendMessage(from, { react: { text: '❌', key: msg.key } }).catch(() => {});
            await sock.sendMessage(from, { text: `❌ Error al descargar: ${e.message}` }, { quoted: msg });
        } finally {
            cleanupFiles([finalFilePath, h264Path], tmpDir, outputPrefix);
        }
    }
};

