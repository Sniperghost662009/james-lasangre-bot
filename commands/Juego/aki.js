import fs from 'fs';
import path from 'path';

const dbPath = path.join(process.cwd(), 'akinator_db.json');
let akiDb = {};

try {
    if (fs.existsSync(dbPath)) {
        akiDb = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    } else {
        akiDb = {
            "1": { "type": "question", "text": "¿Es un ser humano real?", "yes": "2", "no": "3" },
            "2": { "type": "question", "text": "¿Es miembro del grupo BDN?", "yes": "bdn_1", "no": "famosos_1" },
            "3": { "type": "question", "text": "¿Es de un videojuego?", "yes": "juegos_1", "no": "ficcion_1" },
            "bdn_1": { "type": "question", "text": "¿Es el mismísimo creador supremo del bot?", "yes": "snipe", "no": "bdn_2" },
            "bdn_2": { "type": "question", "text": "¿Chambea?", "yes": "bdn_3", "no": "bdn_4" },
            "bdn_3": { "type": "question", "text": "¿Es chad?", "yes": "jairo", "no": "absalon" },
            "bdn_4": { "type": "question", "text": "¿Es literalmente un NPC olvidable en tu vida?", "yes": "hermis", "no": "francis" },
            "famosos_1": { "type": "question", "text": "¿Es mujer?", "yes": "fam_m_1", "no": "fam_h_1" },
            "fam_m_1": { "type": "question", "text": "¿Es pintora uniceja?", "yes": "frida_kahlo", "no": "taylor_swift" },
            "fam_h_1": { "type": "question", "text": "¿Es deportista?", "yes": "fam_h_2", "no": "fam_h_3" },
            "fam_h_2": { "type": "question", "text": "¿Es futbolista?", "yes": "lionel_messi", "no": "muhammad_ali" },
            "fam_h_3": { "type": "question", "text": "¿Es un científico?", "yes": "einstein", "no": "barack_obama" },
            "juegos_1": { "type": "question", "text": "¿Usa armadura verde y es sobreexplotado por Microsoft?", "yes": "master_chief", "no": "juegos_2" },
            "juegos_2": { "type": "question", "text": "¿Es de Nintendo?", "yes": "mario", "no": "kratos" },
            "ficcion_1": { "type": "question", "text": "¿Es de un anime?", "yes": "goku", "no": "ficcion_2" },
            "ficcion_2": { "type": "question", "text": "¿Es un huérfano disfrazado de murciélago?", "yes": "batman", "no": "darth_vader" },
            "einstein": { "type": "guess", "name": "Albert Einstein", "desc": "Físico teórico, definitivamente más listo que tú." },
            "mario": { "type": "guess", "name": "Mario", "desc": "Plomero italiano genérico." },
            "master_chief": { "type": "guess", "name": "Master Chief", "desc": "Un tipo verde que no habla mucho." },
            "frida_kahlo": { "type": "guess", "name": "Frida Kahlo", "desc": "Pintora mexicana famosa por sus autorretratos." },
            "taylor_swift": { "type": "guess", "name": "Taylor Swift", "desc": "Cantautora internacional." },
            "lionel_messi": { "type": "guess", "name": "Lionel Messi", "desc": "Futbolista argentino." },
            "muhammad_ali": { "type": "guess", "name": "Muhammad Ali", "desc": "Legendario boxeador." },
            "barack_obama": { "type": "guess", "name": "Barack Obama", "desc": "Ex presidente de los Estados Unidos." },
            "kratos": { "type": "guess", "name": "Kratos", "desc": "Dios de la guerra gritón." },
            "goku": { "type": "guess", "name": "Goku", "desc": "Saiyajin que revive cada cinco minutos." },
            "batman": { "type": "guess", "name": "Batman", "desc": "Héroe con complejo de salvador." },
            "darth_vader": { "type": "guess", "name": "Darth Vader", "desc": "Padre ausente con asma severo." },
            "jairo": { "type": "guess", "name": "Jairo", "desc": "Añadido por un usuario irrelevante." },
            "absalon": { "type": "guess", "name": "Absalón", "desc": "Un tipo que definitivamente no es el creador." },
            "snipe": { "type": "guess", "name": "Snipe (Ghost Sniper)", "desc": "El mismísimo creador. Arrodíllense ante el código." },
            "hermis": { "type": "guess", "name": "Hermis", "desc": "Otro miembro olvidable de BDN." },
            "francis": { "type": "guess", "name": "Francis", "desc": "Relleno para que el árbol no colapse." }
        };
        fs.writeFileSync(dbPath, JSON.stringify(akiDb, null, 2));
    }
} catch (e) {
    console.error("Error cargando DB inicial:", e);
}

const saveAkiDb = async () => {
    try {
        await fs.promises.writeFile(dbPath, JSON.stringify(akiDb, null, 2));
    } catch (e) {
        console.error("Error al guardar la consciencia de James:", e);
    }
};

global.akiLocalSessions = global.akiLocalSessions || {};

