import assert from 'node:assert/strict';
import test from 'node:test';
import { loadEngine } from './loadEngine.mjs';
import { card } from './helpers.mjs';

const { analyzeHand } = await loadEngine('strategy');
const { initialState, canDouble, canSplit, canSurrender } = await loadEngine('game');
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10);
const sumTo1 = (probs) => near(probs.reduce((a, b) => a + b, 0), 1);

// Single deck S17, double on anything: small enough to keep the exact math fast
const S17 = { numDecks: 1, dealerHitsSoft17: false, doubleOn: 'any' };
const H17 = { ...S17, dealerHitsSoft17: true };

test('double on 11 against 6 has twice the one-card profit and wins the recommendation', () => {
    const analysis = analyzeHand([card('5'), card('6')], card('6'), S17);
    assert.equal(analysis.recommended, 'double');
    near(analysis.double.win + analysis.double.push + analysis.double.lose, 1);
    near(analysis.double.ev, 2 * (analysis.double.win - analysis.double.lose));
    // Every draw from hard 11 should stand, so hit and double have the same outcomes.
    near(analysis.double.win, analysis.hit.win);
    near(analysis.double.ev, 2 * analysis.hit.ev);
});

test('doubling stops after one card even when hitting again would improve the hand', () => {
    const analysis = analyzeHand([card('2'), card('3')], card('6'), S17);
    assert.ok(analysis.hit.ev > analysis.double.ev / 2);
    near(analysis.double.win + analysis.double.push + analysis.double.lose, 1);
});

test('unavailable double falls back to a legal action', () => {
    const analysis = analyzeHand([card('5'), card('6')], card('6'), S17, false);
    assert.equal(analysis.double, null);
    assert.equal(analysis.recommended, 'hit');
});

test('double is unavailable after a hit even when explicitly enabled', () => {
    const analysis = analyzeHand([card('2'), card('3'), card('6')], card('6'), S17, true);
    assert.equal(analysis.double, null);
    assert.notEqual(analysis.recommended, 'double');
});

test('double includes bust risk and preserves probabilities for soft hands', () => {
    const hard = analyzeHand([card('10'), card('10')], card('6'), S17);
    assert.ok(hard.double.lose > 0.8);
    assert.equal(hard.recommended, 'stand');
    const soft = analyzeHand([card('A'), card('7')], card('6'), S17);
    near(soft.double.win + soft.double.push + soft.double.lose, 1);
    near(soft.double.ev, 2 * (soft.double.win - soft.double.lose));
});

test('H17 makes the dealer hit soft 17, so finishing on 17 gets less likely', () => {
    const s17 = analyzeHand([card('10'), card('8')], card('6'), S17);
    const h17 = analyzeHand([card('10'), card('8')], card('6'), H17);
    sumTo1(s17.dealerOutcomes);
    sumTo1(h17.dealerOutcomes);
    assert.ok(h17.dealerOutcomes[0] < s17.dealerOutcomes[0]);
    assert.ok(h17.dealerOutcomes[5] > s17.dealerOutcomes[5]);
    // Standing on 18 vs a 6 still has a different EV once the dealer's 17s change
    assert.notEqual(h17.stand.ev, s17.stand.ev);
});

test('H17 changes nothing against a ten upcard, which can never make soft 17', () => {
    const s17 = analyzeHand([card('9'), card('7')], card('K'), S17);
    const h17 = analyzeHand([card('9'), card('7')], card('K'), H17);
    s17.dealerOutcomes.forEach((p, i) => near(p, h17.dealerOutcomes[i]));
    near(s17.hit.ev, h17.hit.ev);
});

test('doubleOn limits which two-card totals can double', () => {
    const nineEleven = { ...S17, doubleOn: '9-11' };
    const tenEleven = { ...S17, doubleOn: '10-11' };
    assert.equal(analyzeHand([card('5'), card('3')], card('6'), nineEleven).double, null);
    assert.notEqual(analyzeHand([card('5'), card('4')], card('6'), nineEleven).double, null);
    assert.equal(analyzeHand([card('5'), card('4')], card('6'), tenEleven).double, null);
    assert.notEqual(analyzeHand([card('5'), card('5')], card('6'), tenEleven).double, null);
    // Soft hands are 12 or more, so they can't double under either restriction
    const soft = analyzeHand([card('A'), card('7')], card('6'), nineEleven);
    assert.equal(soft.double, null);
    assert.notEqual(soft.recommended, 'double');
});

