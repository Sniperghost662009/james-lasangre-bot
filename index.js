import './config.js';
import { makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, makeCacheableSignalKeyStore } from '@whiskeysockets/baileys';
import pino from 'pino';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import qrcode from 'qrcode-terminal';
import readline from 'readline';
import 'dotenv/config';
import { startSportsbookMonitor } from './lib/sportsbook.js';
import { getStore, readJsonSafe, writeJsonAtomic, closeSqliteDb } from './lib/sqlite.js';

try {
    const dbModule = await import('./lib/database.js');
    if (dbModule.loadDatabase) dbModule.loadDatabase();
} catch (e) {
    console.log('[WARN] No se pudo cargar lib/database.js. El vacío nos consume un poco más.');
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const color = (text, colorCode) => `\x1b[${colorCode}m${text}\x1b[0m`;

global.commands = new Map();

const storePath = path.join(__dirname, 'james_contactos.json');
global.store = { contacts: readJsonSafe(storePath, {}) };

const saveContacts = () => {
    try {
        writeJsonAtomic(storePath, global.store.contacts);
    } catch (e) {
        console.error(color(`[STORE] Error guardando contactos: ${e.message}`, '31'));
    }
};

const contactsTimer = setInterval(saveContacts, 30_000);
if (contactsTimer.unref) contactsTimer.unref();

const SETTINGS_JSON_PATH = path.join(__dirname, 'settings.json');

let handlerModule;
const loadHandler = async () => {
    try {
        handlerModule = await import(`./handler.js?update=${Date.now()}`);
        console.log(color('[SYSTEM] Handler cargado.', '32'));
    } catch (e) {
        console.error(color(`[ERROR] Fallo al cargar handler: ${e.message}`, '31'));
    }
};

let watchersRegistered = false;
const registerWatchers = () => {
    if (watchersRegistered) return;
    watchersRegistered = true;

    const handlerPath = path.join(__dirname, 'handler.js');
    fs.unwatchFile(handlerPath);
    fs.watchFile(handlerPath, () => {
        console.log(color('[SYSTEM] 🔄 Cambio en handler.js. Recargando...', '35'));
        loadHandler();
    });

    for (const libFile of ['ai_agent.js', 'web_search.js', 'profiles.js', 'sportsbook.js', 'audio_sticker.js', 'media_dl.js', 'intent_router.js']) {
        const libPath = path.join(__dirname, 'lib', libFile);
        fs.unwatchFile(libPath);
        fs.watchFile(libPath, () => {
            console.log(color(`[SYSTEM] 🔄 Cambio en lib/${libFile}. Recargando handler...`, '35'));
            loadHandler();
        });
    }
};

const commandsFolder = path.join(__dirname, 'commands');
const readCommands = async (folder) => {
    try {
        if (!fs.existsSync(folder)) fs.mkdirSync(folder);
        const files = fs.readdirSync(folder);

        for (const file of files) {
            const filePath = path.join(folder, file);
            const stat = fs.statSync(filePath);

            if (stat.isDirectory()) {
                await readCommands(filePath);
            } else if (file.endsWith('.js')) {
                try {
                    const cmdModule = await import(`file://${filePath}?update=${Date.now()}`);
                    const cmd = cmdModule.default;
                    if (cmd && cmd.name && cmd.run) {
                        global.commands.set(cmd.name, cmd);
                        if (cmd.alias) cmd.alias.forEach(a => global.commands.set(a, cmd));

                        fs.unwatchFile(filePath);
                        fs.watchFile(filePath, async () => {
                            try {
                                const newCmdModule = await import(`file://${filePath}?update=${Date.now()}`);
                                const newCmd = newCmdModule.default;
                                if (newCmd) {
                                    global.commands.set(newCmd.name, newCmd);
                                    if (newCmd.alias) newCmd.alias.forEach(a => global.commands.set(a, newCmd));
                                    console.log(color(`[UPDATE] Comando '${file}' recargado de la tumba.`, '32'));
                                }
                            } catch (err) { }
                        });
                    }
                } catch (e) { console.error(`Error en ${file}: ${e.message}`); }
            }
        }
    } catch (e) { }
};

let cachedPairingNumber = process.argv[2]?.replace(/\D/g, '') || process.env.PAIRING_NUMBER?.replace(/\D/g, '') || null;

const askQuestion = (query) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    return new Promise((resolve) => rl.question(query, (ans) => {
        rl.close();
        resolve(ans.trim());
    }));
};

