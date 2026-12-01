import type { Card } from './types';
import { blackjackProfit, DEFAULT_HOUSE_RULES, doubleAllowedOnTotal, type HouseRules } from './rules';
import { activeBet, canDouble, canSplit, canSurrender, type GameState } from './game';

// Ten-value ranks are interchangeable in every supported rule.
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
const rankIndex = (card: Card) => ['10', 'J', 'Q', 'K'].includes(card.rank) ? 9 : RANKS.indexOf(card.rank);
// Index into RANKS
const RANK_VALUE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

// The dealer's final result is stored as an array of 7 probabilities:
//   index 0..4 -> dealer finishes on 17, 18, 19, 20, 21 (so index = total - 17)
//   index 5    -> dealer busts
//   index 6    -> dealer blackjack (ENHC only; peek has ruled it out)
// The dealer never finishes below 17 meaning they will keep hitting,
// so there are no slots for lower totals. (Under H17 a soft 17 keeps hitting too.)
const BUST = 5; // dealer outcome slots: 0..4 = 17..21, 5 = bust
const BLACKJACK = 6; // separate from an ordinary dealer 21
const emptyDistribution = () => Array<number>(7).fill(0);

export type Action = 'hit' | 'stand' | 'double' | 'split' | 'surrender';

// The house rules that change the math
export type StrategyRules = HouseRules;

export interface StrategyContext {
    fromSplit?: boolean;
    exposedCards?: Card[]; // other visible split hands; never the hidden hole card
    wager?: number; // enables the same whole-chip rounding as settlement
    doubleAfterSplit?: boolean;
}

export interface Outcome {
    ev: number; // expected profit per 1 unit bet: win = +1, lose = -1, push = 0
    win: number; // probability of winning the hand (0 to 1)
    push: number; // probability of tying the dealer (0 to 1)
    lose: number; // probability of losing the hand (0 to 1)
}

// What the UI needs to show a hint.
export interface Analysis {
    stand: Outcome;
    hit: Outcome; // assumes you play optimally after the first hit
    double: Outcome | null; // one card then stand; EV is per original unit bet
    split: Outcome | null; // EV for both bets; probabilities are per split hand
    surrender: Outcome | null; // late surrender: guaranteed loss of half the bet
    recommended: Action;
    dealerOutcomes: number[]; // P(17,18,19,20,ordinary 21,bust,blackjack)
}

// Math portion

interface Total {
    hard: number;
    hasAce: boolean;
}

const fromCards = (cards: Card[]): Total => ({
    hard: cards.reduce((sum, c) => sum + RANK_VALUE[rankIndex(c)], 0),
    hasAce: cards.some((c) => c.rank === 'A'),
});

const addRank = (t: Total, r: number): Total => ({
    hard: t.hard + RANK_VALUE[r],
    hasAce: t.hasAce || r === 0,
});

const isSoft = (t: Total): boolean => t.hasAce && t.hard + 10 <= 21;
const bestTotal = (t: Total): number => (isSoft(t) ? t.hard + 10 : t.hard);

//shared context + memo tables

interface Ctx {
    upcard: number; // rank index
    dealerHitsSoft17: boolean;
    dealerPeeks: boolean;
    dealerMemo: Map<string, number[]>;
    playerMemo: Map<string, Step>;
}

const sum = (counts: number[]) => counts.reduce((a, b) => a + b, 0);
const key = (t: Total, counts: number[]) => `${t.hard}|${t.hasAce}|${counts.join(',')}`;

// dealer

// Distribution of the dealer's final result, starting from `hand` and drawing from `counts`
function dealerFrom(hand: Total, counts: number[], ctx: Ctx): number[] {
    const total = bestTotal(hand);
    const dist = emptyDistribution();
    if (total > 21) {
        dist[BUST] = 1;
        return dist;
    }
    const hitsSoft17 = total === 17 && ctx.dealerHitsSoft17 && isSoft(hand);
    if (total >= 17 && !hitsSoft17) {
        dist[total - 17] = 1;
        return dist;
    }

    const k = key(hand, counts);
    const cached = ctx.dealerMemo.get(k);
    if (cached) return cached;

    const n = sum(counts);
    for (let r = 0; r < RANKS.length; r++) {
        if (counts[r] === 0) continue;
        const p = counts[r] / n;
        counts[r]--;
        const sub = dealerFrom(addRank(hand, r), counts, ctx);
        counts[r]++;
        for (let i = 0; i < dist.length; i++) dist[i] += p * sub[i];
    }
    ctx.dealerMemo.set(k, dist);
    return dist;
}