test('deck count comes from the rules', () => {
    const one = analyzeHand([card('10'), card('6')], card('10'), S17);
    const six = analyzeHand([card('10'), card('6')], card('10'), { ...S17, numDecks: 6 });
    assert.notEqual(one.hit.ev, six.hit.ev);
});

test('existing callers do not opt into split or surrender hints', () => {
    const analysis = analyzeHand([card('8'), card('8')], card('6'), S17);
    assert.equal(analysis.split, null);
    assert.equal(analysis.surrender, null);
    assert.equal(analysis.recommended, 'stand');
});

test('split and surrender availability can be enabled independently', () => {
    const split = analyzeHand([card('8'), card('8')], card('6'), S17, true, true, false);
    assert.equal(split.recommended, 'split');
    assert.ok(split.split);
    assert.equal(split.surrender, null);
    const surrender = analyzeHand([card('10'), card('6')], card('10'), S17, true, false, true);
    assert.equal(surrender.recommended, 'surrender');
    assert.equal(surrender.split, null);
    assert.equal(surrender.surrender.ev, -0.5);
});

test('enabling split and surrender still excludes them after a hit', () => {
    const analysis = analyzeHand([card('2'), card('3'), card('6')], card('6'), S17, true, true, true);
    assert.equal(analysis.split, null);
    assert.equal(analysis.surrender, null);
    assert.equal(analysis.recommended, 'hit');
});

test('game availability enables hint data independently of double restrictions and bankroll', () => {
    const state = {
        ...initialState,
        phase: 'playerTurn',
        playerHand: [card('8'), card('8')],
        dealerHand: [card('6'), card('10')],
        rules: { ...initialState.rules, numDecks: 1, doubleOn: '10-11' },
        currentBet: 25,
        balance: 25,
    };
    const analyze = (s) => analyzeHand(s.playerHand, s.dealerHand[0], s.rules,
        canDouble(s), canSplit(s), canSurrender(s));
    const eligible = analyze(state);
    assert.equal(eligible.double, null);
    assert.ok(eligible.split);
    assert.ok(eligible.surrender);
    assert.equal(eligible.recommended, 'split');

    const insufficientFunds = analyze({ ...state, balance: 0 });
    assert.equal(insufficientFunds.split, null);
    assert.ok(insufficientFunds.surrender);

    const afterSplit = analyze({ ...state, splitHands: [
        { cards: state.playerHand, bet: 25, doubled: false, complete: false, result: null },
    ] });
    assert.equal(afterSplit.split, null);
    assert.equal(afterSplit.surrender, null);
});

// ---- Hints match basic strategy ----

// 6 decks, dealer stands on soft 17, double on anything, no double after split (the app's default table).
// Every cell here wins by at least 0.01 units of EV. Cells that are close calls on the chart
// (e.g. 12 vs 4, A,7 vs 2, A,2 vs 5) are left out: the engine accounts for the exact cards
// already dealt, so it can rightly disagree with a chart built from totals alone.
const SIX = { numDecks: 6, dealerHitsSoft17: false, doubleOn: 'any' };
const isTen = (rank) => ['10', 'J', 'Q', 'K'].includes(rank);
const checkChart = (cells, rules = SIX) => {
    for (const [hand, up, expected] of cells) {
        const pair = hand[0] === hand[1] || (isTen(hand[0]) && isTen(hand[1]));
        const analysis = analyzeHand(hand.map(card), card(up), rules, true, pair, false);
        assert.equal(analysis.recommended, expected, `${hand.join(',')} vs ${up}`);
    }
};

test('hard hands follow basic strategy', () => {
    checkChart([
        [['5', '4'], '3', 'double'],
        [['5', '4'], '7', 'hit'],
        [['6', '4'], '9', 'double'],
        [['6', '4'], '10', 'hit'],
        [['6', '5'], '6', 'double'],
        [['6', '5'], '10', 'double'],
        [['7', '5'], '2', 'hit'],
        [['7', '5'], '6', 'stand'],
        [['7', '5'], '7', 'hit'],
        [['9', '4'], '2', 'stand'],
        [['9', '5'], '10', 'hit'],
        [['10', '6'], '7', 'hit'],
        [['10', '7'], '10', 'stand'],
        [['10', '7'], 'A', 'stand'],
        [['10', '8'], '9', 'stand'],
    ]);
});

