import crypto from 'crypto';
import fs from 'fs';
import { execFile } from 'child_process';
import { promisify } from 'util';
import protobuf from 'protobufjs/minimal.js';
import {
    proto,
    prepareWAMessageMedia,
    generateMessageIDV2,
    getContentType,
    jidNormalizedUser,
    normalizeMessageContent
} from '@whiskeysockets/baileys';

const execFileAsync = promisify(execFile);
const { Reader } = protobuf;

const TAG_STICKER_PREMIUM = (24 << 3) | 0;
const TAG_STICKER_EMOJIS = (25 << 3) | 2;
const TAG_STICKER_AUDIO = (26 << 3) | 2;
const TAG_AUDIO_STICKER = (134 << 3) | 2;

export const AUDIO_STICKER_MIME = 'audio/ogg; codecs=opus';
export const MAX_AUDIO_STICKER_SECONDS = 10;
export const MAX_STICKER_WEBP_BYTES = 950_000;

export function patchAudioStickerProto() {
    const Message = proto?.Message;
    const StickerMessage = Message?.StickerMessage;
    const AudioMessage = Message?.AudioMessage;
    const FutureProofMessage = Message?.FutureProofMessage;

    if (!Message || !StickerMessage || !AudioMessage || !FutureProofMessage) return false;
    if (Message.__jamesAudioStickerPatched) return true;

    const origStickerEncode = StickerMessage.encode.bind(StickerMessage);
    StickerMessage.encode = function encodeStickerWithAudio(m, w) {
        const writer = origStickerEncode(m, w);
        if (m) {
            if (m.premium != null && Object.prototype.hasOwnProperty.call(m, 'premium')) {
                writer.uint32(TAG_STICKER_PREMIUM).int32(m.premium);
            }
            if (m.emojis != null && Object.prototype.hasOwnProperty.call(m, 'emojis')) {
                writer.uint32(TAG_STICKER_EMOJIS).string(String(m.emojis));
            }
            if (m.audioMessage != null && Object.prototype.hasOwnProperty.call(m, 'audioMessage')) {
                AudioMessage.encode(m.audioMessage, writer.uint32(TAG_STICKER_AUDIO).fork()).ldelim();
            }
        }
        return writer;
    };

    const origStickerDecode = StickerMessage.decode.bind(StickerMessage);
    StickerMessage.decode = function decodeStickerWithAudio(r, l, e) {
        const isReader = r instanceof Reader;
        const buf = isReader ? r.buf : r;
        const start = isReader ? r.pos : 0;
        const m = origStickerDecode(r, l, e);
        const end = isReader ? r.pos : (l === undefined ? buf.length : l);
        try {
            const scan = Reader.create(buf);
            scan.pos = start;
            while (scan.pos < end) {
                const t = scan.uint32();
                if (e !== undefined && t === e) break;
                const fieldNo = t >>> 3;
                const wireType = t & 7;
                if (fieldNo === 24 && wireType === 0) {
                    m.premium = scan.int32();
                } else if (fieldNo === 25 && wireType === 2) {
                    m.emojis = scan.string();
                } else if (fieldNo === 26 && wireType === 2) {
                    m.audioMessage = AudioMessage.decode(scan, scan.uint32());
                } else {
                    scan.skipType(wireType);
                }
            }
        } catch {}
        return m;
    };

    const origMessageEncode = Message.encode.bind(Message);
    Message.encode = function encodeMessageWithAudioSticker(m, w) {
        if (m && m.audioStickerMessage != null) {

            const hadOwnSticker = Object.prototype.hasOwnProperty.call(m, 'stickerMessage');
            let savedSticker;
            if (hadOwnSticker) {
                savedSticker = m.stickerMessage;
                delete m.stickerMessage;
            }
            let writer;
            try {
                writer = origMessageEncode(m, w);
                FutureProofMessage.encode(m.audioStickerMessage, writer.uint32(TAG_AUDIO_STICKER).fork()).ldelim();
            } finally {
                if (hadOwnSticker) m.stickerMessage = savedSticker;
            }
            return writer;
        }
        return origMessageEncode(m, w);
    };

    const origMessageDecode = Message.decode.bind(Message);
    Message.decode = function decodeMessageWithAudioSticker(r, l, e) {
        const isReader = r instanceof Reader;
        const buf = isReader ? r.buf : r;
        const start = isReader ? r.pos : 0;
        const m = origMessageDecode(r, l, e);
        const end = isReader ? r.pos : (l === undefined ? buf.length : l);
        try {
            const scan = Reader.create(buf);
            scan.pos = start;
            while (scan.pos < end) {
                const t = scan.uint32();
                if (e !== undefined && t === e) break;
                if ((t >>> 3) === 134 && (t & 7) === 2) {
                    m.audioStickerMessage = FutureProofMessage.decode(scan, scan.uint32());
                } else {
                    scan.skipType(t & 7);
                }
            }
        } catch {}
        return m;
    };

    Message.__jamesAudioStickerPatched = true;
    return true;
}

