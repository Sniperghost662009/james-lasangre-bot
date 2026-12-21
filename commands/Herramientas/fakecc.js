export default {
    name: 'fakecc',
    alias: ['gencc', 'generar', 'testcc'],
    category: 'Herramientas',
    desc: 'Genera una tarjeta falsa válida (Luhn) para pruebas.',

    run: async (sock, msg, args, { styleText, from }) => {

        if (!args[0]) {
            const tutorial = `⚠️ ${styleText("Falta el BIN, genio.")}\n\n` +
                             `No puedo sacar números de la nada. Necesitas darme al menos los primeros dígitos (BIN) de un banco.\n\n` +
                             `🧠 *¿Cómo funciona esta magia oscura?*\n` +
                             `El bot toma tu BIN, rellena los espacios vacíos con números aleatorios y calcula el último dígito usando el *Algoritmo de Luhn* (Módulo 10). Esta fórmula matemática inversa garantiza que la tarjeta parezca real y pase las validaciones básicas de cualquier pasarela de pago antes de que revisen los fondos.\n\n` +
                             `🛠️ *Formatos de uso:*\n` +
                             `1️⃣ *Solo BIN:* \`#fakecc 450012\`\n` +
                             `2️⃣ *BIN + Mes + Año + Cantidad:*\n` +
                             `\`#fakecc 450012 11 2028 5\`\n` +
                             `_(Usa la letra 'x' si quieres que el mes o el año sean aleatorios. Máximo 20 tarjetas a la vez)._`;

            return sock.sendMessage(from, { text: tutorial }, { quoted: msg });
        }

        const input = args.join(" ").replace(/\|/g, ' ').split(/\s+/).filter(Boolean);
        const prefix = input[0].replace(/\D/g, '');

        let mesInput = (input[1] && !['rnd', 'x', 'rndm'].includes(input[1].toLowerCase())) ? input[1].replace(/\D/g, '') : null;
        let anioInput = (input[2] && !['rnd', 'x', 'rndm'].includes(input[2].toLowerCase())) ? input[2].replace(/\D/g, '') : null;
        let cantidad = input[3] ? parseInt(input[3].replace(/\D/g, '')) : 1;

        if (isNaN(cantidad) || cantidad < 1) cantidad = 1;
        if (cantidad > 20) cantidad = 20;

        const length = 16;

        if (prefix.length >= length) {
            return sock.sendMessage(from, { text: `⚠️ ${styleText("Error:")} El bin ya es tan largo como la tarjeta. Dame espacio para trabajar.` }, { quoted: msg });
        }

        const calcularCheckDigit = (numeroParcial) => {
            let sum = 0;
            let debeDuplicar = true;
            for (let i = numeroParcial.length - 1; i >= 0; i--) {
                let digito = parseInt(numeroParcial.charAt(i));
                if (debeDuplicar) {
                    digito *= 2;
                    if (digito > 9) digito -= 9;
                }
                sum += digito;
                debeDuplicar = !debeDuplicar;
            }
            return (10 - (sum % 10)) % 10;
        };

        let resultados = [];

        for (let i = 0; i < cantidad; i++) {
            let ccNumber = prefix;
            while (ccNumber.length < (length - 1)) {
                ccNumber += Math.floor(Math.random() * 10);
            }

            const checkDigit = calcularCheckDigit(ccNumber);
            const fullCard = ccNumber + checkDigit;

            let mes = mesInput;
            if (!mes || parseInt(mes) < 1 || parseInt(mes) > 12) {
                mes = String(Math.floor(Math.random() * 12) + 1).padStart(2, '0');
            } else {
                mes = mes.padStart(2, '0');
            }

            let anio = anioInput;
            if (!anio) {
                anio = String(Math.floor(Math.random() * 5) + 2025);
            } else if (anio.length === 2) {
                anio = "20" + anio;
            }

            const cvv = String(Math.floor(Math.random() * 900) + 100);

            resultados.push({ fullCard, mes, anio, cvv });
        }

        let mensajeFinal = `🃏 *Generador de Tarjetas*\n\n`;

        if (cantidad === 1) {
            mensajeFinal += `🔢 *CC:* \`${resultados[0].fullCard}\`\n` +
                            `📅 *Exp:* ${resultados[0].mes}/${resultados[0].anio}\n` +
                            `🔒 *CVV:* ${resultados[0].cvv}\n\n`;
        } else {

            resultados.forEach((r, index) => {
                mensajeFinal += `💳 *Opción ${index + 1}:*\n`;
                mensajeFinal += `\`${r.fullCard}|${r.mes}|${r.anio}|${r.cvv}\`\n\n`;
            });
        }

        mensajeFinal += `🛠️ *Uso:* Copia el número y usa \`#validate\` para probar tu filtro.\n` +
                        `_Advertencia: Esto no es 100% funcional. No intentes pagar Netflix con esto._`;

        await sock.sendMessage(from, { text: mensajeFinal }, { quoted: msg });
    }
};
