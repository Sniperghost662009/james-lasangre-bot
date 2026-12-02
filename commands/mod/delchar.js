import fs from 'fs';
import path from 'path';

export default {
    name: 'delchar',
    alias: ['borrarchar', 'rmchar'],
    category: 'Mod',
    desc: 'Elimina un personaje de la existencia permanentemente.',

    run: async (sock, msg, args, { esMod, styleText, from }) => {

        if (!esMod) {
            return sock.sendMessage(from, { text: `⚖️ ${styleText("Quieto ahí.")}\nNo tienes la autoridad para borrar la historia.` }, { quoted: msg });
        }

        const nombreInput = args.join(" ").trim();

        if (!nombreInput) {
            return sock.sendMessage(from, {
                text: `🔪 ${styleText("¿A quién mato?")}\nDame un nombre o deja de hacerme perder el tiempo.\n\nEj: *#delchar Goku*`
            }, { quoted: msg });
        }

        const dbPath = path.join(process.cwd(), 'personajes.json');
        if (!fs.existsSync(dbPath)) return sock.sendMessage(from, { text: styleText('📂 La oficina de registros está vacía (No hay DB).') }, { quoted: msg });

        let personajes = JSON.parse(fs.readFileSync(dbPath, 'utf-8'));

        const index = personajes.findIndex(p => p.nombre.toLowerCase() === nombreInput.toLowerCase());

        if (index === -1) {
            return sock.sendMessage(from, { text: `👻 ${styleText("Fantasma detectado.")}\nNo encontré a "${nombreInput}" en los carteles.` }, { quoted: msg });
        }

        const personajeBorrado = personajes[index];

        const safeName = personajeBorrado.nombre.trim().replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
        const filesDir = path.join(process.cwd(), 'files');
        const extensiones = ['.jpg', '.jpeg', '.png', '.webp'];

        let mensajeExtra = "";

        try {
            let borrado = false;

            for (const ext of extensiones) {
                const rutaImagen = path.join(filesDir, `${safeName}${ext}`);
                if (fs.existsSync(rutaImagen)) {
                    fs.unlinkSync(rutaImagen);
                    borrado = true;
                    break;
                }
            }

            if (borrado) {
                mensajeExtra = "\n🗑️ _Foto quemada._";
            } else {
                mensajeExtra = "\n⚠️ _No tenía foto (o ya se había perdido)._";
            }

        } catch (e) {
            console.error("[DELCHAR] Error borrando archivo:", e);
            mensajeExtra = "\n⚠️ _Error quemando la foto (Permisos)._";
        }

        personajes.splice(index, 1);
        fs.writeFileSync(dbPath, JSON.stringify(personajes, null, 2));

        await sock.sendMessage(from, {
            text: `💀 *${styleText("EJECUCIÓN COMPLETADA")}*\n\n` +
                  `👤 *Sujeto:* ${personajeBorrado.nombre}\n` +
                  `📉 *Estado:* Eliminado de la realidad.\n` +
                  `${mensajeExtra}\n\n` +
                  `_Nadie lo recordará mañana._`
        }, { quoted: msg });
    }
};
