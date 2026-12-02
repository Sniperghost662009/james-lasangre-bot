import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

console.log('📍 Directorio actual de ejecución:', process.cwd());
const directory = path.join(process.cwd(), 'files');
console.log('📂 Buscando carpeta objetivo en:', directory);

const convertImages = async () => {
    console.log('🔥 Iniciando script de diagnóstico y conversión...');

    if (!fs.existsSync(directory)) {
        console.error('❌ ERROR CRÍTICO: La carpeta "files" NO EXISTE en esa ruta.');
        console.error('   -> Solución: Crea la carpeta o ejecuta este script desde la raíz del proyecto.');
        return;
    }

    const files = fs.readdirSync(directory);

    if (files.length === 0) {
        console.log('⚠️ La carpeta "files" existe, pero está VACÍA. Es como mi alma.');
        return;
    }

    console.log(`👀 Se encontraron ${files.length} elementos. Analizando uno por uno...`);

    let count = 0;

    for (const file of files) {
        const fullPath = path.join(directory, file);
        const stats = fs.statSync(fullPath);

        if (stats.isDirectory()) {
            console.log(`⏭️ Saltando carpeta: ${file} (El script actual no entra a subcarpetas)`);
            continue;
        }

        if (!file.match(/\.(jpg|jpeg|png)$/i)) {
            console.log(`💤 Ignorando archivo no apto: ${file}`);
            continue;
        }

        console.log(`⚙️ Procesando: ${file}...`);
        const outputPath = path.join(directory, file.replace(/\.(jpg|jpeg|png)$/i, '.webp'));

        try {
            await sharp(fullPath)
                .webp({ quality: 75 })
                .toFile(outputPath);

            fs.unlinkSync(fullPath);
            console.log(`✅ ¡ÉXITO! ${file} convertido a WebP.`);
            count++;
        } catch (e) {
            console.error(`❌ Error convirtiendo ${file}:`, e.message);
        }
    }

    if (count === 0) {
        console.log('⚠️ El script terminó pero NO convirtió nada. ¿Quizás ya eran todos .webp?');
    } else {
        console.log(`💀 Fin del trabajo. ${count} imágenes optimizadas.`);
    }
};

convertImages().catch(e => console.error("💥 Error fatal al ejecutar la función:", e));