test('soft hands follow basic strategy', () => {
    checkChart([
        [['A', '2'], '4', 'hit'],
        [['A', '3'], '2', 'hit'],
        [['A', '6'], '3', 'double'],
        [['A', '6'], '7', 'hit'],
        [['A', '7'], '6', 'double'],
        [['A', '7'], '9', 'hit'],
        [['A', '8'], '10', 'stand'],
        [['A', '9'], '6', 'stand'],
    ]);
});

test('pairs follow basic strategy', () => {
    checkChart([
        [['A', 'A'], '6', 'split'],
        [['A', 'A'], '10', 'split'],
        [['3', '3'], '7', 'split'],
        [['4', '4'], '10', 'hit'],
        [['5', '5'], '6', 'double'],
        [['6', '6'], '4', 'split'],
        [['7', '7'], '7', 'split'],
        [['7', '7'], '10', 'hit'],
        [['8', '8'], '6', 'split'],
        [['8', '8'], '10', 'split'],
        [['9', '9'], '6', 'split'],
        [['9', '9'], '7', 'stand'],
        [['10', '10'], '6', 'stand'],
        [['K', 'Q'], '5', 'stand'],
    ]);
});

test('surrender is recommended only when it loses less than playing on', () => {
    const withSurrender = (hand, up, split = false) =>
        analyzeHand(hand.map(card), card(up), SIX, true, split, true).recommended;
    assert.equal(withSurrender(['10', '6'], '10'), 'surrender');
    assert.equal(withSurrender(['10', '6'], 'A'), 'surrender');
    assert.equal(withSurrender(['10', '5'], '9'), 'hit');
    assert.equal(withSurrender(['10', '7'], '10'), 'stand');
    // Split 8s beats surrendering them
    assert.equal(withSurrender(['8', '8'], '10', true), 'split');
});

test('H17 flips the chart cells it should', () => {
    const H17six = { ...SIX, dealerHitsSoft17: true };
    checkChart([[['6', '5'], 'A', 'hit'], [['A', '8'], '6', 'stand']], SIX);
    checkChart([[['6', '5'], 'A', 'double'], [['A', '8'], '6', 'double']], H17six);
});

// Independent check of the dealer math: an infinite shoe (every rank 1/13, tens 4/13),
// given the dealer does not have blackjack. 8 decks should land within half a percent.
function infiniteDeckDealer(upValue, hitsSoft17) {
    const draws = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => [v, v === 10 ? 4 / 13 : 1 / 13]);
    const finish = (hard, ace) => {
        const soft = ace && hard + 10 <= 21;
        const total = soft ? hard + 10 : hard;
        const dist = [0, 0, 0, 0, 0, 0];
        if (total > 21) dist[5] = 1;
        else if (total > 17 || (total === 17 && !(soft && hitsSoft17))) dist[total - 17] = 1;
        else {
            for (const [v, p] of draws) {
                finish(hard + v, ace || v === 1).forEach((q, i) => { dist[i] += p * q; });
            }
        }
        return dist;
    };
    const blocked = (v) => (upValue === 1 && v === 10) || (upValue === 10 && v === 1);
    const holes = draws.filter(([v]) => !blocked(v));
    const total = holes.reduce((s, [, p]) => s + p, 0);
    const dist = [0, 0, 0, 0, 0, 0];
    for (const [v, p] of holes) {
        finish(upValue + v, upValue === 1 || v === 1).forEach((q, i) => { dist[i] += (p / total) * q; });
    }
    return dist;
}