// Draw the dealer's second card, conditioning on no blackjack only after a peek.
function dealerDistribution(counts: number[], ctx: Ctx): number[] {
    const start = addRank({ hard: 0, hasAce: false }, ctx.upcard);
    const blocked = blockedHoleRanks(ctx);

    let n = 0;
    for (let r = 0; r < RANKS.length; r++) if (!blocked.includes(r)) n += counts[r];

    const dist = emptyDistribution();
    for (let r = 0; r < RANKS.length; r++) {
        if (blocked.includes(r) || counts[r] === 0) continue;
        const p = counts[r] / n;
        if ((ctx.upcard === 0 && r === 9) || (ctx.upcard === 9 && r === 0)) {
            dist[BLACKJACK] += p;
            continue;
        }
        counts[r]--;
        const sub = dealerFrom(addRank(start, r), counts, ctx);
        counts[r]++;
        for (let i = 0; i < dist.length; i++) dist[i] += p * sub[i];
    }
    return dist;
}

function blockedHoleRanks(ctx: Ctx): number[] {
    if (!ctx.dealerPeeks) return [];
    return ctx.upcard === 0 ? [9] : ctx.upcard === 9 ? [0] : [];
}

// A peek tells us something about the reserved hole card. Marginalize over
// that unknown card instead of drawing as if every unseen card were available.
function drawProbability(rank: number, counts: number[], ctx: Ctx): number {
    const n = sum(counts);
    const blocked = blockedHoleRanks(ctx);
    if (blocked.length === 0) return counts[rank] / n;
    const eligible = n - blocked.reduce((total, r) => total + counts[r], 0);
    return counts[rank] * (eligible - (blocked.includes(rank) ? 0 : 1)) / (eligible * (n - 1));
}

// player 

const LOSS: Outcome = { ev: -1, win: 0, push: 0, lose: 1 };

function standOutcome(player: number, dealer: number[]): Outcome {
    let win = dealer[BUST];
    let push = 0;
    let lose = dealer[BLACKJACK];
    for (let i = 0; i < BUST; i++) {
        const dealerTotal = 17 + i;
        if (player > dealerTotal) win += dealer[i];
        else if (player === dealerTotal) push += dealer[i];
        else lose += dealer[i];
    }
    return { ev: win - lose, win, push, lose };
}

interface Step {
    stand: Outcome;
    hit: Outcome;
    best: Outcome;
}

function playerStep(hand: Total, counts: number[], ctx: Ctx): Step {
    const k = key(hand, counts);
    const cached = ctx.playerMemo.get(k);
    if (cached) return cached;

    const stand = standOutcome(bestTotal(hand), dealerDistribution(counts, ctx));

    const hit: Outcome = { ev: 0, win: 0, push: 0, lose: 0 };
    for (let r = 0; r < RANKS.length; r++) {
        if (counts[r] === 0) continue;
        const p = drawProbability(r, counts, ctx);
        const next = addRank(hand, r);
        counts[r]--;
        const o = bestTotal(next) > 21 ? LOSS : playerStep(next, counts, ctx).best;
        counts[r]++;
        hit.win += p * o.win;
        hit.push += p * o.push;
        hit.lose += p * o.lose;
    }
    hit.ev = hit.win - hit.lose;

    const step: Step = { stand, hit, best: hit.ev > stand.ev ? hit : stand };
    ctx.playerMemo.set(k, step);
    return step;
}

// public API

function doubleOutcome(hand: Total, counts: number[], ctx: Ctx): Outcome {
    const outcome: Outcome = { ev: 0, win: 0, push: 0, lose: 0 };
    for (let r = 0; r < RANKS.length; r++) {
        if (counts[r] === 0) continue;
        const p = drawProbability(r, counts, ctx);
        const next = addRank(hand, r);
        counts[r]--;
        const result = bestTotal(next) > 21 ? LOSS
            : standOutcome(bestTotal(next), dealerDistribution(counts, ctx));
        counts[r]++;
        outcome.win += p * result.win;
        outcome.push += p * result.push;
        outcome.lose += p * result.lose;
    }
    outcome.ev = 2 * (outcome.win - outcome.lose);
    return outcome;
}

