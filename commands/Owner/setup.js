import fs from 'fs';
import path from 'path';
import { downloadContentFromMessage } from '@whiskeysockets/baileys';
import axios from 'axios';
import FormData from 'form-data';
import { fileTypeFromBuffer } from 'file-type';

let saveDatabase = () => {};
try {
    const dbModule = await import('../../lib/database.js');
    saveDatabase = dbModule.saveDatabase;
} catch (e) {
    console.log('⚠️ ADVERTENCIA: lib/database.js no encontrado. Los cambios en MODS no se guardarán permanentemente.');
}

const uploadImage = async (buffer) => {
    let ext = 'jpg';
    try {
        const type = await fileTypeFromBuffer(buffer);
        if (type) ext = type.ext;
    } catch (e) {}

    const form = new FormData();
    form.append('reqtype', 'fileupload');
    form.append('fileToUpload', buffer, `file.${ext}`);

    const res = await axios.post('https://catbox.moe/user/api.php', form, {
        headers: {
            ...form.getHeaders(),
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/90.0.4430.212 Safari/537.36'
        }
    });

    if (res.data && typeof res.data === 'string' && res.data.startsWith('http')) {
        return res.data;
    } else {
        throw new Error('API Catbox falló.');
    }
};

export default {
    name: 'setup',
    alias: ['settings', 'ajustes'],
    category: 'owner',
    desc: 'Configura nombre, foto y mods.',

    run: async (sock, m, args, { settings, saveDb, esCreador, styleText }) => {

        const userNum = (m.key.participant || m.key.remoteJid).split('@')[0].split(':')[0];
        const isOwner = esCreador || global.owner?.some(o => String(o[0]) === userNum);

        if (!isOwner) return sock.sendMessage(m.key.remoteJid, { text: '⛔ Solo para el dueño.' }, { quoted: m });

        const type = args[0]?.toLowerCase();
        const value = args.slice(1).join(' ');
        const settingsPath = path.join(process.cwd(), 'settings.json');

        if (!type) {
            return sock.sendMessage(m.key.remoteJid, {
                text: styleText(`🔧 SETUP V3\n\n#setup nombre <texto>\n#setup foto (responde imagen)\n#setup delmod <@tag>\n#setup addmod <@tag>`)
            }, { quoted: m });
        }

        try {
            switch (type) {
                case 'nombre':
                    if (!value) return sock.sendMessage(m.key.remoteJid, { text: 'falta nombre' }, { quoted: m });
                    settings.botName = value;
                    if (typeof saveDb === 'function') saveDb('settings');
                    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
                    await sock.sendMessage(m.key.remoteJid, { text: `🏷️ Nombre cambiado a: ${value}` }, { quoted: m });
                    break;

                case 'foto':
                    let stream;
                    if (m.message.imageMessage) {
                        stream = await downloadContentFromMessage(m.message.imageMessage, 'image');
                    } else if (m.message.extendedTextMessage?.contextInfo?.quotedMessage?.imageMessage) {
                        stream = await downloadContentFromMessage(m.message.extendedTextMessage.contextInfo.quotedMessage.imageMessage, 'image');
                    } else if (value.startsWith('http')) {
                        settings.botImage = value;
                        if (typeof saveDb === 'function') saveDb('settings');
                        fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
                        return sock.sendMessage(m.key.remoteJid, { image: { url: value }, caption: '📸 URL guardada.' }, { quoted: m });
                    } else {
                        return sock.sendMessage(m.key.remoteJid, { text: '📸 Responde a una imagen.' }, { quoted: m });
                    }

                    let buffer = Buffer.alloc(0);
                    for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);

                    await sock.sendMessage(m.key.remoteJid, { text: '⏳ Subiendo...' }, { quoted: m });

                    try {
                        const url = await uploadImage(buffer);
                        settings.botImage = url;
                        if (typeof saveDb === 'function') saveDb('settings');
                        fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
                        await sock.sendMessage(m.key.remoteJid, { image: { url: url }, caption: '✅ Foto actualizada.' }, { quoted: m });
                    } catch (err) {
                        console.error(err);
                        await sock.sendMessage(m.key.remoteJid, { text: '❌ Error al subir imagen.' }, { quoted: m });
                    }
                    break;

                case 'addmod':

                    if (!global.db) global.db = { mods: [] };
                    if (!global.db.mods) global.db.mods = [];

                    const who = m.message.extendedTextMessage?.contextInfo?.mentionedJid?.[0] || value.replace(/[^0-9]/g, '') + '@s.whatsapp.net';
                    if (!who.includes('@')) return;

                    if (!global.db.mods.includes(who)) {
                        global.db.mods.push(who);
                        saveDatabase('mods');
                        await sock.sendMessage(m.key.remoteJid, { text: `🛡️ Mod agregado.` }, { quoted: m });
                    }
                    break;

                case 'delmod':
                    if (!global.db?.mods) return;
                    const whoDel = m.message.extendedTextMessage?.contextInfo?.mentionedJid?.[0] || value.replace(/[^0-9]/g, '') + '@s.whatsapp.net';

                    global.db.mods = global.db.mods.filter(x => x !== whoDel);
                    saveDatabase('mods');
                    await sock.sendMessage(m.key.remoteJid, { text: `🗑️ Mod eliminado.` }, { quoted: m });
                    break;
            }
        } catch (e) {
            console.error(e);
            await sock.sendMessage(m.key.remoteJid, { text: `Error: ${e.message}` }, { quoted: m });
        }
    }
};
