import assert from 'node:assert/strict';
import test from 'node:test';
import { loadEngine } from './loadEngine.mjs';

const { analyzeHand, analyzeGameState } = await loadEngine('strategy');
const { DEFAULT_HOUSE_RULES } = await loadEngine('rules');
const { initialState, canDouble, canSplit, canSurrender } = await loadEngine('game');
const card = (rank) => ({ rank, suit: '♠' });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10);
const sumTo1 = (probs) => near(probs.reduce((a, b) => a + b, 0), 1);

// Single deck S17, double on anything: small enough to keep the exact math fast
const S17 = { ...DEFAULT_HOUSE_RULES, numDecks: 1 };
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

test('ENHC separates dealer blackjack from 21 and loses even with player 21', () => {
    const rules = { ...S17, dealerPeeks: false };
    const hand = [card('7'), card('7'), card('7')];
    const analysis = analyzeHand(hand, card('A'), rules);
    near(analysis.dealerOutcomes[6], 16 / 48);
    near(analysis.stand.lose, 16 / 48);
    near(analysis.stand.push, analysis.dealerOutcomes[4]);
    sumTo1(analysis.dealerOutcomes);
    const peek = analyzeHand(hand, card('A'), S17);
    near(peek.dealerOutcomes[6], 0);
    near(peek.stand.lose, 0);
});

// Independent hole-card-first enumeration: remove the actual hole card before
// the player's double draw. This checks the engine's marginalized peek math.
function referenceDouble(upcard, peeks) {
    const counts = Array(10).fill(4);
    counts[9] = 16 - 2; // player has two tens
    counts[upcard - 1]--;
    const eligible = counts.reduce((n, count, r) => n +
        (peeks && (upcard === 1 ? r === 9 : r === 0) ? 0 : count), 0);
    function dealer(hard, ace, remaining) {
        const total = ace && hard + 10 <= 21 ? hard + 10 : hard;
        if (total > 21 || total >= 17) {
            return total === 21 ? 0 : 1; // player 21 beats every other result
        }
        const n = remaining.reduce((a, b) => a + b, 0);
        let win = 0;
        for (let r = 0; r < 10; r++) {
            if (!remaining[r]) continue;
            const next = [...remaining];
            next[r]--;
            win += remaining[r] / n * dealer(hard + r + 1, ace || r === 0, next);
        }
        return win;
    }
    let ev = 0;
    for (let hole = 0; hole < 10; hole++) {
        const natural = upcard + hole + 1 === 11 && (upcard === 1 || hole === 0);
        if (peeks && natural) continue;
        const afterHole = [...counts];
        afterHole[hole]--;
        const pHole = counts[hole] / eligible;
        const n = afterHole.reduce((a, b) => a + b, 0);
        for (let draw = 0; draw < 10; draw++) {
            if (!afterHole[draw]) continue;
            const remaining = [...afterHole];
            remaining[draw]--;
            const profit = draw !== 0 || natural ? -2
                : 2 * dealer(upcard + hole + 1, upcard === 1 || hole === 0, remaining);
            ev += pHole * afterHole[draw] / n * profit;
        }
    }
    return ev;
}

test('double probabilities match explicit hidden-hole enumeration with and without peeking', () => {
    for (const dealerPeeks of [true, false]) {
        for (const upcard of [1, 10]) {
            const analysis = analyzeHand([card('10'), card('K')], card(upcard === 1 ? 'A' : '10'),
                { ...S17, dealerPeeks });
            near(analysis.double.ev, referenceDouble(upcard, dealerPeeks));
            sumTo1([analysis.double.win, analysis.double.push, analysis.double.lose]);
        }
    }
});

test('blackjack payouts and chip rounding affect natural EV, never ordinary 21', () => {
    for (const [blackjackPayout, payout, rounded] of [['3:2', 1.5, 1.48], ['6:5', 1.2, 1.2], ['1:1', 1, 1]]) {
        const rules = { ...S17, blackjackPayout };
        near(analyzeHand([card('A'), card('K')], card('6'), rules).stand.ev, payout);
        near(analyzeHand([card('A'), card('K')], card('6'), rules, true, true, true, { wager: 25 }).stand.ev, rounded);
        const split21 = analyzeHand([card('A'), card('K')], card('6'), rules, false, true, true, { fromSplit: true });
        near(split21.stand.ev, split21.stand.win - split21.stand.lose);
        assert.equal(split21.split, null);
        assert.equal(split21.surrender, null);
    }
    const natural = analyzeHand([card('A'), card('K')], card('A'), { ...S17, dealerPeeks: false });
    near(natural.stand.push, 15 / 49);
    near(natural.stand.ev, 1.5 * (1 - 15 / 49));
});

