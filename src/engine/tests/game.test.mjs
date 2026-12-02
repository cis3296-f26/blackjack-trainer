import assert from 'node:assert/strict';
import test from 'node:test';
import { loadEngine } from './loadEngine.mjs';
import { deck, deal, filler, frozen, withRules } from './helpers.mjs';

const {
  gameReducer, initialState, openingWager, canRebet, canDouble, canSplit, canSurrender, returnedChips, settleRoundBet,
  decideResult, dealerShouldHit,
} = await loadEngine('game');
const { resultReason } = await loadEngine('presentation');
const finished = () => gameReducer(deal(['10', '10', '10', '8']), { type: 'STAND' });

test('a win reports net profit and returned stake independently of the next bet', () => {
  const state = finished();
  assert.equal(state.balance, 525);
  assert.equal(state.currentBet, 0);
  assert.deepEqual(state.lastRound, { wager: 25, returned: 50, profit: 25, bailout: 0, freePlay: false });
  assert.equal(resultReason(state), 'Your 20 beats dealer 18.');
  const nextBet = gameReducer(state, { type: 'PLACE_BET', amount: 5 });
  assert.equal(nextBet.lastRound, state.lastRound);
  const free = gameReducer(nextBet, { type: 'SET_FREE_PLAY', enabled: true });
  assert.equal(free.balance, 525);
  assert.equal(free.lastRound, state.lastRound);
});

test('rebet deducts the original wager exactly once and starts a hand', () => {
  const action = { type: 'REBET_AND_DEAL', deck: deck('10', '6', '7', '10', '2') };
  const state = gameReducer(finished(), action);
  assert.equal(state.phase, 'playerTurn');
  assert.equal(state.balance, 500);
  assert.equal(state.currentBet, 25);
  assert.equal(state.lastRound, null);
  assert.equal(gameReducer(state, action), state);
});

test('rebet after double uses the opening bet rather than the final doubled stake', () => {
  const state = gameReducer(deal(['5', '10', '6', '8', '10']), { type: 'DOUBLE' });
  assert.equal(state.lastbet, 50);
  assert.equal(state.balance, 550);
  assert.equal(openingWager(state), 25);
  assert.equal(state.lastRound.profit, 50);
  const next = gameReducer(state, { type: 'REBET_AND_DEAL', deck: deck('10', '6', '7', '10') });
  assert.equal(next.currentBet, 25);
  assert.equal(next.balance, 525);
  assert.equal(next.doubled, false);
});

test('rebet guards reject invalid phases, free play, pending bets, and insufficient funds', () => {
  const done = finished();
  for (const state of [
    initialState,
    { ...done, phase: 'playerTurn' },
    { ...done, phase: 'dealerTurn' },
    { ...done, freePlay: true },
    { ...done, currentBet: 5 },
    { ...done, balance: 24 },
    { ...done, lastbet: 0 },
  ]) {
    assert.equal(canRebet(state), false);
    assert.equal(gameReducer(state, { type: 'REBET_AND_DEAL', deck: [] }), state);
  }
  assert.equal(canRebet({ ...done, balance: 25 }), true);
});

test('a natural blackjack on rebet settles immediately without losing the new summary', () => {
  const next = gameReducer(finished(), { type: 'REBET_AND_DEAL', deck: deck('A', '10', 'K', '8') });
  assert.equal(next.phase, 'done');
  assert.equal(next.result, 'blackjack');
  assert.equal(next.balance, 562);
  assert.equal(next.lastRound.profit, 37);
});

test('blackjack rounding, loss, and push summaries match settlement', () => {
  assert.equal(returnedChips(25, 'blackjack'), 62);
  assert.equal(settleRoundBet(475, 25, 'blackjack', '3:2').nextBalance, 537);
  const push = gameReducer(deal(['10', '10', '8', '8']), { type: 'STAND' });
  assert.equal(push.lastRound.profit, 0);
  assert.equal(push.lastRound.returned, 25);
  const loss = gameReducer(deal(['10', '10', '7', '8']), { type: 'STAND' });
  assert.equal(loss.lastRound.profit, -25);
  assert.equal(loss.lastRound.returned, 0);
  assert.equal(loss.balance, 475);
});

test('bailout credit is separate from the amount lost', () => {
  const state = gameReducer(deal(['10', '10', '7', '8'], 500), { type: 'STAND' });
  assert.equal(state.balance, 100);
  assert.equal(state.lastRound.profit, -500);
  assert.equal(state.lastRound.bailout, 100);
  assert.equal(canRebet(state), false);
});