patchAudioStickerProto();

export function unwrapAudioStickerContent(content) {
    let raw = content;
    for (let i = 0; i < 6 && raw && typeof raw === 'object'; i++) {
        if (raw.ephemeralMessage?.message) { raw = raw.ephemeralMessage.message; continue; }
        if (raw.viewOnceMessage?.message) { raw = raw.viewOnceMessage.message; continue; }
        if (raw.viewOnceMessageV2?.message) { raw = raw.viewOnceMessageV2.message; continue; }
        if (raw.viewOnceMessageV2Extension?.message) { raw = raw.viewOnceMessageV2Extension.message; continue; }
        if (raw.documentWithCaptionMessage?.message) { raw = raw.documentWithCaptionMessage.message; continue; }
        if (raw.audioStickerMessage?.message) { raw = raw.audioStickerMessage.message; continue; }
        break;
    }
    return raw;
}

export function isAnimatedWebp(buf) {
    return Buffer.isBuffer(buf) && buf.includes(Buffer.from('ANIM'));
}

export function getWebpDimensions(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 16 || buf.toString('ascii', 0, 4) !== 'RIFF') {
        return { width: 512, height: 512 };
    }
    let offset = 12;
    while (offset + 8 <= buf.length) {
        const tag = buf.toString('ascii', offset, offset + 4);
        const size = buf.readUInt32LE(offset + 4);
        const dataStart = offset + 8;
        if (tag === 'VP8X' && dataStart + 10 <= buf.length) {
            const width = buf.readUIntLE(dataStart + 4, 3) + 1;
            const height = buf.readUIntLE(dataStart + 7, 3) + 1;
            if (width > 0 && height > 0) return { width, height };
        } else if (tag === 'VP8 ' && dataStart + 10 <= buf.length) {
            if (buf[dataStart + 3] === 0x9d && buf[dataStart + 4] === 0x01 && buf[dataStart + 5] === 0x2a) {
                const width = buf.readUInt16LE(dataStart + 6) & 0x3fff;
                const height = buf.readUInt16LE(dataStart + 8) & 0x3fff;
                if (width > 0 && height > 0) return { width, height };
            }
        } else if (tag === 'VP8L' && dataStart + 5 <= buf.length && buf[dataStart] === 0x2f) {
            const bits = buf.readUInt32LE(dataStart + 1);
            const width = (bits & 0x3fff) + 1;
            const height = ((bits >>> 14) & 0x3fff) + 1;
            if (width > 0 && height > 0) return { width, height };
        }
        offset += 8 + size + (size % 2);
    }
    return { width: 512, height: 512 };
}

export function getFirstFrameLength(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF') return null;
    let offset = 12;
    while (offset + 8 <= buf.length) {
        const fourcc = buf.toString('ascii', offset, offset + 4);
        const size = buf.readUInt32LE(offset + 4);
        offset += 8 + size + (size % 2);
        if (fourcc === 'ANMF') return offset;
    }
    return null;
}

export async function probeMediaInfo(filePath) {
    try {
        const { stdout } = await execFileAsync(
            'ffprobe',
            ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', filePath],
            { timeout: 15_000, maxBuffer: 1024 * 1024 }
        );
        const info = JSON.parse(stdout || '{}');
        const streams = Array.isArray(info.streams) ? info.streams : [];
        const duration = Number(info.format?.duration);
        return {
            hasVideo: streams.some(s => s.codec_type === 'video'),
            hasAudio: streams.some(s => s.codec_type === 'audio'),
            duration: Number.isFinite(duration) && duration > 0 ? duration : 0
        };
    } catch {
        return { hasVideo: false, hasAudio: false, duration: 0 };
    }
}

