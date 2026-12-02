import assert from 'node:assert/strict';
import test from 'node:test';
import { loadEngine } from './loadEngine.mjs';

const {
    DEFAULT_HOUSE_RULES, HOUSE_RULE_PRESETS, findPreset, normalizeHouseRules, rulesEqual,
    reshuffleThreshold, blackjackProfit, doubleAllowedOnTotal,
} = await loadEngine('rules');

test('rulesEqual ignores float noise in penetration but catches real differences', () => {
    assert.ok(rulesEqual(DEFAULT_HOUSE_RULES, { ...DEFAULT_HOUSE_RULES, penetration: 0.7500000001 }));
    assert.ok(!rulesEqual(DEFAULT_HOUSE_RULES, { ...DEFAULT_HOUSE_RULES, penetration: 0.7 }));
    assert.ok(!rulesEqual(DEFAULT_HOUSE_RULES, { ...DEFAULT_HOUSE_RULES, dealerHitsSoft17: true }));
    assert.ok(!rulesEqual(DEFAULT_HOUSE_RULES, { ...DEFAULT_HOUSE_RULES, blackjackPayout: '6:5' }));
    assert.ok(!rulesEqual(DEFAULT_HOUSE_RULES, { ...DEFAULT_HOUSE_RULES, doubleOn: '9-11' }));
});

test('every preset is a valid, distinct rule set with a unique id', () => {
    const ids = new Set(HOUSE_RULE_PRESETS.map((p) => p.id));
    assert.equal(ids.size, HOUSE_RULE_PRESETS.length);
    for (const preset of HOUSE_RULE_PRESETS) {
        // Survives a save/load round trip unchanged
        assert.deepEqual(normalizeHouseRules(JSON.parse(JSON.stringify(preset.rules))), preset.rules);
        // Matches itself and no other preset
        assert.equal(findPreset(preset.rules), preset);
    }
});

test('the defaults match a preset, and tweaked rules are custom', () => {
    assert.ok(findPreset(DEFAULT_HOUSE_RULES));
    assert.equal(findPreset({ ...DEFAULT_HOUSE_RULES, penetration: 0.55 }), undefined);
});

test('normalizeHouseRules falls back to the defaults for anything that is not an object', () => {
    for (const raw of [null, undefined, 'vegas', 6, true]) {
        assert.deepEqual(normalizeHouseRules(raw), DEFAULT_HOUSE_RULES);
    }
    assert.deepEqual(normalizeHouseRules({}), DEFAULT_HOUSE_RULES);
});

test('normalizeHouseRules replaces each invalid field with its default', () => {
    const rules = normalizeHouseRules({
        numDecks: 3,
        penetration: '0.6',
        dealerHitsSoft17: 'yes',
        blackjackPayout: '2:1',
        dealerPeeks: 1,
        doubleOn: '8-11',
    });
    assert.deepEqual(rules, DEFAULT_HOUSE_RULES);
    assert.equal(normalizeHouseRules({ numDecks: '2' }).numDecks, DEFAULT_HOUSE_RULES.numDecks);
});

test('normalizeHouseRules keeps penetration only inside 50%-80%', () => {
    const penetration = (value) => normalizeHouseRules({ penetration: value }).penetration;
    assert.equal(penetration(0.5), 0.5);
    assert.equal(penetration(0.8), 0.8);
    assert.equal(penetration(0.65), 0.65);
    assert.equal(penetration(0.49), DEFAULT_HOUSE_RULES.penetration);
    assert.equal(penetration(0.81), DEFAULT_HOUSE_RULES.penetration);
    assert.equal(penetration(NaN), DEFAULT_HOUSE_RULES.penetration);
});

test('an old save with only decks and penetration keeps them and gets the new defaults', () => {
    assert.deepEqual(
        normalizeHouseRules({ numDecks: 2, penetration: 0.6 }),
        { ...DEFAULT_HOUSE_RULES, numDecks: 2, penetration: 0.6 },
    );
});

test('reshuffleThreshold is the cards left at the cut card, at least 20', () => {
    assert.equal(reshuffleThreshold(DEFAULT_HOUSE_RULES), 78); // 6 decks at 75%
    assert.equal(reshuffleThreshold({ ...DEFAULT_HOUSE_RULES, numDecks: 8, penetration: 0.5 }), 208);
    assert.equal(reshuffleThreshold({ ...DEFAULT_HOUSE_RULES, numDecks: 2, penetration: 0.65 }), 36);
    // A single deck at 80% would leave 10 cards, so the minimum of 20 applies
    assert.equal(reshuffleThreshold({ ...DEFAULT_HOUSE_RULES, numDecks: 1, penetration: 0.8 }), 20);
});

test('blackjackProfit rounds down to whole chips', () => {
    assert.equal(blackjackProfit(25, '3:2'), 37);
    assert.equal(blackjackProfit(5, '3:2'), 7);
    assert.equal(blackjackProfit(1, '3:2'), 1);
    assert.equal(blackjackProfit(10, '6:5'), 12);
    assert.equal(blackjackProfit(5, '6:5'), 6);
    assert.equal(blackjackProfit(25, '1:1'), 25);
});

test('doubleAllowedOnTotal at the edges of each rule', () => {
    for (const total of [4, 8, 9, 11, 12, 20]) assert.equal(doubleAllowedOnTotal(total, 'any'), true, `any ${total}`);
    assert.deepEqual([8, 9, 10, 11, 12].map((total) => doubleAllowedOnTotal(total, '9-11')), [false, true, true, true, false]);
    assert.deepEqual([8, 9, 10, 11, 12].map((total) => doubleAllowedOnTotal(total, '10-11')), [false, false, true, true, false]);
});