test('dealer outcome odds match an independent infinite-deck calculation', () => {
    const upcards = [['2', 2], ['3', 3], ['4', 4], ['5', 5], ['6', 6], ['7', 7], ['8', 8], ['9', 9], ['10', 10], ['A', 1]];
    for (const hitsSoft17 of [false, true]) {
        for (const [rank, value] of upcards) {
            const rules = { numDecks: 8, dealerHitsSoft17: hitsSoft17, doubleOn: 'any' };
            const engine = analyzeHand([card('10'), card('8')], card(rank), rules).dealerOutcomes;
            const reference = infiniteDeckDealer(value, hitsSoft17);
            engine.forEach((p, i) => assert.ok(
                Math.abs(p - reference[i]) < 0.005,
                `${hitsSoft17 ? 'H17' : 'S17'} upcard ${rank} slot ${i}: ${p} vs ${reference[i]}`,
            ));
        }
    }
});

// ---- Properties that hold for every hand ----

// Small seeded random generator so failures can be reproduced
function seeded(seed) {
    return () => {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return seed / 4294967296;
    };
}
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

test('for random hands, odds add up and the recommendation is a legal best-EV action', () => {
    const random = seeded(12345);
    const pick = (list) => list[Math.floor(random() * list.length)];
    for (let i = 0; i < 60; i++) {
        const hand = [card(pick(RANKS)), card(pick(RANKS))];
        const up = card(pick(RANKS));
        const rules = { numDecks: pick([1, 2]), dealerHitsSoft17: random() < 0.5, doubleOn: pick(['any', '9-11', '10-11']) };
        const canSplit = random() < 0.5;
        const canSurrender = random() < 0.5;
        const label = `#${i} ${hand.map((c) => c.rank).join(',')} vs ${up.rank} ${JSON.stringify(rules)} split=${canSplit} surrender=${canSurrender}`;
        const analysis = analyzeHand(hand, up, rules, true, canSplit, canSurrender);

        sumTo1(analysis.dealerOutcomes);
        const options = { stand: analysis.stand, hit: analysis.hit, double: analysis.double, split: analysis.split, surrender: analysis.surrender };
        for (const [action, outcome] of Object.entries(options)) {
            if (!outcome) continue;
            near(outcome.win + outcome.push + outcome.lose, 1);
            for (const p of [outcome.win, outcome.push, outcome.lose]) assert.ok(p >= -1e-12 && p <= 1 + 1e-12, `${label} ${action}`);
            const limit = action === 'double' || action === 'split' ? 2 : 1;
            assert.ok(Math.abs(outcome.ev) <= limit + 1e-12, `${label} ${action} ev ${outcome.ev}`);
        }

        const chosen = options[analysis.recommended];
        assert.ok(chosen, `${label}: recommended ${analysis.recommended} is not available`);
        for (const [action, outcome] of Object.entries(options)) {
            if (outcome) assert.ok(chosen.ev >= outcome.ev - 1e-12, `${label}: ${action} beats ${analysis.recommended}`);
        }
    }
});

test('the order of the two cards does not change the analysis', () => {
    for (const [a, b, up] of [['A', '6', '5'], ['10', '6', '10'], ['9', '2', '6'], ['3', 'A', 'A']]) {
        const forward = analyzeHand([card(a), card(b)], card(up), S17, true, false, true);
        const reverse = analyzeHand([card(b), card(a)], card(up), S17, true, false, true);
        assert.equal(forward.recommended, reverse.recommended);
        for (const action of ['stand', 'hit', 'double']) near(forward[action].ev, reverse[action].ev);
    }
});

test('split aces get one card each in the hint math', () => {
    // Each split ace draws one card and stands, so its odds should match standing on A + that card.
    // 8 decks keeps the one-card difference in what has been dealt negligible.
    const rules = { numDecks: 8, dealerHitsSoft17: false, doubleOn: 'any' };
    const up = card('6');
    const split = analyzeHand([card('A'), card('A')], up, rules, true, true).split;
    const counts = Object.fromEntries(RANKS.map((rank) => [rank, 32]));
    counts.A -= 2;
    counts['6'] -= 1;
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    let win = 0;
    let lose = 0;
    for (const rank of RANKS) {
        const stand = analyzeHand([card('A'), card(rank)], up, rules).stand;
        win += (counts[rank] / total) * stand.win;
        lose += (counts[rank] / total) * stand.lose;
    }
    assert.ok(Math.abs(split.win - win) < 0.003, `win ${split.win} vs ${win}`);
    assert.ok(Math.abs(split.lose - lose) < 0.003, `lose ${split.lose} vs ${lose}`);
});
