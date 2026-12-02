import webp from 'node-webpmux';

export const addExif = async (webpBuffer, packname, author, emojis = ['💀', '🥃']) => {
    const img = new webp.Image();
    const json = {
        "sticker-pack-id": "com.james.lasangre",
        "sticker-pack-name": packname,
        "sticker-pack-publisher": author,
        "emojis": Array.isArray(emojis) && emojis.length ? emojis : ['💀', '🥃']
    };

    const exifAttr = Buffer.from([0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
    const jsonBuffer = Buffer.from(JSON.stringify(json), 'utf-8');
    const exif = Buffer.concat([exifAttr, jsonBuffer]);
    exif.writeUIntLE(jsonBuffer.length, 14, 4);

    await img.load(webpBuffer);
    img.exif = exif;
    return await img.save(null);
};

export const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

export const pickRandom = (list) => list[Math.floor(Math.random() * list.length)];

export const formatTime = (seconds) => {
    seconds = Number(seconds);
    const d = Math.floor(seconds / (3600 * 24));
    const h = Math.floor(seconds % (3600 * 24) / 3600);
    const m = Math.floor(seconds % 3600 / 60);
    const s = Math.floor(seconds % 60);
    return (d > 0 ? d + "d " : "") + (h > 0 ? h + "h " : "") + (m > 0 ? m + "m " : "") + (s > 0 ? s + "s" : "");
};

export const formatMoney = (number) => new Intl.NumberFormat('en-US').format(number);

export default {
    addExif,
    sleep,
    pickRandom,
    formatTime,
    formatMoney
};
