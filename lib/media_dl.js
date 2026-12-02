import { spawn, execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';
import axios from 'axios';

const execFileAsync = promisify(execFile);

export const DEFAULT_BROWSER_UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

export function ensureTmpDir() {
    const tmpDir = path.join(process.cwd(), 'tmp');
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
    return tmpDir;
}

export function extractCommandInput(msg, args = []) {
    const direct = (Array.isArray(args) ? args : [args]).join(' ').trim();
    if (direct) return direct;

    const rawQuoted = msg?.message?.extendedTextMessage?.contextInfo?.quotedMessage ||
                      msg?.message?.imageMessage?.contextInfo?.quotedMessage ||
                      msg?.message?.videoMessage?.contextInfo?.quotedMessage;
    const quotedMsg = rawQuoted?.ephemeralMessage?.message ||
                      rawQuoted?.viewOnceMessage?.message ||
                      rawQuoted?.viewOnceMessageV2?.message ||
                      rawQuoted?.documentWithCaptionMessage?.message ||
                      rawQuoted;
    const quotedText = quotedMsg?.conversation ||
                       quotedMsg?.extendedTextMessage?.text ||
                       quotedMsg?.imageMessage?.caption ||
                       quotedMsg?.videoMessage?.caption ||
                       quotedMsg?.documentMessage?.caption || '';
    return String(quotedText || '').trim();
}

export function extractFirstUrl(text, pattern = /https?:\/\/[^\s"'<>]+/i) {
    const m = String(text || '').match(pattern);
    return m ? m[0].replace(/[),.;!?]+$/, '') : null;
}

export function cleanupFiles(files = [], prefixDir = null, prefixName = null) {
    for (const f of files) {
        if (f) {
            try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {}
        }
    }
    if (prefixDir && prefixName && fs.existsSync(prefixDir)) {
        try {
            for (const entry of fs.readdirSync(prefixDir)) {
                if (entry.startsWith(prefixName)) {
                    try { fs.unlinkSync(path.join(prefixDir, entry)); } catch {}
                }
            }
        } catch {}
    }
}

export function runYtDlp(args, { timeoutMs = 95_000, outputDir = null, outputPrefix = null } = {}) {
    return new Promise((resolve, reject) => {
        const finalArgs = [
            '--no-update',
            '--no-check-certificates',
            '--geo-bypass',
            '--no-warnings',
            '--socket-timeout', '20',
            '--retries', '2',
            ...args
        ];

        const proc = spawn('yt-dlp', finalArgs, { windowsHide: true });
        let stdout = '';
        let stderr = '';

        const timer = setTimeout(() => {
            try { proc.kill('SIGKILL'); } catch {}
            reject(new Error('Tiempo de espera agotado en yt-dlp'));
        }, timeoutMs);

        proc.stdout.on('data', (d) => { stdout += d.toString(); });
        proc.stderr.on('data', (d) => { stderr += d.toString(); });
        proc.on('error', (err) => {
            clearTimeout(timer);
            reject(err);
        });

        proc.on('close', (code) => {
            clearTimeout(timer);
            const lines = stdout.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
            const existingFromStdout = lines.filter(l => !l.startsWith('http') && fs.existsSync(l));

            let scanned = [];
            if (outputDir && outputPrefix && fs.existsSync(outputDir)) {
                scanned = fs.readdirSync(outputDir)
                    .filter(name => name.startsWith(outputPrefix) && !name.endsWith('.part') && !name.endsWith('.ytdl'))
                    .sort()
                    .map(name => path.join(outputDir, name))
                    .filter(p => fs.statSync(p).isFile() && fs.statSync(p).size > 1024);
            }

            const files = [...new Set([...existingFromStdout, ...scanned])];
            if (files.length > 0 && code === 0) {
                return resolve({ files, lines, stdout, stderr });
            }
            if (files.length > 0 && !/ERROR:/i.test(stderr)) {
                return resolve({ files, lines, stdout, stderr });
            }

            const errLine = stderr
                .split(/\r?\n/)
                .map(l => l.trim())
                .filter(l => /ERROR:/i.test(l))
                .pop() || stderr.trim() || `yt-dlp salió con código ${code}`;
            reject(new Error(errLine));
        });
    });
}

export async function ensureWhatsappMp4(inputPath, outputPath) {
    try {
        const { stdout } = await execFileAsync(
            'ffprobe',
            ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', inputPath],
            { timeout: 10_000 }
        );
        const codec = stdout.trim().toLowerCase();
        if (codec === 'h264') return inputPath;
    } catch {
        return inputPath;
    }

    try {
        await execFileAsync(
            'ffmpeg',
            [
                '-y', '-i', inputPath,
                '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-pix_fmt', 'yuv420p',
                '-c:a', 'aac', '-b:a', '128k',
                '-movflags', '+faststart',
                outputPath
            ],
            { timeout: 90_000 }
        );
        if (fs.existsSync(outputPath) && fs.statSync(outputPath).size > 5000) {
            return outputPath;
        }
    } catch {}
    return inputPath;
}

export async function fetchBuffer(url, { timeoutMs = 35_000, headers = {}, family, maxBytes = 90 * 1024 * 1024 } = {}) {
    const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: timeoutMs,
        maxContentLength: maxBytes,
        maxBodyLength: maxBytes,
        ...(family ? { family } : {}),
        headers: {
            'User-Agent': DEFAULT_BROWSER_UA,
            'Accept': '*/*',
            ...headers
        }
    });
    const cType = String(res.headers['content-type'] || '').toLowerCase();
    if (cType.includes('text/html')) {
        throw new Error('La URL devolvió HTML en lugar del archivo multimedia');
    }
    const buf = Buffer.from(res.data);
    if (buf.length < 1024) {
        throw new Error('El archivo descargado está vacío o incompleto');
    }
    return { buffer: buf, contentType: cType };
}

export async function sendVideoSafe(sock, from, filePathOrBuffer, { caption = '', fileName = 'video.mp4', quoted = null } = {}) {
    const isBuffer = Buffer.isBuffer(filePathOrBuffer);
    const sizeBytes = isBuffer ? filePathOrBuffer.length : fs.statSync(filePathOrBuffer).size;
    const sizeMB = sizeBytes / (1024 * 1024);
    const media = isBuffer ? filePathOrBuffer : { url: filePathOrBuffer };

    if (sizeMB > 60) {
        return sock.sendMessage(from, {
            document: media,
            mimetype: 'video/mp4',
            fileName: fileName.endsWith('.mp4') ? fileName : `${fileName}.mp4`,
            caption: caption ? `${caption} (${sizeMB.toFixed(1)} MB)` : `📁 ${fileName} (${sizeMB.toFixed(1)} MB)`
        }, { quoted });
    }

    return sock.sendMessage(from, {
        video: media,
        mimetype: 'video/mp4',
        caption
    }, { quoted });
}

