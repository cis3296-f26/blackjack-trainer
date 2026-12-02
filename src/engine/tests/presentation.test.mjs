import assert from 'node:assert/strict';
import test from 'node:test';
import { loadEngine } from './loadEngine.mjs';
import { deck, deal } from './helpers.mjs';

const { gameReducer, initialState } = await loadEngine('game');
const { formatMoney, shoeStatus, resultReason } = await loadEngine('presentation');
const { createShoe } = await loadEngine('shoe');

const finished = () => gameReducer(deal(['10', '10', '10', '8']), { type: 'STAND' });
const splitHand = (ranks, result) => ({ cards: deck(...ranks), bet: 25, doubled: false, complete: true, result });

test('money shows the minus sign before the dollar sign', () => {
  assert.equal(formatMoney(50), '$50');
  assert.equal(formatMoney(0), '$0');
  assert.equal(formatMoney(-50), '−$50');
  assert.equal(formatMoney(1250), '$1250');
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

test('cards in every split hand count as in play, not discarded', () => {
  const state = {
    ...initialState,
    phase: 'playerTurn',
    deck: createShoe(6).slice(12),
    splitHands: [splitHand(['8', '3'], null), splitHand(['8', '10'], null)],
    playerHand: deck('8', '3'),
    dealerHand: deck('10', '7'),
  };
  // 12 cards dealt: 6 on the table, 6 discarded from earlier hands
  assert.equal(shoeStatus(state).discarded, 6);
});

test('reshuffleNext turns on once the shoe drops below the cut card', () => {
  // Default 6 decks at 75% cuts at 78 cards left
  assert.equal(shoeStatus({ ...initialState, deck: createShoe(6).slice(0, 78) }).reshuffleNext, false);
  assert.equal(shoeStatus({ ...initialState, deck: createShoe(6).slice(0, 77) }).reshuffleNext, true);
  // An empty shoe is about to be replaced, so there is nothing to warn about
  assert.equal(shoeStatus(initialState).reshuffleNext, false);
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

test('result reasons for a player blackjack, a tie, and a dealer win', () => {
  assert.equal(resultReason({ ...initialState, playerHand: deck('K', 'A'), dealerHand: deck('10', '8') }), 'An ace and a ten-value card: blackjack.');
  assert.equal(resultReason({ ...initialState, playerHand: deck('10', '8'), dealerHand: deck('9', '9') }), 'You and the dealer both have 18.');
  assert.equal(resultReason({ ...initialState, playerHand: deck('10', '8'), dealerHand: deck('10', '9') }), 'Dealer 19 beats your 18.');
  // A player bust is reported even when the dealer would also have busted
  assert.equal(resultReason({ ...initialState, playerHand: deck('10', '6', '9'), dealerHand: deck('10', '6', '8') }), 'Your 25 is over 21. You bust.');
});

test('split result reasons name each hand', () => {
  const state = (results) => ({
    ...initialState,
    splitHands: results.map((result) => splitHand(['8', '10'], result)),
  });
  assert.equal(resultReason(state(['push', 'lose'])), 'Hand 1 pushes, Hand 2 loses.');
  assert.equal(resultReason(state(['win', 'win'])), 'Hand 1 wins, Hand 2 wins.');
  assert.equal(resultReason(state([null, null])), 'Hand 1 is unsettled, Hand 2 is unsettled.');
});
