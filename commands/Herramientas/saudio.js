import { downloadContentFromMessage } from '@whiskeysockets/baileys';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { addExif } from '../../lib/utils.js';
import {
    MAX_AUDIO_STICKER_SECONDS,
    audioToOggOpus,
    imageToStickerWebp,
    patchAudioStickerProto,
    probeMediaInfo,
    sendAudioSticker,
    unwrapAudioStickerContent,
    videoToStickerWebp
} from '../../lib/audio_sticker.js';

patchAudioStickerProto();

const downloadBuffer = async (mediaMsg, mediaType) => {
    const stream = await downloadContentFromMessage(mediaMsg, mediaType);
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return Buffer.concat(chunks);
};

const pickVisualAndAudioMedia = (rawMessage) => {
    const own = unwrapAudioStickerContent(rawMessage);
    const ownCtx = own?.extendedTextMessage?.contextInfo ||
                   own?.videoMessage?.contextInfo ||
                   own?.ptvMessage?.contextInfo ||
                   own?.imageMessage?.contextInfo ||
                   own?.documentMessage?.contextInfo || {};
    const quoted = ownCtx?.quotedMessage ? unwrapAudioStickerContent(ownCtx.quotedMessage) : null;

    const getVideo = (node) => {
        if (!node) return null;
        if (node.videoMessage) return node.videoMessage;
        if (node.ptvMessage) return node.ptvMessage;
        if (node.documentMessage && /^video\//i.test(node.documentMessage.mimetype || '')) return node.documentMessage;
        return null;
    };

    const ownVideo = getVideo(own);
    const quotedVideo = getVideo(quoted);
    const videoMsg = ownVideo || quotedVideo;
    if (videoMsg) {
        const quotedAudio = quoted?.audioMessage || null;
        return { kind: 'video', visualMsg: videoMsg, audioMsg: quotedAudio };
    }

    const ownSticker = own?.stickerMessage;
    const quotedSticker = quoted?.stickerMessage;
    const soundSticker = (ownSticker?.audioMessage && ownSticker) || (quotedSticker?.audioMessage && quotedSticker);
    if (soundSticker) {
        return { kind: 'soundSticker', visualMsg: soundSticker, audioMsg: soundSticker.audioMessage };
    }

    const imageMsg = own?.imageMessage || quoted?.imageMessage;
    if (imageMsg && quoted?.audioMessage) {
        return { kind: 'imageAudio', visualMsg: imageMsg, audioMsg: quoted.audioMessage };
    }

    return { kind: imageMsg ? 'imageOnly' : 'none', visualMsg: null, audioMsg: null };
};

export default {
    name: 'saudio',
    alias: ['stickeraudio', 'audiosticker', 'ssa'],
    category: 'Herramientas',
    desc: 'Convierte un video con audio en un sticker con sonido nativo de WhatsApp.',

    run: async (sock, msg, args, { styleText, from, sender }) => {
        const tempDir = path.join(process.cwd(), 'tmp');
        if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });

        const picked = pickVisualAndAudioMedia(msg.message);

        if (picked.kind === 'imageOnly') {
            return sock.sendMessage(
                from,
                { text: `🔊 ${styleText('Eso es una imagen sin audio.')}\nPara hacer un sticker con sonido manda o responde a un *video con audio* usando *#saudio* (o responde a un audio con una foto). Para sticker normal usa *#s*.` },
                { quoted: msg }
            );
        }

        if (picked.kind === 'none') {
            return sock.sendMessage(
                from,
                { text: `🚬 ${styleText('Falta el video.')}\nEnvía o responde a un *video con audio* con *#saudio*.\nSi quieres un sticker normal sin sonido, usa *#s*.` },
                { quoted: msg }
            );
        }

        const customText = (Array.isArray(args) ? args : []).join(' ').trim();
        let userPack = global.db?.users?.[sender]?.packname || global.packname || 'James LaSangre';
        let userAuthor = global.db?.users?.[sender]?.author || global.author || 'V3 System';
        if (customText) {
            const [customPack, customAuthor] = customText.split('|').map(s => s.trim());
            if (customPack) userPack = customPack;
            if (customAuthor !== undefined) userAuthor = customAuthor || userAuthor;
        }

        const id = crypto.randomBytes(6).toString('hex');
        const tempFiles = [];
        const tmp = (suffix) => {
            const p = path.join(tempDir, `saudio_${id}_${suffix}`);
            tempFiles.push(p);
            return p;
        };

        try {
            await sock.sendMessage(from, { react: { text: '🔊', key: msg.key } }).catch(() => {});

            if (picked.kind === 'soundSticker') {
                const [rawSticker, rawAudio] = await Promise.all([
                    downloadBuffer(picked.visualMsg, 'image'),
                    downloadBuffer(picked.audioMsg, 'audio')
                ]);
                const signedSticker = await addExif(rawSticker, userPack, userAuthor, ['🔊']);
                const audioIn = tmp('steal.ogg');
                const audioOut = tmp('steal_out.ogg');
                fs.writeFileSync(audioIn, rawAudio);
                const { oggBuffer, seconds } = await audioToOggOpus(audioIn, audioOut, { maxSeconds: MAX_AUDIO_STICKER_SECONDS });
                await sendAudioSticker(sock, from, { stickerBuffer: signedSticker, oggBuffer, seconds, quoted: msg });
                return;
            }

            if (picked.kind === 'imageAudio') {
                const [imgBuf, audBuf] = await Promise.all([
                    downloadBuffer(picked.visualMsg, 'image'),
                    downloadBuffer(picked.audioMsg, 'audio')
                ]);
                const imgIn = tmp('in.jpg');
                const webpOut = tmp('out.webp');
                const audIn = tmp('in.aud');
                const oggOut = tmp('out.ogg');
                fs.writeFileSync(imgIn, imgBuf);
                fs.writeFileSync(audIn, audBuf);

                const [webpRes, audioRes] = await Promise.all([
                    imageToStickerWebp(imgIn, webpOut, { packname: userPack, author: userAuthor, addExifFn: addExif }),
                    audioToOggOpus(audIn, oggOut, { maxSeconds: MAX_AUDIO_STICKER_SECONDS })
                ]);
                await sendAudioSticker(sock, from, {
                    stickerBuffer: webpRes.buffer,
                    oggBuffer: audioRes.oggBuffer,
                    seconds: audioRes.seconds,
                    quoted: msg
                });
                return;
            }

            const declaredSeconds = Number(picked.visualMsg?.seconds || 0);
            if (declaredSeconds > MAX_AUDIO_STICKER_SECONDS) {
                await sock.sendMessage(
                    from,
                    { text: styleText(`✂️ Video largo. Recortando a los primeros ${MAX_AUDIO_STICKER_SECONDS} segundos para el sticker con audio.`) },
                    { quoted: msg }
                );
            }

            const videoBuf = await downloadBuffer(picked.visualMsg, 'video');
            if (!videoBuf?.length) {
                return sock.sendMessage(from, { text: '❌ No se pudo descargar el video.' }, { quoted: msg });
            }

            const videoIn = tmp('in.mp4');
            const webpOut = tmp('out.webp');
            const oggOut = tmp('out.ogg');
            fs.writeFileSync(videoIn, videoBuf);

            let audioSourcePath = videoIn;
            if (picked.audioMsg) {
                const audBuf = await downloadBuffer(picked.audioMsg, 'audio');
                audioSourcePath = tmp('quoted_aud.ogg');
                fs.writeFileSync(audioSourcePath, audBuf);
            } else {
                const probe = await probeMediaInfo(videoIn);
                if (!probe.hasAudio) {
                    return sock.sendMessage(
                        from,
                        { text: `🔇 ${styleText('Ese video no tiene pista de audio.')}\nSi solo quieres convertirlo a sticker normal, usa *#s*.` },
                        { quoted: msg }
                    );
                }
                if (probe.duration > MAX_AUDIO_STICKER_SECONDS + 0.5 && declaredSeconds <= MAX_AUDIO_STICKER_SECONDS) {
                    await sock.sendMessage(
                        from,
                        { text: styleText(`✂️ Video largo. Recortando a los primeros ${MAX_AUDIO_STICKER_SECONDS} segundos para el sticker con audio.`) },
                        { quoted: msg }
                    );
                }
            }

            const clipSeconds = picked.visualMsg?.seconds > 0
                ? Math.min(MAX_AUDIO_STICKER_SECONDS, Math.max(1, Math.ceil(picked.visualMsg.seconds)))
                : MAX_AUDIO_STICKER_SECONDS;

            const [webpRes, audioRes] = await Promise.all([
                videoToStickerWebp(videoIn, webpOut, {
                    maxSeconds: clipSeconds,
                    packname: userPack,
                    author: userAuthor,
                    addExifFn: addExif
                }),
                audioToOggOpus(audioSourcePath, oggOut, { maxSeconds: clipSeconds })
            ]);

            await sendAudioSticker(sock, from, {
                stickerBuffer: webpRes.buffer,
                oggBuffer: audioRes.oggBuffer,
                seconds: audioRes.seconds,
                quoted: msg
            });
        } catch (e) {
            console.error('[SAUDIO ERROR]:', e);
            await sock.sendMessage(from, { text: `💥 No se pudo crear el sticker con audio: ${e.message}` }, { quoted: msg });
        } finally {
            for (const f of tempFiles) {
                try {
                    if (fs.existsSync(f)) fs.unlinkSync(f);
                } catch {}
            }
        }
    }
};

