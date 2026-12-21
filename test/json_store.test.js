import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { writeJsonAtomic, readJsonSafe } from '../lib/json_store.js';

test('writeJsonAtomic writes valid JSON without leaving temp files', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'james-bot-test-'));
    const filePath = path.join(tmpDir, 'state.json');

    try {
        const payload = { botName: 'James', coins: 1234, nested: { ok: true } };
        writeJsonAtomic(filePath, payload);

        const entries = fs.readdirSync(tmpDir);
        assert.deepEqual(entries, ['state.json']);
        assert.deepEqual(readJsonSafe(filePath, {}), payload);
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

test('readJsonSafe returns fallback on missing or corrupt JSON', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'james-bot-test-'));
    const missingPath = path.join(tmpDir, 'missing.json');
    const corruptPath = path.join(tmpDir, 'corrupt.json');

    try {
        assert.deepEqual(readJsonSafe(missingPath, { fallback: true }), { fallback: true });

        fs.writeFileSync(corruptPath, '{ not valid json', 'utf-8');
        assert.deepEqual(readJsonSafe(corruptPath, { recovered: true }), { recovered: true });
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});
