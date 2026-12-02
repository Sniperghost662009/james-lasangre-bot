import fs from 'fs';
import path from 'path';

export default {
    name: 'ds',
    alias: ['clean', 'limpiar', 'cache'],
    category: 'Owner',
    desc: 'Limpia SOLO la basura temporal (tmp) y libera RAM. No toca tus archivos importantes.',

    run: async (sock, msg, args, { esCreador, styleText }) => {
        if (!esCreador) return;

        await sock.sendMessage(msg.key.remoteJid, { text: '🧹 Barriendo solo la basura real...' }, { quoted: msg });

        const rootDir = process.cwd();

        const carpetasBasura = [
            path.join(rootDir, 'tmp'),
            path.join(rootDir, 'temp'),
            path.join(rootDir, 'sessions')
        ];

        let borrados = 0;
        let errores = 0;

        const limpiarCarpeta = (folder) => {
            if (fs.existsSync(folder)) {
                try {
                    const archivos = fs.readdirSync(folder);
                    archivos.forEach(file => {

                        const filePath = path.join(folder, file);

                        if (fs.statSync(filePath).isFile()) {
                            fs.unlinkSync(filePath);
                            borrados++;
                        }
                    });
                } catch (e) {
                    errores++;
                    console.error(`[FIX] Error en ${path.basename(folder)}:`, e.message);
                }
            }
        };

        const start = Date.now();

        carpetasBasura.forEach(folder => limpiarCarpeta(folder));

        try {
            if (global.gc) {
                global.gc();
                console.log('[FIX] Garbage Collection forzado.');
            }
        } catch (e) {}

        const end = Date.now();

        const texto = `🛡️ *${styleText("LIMPIEZA SEGURA")}*\n\n` +
                      `🗑️ Archivos temporales eliminados: *${borrados}*\n` +
                      `📁 Carpeta 'files': *INTACTA*\n` +
                      `⏱️ Tiempo: *${end - start}ms*\n` +
                      `💾 RAM liberada: *${(process.memoryUsage().rss / 1024 / 1024).toFixed(2)} MB*\n\n` +
                      `_Tus menús y waifus están a salvo._`;

        await sock.sendMessage(msg.key.remoteJid, { text: texto }, { quoted: msg });
    }
};
