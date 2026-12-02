import assert from 'node:assert/strict';
import test from 'node:test';
import { loadEngine } from './loadEngine.mjs';
import { deck, deal, frozen, withRules } from './helpers.mjs';

const { gameReducer, initialState } = await loadEngine('game');
const {
  stats_initalizer, emptyAccountStats, profit_hand, hand_record, roundRecord, recordRound, normalizeAccountStats,
  initialStatsSync, syncStats,
} = await loadEngine('stat');

const hand = (result, bet = 25, doubled = false, blackjackPayout = '3:2') => ({ result, bet, doubled, blackjackPayout });
const recordAll = (hands, start = stats_initalizer) => hands.reduce(hand_record, start);
// Plays one more round at the same bet with a stacked deck, ending it with the given action
const rebet = (state, ranks, action = 'STAND') => {
  const dealt = gameReducer(state, { type: 'REBET_AND_DEAL', deck: deck(...ranks) });
  return dealt.phase === 'done' ? dealt : gameReducer(dealt, { type: action });
};

test('profit_hand pays each result like the table settles it', () => {
  assert.equal(profit_hand(hand('win')), 25);
  assert.equal(profit_hand(hand('push')), 0);
  assert.equal(profit_hand(hand('lose')), -25);
  // Half of 25 rounds down to 12 back, so 13 is lost
  assert.equal(profit_hand(hand('surrender')), -13);
  assert.equal(profit_hand(hand('surrender', 10)), -5);
});

test('profit_hand uses the blackjack payout the hand was played under, rounded down', () => {
  assert.equal(profit_hand(hand('blackjack', 25, false, '3:2')), 37);
  assert.equal(profit_hand(hand('blackjack', 25, false, '6:5')), 30);
  assert.equal(profit_hand(hand('blackjack', 25, false, '1:1')), 25);
  assert.equal(profit_hand(hand('blackjack', 5, false, '3:2')), 7);
  assert.equal(profit_hand(hand('blackjack', 5, false, '6:5')), 6);
});

test('hand_record counts a blackjack as a win and a blackjack', () => {
  const stats = hand_record(stats_initalizer, hand('blackjack'));
  assert.deepEqual(stats, {
    ...stats_initalizer,
    handsPlayed: 1, wins: 1, blackjacks: 1, totalWagered: 25, netProfit: 37,
    biggestWin: 37, currentStreak: 1, longestWinStreak: 1,
  });
});

test('hand_record counts a surrender separately from losses', () => {
  const stats = hand_record(stats_initalizer, hand('surrender'));
  assert.equal(stats.surrenders, 1);
  assert.equal(stats.losses, 0);
  assert.equal(stats.wins, 0);
  assert.equal(stats.netProfit, -13);
  assert.equal(stats.biggestLoss, 13);
});

test('hand_record counts pushes and leaves money unchanged', () => {
  const stats = hand_record(stats_initalizer, hand('push'));
  assert.equal(stats.handsPlayed, 1);
  assert.equal(stats.pushes, 1);
  assert.equal(stats.totalWagered, 25);
  assert.equal(stats.netProfit, 0);
  assert.equal(stats.biggestWin, 0);
  assert.equal(stats.biggestLoss, 0);
});

test('streaks: wins and losses reset each other, pushes keep the streak, surrender is a loss', () => {
  const results = ['win', 'win', 'push', 'win', 'lose', 'surrender', 'lose', 'win'];
  const streaks = [];
  results.reduce((stats, result) => {
    const next = hand_record(stats, hand(result));
    streaks.push(next.currentStreak);
    return next;
  }, stats_initalizer);
  assert.deepEqual(streaks, [1, 2, 2, 3, -1, -2, -3, 1]);

  const final = recordAll(results.map((result) => hand(result)));
  assert.equal(final.longestWinStreak, 3);
  assert.equal(final.longestLossStreak, 3);
  assert.equal(final.currentStreak, 1);
});

test('a push at the start leaves the streak at zero', () => {
  const stats = recordAll([hand('push'), hand('push')]);
  assert.equal(stats.currentStreak, 0);
  assert.equal(stats.longestWinStreak, 0);
  assert.equal(stats.longestLossStreak, 0);
});