test('free play leaves balance unchanged and has no monetary outcome', () => {
  const free = gameReducer(initialState, { type: 'SET_FREE_PLAY', enabled: true });
  const state = gameReducer(gameReducer(free, { type: 'DEAL', deck: deck('10', '10', '10', '8') }), { type: 'STAND' });
  assert.equal(state.balance, initialState.balance);
  assert.equal(state.lastbet, 0);
  assert.equal(state.lastRound.freePlay, true);
  assert.equal(state.lastRound.profit, 0);
});

test('blackjack pays the table payout in settlement and the round summary', () => {
  const sixFive = withRules({ blackjackPayout: '6:5' });
  const state = gameReducer(gameReducer(sixFive, { type: 'PLACE_BET', amount: 25 }), { type: 'DEAL', deck: deck('A', '10', 'K', '8') });
  assert.equal(state.result, 'blackjack');
  assert.equal(state.balance, 530);
  assert.equal(state.lastRound.profit, 30);
  assert.equal(returnedChips(25, 'blackjack', '1:1'), 50);
});

test('double is allowed only on totals the table permits', () => {
  const tenEleven = { ...deal(['5', '10', '6', '8']), rules: { ...initialState.rules, doubleOn: '10-11' } };
  assert.equal(canDouble(tenEleven), true);
  const nine = { ...deal(['5', '10', '4', '8']), rules: { ...initialState.rules, doubleOn: '10-11' } };
  assert.equal(canDouble(nine), false);
  assert.equal(gameReducer(nine, { type: 'DOUBLE' }), nine);
});

test('split pairs and ten-value cards once, only when the bet can be matched', () => {
  assert.equal(canSplit(deal(['8', '10', '8', '7'])), true);
  assert.equal(canSplit(deal(['K', '10', 'Q', '7'])), true);
  assert.equal(canSplit(deal(['8', '10', '9', '7'])), false);
  assert.equal(canSplit(deal(['8', '10', '8', '7'], 300)), false);
});

test('split hands settle separately, double on the active stake, and rebet the opening bet', () => {
  const split = gameReducer(deal(['8', '10', '8', '7', '3', '10', '10']), { type: 'SPLIT' });
  assert.equal(split.balance, 450);
  assert.deepEqual(split.splitHands.map(hand => hand.cards.map(card => card.rank)), [['8', '3'], ['8', '10']]);
  assert.equal(canSplit(split), false);
  assert.equal(canDouble({ ...split, balance: 25 }), true);
  const doubled = gameReducer(split, { type: 'DOUBLE' });
  assert.equal(doubled.balance, 425);
  assert.equal(doubled.activeHandIndex, 1);
  const done = gameReducer(doubled, { type: 'STAND' });
  assert.equal(done.phase, 'done');
  assert.deepEqual(done.splitHands.map(hand => hand.result), ['win', 'win']);
  assert.equal(done.balance, 575);
  assert.deepEqual(done.lastRound, { wager: 75, returned: 150, profit: 75, bailout: 0, freePlay: false });
  assert.equal(resultReason(done), 'Hand 1 wins, Hand 2 wins.');
  assert.equal(openingWager(done), 25);
  assert.equal(gameReducer(done, { type: 'REBET_AND_DEAL', deck: deck('10', '6', '7', '10') }).balance, 550);
});

test('surrender returns half the bet, and the banner summary matches the balance', () => {
  const state = gameReducer(deal(['10', '10', '6', '8']), { type: 'SURRENDER' });
  assert.equal(state.phase, 'done');
  assert.equal(state.result, 'surrender');
  assert.equal(state.balance, 487);
  assert.deepEqual(state.lastRound, { wager: 25, returned: 12, profit: -13, bailout: 0, freePlay: false });
  assert.equal(resultReason(state), 'You surrendered your 16 and got half your bet back.');
  assert.equal(openingWager(state), 25);
  assert.equal(settleRoundBet(475, 25, 'surrender', '3:2').nextBalance, 487);
});

test('surrender is only offered on the first two cards and never after a split', () => {
  assert.equal(canSurrender(initialState), false);
  const hit = gameReducer(deal(['10', '10', '2', '8', '3']), { type: 'HIT' });
  assert.equal(canSurrender(hit), false);
  assert.equal(gameReducer(hit, { type: 'SURRENDER' }), hit);
  const split = gameReducer(deal(['8', '10', '8', '7', '3', '10']), { type: 'SPLIT' });
  assert.equal(canSurrender(split), false);
  assert.equal(gameReducer(split, { type: 'SURRENDER' }), split);
});

