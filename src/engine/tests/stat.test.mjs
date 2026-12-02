import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleUrl } from './load-module.mjs';

const {
  profit_hand, hand_record, recordRound, roundRecord, normalizeAccountStats,
  stats_initalizer, emptyAccountStats,
} = await import(await moduleUrl(new URL('../stat.ts', import.meta.url)));
const { gameReducer, initialState } = await import(await moduleUrl(new URL('../game.ts', import.meta.url)));

const card = rank => ({ rank, suit: '♠' });
const deck = (...ranks) => ranks.map(card);
const deal = (ranks, amount = 25) => gameReducer(gameReducer(initialState, { type: 'PLACE_BET', amount }), { type: 'DEAL', deck: deck(...ranks) });
const freeDeal = ranks => gameReducer(gameReducer(initialState, { type: 'SET_FREE_PLAY', enabled: true }), { type: 'DEAL', deck: deck(...ranks) });
const hand = (result, bet = 25, doubled = false, blackjackPayout = '3:2') => ({ result, bet, doubled, blackjackPayout });
const play = (...hands) => hands.reduce(hand_record, stats_initalizer);

// profit_hand

test('profit_hand pays even money on a win, nothing on a push, and the bet on a loss', () => {
  assert.equal(profit_hand(hand('win')), 25);
  assert.equal(profit_hand(hand('push')), 0);
  assert.equal(profit_hand(hand('lose')), -25);
});

test('profit_hand pays blackjack at the table payout, rounded down', () => {
  assert.equal(profit_hand(hand('blackjack', 25, false, '3:2')), 37);
  assert.equal(profit_hand(hand('blackjack', 25, false, '6:5')), 30);
  assert.equal(profit_hand(hand('blackjack', 25, false, '1:1')), 25);
});

test('profit_hand on a surrender loses the half the table keeps (rounded in the house favor)', () => {
  assert.equal(profit_hand(hand('surrender', 25)), -13);
  assert.equal(profit_hand(hand('surrender', 20)), -10);
});

// hand_record counters

test('hand_record counts each result in the right fields', () => {
  const stats = play(hand('win'), hand('blackjack'), hand('lose'), hand('push'), hand('surrender'));
  assert.equal(stats.handsPlayed, 5);
  assert.equal(stats.wins, 2); // a blackjack is also a win
  assert.equal(stats.blackjacks, 1);
  assert.equal(stats.losses, 1); // a surrender is not counted as a loss
  assert.equal(stats.surrenders, 1);
  assert.equal(stats.pushes, 1);
  assert.equal(stats.totalWagered, 125);
  assert.equal(stats.netProfit, 25 + 37 - 25 + 0 - 13);
  assert.equal(stats.biggestWin, 37);
  assert.equal(stats.biggestLoss, 25);
});

test('hand_record counts doubles, and double wins only when the doubled hand wins', () => {
  const stats = play(hand('win', 50, true), hand('lose', 50, true), hand('win', 25, false));
  assert.equal(stats.doubles, 2);
  assert.equal(stats.doubleWins, 1);
});

test('hand_record does not modify the stats it is given', () => {
  const before = { ...stats_initalizer };
  hand_record(stats_initalizer, hand('win'));
  assert.deepEqual(stats_initalizer, before);
});

// Streaks

test('a win streak builds and a loss flips it to -1 instead of carrying over', () => {
  const wins = play(hand('win'), hand('blackjack'), hand('win'));
  assert.equal(wins.currentStreak, 3);
  assert.equal(hand_record(wins, hand('lose')).currentStreak, -1);
  const losses = play(hand('lose'), hand('lose'));
  assert.equal(losses.currentStreak, -2);
  assert.equal(hand_record(losses, hand('win')).currentStreak, 1);
});

test('a push leaves the streak alone and a surrender counts as a loss for streaks', () => {
  assert.equal(play(hand('win'), hand('win'), hand('push')).currentStreak, 2);
  assert.equal(play(hand('lose'), hand('push')).currentStreak, -1);
  assert.equal(play(hand('lose'), hand('surrender')).currentStreak, -2);
});

test('longest streaks remember the best runs after the current streak ends', () => {
  const stats = play(
    hand('win'), hand('win'), hand('win'), // +3
    hand('lose'), hand('surrender'),       // -2
    hand('win'), hand('push'),             // +1
  );
  assert.equal(stats.currentStreak, 1);
  assert.equal(stats.longestWinStreak, 3);
  assert.equal(stats.longestLossStreak, 2);
});

// recordRound

