// Shared builders for engine tests: stacked decks and quick ways to reach a game state.
import { loadEngine } from './loadEngine.mjs';

const { gameReducer, initialState } = await loadEngine('game');

export const card = (rank) => ({ rank, suit: '♠' });
export const deck = (...ranks) => ranks.map(card);

// Low cards to pad a stacked deck so the dealer never runs out while drawing
export const filler = (n = 30) => deck(...Array(n).fill('2'));

// Places a bet and deals the given cards in order: player, dealer, player, dealer, then draws
export const deal = (ranks, amount = 25) =>
  gameReducer(gameReducer(initialState, { type: 'PLACE_BET', amount }), { type: 'DEAL', deck: deck(...ranks) });

// Initial state with some house rules changed
export const withRules = (changes) =>
  gameReducer(initialState, { type: 'SET_HOUSE_RULES', rules: { ...initialState.rules, ...changes } });
