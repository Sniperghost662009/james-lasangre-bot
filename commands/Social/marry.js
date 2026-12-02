import {
    getCleanId,
    ensureUsersDB,
    getUserProfile,
    saveProfilesDB,
    getPreferredName,
    findUserByName
} from '../../lib/profiles.js';

global.marriageProposals = global.marriageProposals || new Map();

const cleanExpiredProposals = () => {
    const now = Date.now();
    for (const [k, prop] of global.marriageProposals.entries()) {
        if (!prop || now > prop.expiresAt) {
            global.marriageProposals.delete(k);
        }
    }
};

const clearAnyStaleMarriageFor = (userCleanId) => {
    const users = ensureUsersDB();
    for (const prof of Object.values(users)) {
        if (prof && prof.partner && getCleanId(prof.partner) === userCleanId) {
            delete prof.partner;
            delete prof.marriedSince;
        }
    }
};

export default {
    name: 'marry',
    alias: ['casarse', 'boda', 'proponer', 'aceptar', 'rechazar', 'divorcio', 'divorciarse'],
    category: 'Social',
    desc: 'Propón matrimonio a otro usuario (#marry @usuario), acepta/rechaza una propuesta o divórciate (#divorcio).',

    run: async (sock, msg, args, { sender, from, pushName, styleText, participants = [], prefix = '#', command = 'marry' }) => {
        cleanExpiredProposals();

        const senderClean = getCleanId(sender);
        const senderProf = getUserProfile(sender, pushName);
        const senderName = getPreferredName(sender, pushName);

        const botCleanId = getCleanId(sock.user?.id);
        const botLidClean = getCleanId(sock.user?.lid) || '108895188086826';

        const sub = (args[0] || '').toLowerCase();
        const cmdAction = command.toLowerCase();

        if (['divorcio', 'divorciarse'].includes(cmdAction) || ['divorcio', 'divorciarse'].includes(sub)) {
            if (!senderProf.partner) {
                return sock.sendMessage(from, {
                    text: `💔 *${styleText("ESTÁS SOLTERO")}*\nNo puedes divorciarte de tu propia soledad, @${senderClean}.`,
                    mentions: [sender]
                }, { quoted: msg });
            }

            const exPartnerJid = senderProf.partner;
            const exPartnerClean = getCleanId(exPartnerJid);
            const exPartnerProf = getUserProfile(exPartnerJid);

            delete senderProf.partner;
            delete senderProf.marriedSince;
            if (exPartnerProf) {
                delete exPartnerProf.partner;
                delete exPartnerProf.marriedSince;
            }
            clearAnyStaleMarriageFor(senderClean);
            clearAnyStaleMarriageFor(exPartnerClean);
            saveProfilesDB();

            await sock.sendMessage(from, { react: { text: '💔', key: msg.key } });
            return sock.sendMessage(from, {
                text: `💔 | *${styleText("DIVORCIO FIRMADO")}* | 💔\n\n` +
                      `@${senderClean} y @${exPartnerClean} han terminado su matrimonio.\n` +
                      `_El amor duró lo que tenía que durar: nada._`,
                mentions: [sender, exPartnerJid]
            }, { quoted: msg });
        }

        if (cmdAction === 'rechazar' || ['rechazar', 'no'].includes(sub)) {
            const prop = global.marriageProposals.get(senderClean);
            if (!prop) {
                return sock.sendMessage(from, {
                    text: `⚠️ No tienes ninguna propuesta de matrimonio pendiente que rechazar.`
                }, { quoted: msg });
            }

            global.marriageProposals.delete(senderClean);
            await sock.sendMessage(from, { react: { text: '🥀', key: msg.key } });
            return sock.sendMessage(from, {
                text: `🥀 | *${styleText("SOLDADO CAÍDO")}* | 🥀\n\n` +
                      `@${senderClean} ha rechazado la propuesta de matrimonio de @${prop.proposerClean}.\n` +
                      `_Brutal. Vuelve a intentarlo en otra vida._`,
                mentions: [sender, prop.proposerJid]
            }, { quoted: msg });
        }

        const pendingForSender = global.marriageProposals.get(senderClean);
        if (
            cmdAction === 'aceptar' ||
            ['aceptar', 'si', 'sí', 'acepto'].includes(sub) ||
            (pendingForSender && args.length === 0 && !msg.message?.extendedTextMessage?.contextInfo?.mentionedJid?.length)
        ) {
            if (!pendingForSender) {
                return sock.sendMessage(from, {
                    text: `⚠️ No tienes ninguna propuesta de matrimonio pendiente (o ya expiró).`
                }, { quoted: msg });
            }

            const proposerProf = getUserProfile(pendingForSender.proposerJid);
            if (senderProf.partner || proposerProf.partner) {
                global.marriageProposals.delete(senderClean);
                return sock.sendMessage(from, {
                    text: `❌ Alguno de los dos ya está casado con otra persona. No se permite la poligamia.`
                }, { quoted: msg });
            }

            clearAnyStaleMarriageFor(senderClean);
            clearAnyStaleMarriageFor(pendingForSender.proposerClean);

            const now = Date.now();
            senderProf.partner = pendingForSender.proposerJid;
            senderProf.marriedSince = now;
            proposerProf.partner = sender;
            proposerProf.marriedSince = now;
            saveProfilesDB();
            global.marriageProposals.delete(senderClean);

            const proposerName = getPreferredName(pendingForSender.proposerJid);

            await sock.sendMessage(from, { react: { text: '💍', key: msg.key } });
            return sock.sendMessage(from, {
                text: `💍 | *${styleText("¡BODA CONSUMADA!")}* | 🥂\n\n` +
                      `👰🤵 *${proposerName}* (@${pendingForSender.proposerClean}) y *${senderName}* (@${senderClean}) ahora están oficialmente casados.\n\n` +
                      `🪪 _Su unión ya quedó grabada en el \`${prefix}perfil\` de ambos._`,
                mentions: [pendingForSender.proposerJid, sender]
            }, { quoted: msg });
        }

        const contextInfo = msg.message?.extendedTextMessage?.contextInfo ||
                            msg.message?.imageMessage?.contextInfo ||
                            msg.message?.videoMessage?.contextInfo || {};

        const mentionedJids = (contextInfo.mentionedJid || []).filter(jid => {
            const c = getCleanId(jid);
            return c !== botCleanId && c !== botLidClean;
        });
        const quotedParticipant = contextInfo.participant;
        const quotedClean = getCleanId(quotedParticipant);

        let targetJid = mentionedJids[0] || null;

        if (!targetJid) {
            const mentionArg = args.find(a => /^@?\d{7,16}$/.test(a.replace(/[^0-9@]/g, '')));
            if (mentionArg) {
                const cleanNum = mentionArg.replace(/\D/g, '');
                const foundInGroup = participants.find(p => {
                    const fields = [p.id, p.lid, p.phoneNumber, p.jid].filter(Boolean).join(' ');
                    return fields.includes(cleanNum);
                });
                targetJid = foundInGroup ? foundInGroup.id : `${cleanNum}@lid`;
            } else if (args.length > 0) {
                const searchName = args.join(' ').trim();
                const foundByName = findUserByName(searchName, participants, [botCleanId, botLidClean, senderClean]);
                if (foundByName) targetJid = foundByName.jid;
            } else if (quotedParticipant && quotedClean !== botCleanId && quotedClean !== botLidClean) {
                targetJid = quotedParticipant;
            }
        }

        if (!targetJid) {
            return sock.sendMessage(from, {
                text: `💍 *${styleText("SISTEMA DE MATRIMONIOS BDN")}*\n\n` +
                      `Etiqueta, escribe el nombre o responde al mensaje de la persona con la que te quieres casar.\n\n` +
                      `📌 *Comandos:*\n` +
                      `• \`${prefix}marry @usuario\` _(Proponer matrimonio)_\n` +
                      `• \`${prefix}aceptar\` _(Aceptar propuesta)_\n` +
                      `• \`${prefix}rechazar\` _(Rechazar propuesta)_\n` +
                      `• \`${prefix}divorcio\` _(Divorciarte)_`
            }, { quoted: msg });
        }

        const targetClean = getCleanId(targetJid);

        if (targetClean === senderClean) {
            return sock.sendMessage(from, {
                text: `🚬 ${styleText("¿Casarte contigo mismo?")}\nEl narcisismo no cuenta como estado civil.`
            }, { quoted: msg });
        }

        if (targetClean === botCleanId || targetClean === botLidClean) {
            return sock.sendMessage(from, {
                text: `🚬 Estoy casado con el vacío y la violencia, socio. Busca a un humano.`
            }, { quoted: msg });
        }

        if (senderProf.partner) {
            const currentPartnerClean = getCleanId(senderProf.partner);
            return sock.sendMessage(from, {
                text: `🚫 *${styleText("NO SE PERMITE BIGAMIA")}*\nYa estás casado/a con @${currentPartnerClean}. Usa \`${prefix}divorcio\` primero si quieres casarte con alguien más.`,
                mentions: [senderProf.partner]
            }, { quoted: msg });
        }

        const targetProf = getUserProfile(targetJid);
        if (targetProf.partner) {
            const targetPartnerClean = getCleanId(targetProf.partner);
            return sock.sendMessage(from, {
                text: `🚫 *${styleText("YA TIENE PAREJA")}*\n@${targetClean} ya está casado/a con @${targetPartnerClean}. No puedes casarte con alguien casado.`,
                mentions: [targetJid, targetProf.partner]
            }, { quoted: msg });
        }

        if (pendingForSender && pendingForSender.proposerClean === targetClean) {
            const proposerProf = getUserProfile(pendingForSender.proposerJid);
            clearAnyStaleMarriageFor(senderClean);
            clearAnyStaleMarriageFor(targetClean);

            const now = Date.now();
            senderProf.partner = pendingForSender.proposerJid;
            senderProf.marriedSince = now;
            proposerProf.partner = sender;
            proposerProf.marriedSince = now;
            saveProfilesDB();
            global.marriageProposals.delete(senderClean);

            const proposerName = getPreferredName(pendingForSender.proposerJid);
            await sock.sendMessage(from, { react: { text: '💍', key: msg.key } });
            return sock.sendMessage(from, {
                text: `💍 | *${styleText("¡BODA CONSUMADA!")}* | 🥂\n\n` +
                      `👰🤵 *${proposerName}* (@${pendingForSender.proposerClean}) y *${senderName}* (@${senderClean}) ahora están oficialmente casados.\n\n` +
                      `🪪 _Su unión ya quedó grabada en el \`${prefix}perfil\` de ambos._`,
                mentions: [pendingForSender.proposerJid, sender]
            }, { quoted: msg });
        }

        for (const [kTarget, activeProp] of global.marriageProposals.entries()) {
            if (activeProp.proposerClean === senderClean) {
                return sock.sendMessage(from, {
                    text: `⏳ Ya le propusiste matrimonio a @${activeProp.targetClean}. Espera a que acepte, rechace o expire antes de proponerle a alguien más.`,
                    mentions: [activeProp.targetJid]
                }, { quoted: msg });
            }
            if (kTarget === senderClean) {
                return sock.sendMessage(from, {
                    text: `⏳ Tienes una propuesta pendiente de @${activeProp.proposerClean}. Usa \`${prefix}rechazar\` primero si quieres proponerle a otra persona.`,
                    mentions: [activeProp.proposerJid]
                }, { quoted: msg });
            }
            if (kTarget === targetClean || activeProp.proposerClean === targetClean) {
                return sock.sendMessage(from, {
                    text: `⏳ @${targetClean} ya tiene una propuesta de matrimonio activa en este momento. No se pueden registrar dos a la vez.`,
                    mentions: [targetJid]
                }, { quoted: msg });
            }
        }

        global.marriageProposals.set(targetClean, {
            proposerJid: sender,
            proposerClean: senderClean,
            targetJid,
            targetClean,
            chatId: from,
            expiresAt: Date.now() + 5 * 60 * 1000
        });

        const targetName = getPreferredName(targetJid);

        await sock.sendMessage(from, { react: { text: '💐', key: msg.key } });
        await sock.sendMessage(from, {
            text: `💐 | *${styleText("PROPUESTA DE MATRIMONIO")}* | 💍\n\n` +
                  `💌 *${senderName}* (@${senderClean}) le está pidiendo matrimonio a *${targetName}* (@${targetClean}).\n\n` +
                  `👉 @${targetClean}, tienes *5 minutos* para decidir:\n` +
                  `✅ Escribe \`${prefix}aceptar\` (o responde *"acepto"*)\n` +
                  `❌ Escribe \`${prefix}rechazar\` (o responde *"rechazo"*)`,
            mentions: [sender, targetJid]
        }, { quoted: msg });
    }
};