test('recordRound counts a split once but each split hand as its own hand', () => {
  const round = { mode: 'betting', split: true, hands: [hand('win'), hand('lose')] };
  const stats = recordRound(emptyAccountStats, round);
  assert.equal(stats.betting.splits, 1);
  assert.equal(stats.betting.handsPlayed, 2);
  assert.equal(stats.betting.netProfit, 0);
});

test('recordRound keeps betting and free play stats separate', () => {
  const bet = recordRound(emptyAccountStats, { mode: 'betting', split: false, hands: [hand('win')] });
  assert.equal(bet.betting.wins, 1);
  assert.deepEqual(bet.freePlay, stats_initalizer);
  const free = recordRound(bet, { mode: 'freePlay', split: false, hands: [hand('lose', 0)] });
  assert.equal(free.freePlay.losses, 1);
  assert.equal(free.betting, bet.betting);
  assert.deepEqual(emptyAccountStats, { betting: stats_initalizer, freePlay: stats_initalizer });
});

// roundRecord with the real game reducer

test('roundRecord is null until the round is finished', () => {
  assert.equal(roundRecord(initialState), null);
  assert.equal(roundRecord(deal(['10', '6', '7', '10'])), null);
});

test('roundRecord captures a finished betting hand, including a natural', () => {
  const win = gameReducer(deal(['10', '10', '10', '8']), { type: 'STAND' });
  assert.deepEqual(roundRecord(win), { mode: 'betting', split: false, hands: [hand('win')] });
  const natural = deal(['A', '10', 'K', '7']);
  const record = roundRecord(natural);
  assert.deepEqual(record.hands, [hand('blackjack')]);
  assert.equal(recordRound(emptyAccountStats, record).betting.netProfit, 37);
});

test('roundRecord records a doubled hand with the doubled bet', () => {
  const doubled = gameReducer(deal(['5', '10', '6', '8', '10']), { type: 'DOUBLE' });
  assert.deepEqual(roundRecord(doubled).hands, [hand('win', 50, true)]);
});

test('roundRecord turns a split round into one record per hand', () => {
  const split = gameReducer(deal(['8', '10', '8', '7', '3', '10', '10']), { type: 'SPLIT' });
  const done = gameReducer(gameReducer(split, { type: 'DOUBLE' }), { type: 'STAND' });
  const record = roundRecord(done);
  assert.deepEqual(record, { mode: 'betting', split: true, hands: [hand('win', 50, true), hand('win', 25)] });
  const stats = recordRound(emptyAccountStats, record).betting;
  assert.equal(stats.handsPlayed, 2);
  assert.equal(stats.splits, 1);
  assert.equal(stats.doubleWins, 1);
  assert.equal(stats.totalWagered, 75);
  assert.equal(stats.netProfit, done.lastRound.profit);
});

test('free play rounds land in free play stats with no money tracked, split or not', () => {
  const win = gameReducer(freeDeal(['10', '10', '10', '8']), { type: 'STAND' });
  const split = gameReducer(freeDeal(['8', '10', '8', '7', '3', '10']), { type: 'SPLIT' });
  const splitDone = gameReducer(gameReducer(split, { type: 'STAND' }), { type: 'STAND' });
  assert.equal(splitDone.phase, 'done');

  const records = [roundRecord(win), roundRecord(splitDone)];
  for (const record of records) {
    assert.equal(record.mode, 'freePlay');
    for (const h of record.hands) assert.equal(h.bet, 0);
  }
  const stats = records.reduce(recordRound, emptyAccountStats);
  assert.deepEqual(stats.betting, stats_initalizer);
  assert.equal(stats.freePlay.handsPlayed, 3);
  assert.equal(stats.freePlay.splits, 1);
  for (const key of ['totalWagered', 'netProfit', 'biggestWin', 'biggestLoss']) {
    assert.equal(stats.freePlay[key], 0, key);
  }
});

// normalizeAccountStats (loading saved data)

test('normalizeAccountStats turns missing or garbage data into empty stats', () => {
  for (const raw of [null, undefined, 42, 'stats', [], {}]) {
    assert.deepEqual(normalizeAccountStats(raw), emptyAccountStats);
  }
});

test('normalizeAccountStats keeps valid fields and resets bad ones one by one', () => {
  const stats = normalizeAccountStats({
    betting: { wins: 4, losses: NaN, pushes: Infinity, netProfit: -30, blackjacks: '2', oldField: 9 },
    updatedAt: { seconds: 1 },
  });
  assert.deepEqual(stats.betting, { ...stats_initalizer, wins: 4, netProfit: -30 });
  assert.deepEqual(stats.freePlay, stats_initalizer);
  assert.deepEqual(Object.keys(stats), ['betting', 'freePlay']);
});
