import { downloadContentFromMessage } from '@whiskeysockets/baileys';
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import crypto from 'crypto';

let addExif;
try {
    const utils = await import('../../lib/utils.js');
    addExif = utils.addExif;
} catch (e) {
    console.log('[WARN] Sin lib/utils.js. Stickers sin firma.');
}

export default {
    name: 'sticker',
    alias: ['s', 'stiker', 'pegatina', 'robar'],
    category: 'Herramientas',
    desc: 'Convierte basura multimedia en arte adhesivo (Videos arreglados).',

    run: async (sock, msg, args, { styleText, from, sender }) => {

        const tempDir = path.join(process.cwd(), 'tmp');
        if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir);

        try {

            const obtenerContenidoMedia = (content) => {
                if (!content) return null;
                if (content.stickerMessage) return { type: 'sticker', msg: content.stickerMessage, isSticker: true };
                if (content.imageMessage) return { type: 'image', msg: content.imageMessage };
                if (content.videoMessage) return { type: 'video', msg: content.videoMessage };
                if (content.viewOnceMessage?.message) return obtenerContenidoMedia(content.viewOnceMessage.message);
                if (content.viewOnceMessageV2?.message) return obtenerContenidoMedia(content.viewOnceMessageV2.message);
                if (content.extendedTextMessage?.contextInfo?.quotedMessage) return obtenerContenidoMedia(content.extendedTextMessage.contextInfo.quotedMessage);
                return null;
            };

            const mediaData = obtenerContenidoMedia(msg.message);

            if (!mediaData) {
                return sock.sendMessage(from, { text: `🚬 ${styleText("¿Estás ciego?")}\nManda foto, video o responde a un sticker.` }, { quoted: msg });
            }

            let userPack = global.db.users?.[sender]?.packname || global.packname || 'James LaSangre';
            let userAuthor = global.db.users?.[sender]?.author || global.author || 'V3 System';

            if (mediaData.isSticker) {
                const stream = await downloadContentFromMessage(mediaData.msg, 'image');
                let buffer = Buffer.from([]);
                for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);

                try {
                    if (addExif) {
                        const stickerFirmado = await addExif(buffer, userPack, userAuthor);
                        await sock.sendMessage(from, { sticker: stickerFirmado }, { quoted: msg });
                    } else {
                        await sock.sendMessage(from, { sticker: buffer }, { quoted: msg });
                    }
                } catch (e) {
                    await sock.sendMessage(from, { sticker: buffer }, { quoted: msg });
                }
                return;
            }

            await sock.sendMessage(from, { react: { text: "🤠", key: msg.key } });

            if (mediaData.type === 'video' && mediaData.msg.seconds > 10) {
                await sock.sendMessage(from, { text: styleText('✂️ Video muy largo. Cortando a los primeros 8 segundos para que quepa.') }, { quoted: msg });
            }

            const stream = await downloadContentFromMessage(mediaData.msg, mediaData.type);
            let buffer = Buffer.from([]);
            for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);

            const randomId = crypto.randomBytes(5).toString('hex');
            const ext = mediaData.type === 'video' ? 'mp4' : 'jpg';
            const inputFile = path.join(tempDir, `${randomId}.${ext}`);
            const outputFile = path.join(tempDir, `${randomId}.webp`);

            fs.writeFileSync(inputFile, buffer);

            const ffmpegArgs = [
                '-i', inputFile,
                '-vcodec', 'libwebp',
                '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,fps=15,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000',
                '-lossless', '0',
                '-compression_level', '4',
                '-q:v', '50',
                '-loop', '0',
                '-ss', '00:00:00',
                '-t', '00:00:08',
                '-preset', 'picture',
                '-an',
                '-vsync', '0',
                outputFile
            ];

            execFile('ffmpeg', ffmpegArgs, async (error) => {
                try {
                    if (fs.existsSync(inputFile)) fs.unlinkSync(inputFile);

                    if (error) {
                        console.error("[FFMPEG DEATH]:", error);
                        await sock.sendMessage(from, { text: '💥 La máquina explotó (El video es demasiado raro o corrupto).' }, { quoted: msg });
                        return;
                    }

                    if (fs.existsSync(outputFile)) {
                        let stickerBuffer = fs.readFileSync(outputFile);

                        const stats = fs.statSync(outputFile);
                        if (stats.size > 1000000) {
                            await sock.sendMessage(from, { text: '⚠️ El sticker salió demasiado gordo (>1MB) y WhatsApp lo rechazaría. Intenta con un video más corto.' }, { quoted: msg });
                        } else {
                            try {
                                if (addExif) stickerBuffer = await addExif(stickerBuffer, userPack, userAuthor);
                            } catch (e) {
                                console.warn('[STICKER] No se pudo firmar EXIF:', e.message);
                            }
                            await sock.sendMessage(from, { sticker: stickerBuffer }, { quoted: msg });
                        }
                    }
                } finally {
                    if (fs.existsSync(inputFile)) fs.unlinkSync(inputFile);
                    if (fs.existsSync(outputFile)) fs.unlinkSync(outputFile);
                }
            });

        } catch (e) {
            console.error("[STICKER ERROR]:", e);
            await sock.sendMessage(from, { text: `❌ Error: ${e.message}` }, { quoted: msg });
        }
    }
};