test('surrender in free play leaves the balance alone', () => {
  const free = gameReducer(initialState, { type: 'SET_FREE_PLAY', enabled: true });
  const state = gameReducer(gameReducer(free, { type: 'DEAL', deck: deck('10', '10', '6', '8') }), { type: 'SURRENDER' });
  assert.equal(state.result, 'surrender');
  assert.equal(state.balance, initialState.balance);
  assert.equal(state.lastRound.freePlay, true);
  assert.equal(resultReason(state), 'You surrendered your 16.');
});

test('max bet moves the whole balance onto the bet and clear refunds it', () => {
  const allIn = gameReducer(initialState, { type: 'ALL_IN' });
  assert.equal(allIn.balance, 0);
  assert.equal(allIn.currentBet, 500);
  assert.equal(gameReducer(allIn, { type: 'ALL_IN' }), allIn);
  const cleared = gameReducer(allIn, { type: 'CLEAR_BET' });
  assert.equal(cleared.balance, 500);
  assert.equal(cleared.currentBet, 0);

  const toppedUp = gameReducer(gameReducer(initialState, { type: 'PLACE_BET', amount: 25 }), { type: 'ALL_IN' });
  assert.equal(toppedUp.balance, 0);
  assert.equal(toppedUp.currentBet, 500);

  const free = gameReducer(initialState, { type: 'SET_FREE_PLAY', enabled: true });
  assert.equal(gameReducer(free, { type: 'ALL_IN' }), free);
  const playing = deal(['10', '6', '7', '10']);
  assert.equal(gameReducer(playing, { type: 'ALL_IN' }), playing);
});

test('negative-balance mode lets the player bet on credit with no bailout', () => {
  const negative = { ...initialState, allowNegativeBalance: true, balance: 10 };
  // Max bet still works while the balance is above $0...
  const allIn = gameReducer(negative, { type: 'ALL_IN' });
  assert.equal(allIn.balance, 0);
  assert.equal(allIn.currentBet, 10);
  const bet = gameReducer(negative, { type: 'PLACE_BET', amount: 25 });
  assert.equal(bet.balance, -15);
  assert.equal(bet.currentBet, 25);
  // ...but does nothing once it's at or below $0
  assert.equal(gameReducer(bet, { type: 'ALL_IN' }), bet);
  assert.equal(gameReducer(allIn, { type: 'ALL_IN' }), allIn);

  const lost = gameReducer(gameReducer(bet, { type: 'DEAL', deck: deck('10', '10', '7', '8') }), { type: 'STAND' });
  assert.equal(lost.balance, -15);
  assert.equal(lost.bailoutTriggered, false);
  assert.equal(lost.lastRound.bailout, 0);
  assert.equal(canRebet(lost), true);
  assert.equal(gameReducer(lost, { type: 'ALL_IN' }), lost);

  const pair = gameReducer(gameReducer(lost, { type: 'PLACE_BET', amount: 25 }), { type: 'DEAL', deck: deck('8', '10', '8', '10', '9', '9') });
  assert.equal(pair.balance, -40);
  assert.equal(canDouble(pair), true);
  assert.equal(canSplit(pair), true);
  const split = gameReducer(pair, { type: 'SPLIT' });
  assert.equal(split.balance, -65);
  const done = gameReducer(gameReducer(split, { type: 'STAND' }), { type: 'STAND' });
  assert.deepEqual(done.splitHands.map(hand => hand.result), ['lose', 'lose']);
  assert.equal(done.balance, -65);
  assert.equal(done.lastRound.bailout, 0);
  assert.equal(settleRoundBet(0, 25, 'lose', '3:2', true).nextBalance, 0);
});

