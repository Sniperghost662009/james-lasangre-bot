import { downloadContentFromMessage } from '@whiskeysockets/baileys';
import { fal } from '@fal-ai/client';

export default {
    name: 'editar',
    category: 'Herramientas',
    desc: 'Permite que la IA altere la triste realidad de una imagen.',
    description: 'Permite que la IA altere la triste realidad de una imagen.',

    run: async (sock, msg, args, { from, sender, styleText }) => {
        const prompt = args.join(' ').trim();

        if (!prompt) {
            await sock.sendMessage(from, { text: `Típico. Quieres que edite algo pero no me dices qué. Usa el comando y añade un texto. Ejemplo: ${styleText('/editar haz que todo arda')}` }, { quoted: msg });
            return;
        }

        const isImage = msg.message?.imageMessage;
        const isQuotedImage = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage?.imageMessage;
        const imageMessage = isImage || isQuotedImage;

        if (!imageMessage) {
            await sock.sendMessage(from, { text: 'Necesito una imagen física. Aún no puedo editar el vacío de tu existencia.' }, { quoted: msg });
            return;
        }

        try {
            await sock.sendMessage(from, { text: styleText('Creando... Si esto falla, culpa a tu internet o a Meta.') }, { quoted: msg });

            const stream = await downloadContentFromMessage(imageMessage, 'image');
            let buffer = Buffer.from([]);
            for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);

            const imageUrl = await fal.storage.upload(buffer);

            const result = await fal.subscribe("fal-ai/flux/dev/image-to-image", {
                input: {
                    prompt: prompt,
                    image_url: imageUrl,
                    strength: 0.75,

                },
                logs: true,
                onQueueUpdate: (update) => {
                    if (update.status === "IN_PROGRESS") {

                    }
                },
            });

            if (result.data && result.data.images && result.data.images.length > 0) {
                const finalImageUrl = result.data.images[0].url;
                await sock.sendMessage(from, {
                    image: { url: finalImageUrl },
                    caption: `Aquí tienes. Espero que estés satisfecho con lo que has creado.`
                }, { quoted: msg });
            } else {
                throw new Error("No funcionó.");
            }

        } catch (error) {
            console.error('Error en el comando editar:', error);
            await sock.sendMessage(from, { text: `Todo se fue al demonio: ${error.message}` }, { quoted: msg });
        }
    }
};
