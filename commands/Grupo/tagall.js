import { getCleanId, resolveParticipantMatch } from '../../lib/profiles.js';

export default {
    name: 'tagall',
    alias: ['todos', 'everyone', 'aviso', 'notificar', 'invocar'],
    category: 'Grupo',
    desc: 'Invoca a todas las almas en pena del grupo (Admins y Creador).',

    run: async (sock, msg, args, { isGroup, isAdmin: handlerIsAdmin, esCreador, groupMetadata: cachedMetadata, from }) => {

        if (!isGroup) return sock.sendMessage(from, { text: global.msg.group }, { quoted: msg });

        let groupMetadata = cachedMetadata;
        if (!groupMetadata) {
            try {
                groupMetadata = await sock.groupMetadata(from);
            } catch (error) {

                return sock.sendMessage(from, { text: '❌ Error: El servidor rechazó la solicitud. WhatsApp está lento o no hay permisos.' }, { quoted: msg });
            }
        }

        if (!groupMetadata) {
            return sock.sendMessage(from, { text: '❌ Error: No pude obtener los metadatos del grupo. Solo hay vacío.' }, { quoted: msg });
        }

        const sender = msg.key.participant || msg.participant || from;
        const senderNumber = getCleanId(sender) || sender.split('@')[0].split(':')[0];

        const groupAdmins = (groupMetadata.participants || []).filter(p => p.admin === 'admin' || p.admin === 'superadmin' || Boolean(p.admin));
        const isAdmin = Boolean(handlerIsAdmin) || Boolean(resolveParticipantMatch(sender, groupAdmins));

        const isOwner = Boolean(esCreador) || (Array.isArray(global.owner) && global.owner.some(owner => getCleanId(owner?.[0]) === senderNumber));

        if (!isAdmin && !isOwner) {
            return sock.sendMessage(from, {
                text: `❌ *ACCESO DENEGADO*\n\n${global.msg.admin}\nID: \`${senderNumber}\``
            }, { quoted: msg });
        }

        const participants = groupMetadata.participants || [];
        const mentions = [...new Set(participants.map(u => u.id).filter(Boolean))];
        const textoUsuario = (Array.isArray(args) ? args : [args]).join(' ').trim() || '¡Atención!';

        await sock.sendMessage(from, {
            text: textoUsuario,
            mentions
        }, { quoted: msg });
    }
};