test('switching negative-balance mode refunds the pending bet and refills a broke player', () => {
  const pending = gameReducer({ ...initialState, allowNegativeBalance: true }, { type: 'PLACE_BET', amount: 25 });
  const off = gameReducer(pending, { type: 'SET_NEGATIVE_BALANCE', enabled: false });
  assert.equal(off.allowNegativeBalance, false);
  assert.equal(off.balance, 500);
  assert.equal(off.currentBet, 0);
  assert.equal(off.bailoutTriggered, false);

  const broke = gameReducer({ ...initialState, allowNegativeBalance: true, phase: 'done', balance: -40 }, { type: 'SET_NEGATIVE_BALANCE', enabled: false });
  assert.equal(broke.balance, 100);
  assert.equal(broke.bailoutTriggered, true);

  const midHand = deal(['10', '6', '7', '10']);
  assert.equal(gameReducer(midHand, { type: 'SET_NEGATIVE_BALANCE', enabled: true }), midHand);
  assert.equal(gameReducer(initialState, { type: 'SET_NEGATIVE_BALANCE', enabled: false }), initialState);
});

// ---- Dealing and the shoe ----

const ranks = (cards) => cards.map((c) => c.rank);
// Places a bet on any state and deals the given cards
const betAndDeal = (state, cardRanks, amount = 25) =>
  gameReducer(gameReducer(state, { type: 'PLACE_BET', amount }), { type: 'DEAL', deck: deck(...cardRanks) });
const H17 = withRules({ dealerHitsSoft17: true });

test('cards are dealt player, dealer, player, dealer', () => {
  const state = deal(['2', '3', '4', '5', '9']);
  assert.deepEqual(ranks(state.playerHand), ['2', '4']);
  assert.deepEqual(ranks(state.dealerHand), ['3', '5']);
  assert.deepEqual(ranks(state.deck), ['9']);
  assert.equal(state.phase, 'playerTurn');
});

test('a dealer blackjack ends the round at the deal as a loss', () => {
  const state = deal(['10', 'A', '9', 'K']);
  assert.equal(state.phase, 'done');
  assert.equal(state.result, 'lose');
  assert.equal(state.balance, 475);
  assert.equal(state.lastRound.profit, -25);
  assert.equal(gameReducer(state, { type: 'HIT' }), state);
});

test('player and dealer blackjacks push at the deal', () => {
  const state = deal(['A', 'A', 'K', 'K']);
  assert.equal(state.phase, 'done');
  assert.equal(state.result, 'push');
  assert.equal(state.balance, 500);
});

test('the shoe carries over between rounds until the cut card', () => {
  const first = gameReducer(deal(['10', '10', '10', '8', ...ranks(filler(196))]), { type: 'STAND' });
  assert.equal(first.deck.length, 196);
  // The new shoe passed in (all aces) is ignored because the old one has plenty left
  const second = betAndDeal(first, Array(200).fill('A'));
  assert.deepEqual(ranks(second.playerHand), ['2', '2']);
  assert.equal(second.deck.length, 192);
});

test('a new shoe is used once the old one drops below the cut card', () => {
  const ready = gameReducer(finished(), { type: 'PLACE_BET', amount: 25 });
  const newShoe = { type: 'DEAL', deck: deck('9', '7', '8', '10', ...ranks(filler(100))) };
  // Default 6 decks at 75% cuts at 78 cards left
  const below = gameReducer({ ...ready, deck: filler(77) }, newShoe);
  assert.deepEqual(ranks(below.playerHand), ['9', '8']);
  assert.equal(below.deck.length, 100);
  const at = gameReducer({ ...ready, deck: filler(78) }, newShoe);
  assert.deepEqual(ranks(at.playerHand), ['2', '2']);
  assert.equal(at.deck.length, 74);
  // A supplied deck under 20 cards always replaces the shoe; this is how the tests stack decks
  const stacked = gameReducer({ ...ready, deck: filler(200) }, { type: 'DEAL', deck: deck('9', '7', '8', '10') });
  assert.deepEqual(ranks(stacked.playerHand), ['9', '8']);
});

test('changing the deck count throws out the shoe, other rule changes keep it', () => {
  const state = { ...finished(), deck: filler(150) };
  const moreDecks = gameReducer(state, { type: 'SET_HOUSE_RULES', rules: { ...state.rules, numDecks: 2 } });
  assert.deepEqual(moreDecks.deck, []);
  assert.equal(moreDecks.rules.numDecks, 2);
  const deeper = gameReducer(state, { type: 'SET_HOUSE_RULES', rules: { ...state.rules, penetration: 0.6 } });
  assert.equal(deeper.deck, state.deck);
  assert.equal(deeper.rules.penetration, 0.6);
});

// ---- The dealer ----