let initialized = false;
let reconnectAttempts = 0;

async function startBot() {
    console.log(color("--- INICIANDO CONEXIÓN TURBO (V3) ---", '36'));

    if (!initialized) {
        initialized = true;
        registerWatchers();
        await readCommands(commandsFolder);
        await loadHandler();
        console.log(color(`[SYSTEM] ${global.commands.size} comandos listos para ser ignorados.`, '33'));
    }

    const { state, saveCreds } = await useMultiFileAuthState('auth_james_v3');
    const { version } = await fetchLatestBaileysVersion();

    if (!state.creds.registered && cachedPairingNumber === null) {
        const answer = await askQuestion(color('📱 Ingresa el número del bot con código de país (ej. 5214922108173) para código de 8 dígitos, o presiona Enter para QR: ', '36'));
        cachedPairingNumber = answer.replace(/\D/g, '') || '';
    }

    global.sentMessagesCache = global.sentMessagesCache || new Map();

    const sock = makeWASocket({
        logger: pino({ level: 'silent' }),
        printQRInTerminal: false,
        version,
        auth: {
            creds: state.creds,
            keys: makeCacheableSignalKeyStore(state.keys, pino({ level: 'silent' })),
        },
        browser: ['Ubuntu', 'Chrome', '20.0.04'],
        syncFullHistory: false,
        markOnlineOnConnect: false,
        generateHighQualityLinkPreview: false,
        connectTimeoutMs: 60000,
        keepAliveIntervalMs: 10000,
        retryRequestDelayMs: 250,
        cachedGroupMetadata: async (jid) => global.metadataCache?.[jid]?.data,
        getMessage: async (key) => global.sentMessagesCache?.get(key?.id),
    });

    const origSendMessage = sock.sendMessage.bind(sock);
    sock.sendMessage = async (jid, content, options) => {
        const sent = await origSendMessage(jid, content, options);
        if (sent?.key?.id && sent?.message) {
            global.sentMessagesCache.set(sent.key.id, sent.message);
            if (global.sentMessagesCache.size > 250) {
                const oldestKey = global.sentMessagesCache.keys().next().value;
                global.sentMessagesCache.delete(oldestKey);
            }
        }
        return sent;
    };

    let pairingRequested = false;

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
            if (!state.creds.registered && cachedPairingNumber) {
                if (!pairingRequested) {
                    pairingRequested = true;
                    try {
                        const code = await sock.requestPairingCode(cachedPairingNumber);
                        const formattedCode = code?.match(/.{1,4}/g)?.join('-') || code;
                        console.log(color(`\n========================================`, '32'));
                        console.log(color(`🔑 CÓDIGO DE VINCULACIÓN: ${formattedCode}`, '33'));
                        console.log(color(`========================================\n`, '32'));
                    } catch (err) {
                        console.error(color(`[ERROR PAIRING] Falló al pedir el código: ${err.message}`, '31'));
                    }
                }
            } else {
                console.log(color('[QR] Escanea esto antes de que la sesión expire y muera:', '33'));
                qrcode.generate(qr, { small: true });
            }
        }

        if (connection === 'close') {
            const reason = lastDisconnect?.error?.output?.statusCode;
            const shouldReconnect = reason !== DisconnectReason.loggedOut;
            console.log(color(`[CONN] Cerrado (${reason}). Reconectando: ${shouldReconnect}`, '31'));

            if (shouldReconnect) {
                reconnectAttempts++;
                const delayMs = Math.min(30_000, 3000 * (2 ** Math.min(reconnectAttempts - 1, 4)));
                console.log(color(`[CONN] Reintentando en ${Math.round(delayMs / 1000)}s (intento #${reconnectAttempts})...`, '33'));
                setTimeout(() => startBot(), delayMs);
            } else {
                console.log(color('[FATAL] Sesión muerta. Borra auth_james_v3 y asume las consecuencias.', '31'));
                process.exit(1);
            }
        } else if (connection === 'open') {
            reconnectAttempts = 0;
            global.__jamesSock = sock;
            startSportsbookMonitor(sock);
            console.log(color(`[CONN] ✅ CONECTADO Y ESPERANDO ÓRDENES.`, '32'));
        }
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('messages.update', (updates) => {
        for (const { key, update } of updates) {
            if (update?.status === 0 || (key?.fromMe && update?.messageStubParameters?.length)) {
                console.error(color(`[MSG ACK ERROR] ID: ${key?.id} | Chat: ${key?.remoteJid} | Status: ${update?.status} | Motivo: ${JSON.stringify(update?.messageStubParameters)}`, '31'));
            }
        }
    });

    sock.ev.on('messages.media-update', (updates) => {
        for (const u of updates) {
            console.warn(color(`[MEDIA UPDATE] ID: ${u.key?.id} | Error: ${u.error?.message || 'ninguno'}`, '33'));
        }
    });

    sock.ws.on('CB:ack,class:message', (node) => {
        if (node?.attrs?.error) {
            console.error(color(`[WS ACK ERROR] ID: ${node.attrs.id} | From: ${node.attrs.from} | Error: ${node.attrs.error}`, '31'));
        }
    });

    sock.ws.on('CB:receipt', (node) => {
        if (node?.attrs?.type === 'retry' || node?.attrs?.type === 'enc_rekey_retry') {
            console.warn(color(`[WS RECEIPT RETRY] ID: ${node.attrs.id} | From: ${node.attrs.from} | Participant: ${node.attrs.participant || ''} | Type: ${node.attrs.type}`, '33'));
        }
    });

    sock.ev.on('group-participants.update', async (update) => {
        const { id, participants, action } = update;

        try {
            const settings = getStore('settings', readJsonSafe(SETTINGS_JSON_PATH, {}));
            const groupSet = settings?.[id];

            if (!groupSet || !groupSet.welcome) return;

            for (const user of participants) {
                const jid = typeof user === 'string' ? user : (user?.id || user?.jid);
                if (!jid) continue;

                let mensaje = '';

                if (action === 'add') {
                    mensaje = groupSet.welcomeText || 'Bienvenido a la perdición, @usuario.';
                } else if (action === 'remove') {
                    mensaje = groupSet.byeText || '@usuario fue consumido por el abismo.';
                }

                if (mensaje) {
                    const textoFinal = mensaje.replace(/@usuario/gi, `@${jid.split('@')[0]}`);

                    let urlFoto;
                    try {
                        urlFoto = await sock.profilePictureUrl(jid, 'image');
                    } catch {
                        urlFoto = 'https://upload.wikimedia.org/wikipedia/commons/a/ac/Default_pfp.jpg';
                    }

                    await sock.sendMessage(id, {
                        image: { url: urlFoto },
                        caption: textoFinal,
                        mentions: [jid]
                    });
                }
            }
        } catch (e) {
            console.error(color(`[ERROR EVENTO] La farsa social colapsó: ${e.message}`, '31'));
        }
    });

    sock.ev.on('messages.upsert', async (m) => {

        for (const msg of m.messages) {
            if (msg.key && msg.pushName) {
                const jid = msg.key.participant || msg.key.remoteJid;
                if (jid) {
                    global.store.contacts[jid] = {
                        name: msg.pushName,
                        notify: msg.pushName,
                        vname: msg.pushName
                    };
                }
            }
        }

        if (m.type === 'notify') {
            if (handlerModule && handlerModule.default) {
                try { await handlerModule.default(sock, m); } catch (e) {
                    console.error(color(`[HANDLER ERROR] ${e.message}`, '31'), e);
                }
            }
        }
    });
}

const gracefulShutdown = (signal) => {
    console.log(color(`\n[SYSTEM] Señal ${signal} recibida. Guardando estado y cerrando...`, '33'));
    try { handlerModule?.flushPendingDbs?.(); } catch {}
    saveContacts();
    closeSqliteDb();
    process.exit(0);
};

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('uncaughtException', (err) => console.error(color(`[ERROR FATAL] ${err?.stack || err?.message || err}`, '31')));
process.on('unhandledRejection', (err) => console.error(color(`[PROMESA ROTA] ${err?.stack || err?.message || err}`, '31')));

startBot();
