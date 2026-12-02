import fs from 'fs';
import path from 'path';
import { downloadContentFromMessage } from '@whiskeysockets/baileys';

export default {
    name: 'addchar',
    alias: ['newchar', 'guardar', 'wanted'],
    category: 'Mod',
    desc: 'Añade personajes nuevos.',

    run: async (sock, msg, args, { esMod, styleText, from }) => {

        if (!esMod) return sock.sendMessage(from, { text: `🤠 ${styleText("Pendejo.")}\nNecesitas ser Mod para hacer esto.` }, { quoted: msg });

        const textoCompleto = args.join(" ");
        const [nombreRaw, valorRaw] = textoCompleto.split('|');

        if (!nombreRaw || !valorRaw) {
            return sock.sendMessage(from, {
                text: `⚠️ ${styleText('Mala puntería.')}\n\n` +
                      `Necesito: Nombre | Precio\n` +
                      `Ejemplo: *#addchar Billy The Kid | 5000*\n` +
                      `_Y responde a una foto, no seas lento._`
            }, { quoted: msg });
        }

        const nombre = nombreRaw.trim();
        const valor = parseInt(valorRaw.replace(/[^0-9]/g, ''));

        if (isNaN(valor)) return sock.sendMessage(from, { text: styleText('🔢 El precio debe ser un número.') }, { quoted: msg });

        const quoted = msg.message.extendedTextMessage?.contextInfo?.quotedMessage;
        const imageMessage = msg.message.imageMessage || quoted?.imageMessage;

        if (!imageMessage) {
            return sock.sendMessage(from, { text: `📷 ${styleText("Sin foto no hay cartel.")}\nAdjunta o responde a una imagen.` }, { quoted: msg });
        }

        try {

            const stream = await downloadContentFromMessage(imageMessage, 'image');
            let buffer = Buffer.from([]);
            for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);

            const safeName = nombre.trim().replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
            const filesDir = path.join(process.cwd(), 'files');

            if (!fs.existsSync(filesDir)) fs.mkdirSync(filesDir);

            const rutaFinal = path.join(filesDir, `${safeName}.jpg`);
            fs.writeFileSync(rutaFinal, buffer);

            const dbPath = path.join(process.cwd(), 'personajes.json');

            if (!fs.existsSync(dbPath)) fs.writeFileSync(dbPath, '[]');

            let personajes = [];
            try {
                personajes = JSON.parse(fs.readFileSync(dbPath, 'utf-8'));
            } catch (e) { personajes = []; }

            const index = personajes.findIndex(p => p.nombre.toLowerCase() === nombre.toLowerCase());

            const nuevoDatos = {
                nombre: nombre,
                valor: valor,
                owner: index !== -1 ? personajes[index].owner : null,
                creado: new Date().toISOString()
            };

            if (index !== -1) {
                personajes[index] = nuevoDatos;
            } else {
                personajes.push(nuevoDatos);
            }

            fs.writeFileSync(dbPath, JSON.stringify(personajes, null, 2));

            await sock.sendMessage(from, {
                text: `📜 *${styleText("Personaje")}*\n\n` +
                      `👤 *Sujeto:* ${nombre}\n` +
                      `💰 *Recompensa:* $${valor}\n` +
                      `📁 *Archivo:* ${safeName}.jpg\n\n` +
                      `_Agregado a la lista negra._`
            }, { quoted: msg });

        } catch (e) {
            console.error("[ADDCHAR ERROR]:", e);
            await sock.sendMessage(from, { text: styleText(`❌ Se atascó el telégrafo: ${e.message}`) }, { quoted: msg });
        }
    }
};