test('the dealer draws to 17 and stands on hard 17 under either rule', () => {
  const drew = gameReducer(deal(['10', '10', '8', '6', '5', ...ranks(filler())]), { type: 'STAND' });
  assert.deepEqual(ranks(drew.dealerHand), ['10', '6', '5']);
  assert.equal(drew.result, 'lose');
  for (const table of [initialState, H17]) {
    const stood = gameReducer(betAndDeal(table, ['10', '10', '8', '7', ...ranks(filler())]), { type: 'STAND' });
    assert.deepEqual(ranks(stood.dealerHand), ['10', '7']);
    assert.equal(stood.result, 'win');
  }
});

test('soft 17: the dealer stands under S17 and hits under H17', () => {
  // Player 18 against dealer A,6
  const cards = ['10', 'A', '8', '6', '2', ...ranks(filler())];
  const s17 = gameReducer(betAndDeal(initialState, cards), { type: 'STAND' });
  assert.deepEqual(ranks(s17.dealerHand), ['A', '6']);
  assert.equal(s17.result, 'win');
  const h17 = gameReducer(betAndDeal(H17, cards), { type: 'STAND' });
  assert.deepEqual(ranks(h17.dealerHand), ['A', '6', '2']);
  assert.equal(h17.result, 'lose');
  // Soft 18 stands even under H17
  const soft18 = gameReducer(betAndDeal(H17, ['10', 'A', '9', '7', ...ranks(filler())]), { type: 'STAND' });
  assert.deepEqual(ranks(soft18.dealerHand), ['A', '7']);
});

test('the dealer does not draw when the player busts', () => {
  const state = gameReducer(deal(['10', '10', '6', '6', '9', ...ranks(filler())]), { type: 'HIT' });
  assert.equal(state.phase, 'done');
  assert.equal(state.result, 'lose');
  assert.deepEqual(ranks(state.dealerHand), ['10', '6']);
});

test('dealerShouldHit follows the soft 17 rule', () => {
  const S17 = initialState.rules;
  const H17rules = { ...S17, dealerHitsSoft17: true };
  for (const [cardRanks, s17, h17] of [
    [['10', '2'], true, true],
    [['10', '6'], true, true],
    [['10', '7'], false, false],
    [['A', '6'], false, true],
    [['A', 'A', '5'], false, true],
    [['A', '7'], false, false],
    [['10', '6', 'A'], false, false], // hard 17
  ]) {
    assert.equal(dealerShouldHit(deck(...cardRanks), S17), s17, `S17 ${cardRanks}`);
    assert.equal(dealerShouldHit(deck(...cardRanks), H17rules), h17, `H17 ${cardRanks}`);
  }
});

test('decideResult covers every way a hand can end', () => {
  assert.equal(decideResult(deck('10', '9'), deck('10', '8')), 'win');
  assert.equal(decideResult(deck('10', '8'), deck('10', '9')), 'lose');
  assert.equal(decideResult(deck('10', '8'), deck('9', '9')), 'push');
  assert.equal(decideResult(deck('10', '8'), deck('10', '6', '8')), 'win');
  // A player bust loses even if the dealer would also bust
  assert.equal(decideResult(deck('10', '6', '9'), deck('10', '6', '8')), 'lose');
  assert.equal(decideResult(deck('A', 'K'), deck('10', 'Q')), 'blackjack');
  assert.equal(decideResult(deck('A', 'K'), deck('A', 'Q')), 'push');
  // A three-card 21 loses to a dealer blackjack
  assert.equal(decideResult(deck('7', '7', '7'), deck('A', 'K')), 'lose');
  // After a split, A + 10 is a plain 21
  assert.equal(decideResult(deck('A', 'K'), deck('10', '7'), true), 'win');
  assert.equal(decideResult(deck('A', 'K'), deck('A', 'Q'), true), 'lose');
});

// ---- Splits ----

test('a bust on the first split hand moves on, and the dealer skips drawing if both bust', () => {
  // Pair of 8s split into 8,K and 8,K against dealer 10,6
  const split = gameReducer(deal(['8', '10', '8', '6', 'K', 'K', '10', '10', ...ranks(filler())]), { type: 'SPLIT' });
  const firstBust = gameReducer(split, { type: 'HIT' });
  assert.equal(firstBust.phase, 'playerTurn');
  assert.equal(firstBust.activeHandIndex, 1);
  assert.deepEqual(ranks(firstBust.playerHand), ['8', 'K']);
  const done = gameReducer(firstBust, { type: 'HIT' });
  assert.equal(done.phase, 'done');
  assert.deepEqual(done.splitHands.map((hand) => hand.result), ['lose', 'lose']);
  assert.deepEqual(ranks(done.dealerHand), ['10', '6']);
  assert.equal(done.balance, 450);
});

