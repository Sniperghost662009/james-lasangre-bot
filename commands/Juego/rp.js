import fs from 'fs';
import path from 'path';
import axios from 'axios';
import gis from 'g-i-s';
import { saveDatabase } from '../../lib/database.js';

const formatTime = (seconds) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    return h > 0 ? `${h}h ${m}m ${s}s` : `${m}m ${s}s`;
};

global.gachaReservations = global.gachaReservations || new Map();

export default {
    name: 'rp',
    alias: ['roll', 'waifu', 'husbando', 'rp'],
    category: 'Juego',
    desc: 'Invoca un personaje aleatorio para llenar el vacío de tu alma.',

    run: async (sock, msg, args, { sender, esMod, styleText }) => {

        if (!global.db.timers) global.db.timers = {};
        if (!global.db.timers[sender]) global.db.timers[sender] = {};

        const espera = 10 * 60 * 1000;
        const ultimoUso = global.db.timers[sender].gacha || 0;
        const tiempoRestante = espera - (Date.now() - ultimoUso);

        if (!esMod && tiempoRestante > 0) {
            return sock.sendMessage(msg.key.remoteJid, {
                text: `⏳ ${styleText("La adicción puede esperar.")}\nVuelve en: *${formatTime(tiempoRestante / 1000)}*`
            }, { quoted: msg });
        }

        const dbPath = path.join(process.cwd(), 'personajes.json');

        if (!fs.existsSync(dbPath)) {

            fs.writeFileSync(dbPath, JSON.stringify([{ nombre: "Goku", valor: 9000 }], null, 2));
            return sock.sendMessage(msg.key.remoteJid, { text: '⚠️ Base de datos creada. Añade personajes.' }, { quoted: msg });
        }

        const personajes = JSON.parse(fs.readFileSync(dbPath, 'utf-8'));
        if (personajes.length === 0) return sock.sendMessage(msg.key.remoteJid, { text: '📂 DB vacía.' }, { quoted: msg });

        const personaje = personajes[Math.floor(Math.random() * personajes.length)];

        global.db.timers[sender].gacha = Date.now();
        saveDatabase('timers');

        const senderClean = sender.split('@')[0].split(':')[0];
        let estado = "🟢 LIBRE";
        let ownerTag = "";
        let captionExtra = `_Responde con ${styleText('#c')} para reclamarlo._\n🛡️ _Apartado 15s para @${senderClean}_`;

        if (personaje.owner) {
            estado = "🔴 RECLAMADO";
            const ownerId = personaje.owner.split('@')[0].split(':')[0];
            ownerTag = `@${ownerId}`;
            captionExtra = `_Pertenece a otro. Mala suerte._`;
        }

        const safeName = personaje.nombre.trim().replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
        const filesDir = path.join(process.cwd(), 'files');
        const extensiones = ['.jpg', '.jpeg', '.png', '.webp'];

        let bufferImagen = null;

        if (fs.existsSync(filesDir)) {
            for (const ext of extensiones) {
                const ruta = path.join(filesDir, `${safeName}${ext}`);
                if (fs.existsSync(ruta)) {
                    bufferImagen = fs.readFileSync(ruta);
                    console.log(`[GACHA] Imagen local encontrada para ${personaje.nombre}`);
                    break;
                }
            }
        }

        let sentSearchReact = false;
        if (!bufferImagen) {
            sentSearchReact = true;
            await sock.sendMessage(msg.key.remoteJid, { react: { text: "🔍", key: msg.key } });

            try {
                bufferImagen = await new Promise((resolve) => {
                    const query = `${personaje.nombre} anime aesthetic icon`;
                    console.log(`[GACHA] Buscando en Google: "${query}"`);

                    gis(query, async (error, results) => {
                        if (error) {
                            console.log('[GACHA] Error GIS:', error);
                            return resolve(null);
                        }
                        if (!results || results.length === 0) {
                            console.log('[GACHA] Google no encontró nada.');
                            return resolve(null);
                        }

                        for (const img of results.slice(0, 5)) {
                            try {
                                console.log(`[GACHA] Intentando descargar: ${img.url}`);

                                const res = await axios.get(img.url, {
                                    responseType: 'arraybuffer',
                                    timeout: 4000,
                                    headers: {
                                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/110.0.0.0 Safari/537.36'
                                    }
                                });

                                if (!fs.existsSync(filesDir)) fs.mkdirSync(filesDir);
                                fs.writeFileSync(path.join(filesDir, `${safeName}.jpg`), res.data);
                                console.log('[GACHA] ¡Descarga exitosa!');
                                return resolve(res.data);
                            } catch (e) {
                                console.log(`[GACHA] Falló descarga (${e.message}). Probando siguiente...`);
                                continue;
                            }
                        }
                        console.log('[GACHA] Ninguna imagen se dejó descargar.');
                        resolve(null);
                    });
                });
            } catch (e) { console.error("[GACHA] Error fatal buscando imagen:", e); }
        }

        if (!personaje.owner) {
            global.gachaReservations.set(personaje.nombre.toLowerCase().trim(), {
                reservedBy: sender,
                reservedByClean: senderClean,
                expiresAt: Date.now() + 15 * 1000
            });
        }

        let texto = `🃏 | *GACHA V3* | 🃏\n\n`;
        texto += `👤 ${styleText("Nombre:")} ${personaje.nombre}\n`;
        texto += `💎 ${styleText("Valor:")} ${personaje.valor || 100}\n`;
        texto += `📊 ${styleText("Estado:")} ${styleText(estado)} ${ownerTag}\n\n`;
        texto += captionExtra;

        if (sentSearchReact) {
            await sock.sendMessage(msg.key.remoteJid, { react: { text: "", key: msg.key } }).catch(() => {});
        }

        const mentionsList = personaje.owner ? [personaje.owner] : [sender];

        if (bufferImagen) {
            await sock.sendMessage(msg.key.remoteJid, {
                image: bufferImagen,
                caption: texto,
                mentions: mentionsList
            }, { quoted: msg });
            console.log(`[GACHA] ✅ Carta enviada para ${personaje.nombre}`);
        } else {
            console.log('[GACHA] Enviando texto simple (falló imagen).');
            await sock.sendMessage(msg.key.remoteJid, {
                text: texto,
                mentions: mentionsList
            }, { quoted: msg });
        }
    }
};
