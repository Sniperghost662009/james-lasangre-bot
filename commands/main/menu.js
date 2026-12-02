import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

global.menuMediaCache = global.menuMediaCache || {
    url: null,
    buffer: null,
    thumbnail: null,
    loading: false,
    commandsBlock: null,
    commandsCount: 0,
    commandsPrefix: null
};

const optimizeImageBuffer = async (rawBuffer) => {
    try {
        const optimized = await sharp(rawBuffer)
            .resize({ width: 720, withoutEnlargement: true })
            .jpeg({ quality: 72, progressive: true })
            .toBuffer();
        const thumb = await sharp(optimized)
            .resize(48, 48, { fit: 'cover' })
            .jpeg({ quality: 50 })
            .toBuffer();
        return { buffer: optimized, thumbnail: thumb.toString('base64') };
    } catch {
        return { buffer: rawBuffer, thumbnail: undefined };
    }
};

const preloadLocalMenuImage = async () => {
    if (global.menuMediaCache.buffer) return;
    const pathLocal = path.join(process.cwd(), 'menu.jpg');
    if (fs.existsSync(pathLocal)) {
        const raw = fs.readFileSync(pathLocal);
        const { buffer, thumbnail } = await optimizeImageBuffer(raw);
        if (!global.menuMediaCache.buffer) {
            global.menuMediaCache.buffer = buffer;
            global.menuMediaCache.thumbnail = thumbnail;
        }
    }
};
preloadLocalMenuImage();

const refreshRemoteImageInBackground = (url) => {
    if (!url || !url.startsWith('http')) return;
    if (global.menuMediaCache.url === url && global.menuMediaCache.buffer) return;
    if (global.menuMediaCache.loading) return;

    global.menuMediaCache.loading = true;
    fetch(url, { signal: AbortSignal.timeout(4000) })
        .then(res => res.ok ? res.arrayBuffer() : Promise.reject(new Error(`HTTP ${res.status}`)))
        .then(ab => optimizeImageBuffer(Buffer.from(ab)))
        .then(({ buffer, thumbnail }) => {
            global.menuMediaCache.url = url;
            global.menuMediaCache.buffer = buffer;
            global.menuMediaCache.thumbnail = thumbnail;
            console.log(`[MENU] ⚡ Imagen de menú optimizada y cacheada en RAM (${(buffer.length / 1024).toFixed(1)} KB).`);
        })
        .catch(() => {})
        .finally(() => {
            global.menuMediaCache.loading = false;
        });
};

export default {
    name: 'menu',
    alias: ['help', 'ayuda', 'comandos', 'h'],
    category: 'main',
    desc: 'Despliega la lista de herramientas disponibles para distraerte del vacío existencial.',

    run: async (sock, msg, args, { pushName = 'Mortal', styleText = (t) => t, prefix = '#', settings = {} }) => {
        try {

            if (settings.botImage && settings.botImage.startsWith('http')) {
                refreshRemoteImageInBackground(settings.botImage);
            }
            if (!global.menuMediaCache.buffer) {
                await preloadLocalMenuImage();
            }
            const bufferImagen = global.menuMediaCache.buffer;
            const jpegThumbnail = global.menuMediaCache.thumbnail;

            if (!global.commands) throw new Error("global.commands está vacío.");

            let commandsBlock = global.menuMediaCache.commandsBlock;
            if (!commandsBlock || global.menuMediaCache.commandsCount !== global.commands.size || global.menuMediaCache.commandsPrefix !== prefix) {
                const commands = Array.from(global.commands.values());
                const categories = {};

                commands.forEach(cmd => {
                    if (!cmd || !cmd.name) return;
                    if (cmd.category === 'dev' && !settings.isCreator) return;

                    const cat = cmd.category ? cmd.category.toLowerCase() : 'otros';
                    if (!categories[cat]) categories[cat] = [];

                    const exists = categories[cat].find(c => c.name === cmd.name);
                    if (!exists) categories[cat].push(cmd);
                });

                const sortedCategories = Object.keys(categories).sort();
                let block = '';

                for (const cat of sortedCategories) {
                    block += `\n┌─── [ *${styleText(cat.toUpperCase())}* ]\n`;
                    const sortedCmds = categories[cat].sort((a, b) => (a.name || '').localeCompare(b.name || ''));

                    sortedCmds.forEach(cmd => {
                        const desc = cmd.desc ? cmd.desc : 'Sin descripción.';
                        block += `│ ▫️ ${prefix}${styleText(cmd.name)} ➪ ${desc}\n`;
                    });
                    block += `└─────────────────────\n`;
                }

                global.menuMediaCache.commandsBlock = block;
                global.menuMediaCache.commandsCount = global.commands.size;
                global.menuMediaCache.commandsPrefix = prefix;
                commandsBlock = block;
            }

            const uptime = process.uptime();
            const horas = Math.floor(uptime / 3600);
            const minutos = Math.floor((uptime % 3600) / 60);

            let text = `╭─── ⚡ ${settings.botName || 'James'} ⚡ ───\n`;
            text += `│ 👤 ${styleText("User:")} ${pushName}\n`;
            text += `│ ⏳ ${styleText("Uptime:")} ${horas}h ${minutos}m\n`;
            text += `╰─────────────────────\n\n`;
            text += `> _Elige tu veneno:_\n`;
            text += commandsBlock;
            text += `\n> James LaSangre: Porque la realidad está sobrevalorada.`;

            if (bufferImagen) {
                await sock.sendMessage(msg.key.remoteJid, {
                    image: bufferImagen,
                    ...(jpegThumbnail ? { jpegThumbnail } : {}),
                    caption: text,
                    contextInfo: {
                        mentionedJid: [msg.key.participant || msg.key.remoteJid]
                    }
                }, { quoted: msg });
            } else {
                await sock.sendMessage(msg.key.remoteJid, { text: text }, { quoted: msg });
            }

        } catch (e) {
            console.error("[MENU FATAL] El comando se rompió por dentro:", e);
            await sock.sendMessage(msg.key.remoteJid, { text: "❌ Error crítico: Revisa tu terminal, algo explotó armando la lista." }, { quoted: msg });
        }
    }
};