test('the dealer still plays when only one split hand busts', () => {
  // 8,K (18) stands; 8,5 hits a 10 and busts; dealer 10,6 draws a 2 to 18
  const split = gameReducer(deal(['8', '10', '8', '6', 'K', '5', '10', '2', ...ranks(filler())]), { type: 'SPLIT' });
  const done = gameReducer(gameReducer(split, { type: 'STAND' }), { type: 'HIT' });
  assert.deepEqual(ranks(done.dealerHand), ['10', '6', '2']);
  assert.deepEqual(done.splitHands.map((hand) => hand.result), ['push', 'lose']);
  assert.equal(done.result, 'lose');
  assert.equal(done.balance, 475);
});

test('a split with one win and one loss is a push overall', () => {
  // 8,K (18) and 8,5 (13) against dealer 17
  const split = gameReducer(deal(['8', '10', '8', '7', 'K', '5', ...ranks(filler())]), { type: 'SPLIT' });
  const done = gameReducer(gameReducer(split, { type: 'STAND' }), { type: 'STAND' });
  assert.deepEqual(done.splitHands.map((hand) => hand.result), ['win', 'lose']);
  assert.equal(done.result, 'push');
  assert.equal(done.balance, 500);
  assert.deepEqual(done.lastRound, { wager: 50, returned: 50, profit: 0, bailout: 0, freePlay: false });
});

test('split aces get one card each and the dealer plays right away', () => {
  // A,5 and A,9 against dealer 10,6, who draws a 2
  const state = gameReducer(deal(['A', '10', 'A', '6', '5', '9', '2', ...ranks(filler())]), { type: 'SPLIT' });
  assert.equal(state.phase, 'done');
  assert.deepEqual(state.splitHands.map((hand) => ranks(hand.cards)), [['A', '5'], ['A', '9']]);
  assert.deepEqual(ranks(state.dealerHand), ['10', '6', '2']);
  assert.deepEqual(state.splitHands.map((hand) => hand.result), ['lose', 'win']);
  assert.equal(gameReducer(state, { type: 'HIT' }), state);
});

test('an ace and a ten after splitting aces is 21, not blackjack, and pays even money', () => {
  const state = gameReducer(deal(['A', '10', 'A', '7', 'K', '9', ...ranks(filler())]), { type: 'SPLIT' });
  assert.deepEqual(state.splitHands.map((hand) => hand.result), ['win', 'win']);
  assert.equal(state.balance, 550);
  assert.equal(state.lastRound.profit, 50);
});

// ---- Doubles ----

test('a double takes exactly one card, even on a low total', () => {
  const state = gameReducer(deal(['2', '10', '3', '8', '2', ...ranks(filler())]), { type: 'DOUBLE' });
  assert.deepEqual(ranks(state.playerHand), ['2', '3', '2']);
  assert.equal(state.phase, 'done');
  assert.equal(state.result, 'lose');
  assert.equal(state.balance, 450);
  assert.equal(state.lastRound.wager, 50);
});

test('doubling in free play draws one card without touching the balance', () => {
  const free = gameReducer(initialState, { type: 'SET_FREE_PLAY', enabled: true });
  const state = gameReducer(gameReducer(free, { type: 'DEAL', deck: deck('5', '10', '6', '8', '10') }), { type: 'DOUBLE' });
  assert.equal(state.playerHand.length, 3);
  assert.equal(state.result, 'win');
  assert.equal(state.balance, 500);
  assert.equal(state.lastRound.wager, 0);
});

test('doubling the second split hand doubles only that hand', () => {
  // 8,3 stands on 11; 8,2 doubles into a 10 for 20; dealer has 17
  const split = gameReducer(deal(['8', '10', '8', '7', '3', '2', '10', ...ranks(filler())]), { type: 'SPLIT' });
  const done = gameReducer(gameReducer(split, { type: 'STAND' }), { type: 'DOUBLE' });
  assert.deepEqual(done.splitHands.map((hand) => hand.bet), [25, 50]);
  assert.deepEqual(done.splitHands.map((hand) => hand.doubled), [false, true]);
  assert.deepEqual(done.splitHands.map((hand) => hand.result), ['lose', 'win']);
  assert.equal(done.balance, 525);
  assert.deepEqual(done.lastRound, { wager: 75, returned: 100, profit: 25, bailout: 0, freePlay: false });
  assert.equal(openingWager(done), 25);
});

