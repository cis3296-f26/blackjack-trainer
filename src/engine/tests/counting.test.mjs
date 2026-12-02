import assert from 'node:assert/strict';
import test from 'node:test';
import { loadEngine } from './loadEngine.mjs';
import { card, deck, deal } from './helpers.mjs';

const { gameReducer, initialState } = await loadEngine('game');
const { createShoe } = await loadEngine('shoe');
const { DECK_OPTIONS } = await loadEngine('rules');
const {
  hiLoValue, formatSignedCount, sumHiLo, getVisibleTableCards, calculateTrueCount, recommendedBetUnits,
} = await loadEngine('counting');

const ranks = (cards) => cards.map((c) => c.rank);

test('Hi-Lo values: 2-6 are +1, 7-9 are 0, tens and aces are -1', () => {
  for (const rank of ['2', '3', '4', '5', '6']) assert.equal(hiLoValue(card(rank)), 1, rank);
  for (const rank of ['7', '8', '9']) assert.equal(hiLoValue(card(rank)), 0, rank);
  for (const rank of ['10', 'J', 'Q', 'K', 'A']) assert.equal(hiLoValue(card(rank)), -1, rank);
});

test('a full shoe of any size counts to zero', () => {
  for (const numDecks of DECK_OPTIONS) {
    assert.equal(sumHiLo(createShoe(numDecks)), 0, `${numDecks} decks`);
  }
  assert.equal(sumHiLo([]), 0);
});

test('sumHiLo adds up a mix of cards', () => {
  assert.equal(sumHiLo(deck('2', '5', 'K', '8', 'A', '6')), 1);
  assert.equal(sumHiLo(deck('10', 'J', 'Q')), -3);
});

test('formatSignedCount puts a plus sign on positive counts only', () => {
  assert.equal(formatSignedCount(3), '+3');
  assert.equal(formatSignedCount(0), '0');
  assert.equal(formatSignedCount(-2), '-2');
  assert.equal(formatSignedCount(1.5), '+1.5');
});

test('no cards are visible before the first deal', () => {
  assert.deepEqual(getVisibleTableCards(initialState, true), []);
  assert.deepEqual(getVisibleTableCards(initialState, false), []);
});

test('the dealer hole card is not counted while it is face down', () => {
  // Player 5,6; dealer K up with 9 in the hole
  const state = deal(['5', 'K', '6', '9']);
  assert.deepEqual(ranks(getVisibleTableCards(state, true)), ['K', '5', '6']);
  assert.deepEqual(ranks(getVisibleTableCards(state, false)), ['K', '9', '5', '6']);
  assert.equal(sumHiLo(getVisibleTableCards(state, true)), 1);
  assert.equal(sumHiLo(getVisibleTableCards(state, false)), 1);
});

test('cards drawn by the player are visible', () => {
  const hit = gameReducer(deal(['2', 'K', '3', '9', '4']), { type: 'HIT' });
  assert.deepEqual(ranks(getVisibleTableCards(hit, true)), ['K', '2', '3', '4']);
});

test('every split hand is visible, not just the active one', () => {
  const split = gameReducer(deal(['8', '10', '8', '7', '3', '10', '10']), { type: 'SPLIT' });
  assert.deepEqual(ranks(split.playerHand), ['8', '3']);
  assert.deepEqual(ranks(getVisibleTableCards(split, true)), ['10', '8', '3', '8', '10']);
  assert.equal(sumHiLo(getVisibleTableCards(split, true)), -1);
});

test('true count divides the running count by decks remaining', () => {
  assert.equal(calculateTrueCount(6, 104), 3);
  assert.equal(calculateTrueCount(6, 312), 1);
  assert.equal(calculateTrueCount(-6, 156), -2);
  assert.equal(calculateTrueCount(0, 52), 0);
});

test('true count rounds to one decimal place', () => {
  assert.equal(calculateTrueCount(7, 312), 1.2);   // 1.1666...
  assert.equal(calculateTrueCount(-4, 156), -1.3); // -1.333...
  assert.equal(calculateTrueCount(5, 78), 3.3);    // 3.333...
});

test('true count never divides by less than half a deck', () => {
  assert.equal(calculateTrueCount(5, 26), 10);
  assert.equal(calculateTrueCount(5, 10), 10);
  assert.equal(calculateTrueCount(5, 0), 10);
});

test('bet ramp: 1 unit up to TC +1, then 2, 4, 6 and 8 units', () => {
  const units = (tc) => recommendedBetUnits(tc).units;
  for (const tc of [-5, -0.5, 0, 1, 1.9]) assert.equal(units(tc), 1, `TC ${tc}`);
  assert.equal(units(2), 2);
  assert.equal(units(2.9), 2);
  assert.equal(units(3), 4);
  assert.equal(units(3.5), 4);
  assert.equal(units(4), 6);
  assert.equal(units(4.9), 6);
  assert.equal(units(5), 8);
  assert.equal(units(12), 8);
});

test('every bet ramp step comes with advice', () => {
  for (const tc of [0, 2, 3, 4, 5]) {
    const { advice } = recommendedBetUnits(tc);
    assert.equal(typeof advice, 'string');
    assert.ok(advice.length > 0);
  }
});