test('late surrender requires blackjack ruled out and uses actual chip rounding', () => {
    const rules = { ...S17, dealerPeeks: false };
    for (const upcard of ['A', '10', 'J', 'Q', 'K']) {
        assert.equal(analyzeHand([card('10'), card('6')], card(upcard), rules, true, false, true).surrender, null);
    }
    const allowed = analyzeHand([card('10'), card('6')], card('9'), rules, true, false, true, { wager: 25 });
    near(allowed.surrender.ev, -13 / 25);
});

test('split estimates include legal doubles and preserve per-hand probabilities', () => {
    const hand = [card('8'), card('8')];
    const without = analyzeHand(hand, card('6'), S17, true, true, false, { doubleAfterSplit: false });
    const withDoubles = analyzeHand(hand, card('6'), S17, true, true, false, { doubleAfterSplit: true });
    assert.ok(withDoubles.split.ev > without.split.ev);
    sumTo1([withDoubles.split.win, withDoubles.split.push, withDoubles.split.lose]);
    const aces = [card('A'), card('A')];
    const aceOne = analyzeHand(aces, card('6'), S17, true, true, false, { doubleAfterSplit: true });
    const aceTwo = analyzeHand(aces, card('6'), S17, true, true, false, { doubleAfterSplit: false });
    near(aceOne.split.ev, aceTwo.split.ev);
});

test('state analysis honors bankroll, split visibility, free play and credit', () => {
    const state = { ...initialState, rules: S17, phase: 'playerTurn', playerHand: [card('8'), card('8')],
        dealerHand: [card('6'), card('10')], currentBet: 25, balance: 0 };
    assert.equal(analyzeGameState(state).split, null);
    assert.equal(analyzeGameState(state).double, null);
    near(analyzeGameState(state).surrender.ev, -13 / 25);
    for (const mode of [{ freePlay: true }, { allowNegativeBalance: true }]) {
        const analysis = analyzeGameState({ ...state, ...mode });
        assert.ok(analysis.double);
        assert.ok(analysis.split);
    }
    const split = { ...state, playerHand: [card('A'), card('K')], splitHands: [
        { cards: [card('A'), card('K')] }, { cards: [card('2'), card('3')] },
    ] };
    const analysis = analyzeGameState(split);
    const reference = analyzeHand(split.playerHand, card('6'), S17, false, false, false,
        { fromSplit: true, exposedCards: [card('2'), card('3')] });
    near(analysis.stand.ev, reference.stand.ev);
    // Hidden hole-card changes must never leak into hints.
    near(analyzeGameState({ ...state, dealerHand: [card('6'), card('A')] }).stand.ev,
        analyzeGameState(state).stand.ev);
});

test('every house-rule combination produces normalized legal outcomes', () => {
    for (const numDecks of [1, 2, 4, 6, 8]) for (const dealerHitsSoft17 of [false, true])
    for (const dealerPeeks of [false, true]) for (const doubleOn of ['any', '9-11', '10-11'])
    for (const blackjackPayout of ['3:2', '6:5', '1:1']) {
        const rules = { ...S17, numDecks, dealerHitsSoft17, dealerPeeks, doubleOn, blackjackPayout };
        const analysis = analyzeHand([card('5'), card('4')], card('A'), rules, true, false, true);
        sumTo1(analysis.dealerOutcomes);
        for (const outcome of [analysis.hit, analysis.stand, analysis.double, analysis.surrender].filter(Boolean)) {
            sumTo1([outcome.win, outcome.push, outcome.lose]);
            assert.ok(Number.isFinite(outcome.ev));
        }
        assert.equal(analysis.double === null, doubleOn === '10-11');
        assert.equal(analysis.surrender === null, !dealerPeeks);
    }
});

test('penetration affects shuffle timing rather than fresh-shoe hand probabilities', () => {
    const hand = [card('10'), card('6')];
    const shallow = analyzeHand(hand, card('10'), { ...S17, penetration: 0.5 });
    const deep = analyzeHand(hand, card('10'), { ...S17, penetration: 0.8 });
    assert.deepEqual(shallow, deep);
});
