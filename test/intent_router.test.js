import test from 'node:test';
import assert from 'node:assert/strict';
import {
    extractCoinAmountToken,
    extractTagAllDirective,
    applyIntentFallbacks
} from '../lib/intent_router.js';

test('extractCoinAmountToken parses digits, suffixes, and Spanish words', () => {
    assert.equal(extractCoinAmountToken('dale 500 monedas a @123456'), '500');
    assert.equal(extractCoinAmountToken('dame 2.5 mil monedas'), '2500');
    assert.equal(extractCoinAmountToken('ponme un millon de monedas'), '1000000');
    assert.equal(extractCoinAmountToken('agrega 10k coins'), '10k');
    assert.equal(extractCoinAmountToken('hola como estas'), null);
});

test('extractTagAllDirective detects explicit and natural requests and skips meta questions', () => {
    assert.deepEqual(
        extractTagAllDirective('James #tagall junta a las 9', ['111']),
        { isTagAllRequest: true, message: 'junta a las 9' }
    );
    assert.deepEqual(
        extractTagAllDirective('@111 avisa a todos que ya empezó', ['111']),
        { isTagAllRequest: true, message: 'ya empezó' }
    );
    assert.deepEqual(
        extractTagAllDirective('James cómo funciona tagall?', ['111']),
        { isTagAllRequest: false, message: '' }
    );
    assert.deepEqual(
        extractTagAllDirective('James no les digas a todos nada', ['111']),
        { isTagAllRequest: false, message: '' }
    );
    assert.deepEqual(
        extractTagAllDirective('James diles a todos esto', ['111'], 'Mensaje citado'),
        { isTagAllRequest: true, message: 'Mensaje citado' }
    );
});

test('applyIntentFallbacks routes admin kick/promote/demote when user is admin', () => {
    const kicked = applyIntentFallbacks({
        body: 'James saca a @5219999999999',
        reply: '',
        aiCmdName: '',
        aiArgs: [],
        isGroup: true,
        isAdmin: true,
        esCreador: false,
        otherMentions: ['5219999999999'],
        otherMentionsFull: ['5219999999999@s.whatsapp.net']
    });
    assert.equal(kicked.command, 'kick');
    assert.deepEqual(kicked.args, ['@5219999999999']);

    const nonAdmin = applyIntentFallbacks({
        body: 'James saca a @5219999999999',
        reply: '',
        aiCmdName: '',
        aiArgs: [],
        isGroup: true,
        isAdmin: false,
        esCreador: false,
        otherMentions: ['5219999999999'],
        otherMentionsFull: ['5219999999999@s.whatsapp.net']
    });
    assert.equal(nonAdmin.command, '');
});

test('applyIntentFallbacks routes music, creator addmoney, roulette, sportsbook, and saudio', () => {
    const music = applyIntentFallbacks({
        body: 'James pon la canción de Bohemia Rhapsody',
        reply: '',
        aiCmdName: '',
        aiArgs: [],
        isGroup: true,
        isAdmin: false,
        esCreador: false
    });
    assert.equal(music.command, 'play');
    assert.deepEqual(music.args, ['Bohemia Rhapsody']);

    const addmoney = applyIntentFallbacks({
        body: 'James dame 5000 monedas',
        reply: '',
        aiCmdName: '',
        aiArgs: [],
        isGroup: true,
        isAdmin: false,
        esCreador: true
    });
    assert.equal(addmoney.command, 'addmoney');
    assert.deepEqual(addmoney.args, ['5000']);

    const roulette = applyIntentFallbacks({
        body: 'James apuesta 100 al rojo en la ruleta',
        reply: 'x'.repeat(200),
        aiCmdName: 'apostar',
        aiArgs: ['rojo', '100', 'ruleta'],
        isGroup: true,
        isAdmin: false,
        esCreador: false
    });
    assert.equal(roulette.command, 'ruleta');
    assert.deepEqual(roulette.args, ['rojo', '100']);
    assert.equal(roulette.reply, '');

    const schedule = applyIntentFallbacks({
        body: 'James partidos de la nba',
        reply: '',
        aiCmdName: '',
        aiArgs: [],
        isGroup: true,
        isAdmin: false,
        esCreador: false
    });
    assert.equal(schedule.command, 'apostar');
    assert.deepEqual(schedule.args, ['nba']);

    const saudio = applyIntentFallbacks({
        body: 'James haz un sticker con audio de esto',
        reply: '',
        aiCmdName: 'sticker',
        aiArgs: [],
        isGroup: true,
        isAdmin: false,
        esCreador: false
    });
    assert.equal(saudio.command, 'saudio');
});
