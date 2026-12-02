import axios from 'axios';

export default {
    name: 'validate',
    alias: ['cc', 'bin', 'check', 'validar'],
    category: 'Herramientas',
    desc: 'Valida matemáticas (Luhn) y busca info del banco (BIN).',

    run: async (sock, msg, args, { styleText, from }) => {

        const rawInput = args.join(" ");
        let numeroLimpio = rawInput;

        if (numeroLimpio.includes('|')) {
            numeroLimpio = numeroLimpio.split('|')[0];
        }

        numeroLimpio = numeroLimpio.replace(/\D/g, '');

        if (numeroLimpio.length > 19) {

            if (numeroLimpio.startsWith('34') || numeroLimpio.startsWith('37')) {
                numeroLimpio = numeroLimpio.substring(0, 15);
            } else {
                numeroLimpio = numeroLimpio.substring(0, 16);
            }
        }

        if (!numeroLimpio || numeroLimpio.length < 13) {
            return sock.sendMessage(from, { text: `⚠️ ${styleText("Datos insuficientes.")}\nDame un número de tarjeta completo.` }, { quoted: msg });
        }

        await sock.sendMessage(from, { react: { text: "🔍", key: msg.key } });

        const validarLuhn = (numero) => {
            let sum = 0;
            let debeDuplicar = false;

            for (let i = numero.length - 1; i >= 0; i--) {
                let digito = parseInt(numero.charAt(i));

                if (debeDuplicar) {
                    digito *= 2;
                    if (digito > 9) digito -= 9;
                }

                sum += digito;
                debeDuplicar = !debeDuplicar;
            }
            return (sum % 10) === 0;
        };

        const esMatematicamenteValida = validarLuhn(numeroLimpio);

        if (!esMatematicamenteValida) {
            return sock.sendMessage(from, {
                text: `❌ *TARJETA FALSA*\n\n` +
                      `El algoritmo de Luhn dice que este número es basura inventada.\n` +
                      `Ni siquiera te molestes en probarla.`
            }, { quoted: msg });
        }

        const bin = numeroLimpio.substring(0, 6);
        let infoExtra = "";
        let tipoTarjeta = "Desconocido";

        try {

            const { data } = await axios.get(`https://lookup.binlist.net/${bin}`, {
                headers: { 'Accept-Version': '3' },
                timeout: 5000
            });

            const banco = data.bank?.name || 'Desconocido';
            const pais = data.country?.name || 'Mundo';
            const emojiPais = data.country?.emoji || '🌍';
            const marca = data.scheme || '?';

            tipoTarjeta = data.type ? data.type.toUpperCase() : 'DESCONOCIDO';

            infoExtra = `🏛️ *Banco:* ${banco}\n` +
                        `🌎 *País:* ${pais} ${emojiPais}\n` +
                        `💳 *Marca:* ${marca.toUpperCase()}\n` +
                        `🏷️ *TIPO:* ${styleText(tipoTarjeta)}`;

        } catch (e) {
            infoExtra = `⚠️ *Info de Banco:* No disponible (API saturada o BIN raro).`;
        }

        const censurada = numeroLimpio.substring(0, 4) + " **** **** " + numeroLimpio.substring(numeroLimpio.length - 4);

        await sock.sendMessage(from, {
            text: `✅ *TARJETA VÁLIDA*\n\n` +
                  `🔢 *Tarjeta:* ${censurada}\n` +
                  `-----------------------------\n` +
                  `${infoExtra}\n` +
                  `-----------------------------\n` +
                  `_Nota: El sistema no la bloqueó, pero revisa el TIPO arriba._`
        }, { quoted: msg });
    }
};
