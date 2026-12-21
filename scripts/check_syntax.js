import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const IGNORE_DIRS = new Set(['node_modules', '.git', 'auth_james_v3', 'tmp', 'temp']);

function collectJsFiles(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
        if (entry.isDirectory()) {
            if (IGNORE_DIRS.has(entry.name)) continue;
            files.push(...collectJsFiles(path.join(dir, entry.name)));
        } else if (entry.name.endsWith('.js')) {
            files.push(path.join(dir, entry.name));
        }
    }
    return files;
}

const files = collectJsFiles(process.cwd());
let errors = 0;

for (const file of files) {
    try {
        execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    } catch (err) {
        errors++;
        console.error(`❌ Error de sintaxis en ${path.relative(process.cwd(), file)}:`);
        console.error(err.stderr?.toString() || err.message);
    }
}

if (errors > 0) {
    console.error(`\nFalló la verificación: ${errors} archivo(s) con errores de ${files.length}.`);
    process.exit(1);
}

console.log(`✅ Verificación OK: ${files.length} archivos JS sin errores de sintaxis.`);
