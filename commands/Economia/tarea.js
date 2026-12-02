import { loadEconomyDB, saveEconomyDB, getUserEconomy, formatCooldown } from '../../lib/economy.js';

const TAREAS_RANDOM = [
    "Limpiaste popó de un baño público con un cepillo de dientes usado",
    "Destapaste la cañería de una taquería de mala muerte con la mano",
    "Le lavaste el carro al nuevo novio de tu ex bajo el sol",
    "Fuiste sujeto de pruebas para un laxante experimental caducado",
    "Vendiste fotos de tus patas llenas de callos a un viejito en internet",
    "Recogiste colillas de cigarro afuera de una cantina toda la madrugada",
    "Te disfrazaste de botarga del Dr. Simi a 40 grados a la sombra",
    "Bañaste a 12 perros callejeros llenos de garrapatas",
    "Limpiaste el vómito de un borracho en el asiento trasero de un taxi",
    "Sacaste la basura acumulada de 3 semanas de tu vecino el acumulador",
    "Cuidaste al niño insoportable de tu tía que te pateó las espinillas 2 horas",
    "Vendiste chicles derretidos en el semáforo haciendo malabares con limones",
    "Raspaste chicles pegados debajo de las bancas de una secundaria pública",
    "Le hiciste la tarea a un niño de primaria y aun así reprobó, pero te pagó",
    "Fingiste ser el novio/a de alguien igual de desesperado en una cena familiar",
    "Cargaste bultos de cemento en la obra mientras el maestro albañil se reía de ti",
    "Barriste pelos del suelo de una barbería de barrio durante todo el turno",
    "Pelaste 40 kilos de cebolla en una fonda hasta quedar ciego de tanto llorar",
    "Le espantaste las moscas al puesto de carnitas con una bolsa de plástico",
    "Buscaste monedas perdidas entre los cojines mugrientos del transporte público",
    "Te dejaste cortar el pelo por un aprendiz ciego para su examen práctico",
    "Limpiaste las jaulas de los changos del zoológico después de que comieron papaya",
    "Repartiste volantes de un prostíbulo barato vestido de cupido",
    "Lavaste ollas llenas de cochambre quemado en la cocina de un penal",
    "Le diste masaje en los pies a una señora con hongos en las uñas",
    "Sacaste pelotas de golf del pantano lleno de sanguijuelas",
    "Probaste comida para perro para verificar el control de calidad de la fábrica",
    "Pintaste la barda de tu colonia y un perro te orinó la cubeta de pintura",
    "Desenredaste 500 metros de luces navideñas oxidadas en una bodega",
    "Atrapaste ratas con las manos en el sótano de una carnicería"
];

export default {
    name: 'tarea',
    alias: ['work', 'chamba', 'trabajar', 'chambear', 'currar'],
    category: 'Economia',
    desc: 'Realiza una tarea humillante cada 5 minutos para ganar monedas virtuales.',

    run: async (sock, msg, args, { sender, from, styleText }) => {
        const db = loadEconomyDB();
        const user = getUserEconomy(db, sender);

        const COOLDOWN_MS = 5 * 60 * 1000;
        const now = Date.now();
        const elapsed = now - (user.lastTarea || 0);

        if (elapsed < COOLDOWN_MS) {
            const restante = COOLDOWN_MS - elapsed;
            return sock.sendMessage(from, {
                text: `⏳ *${styleText("DESCANSA LA ESPALDA")}*\n` +
                      `Todavía hueles a tu última chamba, @${user.cleanId}.\n` +
                      `Vuelve a usar \`#tarea\` en: *${formatCooldown(restante)}*`,
                mentions: [sender]
            }, { quoted: msg });
        }

        const ganancia = Math.floor(Math.random() * (1800 - 300 + 1)) + 300;
        const tareaTexto = TAREAS_RANDOM[Math.floor(Math.random() * TAREAS_RANDOM.length)];

        user.coins += ganancia;
        user.lastTarea = now;
        user.tasksDone = (user.tasksDone || 0) + 1;
        saveEconomyDB(db);

        await sock.sendMessage(from, { react: { text: '🪙', key: msg.key } });

        const respuesta =
            `🧹 | *${styleText("TAREA COMPLETADA")}* | 🪙\n\n` +
            `📋 ${tareaTexto} y recibiste *+${ganancia.toLocaleString('en-US')} monedas*.\n\n` +
            `💰 *Tu saldo actual:* ${user.coins.toLocaleString('en-US')} monedas\n` +
            `_Vuelve en 5 minutos por más explotación laboral._`;

        await sock.sendMessage(from, {
            text: respuesta,
            mentions: [sender]
        }, { quoted: msg });
    }
};