test('biggest win and biggest loss only ever go up', () => {
  const stats = recordAll([hand('win', 100), hand('win', 25), hand('lose', 50), hand('lose', 10), hand('push', 500)]);
  assert.equal(stats.biggestWin, 100);
  assert.equal(stats.biggestLoss, 50);
  assert.equal(stats.netProfit, 65);
  assert.equal(stats.totalWagered, 685);
});

test('doubleWins only counts doubled hands that won', () => {
  const stats = recordAll([
    hand('win', 50, true),
    hand('blackjack', 25, false),
    hand('lose', 50, true),
    hand('push', 50, true),
    hand('win', 25, false),
  ]);
  assert.equal(stats.doubles, 3);
  assert.equal(stats.doubleWins, 1);
  assert.equal(stats.wins, 3);
});

test('hand_record returns new stats without modifying the input', () => {
  const before = frozen(stats_initalizer);
  const after = hand_record(before, hand('win'));
  assert.notEqual(after, before);
  assert.deepEqual(before, stats_initalizer);
});

test('roundRecord is null until the round is finished', () => {
  assert.equal(roundRecord(initialState), null);
  assert.equal(roundRecord(deal(['10', '6', '7', '10'])), null);
});

test('roundRecord for a single hand uses the wager and the table payout', () => {
  const won = gameReducer(deal(['10', '10', '10', '8']), { type: 'STAND' });
  assert.deepEqual(roundRecord(won), {
    mode: 'betting',
    split: false,
    hands: [{ result: 'win', bet: 25, doubled: false, blackjackPayout: '3:2' }],
  });

  const sixFive = gameReducer(gameReducer(withRules({ blackjackPayout: '6:5' }), { type: 'PLACE_BET', amount: 25 }),
    { type: 'DEAL', deck: deck('A', '10', 'K', '8') });
  assert.deepEqual(roundRecord(sixFive).hands, [{ result: 'blackjack', bet: 25, doubled: false, blackjackPayout: '6:5' }]);
  assert.equal(recordRound(emptyAccountStats, roundRecord(sixFive)).betting.netProfit, 30);
});

test('roundRecord for a doubled hand records the doubled bet', () => {
  const doubled = gameReducer(deal(['5', '10', '6', '8', '10']), { type: 'DOUBLE' });
  assert.deepEqual(roundRecord(doubled).hands, [{ result: 'win', bet: 50, doubled: true, blackjackPayout: '3:2' }]);
  const stats = recordRound(emptyAccountStats, roundRecord(doubled)).betting;
  assert.equal(stats.netProfit, doubled.balance - initialState.balance);
  assert.equal(stats.doubles, 1);
  assert.equal(stats.doubleWins, 1);
});

test('a split round records each hand and counts one split', () => {
  // Hands 8,3 (doubled to 21) and 8,10 (18) against the dealer's 17
  const split = gameReducer(deal(['8', '10', '8', '7', '3', '10', '10']), { type: 'SPLIT' });
  const done = gameReducer(gameReducer(split, { type: 'DOUBLE' }), { type: 'STAND' });
  const round = roundRecord(done);
  assert.equal(round.split, true);
  assert.deepEqual(round.hands, [
    { result: 'win', bet: 50, doubled: true, blackjackPayout: '3:2' },
    { result: 'win', bet: 25, doubled: false, blackjackPayout: '3:2' },
  ]);

  const stats = recordRound(emptyAccountStats, round).betting;
  assert.equal(stats.handsPlayed, 2);
  assert.equal(stats.splits, 1);
  assert.equal(stats.wins, 2);
  assert.equal(stats.doubles, 1);
  assert.equal(stats.totalWagered, 75);
  assert.equal(stats.netProfit, done.balance - initialState.balance);
  assert.equal(stats.currentStreak, 2);
});

test('a surrendered round records half the bet lost', () => {
  const surrendered = gameReducer(deal(['10', '10', '6', '8']), { type: 'SURRENDER' });
  const stats = recordRound(emptyAccountStats, roundRecord(surrendered)).betting;
  assert.equal(stats.surrenders, 1);
  assert.equal(stats.netProfit, surrendered.balance - initialState.balance);
});

test('a bailout round records the full loss, not the refill', () => {
  const broke = gameReducer(deal(['10', '10', '7', '8'], 500), { type: 'STAND' });
  assert.equal(broke.lastRound.bailout, 100);
  const stats = recordRound(emptyAccountStats, roundRecord(broke)).betting;
  assert.equal(stats.netProfit, -500);
  assert.equal(stats.netProfit, broke.lastRound.profit);
});

