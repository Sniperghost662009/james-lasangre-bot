import test from 'node:test';
import assert from 'node:assert/strict';
import {
    formatCoins,
    normalizeCoinTokens,
    parseBetAmountToken,
    getUserEconomy,
    formatCooldown
} from '../lib/economy.js';

test('formatCoins formats integer values with commas', () => {
    assert.equal(formatCoins(0), '0');
    assert.equal(formatCoins(12345.4), '12,345');
    assert.equal(formatCoins('not-a-number'), '0');
});

test('normalizeCoinTokens normalizes verbal and scaled amounts', () => {
    assert.deepEqual(normalizeCoinTokens(['rojo', '500', 'monedas']), ['rojo', '500$']);
    assert.deepEqual(normalizeCoinTokens(['2', 'mil', 'coins']), ['2000$', 'coins']);
    assert.deepEqual(normalizeCoinTokens(['medio', 'millón']), ['500000$']);
    assert.deepEqual(normalizeCoinTokens(['quinientos']), ['500$']);
});

test('parseBetAmountToken supports all/half/k/m and rejects invalid values', () => {
    assert.equal(parseBetAmountToken('todo', 1500), 1500);
    assert.equal(parseBetAmountToken('mitad', 1501), 750);
    assert.equal(parseBetAmountToken('2.5k', 5000), 2500);
    assert.equal(parseBetAmountToken('1m', 2_000_000), 1_000_000);
    assert.equal(parseBetAmountToken('abc', 1000), null);
    assert.equal(parseBetAmountToken('0', 1000), null);
});

test('getUserEconomy initializes missing users and migrates legacy balance field', () => {
    const db = {
        '5219999999999@s.whatsapp.net': { balance: 750, streak: 3 }
    };
    const migrated = getUserEconomy(db, '5219999999999@s.whatsapp.net');
    assert.equal(migrated.coins, 750);
    assert.equal(migrated.streak, 3);
    assert.equal(db['5219999999999@s.whatsapp.net'], undefined);

    const fresh = getUserEconomy(db, '12345@lid');
    assert.equal(fresh.coins, 0);
    assert.equal(fresh.cleanId, '12345');
});

test('formatCooldown formats seconds, minutes, and hours', () => {
    assert.equal(formatCooldown(500), '1s');
    assert.equal(formatCooldown(65_000), '1m 5s');
    assert.equal(formatCooldown(3_661_000), '1h 1m 1s');
});