export async function videoToStickerWebp(inputPath, outputPath, { maxSeconds = MAX_AUDIO_STICKER_SECONDS, packname = 'James LaSangre', author = 'V3 System', addExifFn = null, emojis = ['🔊'] } = {}) {
    const profiles = [
        [15, 55, 512],
        [12, 38, 512],
        [9, 25, 512],
        [8, 16, 384]
    ];

    let bestBuffer = null;
    for (const [fps, quality, size] of profiles) {
        const vf = `scale=${size}:${size}:force_original_aspect_ratio=decrease,fps=${fps},pad=${size}:${size}:(ow-iw)/2:(oh-ih)/2:color=#00000000`;
        await execFileAsync(
            'ffmpeg',
            [
                '-y', '-ss', '0', '-i', inputPath,
                '-t', String(maxSeconds),
                '-vf', vf,
                '-vcodec', 'libwebp', '-lossless', '0', '-compression_level', '4',
                '-q:v', String(quality), '-loop', '0', '-preset', 'picture',
                '-an', '-vsync', '0', outputPath
            ],
            { timeout: 45_000 }
        );

        let buf = fs.readFileSync(outputPath);
        if (typeof addExifFn === 'function') {
            try {
                buf = await addExifFn(buf, packname, author, emojis);
            } catch {}
        }
        bestBuffer = buf;
        if (buf.length <= MAX_STICKER_WEBP_BYTES) break;
    }

    if (!bestBuffer || bestBuffer.length > 1_000_000) {
        throw new Error('El sticker animado superó el límite de 1 MB de WhatsApp incluso tras comprimirlo.');
    }

    const dims = getWebpDimensions(bestBuffer);
    return {
        buffer: bestBuffer,
        width: dims.width,
        height: dims.height,
        isAnimated: isAnimatedWebp(bestBuffer)
    };
}

export async function imageToStickerWebp(inputPath, outputPath, { packname = 'James LaSangre', author = 'V3 System', addExifFn = null, emojis = ['🔊'] } = {}) {
    const vf = 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000';
    await execFileAsync(
        'ffmpeg',
        ['-y', '-i', inputPath, '-vf', vf, '-vcodec', 'libwebp', '-lossless', '0', '-compression_level', '4', '-q:v', '75', '-an', outputPath],
        { timeout: 30_000 }
    );
    let buf = fs.readFileSync(outputPath);
    if (typeof addExifFn === 'function') {
        try {
            buf = await addExifFn(buf, packname, author, emojis);
        } catch {}
    }
    const dims = getWebpDimensions(buf);
    return { buffer: buf, width: dims.width, height: dims.height, isAnimated: false };
}

export async function audioToOggOpus(inputPath, outputPath, { maxSeconds = MAX_AUDIO_STICKER_SECONDS } = {}) {
    await execFileAsync(
        'ffmpeg',
        [
            '-y', '-ss', '0', '-i', inputPath,
            '-vn', '-map', '0:a:0',
            '-t', String(maxSeconds),
            '-af', 'aresample=48000:async=1:first_pts=0',
            '-c:a', 'libopus', '-b:a', '48k', '-vbr', 'on',
            '-compression_level', '10', '-ac', '1', '-ar', '48000',
            '-f', 'ogg', outputPath
        ],
        { timeout: 30_000 }
    );

    if (!fs.existsSync(outputPath) || fs.statSync(outputPath).size < 100) {
        throw new Error('El audio extraído quedó vacío o corrupto.');
    }

    const oggBuffer = fs.readFileSync(outputPath);
    const probed = await probeMediaInfo(outputPath);
    const seconds = Math.max(1, Math.min(maxSeconds, Math.round(probed.duration || 1)));
    return { oggBuffer, seconds };
}