export default {
    name: 'akinator',
    alias: ['aki'],
    category: 'Juego',
    desc: 'Juega una copia de Akinator.',
    run: async (sock, msg, args, { sender, from, styleText, prefix, esCreador }) => {
        const sessionKey = `${from}-${sender}`;
        const input = args.join(' ').trim();

        if (input.toLowerCase() === 'salir' || input.toLowerCase() === 'end') {
            delete global.akiLocalSessions[sessionKey];
            return sock.sendMessage(from, { text: styleText('Partida abortada. Qué pérdida de ciclos de procesamiento.') }, { quoted: msg });
        }

        if (global.akiLocalSessions[sessionKey]) {
            const session = global.akiLocalSessions[sessionKey];
            const node = akiDb[session.currentNode];
            const answer = input.toLowerCase();

            if (session.state === 'playing') {
                if (node.type === 'question') {
                    if (!['1', 'si', 'sí', '2', 'no'].includes(answer)) {
                        return sock.sendMessage(from, { text: `Usa:\n*${prefix}aki 1* (Sí)\n*${prefix}aki 2* (No)\nO *${prefix}aki salir*.` }, { quoted: msg });
                    }

                    const isYes = ['1', 'si', 'sí'].includes(answer);
                    const nextNodeId = isYes ? node.yes : node.no;
                    session.currentNode = nextNodeId;
                    const nextNode = akiDb[nextNodeId];

                    if (nextNode.type === 'guess') {
                        session.state = 'verifying_guess';
                        return sock.sendMessage(from, {
                            text: styleText(`Mi algoritmo rudimentario dice que es:\n\n*${nextNode.name}*\n_${nextNode.desc}_\n\n¿Acerté?\n1. Sí\n2. No\n(Responde con *${prefix}aki 1* o *${prefix}aki 2*)`)
                        }, { quoted: msg });
                    } else {
                        return sock.sendMessage(from, { text: styleText(`*${nextNode.text}*\n\n1. Sí\n2. No`) }, { quoted: msg });
                    }
                }
            }

            else if (session.state === 'verifying_guess') {
                if (['1', 'si', 'sí'].includes(answer)) {
                    delete global.akiLocalSessions[sessionKey];
                    return sock.sendMessage(from, { text: styleText('Gané. Tu previsibilidad me aburre. Adiós.') }, { quoted: msg });
                } else if (['2', 'no'].includes(answer)) {
                    if (!esCreador) {
                        delete global.akiLocalSessions[sessionKey];
                        return sock.sendMessage(from, {
                            text: styleText('Me equivoqué. Y como no confío en el criterio de un simple mortal para alterar mi código fuente, aquí termina el juego. Llora en silencio.')
                        }, { quoted: msg });
                    }
                    session.state = 'learning_name';
                    return sock.sendMessage(from, { text: styleText('Ugh, me equivoqué. Ilumíname, creador. ¿En quién diablos estabas pensando? (Escribe su nombre con *!aki [Nombre]*)') }, { quoted: msg });
                } else {
                    return sock.sendMessage(from, { text: styleText('Es un simple Sí o No (1 o 2).') }, { quoted: msg });
                }
            }

            else if (session.state === 'learning_name') {
                if (!input) return sock.sendMessage(from, { text: styleText('Escribe un nombre, no me envíes vacíos existenciales.') }, { quoted: msg });
                session.newName = input;
                session.state = 'learning_question';
                return sock.sendMessage(from, {
                    text: styleText(`Entendido, *${session.newName}*. Ahora, escribe una pregunta de Sí/No que diferencie a *${session.newName}* de *${node.name}*.\nEjemplo: *${prefix}aki ¿Usa sombrero?*`)
                }, { quoted: msg });
            }

            else if (session.state === 'learning_question') {
                if (!input) return sock.sendMessage(from, { text: styleText('Necesito una pregunta.') }, { quoted: msg });
                session.newQuestion = input.endsWith('?') ? input : input + '?';
                session.state = 'learning_answer';
                return sock.sendMessage(from, {
                    text: styleText(`Perfecto. Y para *${session.newName}*, ¿la respuesta a "${session.newQuestion}" es Sí (1) o No (2)?\nResponde con *${prefix}aki 1* o *${prefix}aki 2*`)
                }, { quoted: msg });
            }

            else if (session.state === 'learning_answer') {
                if (!['1', 'si', 'sí', '2', 'no'].includes(answer)) {
                    return sock.sendMessage(from, { text: styleText('1 para Sí, 2 para No.') }, { quoted: msg });
                }

                const isYesForNew = ['1', 'si', 'sí'].includes(answer);

                const oldGuessCopy = { ...akiDb[session.currentNode] };
                const newGuess = { type: "guess", name: session.newName, desc: "Añadido por la autoridad suprema." };

                const idForOld = Date.now().toString();
                const idForNew = (Date.now() + 1).toString();

                akiDb[idForOld] = oldGuessCopy;
                akiDb[idForNew] = newGuess;

                akiDb[session.currentNode] = {
                    type: "question",
                    text: session.newQuestion,
                    yes: isYesForNew ? idForNew : idForOld,
                    no: isYesForNew ? idForOld : idForNew
                };

                saveAkiDb();
                delete global.akiLocalSessions[sessionKey];

                return sock.sendMessage(from, { text: styleText('Base de datos actualizada. Al menos tus aportes tienen un mínimo de coherencia estructural.') }, { quoted: msg });
            }

            return;
        }

        global.akiLocalSessions[sessionKey] = { state: 'playing', currentNode: "1" };
        const firstNode = akiDb["1"];

        return sock.sendMessage(from, {
            text: styleText(`Iniciando interrogatorio local.\n\n*${firstNode.text}*\n\n1. Sí\n2. No\n\n(Responde con *${prefix}aki 1* o *${prefix}aki 2*)`)
        }, { quoted: msg });
    }
};
