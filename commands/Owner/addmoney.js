import { loadEconomyDB, saveEconomyDB, getUserEconomy, getCleanUserId, resolveEconomyJid } from '../../lib/economy.js';
import { findUserByName } from '../../lib/profiles.js';

const formatMoney = (n) => Number(n || 0).toLocaleString('en-US');

const parseAmountToken = (token = '') => {
    const raw = String(token).trim();
    if (!raw || raw.startsWith('@')) return null;

    const clean = raw.replace(/[,_\s]/g, '').toLowerCase();
    const match = clean.match(/^(\d+(?:\.\d+)?)([km])?$/);
    if (!match) return null;

    if (!match[2] && raw.replace(/\D/g, '').length >= 11) return null;

    const base = Number(match[1]);
    if (!Number.isFinite(base)) return null;

    const mult = match[2] === 'k' ? 1000 : match[2] === 'm' ? 1000000 : 1;
    const value = Math.round(base * mult);
    if (value <= 0 || value > 1000000000) return null;
    return value;
};

const resolveTargetUser = ({ args, msg, sender, participants, botIds }) => {
    const contextInfo = msg.message?.extendedTextMessage?.contextInfo ||
                        msg.message?.imageMessage?.contextInfo ||
                        msg.message?.videoMessage?.contextInfo || {};

    const isBot = (jid) => botIds.includes(getCleanUserId(jid));

    const mentionedJids = (contextInfo.mentionedJid || []).filter(jid => !isBot(jid));
    const quotedParticipant = contextInfo.participant;
    const validQuoted = quotedParticipant && !isBot(quotedParticipant) ? quotedParticipant : null;

    let amount = null;
    let amountIdx = -1;
    args.forEach((arg, idx) => {
        if (amount === null) {
            const parsed = parseAmountToken(arg);
            if (parsed !== null) {
                amount = parsed;
                amountIdx = idx;
            }
        }
    });

    if (mentionedJids.length > 0) {
        return { targetJid: mentionedJids[0], amount };
    }

    const remainingTokens = args.filter((_, idx) => idx !== amountIdx);

    const idToken = remainingTokens.find(a => /^@?\d{7,16}(?:@(?:s\.whatsapp\.net|lid))?$/i.test(a.trim()));
    if (idToken) {
        const cleanNum = idToken.replace(/\D/g, '');
        const foundInGroup = participants.find(p => {
            const fields = [p.id, p.lid, p.phoneNumber, p.jid].filter(Boolean).join(' ');
            return fields.includes(cleanNum);
        });
        return {
            targetJid: foundInGroup ? foundInGroup.id : `${cleanNum}@lid`,
            amount
        };
    }

    const nameCandidate = remainingTokens
        .filter(a => !/^@\d+$/.test(a.trim()))
        .join(' ')
        .replace(/^(?:a|para)\s+/i, '')
        .replace(/\b(?:monedas?|coins?|pesos?|dinero)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();

    if (nameCandidate) {
        if (/^(yo|m[ií]|m[ií]o|me|mi cuenta|para m[ií]|a m[ií])$/i.test(nameCandidate)) {
            return { targetJid: sender, amount };
        }
        const byName = findUserByName(nameCandidate, participants, botIds);
        if (byName?.jid) {
            return { targetJid: byName.jid, amount };
        }
        return { targetJid: null, amount, unresolvedName: nameCandidate };
    }

    if (validQuoted) {
        return { targetJid: validQuoted, amount };
    }

    return { targetJid: sender, amount };
};

export default {
    name: 'addmoney',
    alias: ['addcoins', 'dardinero', 'darmonedas', 'agregardinero'],
    category: 'Owner',
    desc: 'Agrega monedas virtuales a tu cuenta o a la de otro usuario (Solo Owner).',

    run: async (sock, msg, args, { sender, from, esCreador, styleText, participants = [], prefix = '#' }) => {
        if (!esCreador) {
            return sock.sendMessage(from, {
                text: `🚫 ${styleText('Acceso denegado.')}\nSolo el Creador Supremo puede imprimir monedas en el bot.`
            }, { quoted: msg });
        }

        const botIds = [
            getCleanUserId(sock.user?.id),
            getCleanUserId(sock.user?.lid),
            '108895188086826'
        ].filter(Boolean);

        const { targetJid, amount, unresolvedName } = resolveTargetUser({
            args,
            msg,
            sender,
            participants,
            botIds
        });

        if (unresolvedName) {
            return sock.sendMessage(from, {
                text: `❌ ${styleText('No encontré al usuario')} *"${unresolvedName}"*.\nEtiquétalo con @, responde a su mensaje o revisa su nombre.`
            }, { quoted: msg });
        }

        if (!amount) {
            return sock.sendMessage(from, {
                text: `⚠️ *USO DEL COMANDO*\n\n` +
                      `• Para ti: \`${prefix}addmoney 150000\` (o \`150k\` / \`1.5m\`)\n` +
                      `• Para otro: \`${prefix}addmoney @usuario 150000\`\n` +
                      `• Por nombre o cita: \`${prefix}addmoney Nombre 150000\``
            }, { quoted: msg });
        }

        const db = loadEconomyDB();
        const ecoJid = await resolveEconomyJid(db, sock, targetJid);
        const user = getUserEconomy(db, ecoJid);

        const saldoAnterior = Number(user.coins) || 0;
        user.coins = saldoAnterior + amount;
        saveEconomyDB(db);

        await sock.sendMessage(from, { react: { text: '💸', key: msg.key } }).catch(() => {});
        await sock.sendMessage(from, {
            text: `💸 | *${styleText('DEPÓSITO AUTORIZADO')}* | 💸\n\n` +
                  `👤 *Cuenta:* @${user.cleanId}\n` +
                  `➕ *Agregado:* +${formatMoney(amount)} monedas\n` +
                  `💼 *Saldo anterior:* ${formatMoney(saldoAnterior)} monedas\n` +
                  `🪙 *Saldo actual:* *${formatMoney(user.coins)} monedas*`,
            mentions: [targetJid]
        }, { quoted: msg });
    }
};