test('free play rounds go to the free play stats with no money', () => {
  const free = gameReducer(initialState, { type: 'SET_FREE_PLAY', enabled: true });
  const won = gameReducer(gameReducer(free, { type: 'DEAL', deck: deck('10', '10', '10', '8') }), { type: 'STAND' });
  const round = roundRecord(won);
  assert.equal(round.mode, 'freePlay');
  assert.equal(round.hands[0].bet, 0);

  const stats = recordRound(emptyAccountStats, round);
  assert.deepEqual(stats.betting, stats_initalizer);
  assert.equal(stats.freePlay.handsPlayed, 1);
  assert.equal(stats.freePlay.wins, 1);
  assert.equal(stats.freePlay.totalWagered, 0);
  assert.equal(stats.freePlay.netProfit, 0);
});

test('recordRound only changes its own mode and does not modify the input', () => {
  const before = frozen(emptyAccountStats);
  const after = recordRound(before, { mode: 'betting', split: false, hands: [hand('win')] });
  assert.deepEqual(before, emptyAccountStats);
  assert.equal(after.freePlay, before.freePlay);
  assert.equal(after.betting.wins, 1);
  // The shared starting stats must still be empty for the next account
  assert.deepEqual(emptyAccountStats.betting, stats_initalizer);
  assert.equal(stats_initalizer.handsPlayed, 0);
});

test('stats over several real rounds add up to the actual change in balance', () => {
  let state = gameReducer(deal(['10', '10', '10', '8']), { type: 'STAND' }); // win +25
  let stats = recordRound(emptyAccountStats, roundRecord(state));
  for (const [ranks, action] of [
    [['10', '10', '7', '8'], 'STAND'],     // lose -25
    [['10', '10', '6', '8'], 'SURRENDER'], // surrender -13
    [['A', '10', 'K', '8'], 'STAND'],      // blackjack +37, settled at the deal
    [['10', '10', '8', '8'], 'STAND'],     // push 0
  ]) {
    state = rebet(state, ranks, action);
    stats = recordRound(stats, roundRecord(state));
  }
  assert.equal(state.balance, 524);
  assert.equal(stats.betting.netProfit, state.balance - initialState.balance);
  assert.equal(stats.betting.handsPlayed, 5);
  assert.equal(stats.betting.totalWagered, 125);
  assert.deepEqual(
    [stats.betting.wins, stats.betting.losses, stats.betting.surrenders, stats.betting.pushes, stats.betting.blackjacks],
    [2, 1, 1, 1, 1],
  );
  assert.equal(stats.betting.currentStreak, 1);
  assert.equal(stats.betting.longestLossStreak, 2);
});

test('normalizeAccountStats gives empty stats for missing or invalid saves', () => {
  for (const raw of [null, undefined, 'stats', 42, [], {}]) {
    assert.deepEqual(normalizeAccountStats(raw), emptyAccountStats);
  }
  assert.deepEqual(normalizeAccountStats({ betting: 'x', freePlay: null }), emptyAccountStats);
});

test('normalizeAccountStats keeps valid fields and zeroes invalid ones one by one', () => {
  const stats = normalizeAccountStats({
    betting: { wins: 3, losses: '4', pushes: NaN, blackjacks: Infinity, netProfit: -40, handsPlayed: null },
  });
  assert.deepEqual(stats.betting, { ...stats_initalizer, wins: 3, netProfit: -40 });
  assert.deepEqual(stats.freePlay, stats_initalizer);
});

test('normalizeAccountStats drops unknown fields like the Firestore timestamp', () => {
  const stats = normalizeAccountStats({
    betting: { ...stats_initalizer, wins: 2, somethingOld: 7 },
    freePlay: stats_initalizer,
    updatedAt: { seconds: 1, nanoseconds: 0 },
  });
  assert.deepEqual(Object.keys(stats), ['betting', 'freePlay']);
  assert.deepEqual(Object.keys(stats.betting), Object.keys(stats_initalizer));
  assert.equal(stats.betting.wins, 2);
});

