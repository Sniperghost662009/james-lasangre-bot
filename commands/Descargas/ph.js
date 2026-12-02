import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
    cleanupFiles,
    ensureTmpDir,
    ensureWhatsappMp4,
    extractCommandInput,
    extractFirstUrl,
    runYtDlp,
    sendVideoSafe
} from '../../lib/media_dl.js';

const REGEX_PH = /https?:\/\/(?:[a-z0-9-]+\.)?pornhub\.com\/[^\s"'<>]+/i;

export default {
    name: 'ph',
    alias: ['phdl', 'pornhub'],
    category: 'Descargas',
    desc: 'Descarga videos de PH.',

    run: async (sock, msg, args, { styleText, from, prefix }) => {
        const rawInput = extractCommandInput(msg, args);
        const url = extractFirstUrl(rawInput, REGEX_PH);

        if (!url) {
            return sock.sendMessage(from, {
                text: `⚠️ *ERROR DE CAPA 8*\n\n${styleText('Necesito un link válido.')}\nEjemplo: ${prefix}phdl https://www.pornhub.com/view_video...`
            }, { quoted: msg });
        }

        await sock.sendMessage(from, { text: '*Espera...* \n_James está descargando tu video._' }, { quoted: msg });
        await sock.sendMessage(from, { react: { text: '⏳', key: msg.key } }).catch(() => {});

        const tmpDir = ensureTmpDir();
        const randomId = crypto.randomBytes(5).toString('hex');
        const outputPrefix = `ph_${randomId}`;
        const h264Path = path.join(tmpDir, `${outputPrefix}_h264.mp4`);

        try {
            const { files, lines } = await runYtDlp(
                [
                    url,
                    '-S', 'vcodec:h264,res:480,ext:mp4:m4a',
                    '-f', 'best[height<=480][ext=mp4]/bestvideo[height<=480][ext=mp4]+bestaudio[ext=m4a]/best[height<=480]/best',
                    '--merge-output-format', 'mp4',
                    '--max-filesize', '60M',
                    '-o', path.join(tmpDir, `${outputPrefix}.%(ext)s`),
                    '--no-playlist',
                    '--print', 'title',
                    '--print', 'height',
                    '--print', 'after_move:filepath'
                ],
                { timeoutMs: 95_000, outputDir: tmpDir, outputPrefix }
            );

            const downloaded = files.find(f => /\.(mp4|mov|webm|mkv)$/i.test(f)) || files[0];
            if (!downloaded || !fs.existsSync(downloaded)) {
                throw new Error('El archivo no apareció tras la descarga.');
            }

            const nonFileLines = lines.filter(l => l !== downloaded && !fs.existsSync(l));
            const titulo = nonFileLines[0] || 'Video Curioso';
            const quality = /^\d{3,4}$/.test(nonFileLines[1] || '') ? nonFileLines[1] : 'SD';

            const readyPath = await ensureWhatsappMp4(downloaded, h264Path);
            await sendVideoSafe(sock, from, readyPath, {
                caption: `🔞 *Pornito*\n\n🎬 *Título:* ${titulo}\n📉 *Calidad:* ${quality}p\n\n_Tu secreto está a salvo conmigo (y con la NSA)._`,
                fileName: `${titulo.replace(/[<>:"/\\|?*]+/g, '').trim().slice(0, 50) || 'video'}.mp4`,
                quoted: msg
            });
            await sock.sendMessage(from, { react: { text: '✅', key: msg.key } }).catch(() => {});
        } catch (e) {
            console.error('[PH ERROR]:', e.message);
            await sock.sendMessage(from, { react: { text: '❌', key: msg.key } }).catch(() => {});
            await sock.sendMessage(from, {
                text: `❌ *FALLÓ LA EXTRACCIÓN*\n\nEl video es Premium o no está disponible.\n\nError: ${e.message}`
            }, { quoted: msg });
        } finally {
            cleanupFiles([h264Path], tmpDir, outputPrefix);
        }
    }
};

