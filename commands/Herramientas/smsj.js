import axios from 'axios';
import sharp from 'sharp';
import { addExif } from '../../lib/utils.js';

function escapeXml(unsafe) {
    return String(unsafe || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

function wrapTextLines(text, maxCharsPerLine = 28, maxLines = 8) {
    const words = String(text || '').split(/\s+/);
    const lines = [];
    let currentLine = '';

    for (const word of words) {
        if (!currentLine) {
            currentLine = word.length > maxCharsPerLine ? word.slice(0, maxCharsPerLine) : word;
        } else if ((currentLine + ' ' + word).length <= maxCharsPerLine) {
            currentLine += ' ' + word;
        } else {
            lines.push(currentLine);
            currentLine = word.length > maxCharsPerLine ? word.slice(0, maxCharsPerLine) : word;
            if (lines.length >= maxLines - 1) break;
        }
    }
    if (currentLine && lines.length < maxLines) {
        lines.push(currentLine);
    }
    return lines.length > 0 ? lines : ['...'];
}

async function renderQuoteStickerLocal({ name, text, ppUrl }) {
    const width = 512;
    const height = 512;
    const lines = wrapTextLines(text, 27, 8);
    const lineHeight = 30;
    const bubbleHeight = Math.max(115, 72 + lines.length * lineHeight);
    const bubbleWidth = 390;
    const bubbleX = 96;
    const bubbleY = Math.round((height - bubbleHeight) / 2);

    let avatarBuffer = null;
    if (ppUrl) {
        try {
            const { data } = await axios.get(ppUrl, { responseType: 'arraybuffer', timeout: 4000 });
            const circleMask = Buffer.from(
                `<svg width="68" height="68"><circle cx="34" cy="34" r="34" fill="#fff"/></svg>`
            );
            avatarBuffer = await sharp(Buffer.from(data))
                .resize(68, 68, { fit: 'cover' })
                .composite([{ input: circleMask, blend: 'dest-in' }])
                .png()
                .toBuffer();
        } catch {}
    }

    if (!avatarBuffer) {
        const initial = escapeXml((name || 'U').trim().charAt(0).toUpperCase());
        const fallbackAvatarSvg = `<svg width="68" height="68">
            <circle cx="34" cy="34" r="34" fill="#374045"/>
            <text x="34" y="45" font-family="Arial, sans-serif" font-size="32" font-weight="bold" fill="#cfd8dc" text-anchor="middle">${initial}</text>
        </svg>`;
        avatarBuffer = await sharp(Buffer.from(fallbackAvatarSvg)).png().toBuffer();
    }

    const safeName = escapeXml(String(name || 'Usuario').slice(0, 24));
    const textTspans = lines
        .map((line, i) => `<tspan x="${bubbleX + 22}" y="${bubbleY + 68 + i * lineHeight}">${escapeXml(line)}</tspan>`)
        .join('');

    const svgBubble = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
        <rect x="${bubbleX}" y="${bubbleY}" width="${bubbleWidth}" height="${bubbleHeight}" rx="22" ry="22" fill="#1f2c34"/>
        <text x="${bubbleX + 22}" y="${bubbleY + 34}" font-family="Segoe UI, Arial, sans-serif" font-size="22" font-weight="bold" fill="#ff7043">${safeName}</text>
        <text font-family="Segoe UI, Arial, sans-serif" font-size="23" fill="#e9edef">${textTspans}</text>
    </svg>`;

    return await sharp(Buffer.from(svgBubble))
        .composite([
            {
                input: avatarBuffer,
                left: 16,
                top: bubbleY + 4
            }
        ])
        .webp({ lossless: true, quality: 90 })
        .toBuffer();
}

export default {
    name: 'smsj',
    alias: ['qc', 'quote', 'cita'],
    category: 'Herramientas',
    desc: 'Crea un sticker de un mensaje.',

    run: async (sock, msg, args, { from, pushName }) => {
        const quoted = msg.message?.extendedTextMessage?.contextInfo ||
                       msg.message?.imageMessage?.contextInfo ||
                       msg.message?.videoMessage?.contextInfo ||
                       msg.message?.ephemeralMessage?.message?.extendedTextMessage?.contextInfo;
        const rawQuotedMsg = quoted?.quotedMessage;
        const quotedMsg = rawQuotedMsg?.ephemeralMessage?.message ||
                          rawQuotedMsg?.viewOnceMessage?.message ||
                          rawQuotedMsg?.viewOnceMessageV2?.message ||
                          rawQuotedMsg;

        const text = quotedMsg?.conversation ||
                     quotedMsg?.extendedTextMessage?.text ||
                     quotedMsg?.imageMessage?.caption ||
                     quotedMsg?.videoMessage?.caption ||
                     args.join(' ').trim() ||
                     '';

        if (!text) {
            return sock.sendMessage(from, { text: '⚠️ Responde a un mensaje de texto o escribe el texto junto al comando.' }, { quoted: msg });
        }

        await sock.sendMessage(from, { react: { text: '🕵️', key: msg.key } });

        try {
            const sender = msg.key.participant || msg.key.remoteJid;
            const participant = quotedMsg ? (quoted.participant || from) : sender;
            let name = participant.split('@')[0].split(':')[0];

            if (participant === sender && pushName) {
                name = pushName;
            } else if (global.store && global.store.contacts) {
                const contact = global.store.contacts[participant] ||
                                Object.entries(global.store.contacts).find(([k]) => k.includes(name))?.[1];
                if (contact) {
                    name = contact.name || contact.notify || contact.vname || name;
                }
            }

            let ppUrl = null;
            try {
                ppUrl = await sock.profilePictureUrl(participant, 'image');
            } catch {
                ppUrl = null;
            }

            let stickerBuffer = await renderQuoteStickerLocal({ name, text, ppUrl });

            try {
                stickerBuffer = await addExif(stickerBuffer, global.packname || 'James V3', name);
            } catch {}

            await sock.sendMessage(from, {
                sticker: stickerBuffer
            }, { quoted: msg });

        } catch (e) {
            console.error('[SMSJ CRASH]:', e.message);
            await sock.sendMessage(from, { text: `❌ Error creando el sticker: ${e.message}` }, { quoted: msg });
        }
    }
};

