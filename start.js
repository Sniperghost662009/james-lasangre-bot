import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function start() {
    console.log('--- 🧬 INICIANDO ARQUITECTURA ESM 🧬 ---');
    const args = ['--use-system-ca', path.join(__dirname, 'index.js'), ...process.argv.slice(2)];
    const child = spawn(process.argv[0], args, { stdio: ['inherit', 'inherit', 'inherit', 'ipc'] });

    child.on('close', (code) => {
        console.log(`[SISTEMA] El proceso murió con código: ${code}`);
        if (code === 0) return;
        setTimeout(() => start(), 3000);
    });
}

start();
