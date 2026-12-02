import fs from 'fs';
import path from 'path';
import { saveDatabase } from '../../lib/database.js';

const formatTime = (seconds) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    return h > 0 ? `${h}h ${m}m ${s}s` : `${m}m ${s}s`;
};

export default {
    name: 'claim',
    alias: ['c', 'reclamar', 'mio'],
    category: 'Juego',
    desc: 'Reclama un personaje del gacha antes de que te lo ganen.',

    run: async (sock, msg, args, { sender, esMod, styleText, from }) => {

        const rawQuoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        const quotedMsg = rawQuoted?.ephemeralMessage?.message ||
                          rawQuoted?.viewOnceMessage?.message ||
                          rawQuoted?.viewOnceMessageV2?.message ||
                          rawQuoted;

        if (!quotedMsg) {
            return sock.sendMessage(from, { text: `⚠️ ${styleText("Tienes que responder al mensaje del personaje.")}` }, { quoted: msg });
        }

        const textoRespondido = quotedMsg.imageMessage?.caption ||
                                quotedMsg.conversation ||
                                quotedMsg.extendedTextMessage?.text ||
                                quotedMsg.videoMessage?.caption || "";

        if (textoRespondido.includes("SOLO VISTA") || textoRespondido.includes("CATÁLOGO DE PERSONAJES")) {
            return sock.sendMessage(from, {
                text: `🚫 *${styleText("BUEN INTENTO")}*\nLos personajes buscados con \`#buscar\` son solo para ver, no se pueden reclamar. Si lo quieres, tendrás que sacarlo con suerte en \`#rp\`.`
            }, { quoted: msg });
        }

        if (!textoRespondido.includes("GACHA") && !textoRespondido.includes("Valor:")) {
            return sock.sendMessage(from, { text: styleText('⚠️ Eso no parece un personaje oficial del sistema.') }, { quoted: msg });
        }

        const match = textoRespondido.match(/👤[\s\S]*?:\s*([^\n]+)/);

        if (!match) {
            return sock.sendMessage(from, { text: styleText('❌ No pude leer el nombre. ¿Es un gacha válido?') }, { quoted: msg });
        }

        const nombrePersonaje = match[1].trim();
        const charKey = nombrePersonaje.toLowerCase();
        const senderClean = sender.split('@')[0].split(':')[0];

        const dbPath = path.join(process.cwd(), 'personajes.json');
        if (!fs.existsSync(dbPath)) return sock.sendMessage(from, { text: styleText('❌ Error: No existe la base de datos (personajes.json).') }, { quoted: msg });

        let personajes = JSON.parse(fs.readFileSync(dbPath, 'utf-8'));

        const index = personajes.findIndex(p => p.nombre.toLowerCase() === charKey);

        if (index === -1) {
            return sock.sendMessage(from, { text: `❌ El personaje "${nombrePersonaje}" no existe en la base de datos.` }, { quoted: msg });
        }

        const personaje = personajes[index];

        if (personaje.owner) {
            const currentOwnerClean = personaje.owner.split('@')[0].split(':')[0];
            if (currentOwnerClean === senderClean) {
                return sock.sendMessage(from, { text: styleText('Ya es tuyo. ¿Tienes alzheimer?') }, { quoted: msg });
            }
            return sock.sendMessage(from, {
                text: `🔒 ${styleText("Llegas tarde.")}\nYa pertenece a @${currentOwnerClean}`,
                mentions: [personaje.owner]
            }, { quoted: msg });
        }

        const reserva = global.gachaReservations?.get(charKey);
        if (reserva && Date.now() < reserva.expiresAt && reserva.reservedByClean !== senderClean) {
            const segRestantes = Math.max(1, Math.ceil((reserva.expiresAt - Date.now()) / 1000));
            return sock.sendMessage(from, {
                text: `🛡️ *${styleText("PERSONAJE APARTADO")}*\nQuieto ahí, buitre. Está reservado para @${reserva.reservedByClean} por *${segRestantes}s* más.`,
                mentions: [reserva.reservedBy]
            }, { quoted: msg });
        }

        const espera = 5 * 60 * 1000;

        if (!global.db.timers) global.db.timers = {};
        if (!global.db.timers[sender]) global.db.timers[sender] = {};

        const ultimoClaim = global.db.timers[sender].claim || 0;
        const tiempoRestante = espera - (Date.now() - ultimoClaim);

        if (!esMod && tiempoRestante > 0) {
            return sock.sendMessage(from, {
                text: `⏳ ${styleText("Avaricia controlada.")}\nEspera *${formatTime(tiempoRestante / 1000)}* para reclamar otro.`
            }, { quoted: msg });
        }

        personajes[index].owner = sender;
        personajes[index].fechaClaim = new Date().toISOString();
        global.gachaReservations?.delete(charKey);

        fs.writeFileSync(dbPath, JSON.stringify(personajes, null, 2));

        global.db.timers[sender].claim = Date.now();
        saveDatabase('timers');

        await sock.sendMessage(from, {
            text: `🎉 *${styleText("ADQUISICIÓN EXITOSA")}*\n\nHas reclamado a: *${personaje.nombre}*\nValor: ${personaje.valor || 0}\n\n_Ahora eres dueño de un dibujo digital. Tu madre estaría orgullosa._`
        }, { quoted: msg });
    }
};