export function buildQuotedContextInfo(sock, jid, quoted) {
    const contextInfo = {};
    let hasFields = false;

    if (quoted?.key?.id && quoted?.message) {
        const participant = quoted.key.fromMe
            ? (sock?.user?.id || sock?.user?.lid)
            : (quoted.participant || quoted.key.participant || quoted.key.remoteJid);
        if (participant) {
            contextInfo.participant = jidNormalizedUser(participant);
            hasFields = true;
        }
        contextInfo.stanzaId = quoted.key.id;
        hasFields = true;

        const cleanQuoted = unwrapAudioStickerContent(normalizeMessageContent(quoted.message) || quoted.message);
        const qType = getContentType(cleanQuoted);
        if (qType && proto.Message.prototype && Object.prototype.hasOwnProperty.call(proto.Message.prototype, qType)) {
            const stripped = proto.Message.create({ [qType]: cleanQuoted[qType] });
            if (stripped[qType] && typeof stripped[qType] === 'object' && 'contextInfo' in stripped[qType]) {
                delete stripped[qType].contextInfo;
            }
            contextInfo.quotedMessage = stripped;
        }
        if (quoted.key.remoteJid && quoted.key.remoteJid !== jid) {
            contextInfo.remoteJid = quoted.key.remoteJid;
        }
    }

    const qInner = unwrapAudioStickerContent(quoted?.message);
    const qTypeInner = qInner ? getContentType(qInner) : null;
    const expiration = Number((qTypeInner && qInner[qTypeInner]?.contextInfo?.expiration) || 0);
    if (expiration > 0) {
        contextInfo.expiration = expiration;
        hasFields = true;
    }

    return hasFields ? contextInfo : undefined;
}

export function buildAudioStickerPayload(stickerMessage, audioMessage) {
    patchAudioStickerProto();
    const fullSticker = {
        ...stickerMessage,
        premium: stickerMessage.premium ?? 0,
        audioMessage: {
            ...audioMessage,
            mimetype: AUDIO_STICKER_MIME,
            ptt: false
        }
    };

    const payload = Object.create({ stickerMessage: fullSticker });
    payload.audioStickerMessage = {
        message: {
            stickerMessage: fullSticker
        }
    };
    payload.messageContextInfo = {
        messageSecret: crypto.randomBytes(32)
    };
    return payload;
}

export async function sendAudioSticker(sock, jid, { stickerBuffer, oggBuffer, seconds = 5, quoted = null, emojis = '🔊' }) {
    patchAudioStickerProto();

    const animated = isAnimatedWebp(stickerBuffer);
    const { width, height } = getWebpDimensions(stickerBuffer);
    const firstFrameLen = animated ? getFirstFrameLength(stickerBuffer) : null;
    const safeSeconds = Math.max(1, Math.min(MAX_AUDIO_STICKER_SECONDS, Math.round(Number(seconds) || 1)));

    const [stickerMedia, audioMedia] = await Promise.all([
        prepareWAMessageMedia({ sticker: stickerBuffer }, { upload: sock.waUploadToServer }),
        prepareWAMessageMedia(
            { audio: oggBuffer, mimetype: AUDIO_STICKER_MIME, ptt: false, seconds: safeSeconds },
            { upload: sock.waUploadToServer }
        )
    ]);

    if (!stickerMedia?.stickerMessage) {
        throw new Error('WhatsApp rechazó la subida del sticker.');
    }
    if (!audioMedia?.audioMessage) {
        throw new Error('WhatsApp rechazó la subida del audio del sticker.');
    }

    const contextInfo = buildQuotedContextInfo(sock, jid, quoted);
    const stickerMessage = {
        ...stickerMedia.stickerMessage,
        mimetype: 'image/webp',
        width,
        height,
        isAnimated: animated,
        ...(firstFrameLen ? { firstFrameLength: firstFrameLen } : {}),
        isAvatar: false,
        isAiSticker: false,
        isLottie: false,
        stickerSentTs: Date.now(),
        premium: 0,
        ...(emojis ? { emojis } : {}),
        ...(contextInfo ? { contextInfo } : {})
    };

    const audioMessage = {
        ...audioMedia.audioMessage,
        mimetype: AUDIO_STICKER_MIME,
        ptt: false,
        seconds: safeSeconds
    };

    const payload = buildAudioStickerPayload(stickerMessage, audioMessage);
    const messageId = generateMessageIDV2(sock?.user?.id);
    await sock.relayMessage(jid, payload, { messageId });
    return messageId;
}