// ---- Actions that should do nothing ----

test('betting is ignored without the money, during a hand, or in free play', () => {
  const poor = { ...initialState, balance: 20 };
  assert.equal(gameReducer(poor, { type: 'PLACE_BET', amount: 25 }), poor);
  const playing = deal(['10', '6', '7', '10']);
  assert.equal(gameReducer(playing, { type: 'PLACE_BET', amount: 5 }), playing);
  assert.equal(gameReducer(playing, { type: 'CLEAR_BET' }), playing);
  const free = gameReducer(initialState, { type: 'SET_FREE_PLAY', enabled: true });
  assert.equal(gameReducer(free, { type: 'PLACE_BET', amount: 5 }), free);
  assert.equal(gameReducer(free, { type: 'CLEAR_BET' }), free);
});

test('dealing is ignored with no bet or during a hand', () => {
  const cards = { type: 'DEAL', deck: deck('10', '6', '7', '10') };
  assert.equal(gameReducer(initialState, cards), initialState);
  const playing = deal(['10', '6', '7', '10']);
  assert.equal(gameReducer(playing, cards), playing);
});

test('player actions are ignored outside the player turn or when not allowed', () => {
  for (const state of [initialState, finished()]) {
    for (const type of ['HIT', 'STAND', 'DOUBLE', 'SPLIT', 'SURRENDER']) {
      assert.equal(gameReducer(state, { type }), state, `${type} in ${state.phase}`);
    }
  }
  const noPair = deal(['8', '10', '9', '7']);
  assert.equal(gameReducer(noPair, { type: 'SPLIT' }), noPair);
  const afterHit = gameReducer(deal(['2', '10', '3', '8', '4', ...ranks(filler())]), { type: 'HIT' });
  assert.equal(afterHit.playerHand.length, 3);
  assert.equal(gameReducer(afterHit, { type: 'DOUBLE' }), afterHit);
});

test('mode and rule changes are ignored during a hand or when nothing changes', () => {
  const playing = deal(['10', '6', '7', '10']);
  assert.equal(gameReducer(playing, { type: 'SET_FREE_PLAY', enabled: true }), playing);
  assert.equal(gameReducer(playing, { type: 'SET_HOUSE_RULES', rules: { ...playing.rules, numDecks: 1 } }), playing);
  assert.equal(gameReducer(initialState, { type: 'SET_FREE_PLAY', enabled: false }), initialState);
});

test('turning free play on refunds the pending bet', () => {
  const bet = gameReducer(initialState, { type: 'PLACE_BET', amount: 25 });
  const free = gameReducer(bet, { type: 'SET_FREE_PLAY', enabled: true });
  assert.equal(free.freePlay, true);
  assert.equal(free.balance, 500);
  assert.equal(free.currentBet, 0);
  const back = gameReducer(free, { type: 'SET_FREE_PLAY', enabled: false });
  assert.equal(back.freePlay, false);
  assert.equal(back.balance, 500);
});

// ---- Purity ----

test('no action modifies the state or deck it is given', () => {
  const stateCards = ['8', '10', '8', '6', '3', '5', '9', ...ranks(filler(20))];
  const newCards = deck('10', '6', '7', '10', ...ranks(filler(20)));
  const states = [initialState, deal(stateCards), finished()];
  const actions = [
    { type: 'HIT' }, { type: 'STAND' }, { type: 'DOUBLE' }, { type: 'SPLIT' }, { type: 'SURRENDER' },
    { type: 'PLACE_BET', amount: 5 }, { type: 'CLEAR_BET' }, { type: 'ALL_IN' },
    { type: 'SET_FREE_PLAY', enabled: true }, { type: 'SET_NEGATIVE_BALANCE', enabled: true },
    { type: 'SET_HOUSE_RULES', rules: { ...initialState.rules, numDecks: 2 } },
    { type: 'DEAL', deck: newCards }, { type: 'REBET_AND_DEAL', deck: newCards },
  ];
  for (const state of states) {
    for (const action of actions) {
      const before = frozen(state);
      // Frozen inputs make any modification throw
      gameReducer(before, frozen(action));
      assert.deepEqual(before, state, `${action.type} in ${state.phase}`);
    }
  }
});
