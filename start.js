import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MAX_RAPID_CRASHES = 5;
const RAPID_CRASH_WINDOW_MS = 30_000;

let activeChild = null;
let rapidCrashes = 0;
let lastStartAt = 0;
let shuttingDown = false;

function shutdown(signal) {
    shuttingDown = true;
    if (activeChild && !activeChild.killed) {
        activeChild.kill(signal);
    }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

function start() {
    console.log('--- 🧬 INICIANDO ARQUITECTURA ESM 🧬 ---');
    lastStartAt = Date.now();
    const args = ['--use-system-ca', path.join(__dirname, 'index.js'), ...process.argv.slice(2)];
    const child = spawn(process.argv[0], args, { stdio: ['inherit', 'inherit', 'inherit', 'ipc'] });
    activeChild = child;

    child.on('close', (code) => {
        activeChild = null;
        console.log(`[SISTEMA] El proceso murió con código: ${code}`);
        if (shuttingDown || code === 0) return;

        const ranForMs = Date.now() - lastStartAt;
        if (ranForMs < RAPID_CRASH_WINDOW_MS) {
            rapidCrashes++;
        } else {
            rapidCrashes = 0;
        }

        if (rapidCrashes >= MAX_RAPID_CRASHES) {
            console.error(`[SISTEMA] Demasiados fallos consecutivos (${rapidCrashes}). Deteniendo reinicio automático.`);
            process.exit(code || 1);
        }

        const delayMs = Math.min(30_000, 3000 * (2 ** Math.max(0, rapidCrashes - 1)));
        console.log(`[SISTEMA] Reiniciando en ${Math.round(delayMs / 1000)}s...`);
        setTimeout(() => start(), delayMs);
    });
}

start();
