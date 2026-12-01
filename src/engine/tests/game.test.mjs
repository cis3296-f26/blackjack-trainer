import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleUrl } from './load-module.mjs';

const { gameReducer, initialState, openingWager, canRebet, canDouble, canSplit, canSurrender, returnedChips, settleRoundBet } = await import(await moduleUrl(new URL('../game.ts', import.meta.url)));
const { shoeStatus, resultReason } = await import(await moduleUrl(new URL('../presentation.ts', import.meta.url)));
const { createShoe } = await import(await moduleUrl(new URL('../shoe.ts', import.meta.url)));
const card = rank => ({ rank, suit: '♠' });
const deck = (...ranks) => ranks.map(card);
const deal = (ranks, amount = 25) => gameReducer(gameReducer(initialState, { type: 'PLACE_BET', amount }), { type: 'DEAL', deck: deck(...ranks) });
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

test('shoe display follows every deck setting, active cards, and the actual cut threshold', () => {
  for (const numDecks of [1, 2, 4, 6, 8]) {
    const state = { ...initialState, rules: { numDecks, penetration: 0.8 } };
    const fresh = shoeStatus(state);
    assert.equal(fresh.total, numDecks * 52);
    assert.equal(fresh.remaining, fresh.total);
    assert.equal(fresh.discarded, 0);
    assert.equal(fresh.cutPercent, Math.max(20, Math.round(numDecks * 52 * 0.2)) / (numDecks * 52) * 100);
    const playing = { ...state, phase: 'playerTurn', deck: createShoe(numDecks).slice(10), playerHand: deck('10', '7'), dealerHand: deck('6', '10') };
    assert.equal(shoeStatus(playing).discarded, 6);
    assert.equal(shoeStatus({ ...playing, phase: 'done' }).discarded, 10);
  }
});

test('changing deck count after a round resets shoe indicators without counting old hands', () => {
  const next = gameReducer(finished(), { type: 'SET_HOUSE_RULES', rules: { numDecks: 1, penetration: 0.75 } });
  assert.equal(shoeStatus(next).remaining, 52);
  assert.equal(shoeStatus(next).discarded, 0);
});

test('result reasons cover busts, dealer blackjack, and tied blackjacks', () => {
  assert.equal(resultReason({ ...initialState, playerHand: deck('10', '9', '5'), dealerHand: deck('10', '8') }), 'Your 24 is over 21. You bust.');
  assert.equal(resultReason({ ...initialState, playerHand: deck('10', '9'), dealerHand: deck('10', '8', '5') }), 'The dealer busts with 23.');
  assert.equal(resultReason({ ...initialState, playerHand: deck('10', '9'), dealerHand: deck('A', 'K') }), 'The dealer has blackjack.');
  assert.equal(resultReason({ ...initialState, playerHand: deck('A', '10'), dealerHand: deck('A', 'K') }), 'You and the dealer both have blackjack.');
});

const withRules = (changes) => gameReducer(initialState, { type: 'SET_HOUSE_RULES', rules: { ...initialState.rules, ...changes } });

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

const dealENHC = (...ranks) => gameReducer(
  gameReducer(withRules({ dealerPeeks: false }), { type: 'PLACE_BET', amount: 25 }),
  { type: 'DEAL', deck: deck(...ranks) },
);

test('ENHC deals only an upcard and checks blackjack after player decisions', () => {
  const playing = dealENHC('5', 'A', '6', '10', 'K');
  assert.equal(playing.phase, 'playerTurn');
  assert.deepEqual(playing.dealerHand.map(c => c.rank), ['A']);
  assert.equal(canSurrender(playing), false);
  assert.equal(gameReducer(playing, { type: 'SURRENDER' }), playing);
  const done = gameReducer(playing, { type: 'DOUBLE' });
  assert.equal(done.phase, 'done');
  assert.equal(done.result, 'lose');
  assert.equal(done.playerHand.at(-1).rank, '10');
  assert.deepEqual(done.dealerHand.map(c => c.rank), ['A', 'K']);
  assert.equal(done.lastRound.wager, 50);
  assert.equal(done.lastRound.profit, -50);
});

test('ENHC dealer blackjack loses every split wager, including a split 21', () => {
  const split = gameReducer(dealENHC('A', '10', 'A', 'K', '9', 'A'), { type: 'SPLIT' });
  assert.equal(split.phase, 'done'); // split aces get one card and stand
  assert.deepEqual(split.splitHands.map(hand => hand.result), ['lose', 'lose']);
  assert.equal(split.lastRound.profit, -50);
});

test('ENHC resolves player naturals with the configured payout or a blackjack push', () => {
  const won = dealENHC('A', '6', 'K', '10');
  assert.equal(won.result, 'blackjack');
  assert.equal(won.lastRound.profit, 37);
  assert.deepEqual(won.dealerHand.map(c => c.rank), ['6', '10']);
  const push = dealENHC('A', '10', 'K', 'A');
  assert.equal(push.result, 'push');
  assert.equal(push.lastRound.profit, 0);
});

test('ENHC late surrender is allowed only when the upcard excludes blackjack', () => {
  const playing = dealENHC('10', '9', '6', '10');
  assert.equal(canSurrender(playing), true);
  const done = gameReducer(playing, { type: 'SURRENDER' });
  assert.equal(done.result, 'surrender');
  assert.equal(done.lastRound.profit, -13);
});

test('dealer soft-17 behavior agrees with the selected house rule', () => {
  const s17 = gameReducer(deal(['10', 'A', '8', '6', '2']), { type: 'STAND' });
  const h17 = gameReducer({ ...deal(['10', 'A', '8', '6', '2']),
    rules: { ...initialState.rules, dealerHitsSoft17: true } }, { type: 'STAND' });
  assert.equal(s17.result, 'win');
  assert.equal(h17.result, 'lose');
  assert.equal(h17.dealerHand.length, 3);
});