// `canDouble` is for limits outside the rules (e.g. the bankroll can't cover the extra bet);
// the first-two-cards and doubleOn restrictions are checked here either way
// Split and surrender are opt-in so existing callers keep their current hints.
export function analyzeHand(
    playerHand: Card[],
    dealerUpcard: Card,
    rules: StrategyRules,
    canDouble = true,
    canSplit = false,
    canSurrender = false,
    context: StrategyContext = {},
): Analysis {
    // Defaults also keep older saved/calling rule objects compatible.
    rules = { ...DEFAULT_HOUSE_RULES, ...rules };
    const counts = Array<number>(RANKS.length).fill(4 * rules.numDecks);
    counts[9] *= 4;
    for (const c of [...playerHand, dealerUpcard, ...(context.exposedCards ?? [])]) counts[rankIndex(c)]--;

    const ctx: Ctx = {
        upcard: rankIndex(dealerUpcard),
        dealerHitsSoft17: rules.dealerHitsSoft17,
        dealerPeeks: rules.dealerPeeks,
        dealerMemo: new Map(),
        playerMemo: new Map(),
    };

    const hand = fromCards(playerHand);
    const dealerOutcomes = dealerDistribution(counts, ctx);
    if (!context.fromSplit && playerHand.length === 2 && bestTotal(hand) === 21) {
        const push = dealerOutcomes[BLACKJACK];
        const payout = context.wager && context.wager > 0
            ? blackjackProfit(context.wager, rules.blackjackPayout) / context.wager
            : { '3:2': 1.5, '6:5': 1.2, '1:1': 1 }[rules.blackjackPayout];
        const natural = { ev: (1 - push) * payout, win: 1 - push, push, lose: 0 };
        return { stand: natural, hit: natural, double: null, split: null, surrender: null,
            recommended: 'stand', dealerOutcomes };
    }
    const step = playerStep(hand, counts, ctx);
    let double: Outcome | null = null;
    if (
        canDouble &&
        playerHand.length === 2 &&
        doubleAllowedOnTotal(bestTotal(hand), rules.doubleOn)
    ) {
        double = doubleOutcome(hand, counts, ctx);
    }
    let recommended: Action = step.hit.ev > step.stand.ev ? 'hit' : 'stand';
    if (double && double.ev > step.best.ev) recommended = 'double';
    let bestEv = double && recommended === 'double' ? double.ev : step.best.ev;

    // One split into two hands, no resplitting. Doubling follows the table rule.
    // Ten-valued cards can be split even if their printed ranks differ.
    // Evaluate each hand against the visible cards independently. This estimates
    // split EV without modeling cards consumed while playing the other hand.
    let split: Outcome | null = null;
    if (canSplit && !context.fromSplit && playerHand.length === 2 &&
        rankIndex(playerHand[0]) === rankIndex(playerHand[1])) {
        split = { ev: 0, win: 0, push: 0, lose: 0 };
        const start = fromCards([playerHand[0]]);
        const splitAces = playerHand[0].rank === 'A';
        for (let r = 0; r < RANKS.length; r++) {
            if (counts[r] === 0) continue;
            const p = drawProbability(r, counts, ctx);
            counts[r]--;
            const next = addRank(start, r);
            // Split aces receive exactly one card. A split 21 pays 1:1.
            let outcome = splitAces
                ? standOutcome(bestTotal(next), dealerDistribution(counts, ctx))
                : playerStep(next, counts, ctx).best;
            if (!splitAces && (context.doubleAfterSplit ?? canDouble) &&
                doubleAllowedOnTotal(bestTotal(next), rules.doubleOn)) {
                const doubled = doubleOutcome(next, counts, ctx);
                if (doubled.ev > outcome.ev) outcome = doubled;
            }
            counts[r]++;
            split.win += p * outcome.win;
            split.push += p * outcome.push;
            split.lose += p * outcome.lose;
            split.ev += 2 * p * outcome.ev;
        }
        if (split.ev > bestEv) {
            recommended = 'split';
            bestEv = split.ev;
        }
    }

    // Late surrender requires dealer blackjack to be excluded by peek or upcard.
    const surrender: Outcome | null = canSurrender && !context.fromSplit && playerHand.length === 2 &&
        (rules.dealerPeeks || (ctx.upcard !== 0 && ctx.upcard !== 9))
        ? { ev: context.wager && context.wager > 0
            ? (Math.floor(context.wager / 2) - context.wager) / context.wager : -0.5,
            win: 0, push: 0, lose: 1 }
        : null;
    if (surrender && surrender.ev > bestEv) recommended = 'surrender';
    return {
        stand: step.stand,
        hit: step.hit,
        double,
        split,
        surrender,
        recommended,
        dealerOutcomes,
    };
}

// Both hints and move grading use the same legal actions, bankroll and rounding.
// This is basic strategy: only currently exposed cards are removed from a fresh
// shoe. Penetration changes when the game shuffles, not these hand probabilities.
export function analyzeGameState(state: GameState): Analysis {
    return analyzeHand(state.playerHand, state.dealerHand[0], state.rules,
        canDouble(state), canSplit(state), canSurrender(state), {
            fromSplit: state.splitHands.length > 0,
            exposedCards: state.splitHands.flatMap((hand, index) =>
                index === state.activeHandIndex ? [] : hand.cards),
            wager: state.freePlay ? undefined : activeBet(state),
            doubleAfterSplit: state.freePlay || state.allowNegativeBalance || state.balance >= 2 * activeBet(state),
        });
}
