import fs from 'fs';
import path from 'path';

export default {
    name: 'gen',
    alias: ['account', 'cuentas', 'generador'],
    category: 'Herramientas',
    desc: 'Saca basura digital del contenedor (Cuentas streaming).',

    run: async (sock, msg, args, { esMod, styleText, from, pushName }) => {

        const action = args[0] ? args[0].toLowerCase() : null;
        const dbPath = path.join(process.cwd(), 'cuentas.json');

        const loadDB = () => {
            if (!fs.existsSync(dbPath)) fs.writeFileSync(dbPath, JSON.stringify({}));
            try {
                return JSON.parse(fs.readFileSync(dbPath, 'utf-8'));
            } catch (e) { return {}; }
        };

        if (action === 'add') {
            if (!esMod) return sock.sendMessage(from, { text: `🤠 ${styleText("No.")}\nSolo el un Moderador puede guardar mercancía.` }, { quoted: msg });

            const servicio = args[1]?.toLowerCase();
            const cuenta = args[2];

            if (!servicio || !cuenta || !cuenta.includes(':')) {
                return sock.sendMessage(from, { text: `⚠️ ${styleText("Estás borracho.")}\nUso: #gen add netflix correo:pass` }, { quoted: msg });
            }

            const db = loadDB();
            if (!db[servicio]) db[servicio] = [];

            if (db[servicio].includes(cuenta)) {
                return sock.sendMessage(from, { text: styleText('🗑️ Esa basura ya la tenemos guardada.') }, { quoted: msg });
            }

            db[servicio].push(cuenta);
            fs.writeFileSync(dbPath, JSON.stringify(db, null, 2));

            return sock.sendMessage(from, { text: `💰 *BOTÍN GUARDADO*\n\nServicio: ${servicio}\nStock actual: ${db[servicio].length}` }, { quoted: msg });
        }

        if (action === 'del') {
            if (!esMod) return sock.sendMessage(from, { text: styleText('🤠 No toques lo que no es tuyo.') }, { quoted: msg });

            const servicio = args[1]?.toLowerCase();
            const cuenta = args[2];

            if (!servicio || !cuenta) return sock.sendMessage(from, { text: `⚠️ Uso: #gen del netflix correo:pass` }, { quoted: msg });

            const db = loadDB();
            if (!db[servicio]) return sock.sendMessage(from, { text: styleText('🌵 Ese servicio no existe en el desierto.') }, { quoted: msg });

            const initialLength = db[servicio].length;
            db[servicio] = db[servicio].filter(c => c !== cuenta);

            if (db[servicio].length === initialLength) {
                return sock.sendMessage(from, { text: styleText('🤷‍♂️ Esa cuenta no estaba en el inventario.') }, { quoted: msg });
            }

            if (db[servicio].length === 0) delete db[servicio];

            fs.writeFileSync(dbPath, JSON.stringify(db, null, 2));
            return sock.sendMessage(from, { text: `🔥 *EVIDENCIA QUEMADA*` }, { quoted: msg });
        }

        if (action === 'list') {
            const db = loadDB();
            const servicios = Object.keys(db);

            if (servicios.length === 0) return sock.sendMessage(from, { text: styleText('Está vacío. No hay cuentas.') }, { quoted: msg });

            let txt = `📦 *ALMACÉN DE JAMES LASANGRE*\n\n`;
            servicios.forEach(s => {
                txt += `🦝 *${s.toUpperCase()}*: ${db[s].length} unidades\n`;
            });
            txt += `\n_Escribe #gen <nombre> para robar una._`;

            return sock.sendMessage(from, { text: txt }, { quoted: msg });
        }

        const servicio = args[0]?.toLowerCase();

        if (!servicio) {
            return sock.sendMessage(from, { text: `🚬 ${styleText("¿Qué quieres, socio?")}\nDime el nombre del servicio.\nEj: #gen spotify` }, { quoted: msg });
        }

        const db = loadDB();

        if (!db[servicio] || db[servicio].length === 0) {
            return sock.sendMessage(from, {
                text: `💀 *SECO:* No queda nada de "${servicio}".\nVuelve cuando hayamos asaltado otra diligencia.`
            }, { quoted: msg });
        }

        const cuentasDisponibles = db[servicio];
        const cuentaGanadora = cuentasDisponibles[Math.floor(Math.random() * cuentasDisponibles.length)];

        let [email, password] = cuentaGanadora.includes(':') ? cuentaGanadora.split(':') : [cuentaGanadora, '???'];

        const textoRespuesta = `🤠 *AQUÍ TIENES, PENDEJO*\n` +
                               `📦 *Servicio:* ${servicio.toUpperCase()}\n` +
                               `💣 _Esta nota explota en 60s_\n\n` +
                               `*📜 Reglas:*\n` +
                               `1. No cambies la clave.\n` +
                               `2. No crees perfiles.\n` +
                               `3. No cambies el idioma.\n\n` +
                               `📧 *User:* \`${email.trim()}\`\n` +
                               `🔑 *Pass:* \`${password.trim()}\`\n\n` +
                               `_Reclamala rápido._`;

        const sentMsg = await sock.sendMessage(from, {
            text: textoRespuesta,
            contextInfo: {
                externalAdReply: {
                    title: "James LaSangre Store",
                    body: "Calidad dudosa, procedencia ilegal.",
                    thumbnailUrl: "https://cdn-icons-png.flaticon.com/512/2972/2972531.png",
                    mediaType: 1,
                    renderLargerThumbnail: true,
                    sourceUrl: "https://github.com/tu-repo"
                }
            }
        }, { quoted: msg });

        setTimeout(async () => {
            try {
                await sock.sendMessage(from, { delete: sentMsg.key });
            } catch (error) {

            }
        }, 60000);
    }
};
