import assert from 'node:assert/strict';
import test from 'node:test';
import { loadEngine } from './loadEngine.mjs';
import { deck } from './helpers.mjs';

const { handValue, isBust, isBlackjack } = await loadEngine('hand');

test('hand totals and soft/hard for common hands', () => {
  const cases = [
    [['10', '7'], 17, false],
    [['K', 'Q'], 20, false],
    [['J', '2', '3'], 15, false],
    [['A', '6'], 17, true],
    [['A', 'K'], 21, true],
    [['A', '6', '10'], 17, false], // the ace has to drop to 1
    [['A', '5', '5'], 21, true],
    [['K', 'Q', '2'], 22, false],
  ];
  for (const [ranks, total, soft] of cases) {
    assert.deepEqual(handValue(deck(...ranks)), { total, soft }, ranks.join(','));
  }
});

test('only one ace can count as 11', () => {
  const cases = [
    [['A', 'A'], 12, true],
    [['A', 'A', '9'], 21, true],
    [['A', 'A', '10'], 12, false],
    [['A', 'A', 'A'], 13, true],
    [['A', 'A', 'A', 'A'], 14, true],
    [['A', 'A', 'A', 'A', '7'], 21, true],
    [['A', 'A', 'A', 'A', '8'], 12, false],
    [['A', '9', 'A', 'K'], 21, false],
  ];
  for (const [ranks, total, soft] of cases) {
    assert.deepEqual(handValue(deck(...ranks)), { total, soft }, ranks.join(','));
  }
});

test('an empty hand is worth zero', () => {
  assert.deepEqual(handValue([]), { total: 0, soft: false });
});

test('a hand busts only over 21', () => {
  assert.equal(isBust(deck('10', '9', '2')), false);
  assert.equal(isBust(deck('10', '9', '3')), true);
  assert.equal(isBust(deck('A', 'K', 'Q')), false); // ace drops to 1 for 21
  assert.equal(isBust(deck('A', 'K', 'Q', '2')), true);
});

test('blackjack is an ace and a ten-value card as the first two cards only', () => {
  for (const ten of ['10', 'J', 'Q', 'K']) {
    assert.equal(isBlackjack(deck('A', ten)), true, ten);
    assert.equal(isBlackjack(deck(ten, 'A')), true, ten);
  }
  assert.equal(isBlackjack(deck('7', '7', '7')), false);
  assert.equal(isBlackjack(deck('A', '5', '5')), false);
  assert.equal(isBlackjack(deck('A', '9')), false);
  assert.equal(isBlackjack([]), false);
});