test('recorded stats survive a save and load unchanged', () => {
  const won = gameReducer(deal(['10', '10', '10', '8']), { type: 'STAND' });
  const stats = recordRound(emptyAccountStats, roundRecord(won));
  assert.deepEqual(normalizeAccountStats(JSON.parse(JSON.stringify(stats))), stats);
});

// ---- Keeping stats in step with the saved copy ----

const win = { mode: 'betting', split: false, hands: [hand('win')] };
const loss = { mode: 'betting', split: false, hands: [hand('lose')] };
const freeWin = { mode: 'freePlay', split: false, hands: [hand('win', 0)] };
// Stats already saved for this account from earlier sessions
const savedStats = recordRound(recordRound(emptyAccountStats, win), win);

test('rounds finished before loading wait and nothing is saved', () => {
  const { sync, save } = syncStats(initialStatsSync, { type: 'record', round: win });
  assert.equal(save, null);
  assert.equal(sync.stats, null);
  assert.deepEqual(sync.queued, [win]);
  const second = syncStats(sync, { type: 'record', round: loss });
  assert.equal(second.save, null);
  assert.deepEqual(second.sync.queued, [win, loss]);
});

test('loading with nothing waiting shows the saved stats without saving', () => {
  const { sync, save } = syncStats(initialStatsSync, { type: 'loaded', saved: savedStats });
  assert.equal(save, null);
  assert.equal(sync.stats, savedStats);
  assert.deepEqual(sync.queued, []);
});

test('waiting rounds are added on top of the saved stats, in order, and saved', () => {
  let sync = initialStatsSync;
  for (const round of [win, loss, freeWin]) sync = syncStats(sync, { type: 'record', round }).sync;
  const loaded = syncStats(sync, { type: 'loaded', saved: savedStats });
  const expected = [win, loss, freeWin].reduce(recordRound, savedStats);
  assert.deepEqual(loaded.sync.stats, expected);
  assert.equal(loaded.save, loaded.sync.stats);
  assert.deepEqual(loaded.sync.queued, []);
  // The saved history is kept, not replaced by the rounds played while loading
  assert.equal(loaded.sync.stats.betting.handsPlayed, 4);
  assert.equal(loaded.sync.stats.betting.currentStreak, -1);
  assert.equal(loaded.sync.stats.freePlay.handsPlayed, 1);
});

test('after loading, every round is recorded and saved right away', () => {
  let { sync } = syncStats(initialStatsSync, { type: 'loaded', saved: savedStats });
  const first = syncStats(sync, { type: 'record', round: loss });
  assert.deepEqual(first.sync.stats, recordRound(savedStats, loss));
  assert.equal(first.save, first.sync.stats);
  sync = first.sync;
  const second = syncStats(sync, { type: 'record', round: win });
  assert.deepEqual(second.save, recordRound(recordRound(savedStats, loss), win));
  assert.deepEqual(second.sync.queued, []);
});

test('reset clears and saves loaded stats, but does nothing before they load', () => {
  const waiting = syncStats(initialStatsSync, { type: 'record', round: win }).sync;
  const early = syncStats(waiting, { type: 'reset' });
  assert.equal(early.save, null);
  assert.equal(early.sync, waiting);

  const loaded = syncStats(initialStatsSync, { type: 'loaded', saved: savedStats }).sync;
  const cleared = syncStats(loaded, { type: 'reset' });
  assert.deepEqual(cleared.sync.stats, emptyAccountStats);
  assert.deepEqual(cleared.save, emptyAccountStats);
  // Rounds after a reset start from zero
  assert.equal(syncStats(cleared.sync, { type: 'record', round: win }).save.betting.handsPlayed, 1);
});

test('syncStats never modifies the state or stats it is given', () => {
  const waiting = frozen(syncStats(initialStatsSync, { type: 'record', round: win }).sync);
  const loadedFrozen = frozen(syncStats(initialStatsSync, { type: 'loaded', saved: savedStats }).sync);
  const saved = frozen(savedStats);
  for (const sync of [frozen(initialStatsSync), waiting, loadedFrozen]) {
    for (const event of [{ type: 'record', round: frozen(loss) }, { type: 'reset' }, { type: 'loaded', saved }]) {
      syncStats(sync, event);
    }
  }
  assert.deepEqual(initialStatsSync, { stats: null, queued: [] });
  assert.deepEqual(emptyAccountStats.betting, stats_initalizer);
});
