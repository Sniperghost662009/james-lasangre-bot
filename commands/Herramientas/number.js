import fs from 'fs';
import path from 'path';
import { loadEconomyDB, saveEconomyDB, getUserEconomy, resolveEconomyJid } from '../../lib/economy.js';

const NUMBER_PRICE = 150000;
const formatMoney = (n) => Number(n || 0).toLocaleString('en-US');

const normalizeLada = (raw = '') => {
    const clean = String(raw).trim();
    if (!clean) return '';
    return /^\d+$/.test(clean) ? `+${clean}` : clean;
};

const findLadaKey = (stock, raw) => {
    if (!raw) return null;
    if (stock[raw]) return raw;
    const withPlus = normalizeLada(raw);
    if (stock[withPlus]) return withPlus;
    const withoutPlus = raw.replace(/^\+/, '');
    if (stock[withoutPlus]) return withoutPlus;
    return null;
};

export default {
    name: 'number',
    alias: ['num', 'sim', 'virtual'],
    category: 'Economia',
    desc: 'Compra números virtuales con monedas del bot (150,000 monedas) o gestiona el stock.',

    run: async (sock, msg, args, { sender, isGroup, esMod, esCreador, styleText, from, prefix = '#' }) => {
        const action = args[0] ? args[0].toLowerCase() : null;
        const numerosPath = path.join(process.cwd(), 'numeros.json');

        const loadStock = () => {
            if (!fs.existsSync(numerosPath)) fs.writeFileSync(numerosPath, JSON.stringify({}, null, 2));
            try {
                const parsed = JSON.parse(fs.readFileSync(numerosPath, 'utf-8'));
                return parsed && typeof parsed === 'object' ? parsed : {};
            } catch {
                return {};
            }
        };

        const saveStock = (stock) => {
            fs.writeFileSync(numerosPath, JSON.stringify(stock, null, 2));
        };

        if (action === 'add') {
            if (!esMod && !esCreador) {
                return sock.sendMessage(from, { text: styleText('❌ Sin permisos. No toques la mercancía.') }, { quoted: msg });
            }

            const lada = normalizeLada(args[1]);
            const numero = args.slice(2).join(' ').trim();

            if (!lada || !numero) {
                return sock.sendMessage(from, { text: `⚠️ Uso: \`${prefix}number add +1 5551234567\`` }, { quoted: msg });
            }

            const stock = loadStock();
            if (!stock[lada]) stock[lada] = [];

            if (stock[lada].includes(numero)) {
                return sock.sendMessage(from, { text: styleText('⚠️ Ese número ya está en stock.') }, { quoted: msg });
            }

            stock[lada].push(numero);
            saveStock(stock);

            return sock.sendMessage(from, {
                text: `✅ *STOCK AÑADIDO*\n\n🔹 *Lada:* ${lada}\n📞 *Número:* ${numero}\n📦 *Total en ${lada}:* ${stock[lada].length}`
            }, { quoted: msg });
        }

        if (action === 'del') {
            if (!esMod && !esCreador) {
                return sock.sendMessage(from, { text: styleText('❌ Sin permisos. Deja eso ahí.') }, { quoted: msg });
            }

            const stock = loadStock();
            const ladaKey = findLadaKey(stock, args[1]);
            const numero = args.slice(2).join(' ').trim();

            if (!args[1] || !numero) {
                return sock.sendMessage(from, { text: `⚠️ Uso: \`${prefix}number del +1 5551234567\`` }, { quoted: msg });
            }

            if (!ladaKey) {
                return sock.sendMessage(from, { text: styleText('❌ No existe esa lada en el stock.') }, { quoted: msg });
            }

            const initialLength = stock[ladaKey].length;
            stock[ladaKey] = stock[ladaKey].filter(n => n !== numero);

            if (stock[ladaKey].length === initialLength) {
                return sock.sendMessage(from, { text: styleText('❌ Ese número no estaba en la lista.') }, { quoted: msg });
            }

            if (stock[ladaKey].length === 0) delete stock[ladaKey];
            saveStock(stock);

            return sock.sendMessage(from, {
                text: `🗑️ *STOCK ELIMINADO*\n\nNúmero \`${numero}\` borrado de ${ladaKey}.`
            }, { quoted: msg });
        }

        if (action === 'list' || action === 'stock' || action === 'catalogo') {
            const stock = loadStock();
            const ladas = Object.keys(stock).filter(k => Array.isArray(stock[k]) && stock[k].length > 0);

            if (ladas.length === 0) {
                return sock.sendMessage(from, { text: styleText('📦 El almacén está vacío. Vuelve más tarde.') }, { quoted: msg });
            }

            const db = loadEconomyDB();
            const ecoJid = await resolveEconomyJid(db, sock, sender);
            const user = getUserEconomy(db, ecoJid);

            let txt = `📦 *STOCK DE NÚMEROS VIRTUALES*\n\n`;
            ladas.forEach(lada => {
                txt += `🔹 *${lada}*: ${stock[lada].length} disponibles\n`;
            });
            txt += `\n🪙 *Precio:* ${formatMoney(NUMBER_PRICE)} monedas c/u\n`;
            txt += `💰 *Tu saldo:* ${formatMoney(user.coins)} monedas\n\n`;
            txt += `🛒 *Para comprar:* \`${prefix}number ${ladas[0]}\``;

            return sock.sendMessage(from, { text: txt }, { quoted: msg });
        }

        if (!action || action === 'help' || action === 'ayuda') {
            return sock.sendMessage(from, {
                text: `📱 *TIENDA DE NÚMEROS VIRTUALES*\n\n` +
                      `🪙 *Costo:* ${formatMoney(NUMBER_PRICE)} monedas\n` +
                      `📋 *Ver stock:* \`${prefix}number list\`\n` +
                      `🛒 *Comprar:* \`${prefix}number +53\` (o \`${prefix}number buy +53\`)\n` +
                      (esMod || esCreador ? `👮 *Admin:* \`${prefix}number add/del <lada> <num>\`` : '')
            }, { quoted: msg });
        }

        const rawPrefijo = ['buy', 'comprar'].includes(action) ? args[1] : args[0];
        if (!rawPrefijo) {
            return sock.sendMessage(from, {
                text: `⚠️ Indica la lada a comprar.\nEjemplo: \`${prefix}number +53\`\nVer disponibles: \`${prefix}number list\``
            }, { quoted: msg });
        }

        const stock = loadStock();
        const ladaKey = findLadaKey(stock, rawPrefijo);
        if (!ladaKey || !Array.isArray(stock[ladaKey]) || stock[ladaKey].length === 0) {
            return sock.sendMessage(from, {
                text: `❌ *AGOTADO:* No hay números con lada "${rawPrefijo}".\nUsa \`${prefix}number list\` para ver existencias.`
            }, { quoted: msg });
        }

        const db = loadEconomyDB();
        const ecoJid = await resolveEconomyJid(db, sock, sender);
        const user = getUserEconomy(db, ecoJid);

        if (user.coins < NUMBER_PRICE) {
            const faltan = NUMBER_PRICE - user.coins;
            return sock.sendMessage(from, {
                text: `💸 *MONEDAS INSUFICIENTES*\n\n` +
                      `🪙 *Costo:* ${formatMoney(NUMBER_PRICE)} monedas\n` +
                      `💰 *Tienes:* ${formatMoney(user.coins)} monedas\n` +
                      `📉 *Te faltan:* ${formatMoney(faltan)} monedas\n\n` +
                      `_Usa \`${prefix}tarea\` o \`${prefix}diario\` para juntar monedas._`
            }, { quoted: msg });
        }

        const numerosDisponibles = stock[ladaKey];
        const indexGanador = Math.floor(Math.random() * numerosDisponibles.length);
        const numeroGanador = numerosDisponibles[indexGanador];

        stock[ladaKey].splice(indexGanador, 1);
        if (stock[ladaKey].length === 0) delete stock[ladaKey];

        user.coins -= NUMBER_PRICE;
        saveEconomyDB(db);
        saveStock(stock);

        const targetChat = isGroup ? sender : from;
        const textoPrivado = `📱 *NÚMERO VIRTUAL ADQUIRIDO (${ladaKey})*\n` +
                             `🪙 *Pagado:* ${formatMoney(NUMBER_PRICE)} monedas\n` +
                             `💰 *Saldo restante:* ${formatMoney(user.coins)} monedas\n` +
                             `⚠️ _Este mensaje se autodestruirá en 60s_\n\n` +
                             `📞 *Número:* \`${String(numeroGanador).trim()}\`\n\n` +
                             `🔐 *¿CÓDIGO SMS?*\n` +
                             `👉 *Habla con +505 7752 0498 (Jairo)*\n` +
                             `Dile que vienes de parte del Bot.\n` +
                             `_Él tiene los códigos. Apúrate._`;

        let sentMsg;
        try {
            sentMsg = await sock.sendMessage(
                targetChat,
                { text: textoPrivado },
                isGroup ? undefined : { quoted: msg }
            );
        } catch (err) {

            const rollbackDb = loadEconomyDB();
            const rollbackUser = getUserEconomy(rollbackDb, ecoJid);
            rollbackUser.coins += NUMBER_PRICE;
            saveEconomyDB(rollbackDb);

            const rollbackStock = loadStock();
            if (!rollbackStock[ladaKey]) rollbackStock[ladaKey] = [];
            rollbackStock[ladaKey].push(numeroGanador);
            saveStock(rollbackStock);

            console.error('[NUMBER DM ERROR]:', err.message);
            return sock.sendMessage(from, {
                text: `❌ No pude entregarte el número por privado. Escríbeme primero al privado y vuelve a intentarlo (no se te cobraron monedas).`
            }, { quoted: msg });
        }

        if (isGroup) {
            await sock.sendMessage(from, {
                text: `✅ *COMPRA EXITOSA*\n\n@${user.cleanId}, compraste un número *${ladaKey}* por *${formatMoney(NUMBER_PRICE)} monedas*.\n📩 Te lo envié por *chat privado* para que nadie te robe el código.\n💰 *Saldo restante:* ${formatMoney(user.coins)} monedas`,
                mentions: [sender]
            }, { quoted: msg });
        }

        if (sentMsg?.key) {
            setTimeout(async () => {
                try {
                    await sock.sendMessage(targetChat, { delete: sentMsg.key });
                } catch {}
            }, 60000);
        }
    }
};

