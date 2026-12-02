import axios from 'axios';
import * as cheerio from 'cheerio';
import { File } from 'megajs';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { pipeline } from 'stream/promises';
import {
    cleanupFiles,
    DEFAULT_BROWSER_UA,
    ensureTmpDir,
    extractCommandInput,
    extractFirstUrl
} from '../../lib/media_dl.js';

const MIME_BY_EXT = {
    '.zip': 'application/zip',
    '.rar': 'application/vnd.rar',
    '.7z': 'application/x-7z-compressed',
    '.apk': 'application/vnd.android.package-archive',
    '.pdf': 'application/pdf',
    '.mp4': 'video/mp4',
    '.mp3': 'audio/mpeg',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.txt': 'text/plain'
};

export default {
    name: 'm',
    alias: ['mf', 'mega', 'mediafire'],
    category: 'Descargas',
    desc: 'Descarga archivos de MediaFire y Mega.',

    run: async (sock, msg, args, { from }) => {
        const rawInput = extractCommandInput(msg, args);
        const url = extractFirstUrl(rawInput);

        if (!url) return sock.sendMessage(from, { text: '🚩 Suelta el link o lárgate.' }, { quoted: msg });

        const tmpDir = ensureTmpDir();
        const prefix = `dlm_${crypto.randomBytes(5).toString('hex')}`;
        let tempFilePath = null;

        try {
            await sock.sendMessage(from, { text: '🚀 *INICIANDO SISTEMA DE EXTRACCIÓN...*' }, { quoted: msg });

            if (/mediafire\.com/i.test(url)) {
                tempFilePath = await handleMediaFire(sock, from, url, tmpDir, prefix);
            } else if (/mega\.nz/i.test(url)) {
                tempFilePath = await handleMega(sock, from, url, tmpDir, prefix);
            } else {
                return sock.sendMessage(from, { text: '❌ Solo MediaFire o Mega.' }, { quoted: msg });
            }

            const fileName = path.basename(tempFilePath).replace(new RegExp(`^${prefix}_`), '');
            const ext = path.extname(fileName).toLowerCase();
            const mimetype = MIME_BY_EXT[ext] || 'application/octet-stream';

            await sock.sendMessage(from, {
                document: { url: tempFilePath },
                mimetype,
                fileName,
                caption: `✅ *ENTREGA COMPLETADA*\n📂 ${fileName}`
            }, { quoted: msg });
        } catch (e) {
            console.error('Error en Descargas PRO:', e);
            await sock.sendMessage(from, { text: `☠️ Falla crítica: ${e.message}` }, { quoted: msg });
        } finally {
            cleanupFiles([tempFilePath], tmpDir, prefix);
        }
    }
};

async function handleMediaFire(sock, from, url, tmpDir, prefix) {
    const res = await axios.get(url, {
        timeout: 20000,
        headers: {
            'User-Agent': DEFAULT_BROWSER_UA,
            'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8'
        }
    });
    const html = String(res.data || '');
    const $ = cheerio.load(html);

    let dlUrl = $('#downloadButton').attr('href');
    if (!dlUrl || !dlUrl.startsWith('http')) {
        const scrambled = $('#downloadButton').attr('data-scrambled-url');
        if (scrambled) {
            try {
                const decoded = Buffer.from(scrambled, 'base64').toString('utf8');
                if (decoded.startsWith('http')) dlUrl = decoded;
            } catch {}
        }
    }
    if (!dlUrl || !dlUrl.startsWith('http')) {
        const regexMatch = html.match(/https?:\/\/download\d+\.mediafire\.com\/[^\s"'<>]+/i);
        if (regexMatch) dlUrl = regexMatch[0];
    }

    if (!dlUrl) throw new Error('MediaFire cambió su página, tiene captcha o el link está muerto.');

    let name = $('.dl-info .filename').text().trim() || $('.promoDownloadName .dl-btn-label').attr('title') || '';
    if (!name) {
        try {
            name = decodeURIComponent(path.basename(new URL(dlUrl).pathname));
        } catch {}
    }
    if (!name) name = `mediafire_file_${Date.now()}.bin`;
    name = name.replace(/[<>:"/\\|?*]+/g, '_').replace(/\s+/g, '_');

    await sock.sendMessage(from, { text: `📥 Bajando de MediaFire: *${name}*...` });

    const tempPath = path.join(tmpDir, `${prefix}_${name}`);
    const response = await axios({
        url: dlUrl,
        method: 'GET',
        responseType: 'stream',
        timeout: 60000,
        headers: { 'User-Agent': DEFAULT_BROWSER_UA, 'Referer': url }
    });

    const cType = String(response.headers['content-type'] || '').toLowerCase();
    if (cType.includes('text/html')) {
        response.data.destroy();
        throw new Error('MediaFire devolvió HTML en vez del archivo.');
    }

    const contentLen = Number(response.headers['content-length'] || 0);
    if (contentLen > 1.5 * 1024 * 1024 * 1024) {
        response.data.destroy();
        throw new Error(`El archivo pesa ${(contentLen / (1024 ** 3)).toFixed(2)} GB y excede el límite.`);
    }

    const writer = fs.createWriteStream(tempPath);
    await pipeline(response.data, writer);
    return tempPath;
}

async function handleMega(sock, from, url, tmpDir, prefix) {
    const file = File.fromURL(url);
    await file.loadAttributes();

    const limiteGB = 1.5;
    if (file.size > limiteGB * 1024 * 1024 * 1024) {
        throw new Error(`El archivo pesa ${(file.size / (1024 ** 3)).toFixed(2)}GB. WhatsApp no aguanta tanto calibre.`);
    }

    await sock.sendMessage(from, { text: `📥 Extrayendo de Mega (${(file.size / (1024 ** 2)).toFixed(2)} MB): *${file.name}*...` });

    const safeName = String(file.name || 'mega_file').replace(/[<>:"/\\|?*]+/g, '_').replace(/\s+/g, '_');
    const tempPath = path.join(tmpDir, `${prefix}_${safeName}`);
    const reader = file.download();
    const writer = fs.createWriteStream(tempPath);

    await pipeline(reader, writer);
    return tempPath;
}

