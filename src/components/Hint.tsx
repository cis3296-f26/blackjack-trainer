import { useMemo, useState } from 'react';
import type { GameState } from '../engine/game';
import { analyzeGameState, type Outcome } from '../engine/strategy';
import { reshuffleThreshold } from '../engine/rules';
import './Hint.css';

const names = { hit: 'Hit', stand: 'Stand', double: 'Double', split: 'Split', surrender: 'Surrender' };
const pct = (value: number) => `${(value * 100).toFixed(1)}%`;

function OutcomeRow({ label, outcome, best }: { label: string; outcome: Outcome; best: boolean }) {
  return (
    <tr>
      <th scope="row">{label}{best && <span className="sr-only"> (recommended)</span>}{best && <span aria-hidden="true"> ✓</span>}</th>
      <td>{outcome.ev >= 0 ? '+' : ''}{outcome.ev.toFixed(3)}</td>
      <td>{pct(outcome.win)}</td><td>{pct(outcome.push)}</td><td>{pct(outcome.lose)}</td>
    </tr>
  );
}

export default function Hint({ state }: { state: GameState }) {
  const [open, setOpen] = useState(false);
  const available = state.phase === 'playerTurn';
  // Strategy calculation is deferred until the player requests help.
  const analysis = useMemo(() => open && available
    ? analyzeGameState(state)
    : null, [open, available, state]);

  return (
    <aside className="practice-panel" aria-label="Practice help">
      <div className="practice-panel__intro">
        <span className="eyebrow">ONE DECISION AT A TIME</span>
        <h2>Practice</h2>
        <p>{available ? 'Try a move first, or ask for a hint.' : 'Deal a hand to practice your next decision.'}</p>
      </div>
      <button type="button" className="button button--action hint-toggle" disabled={!available}
        aria-expanded={open} aria-controls="hint-content" onClick={() => setOpen(value => !value)}>
        {open ? 'Hide hint' : 'Show hint'}
      </button>
      {open && analysis && (
        <div className="hint-content" id="hint-content">
          <p className="hint-recommendation" role="status">Recommended <strong>{names[analysis.recommended]}</strong></p>
          <p>This move has the highest estimated return under your table rules and available actions.</p>
          <details className="hint-comparison">
            <summary>Compare moves</summary>
            <div className="hint-table-scroll" role="region" aria-label="Move probabilities" tabIndex={0}>
              <table>
                <caption className="sr-only">Expected profit and outcome probabilities</caption>
                <thead><tr><th scope="col">Move</th><th scope="col">EV</th><th scope="col">Win</th><th scope="col">Tie</th><th scope="col">Lose</th></tr></thead>
                <tbody>
                  <OutcomeRow label="Hit" outcome={analysis.hit} best={analysis.recommended === 'hit'} />
                  <OutcomeRow label="Stand" outcome={analysis.stand} best={analysis.recommended === 'stand'} />
                  {analysis.double && <OutcomeRow label="Double" outcome={analysis.double} best={analysis.recommended === 'double'} />}
                  {analysis.split && <OutcomeRow label="Split (estimate)" outcome={analysis.split} best={analysis.recommended === 'split'} />}
                  {analysis.surrender && <OutcomeRow label="Surrender" outcome={analysis.surrender} best={analysis.recommended === 'surrender'} />}
                </tbody>
              </table>
            </div>
            <p>EV is the average profit per original chip bet over many similar hands. A higher value is better; no move guarantees a win.</p>
            {analysis.split && <p>Split EV covers both starting bets and includes eligible doubles after splitting. Percentages are per hand. This estimate treats the hands independently and does not model cards consumed or bankroll spent by the other hand. Split aces receive one card; split 21 pays 1:1.</p>}
            {analysis.surrender && <p>Surrender returns half your bet, rounded down to whole chips. EV includes this rounding when betting.</p>}
            <p>{state.rules.numDecks} decks; dealer {state.rules.dealerHitsSoft17 ? 'hits' : 'stands on'} soft 17; blackjack pays {state.rules.blackjackPayout}; double on {state.rules.doubleOn === 'any' ? 'any two cards' : state.rules.doubleOn}.</p>
            <p>{state.rules.dealerPeeks
              ? 'Dealer probabilities assume the peek has ruled out blackjack.'
              : 'No hole card: dealer blackjack remains possible and loses all double and split wagers. Late surrender is unavailable against an ace or ten-value upcard.'}</p>
            <p>Basic strategy uses a fresh shoe minus the cards visible in this round. Earlier rounds are not counted. Penetration ({Math.round(state.rules.penetration * 100)}%) controls reshuffling at {reshuffleThreshold(state.rules)} cards remaining; it does not directly change these probabilities.</p>
            <table>
              <caption>Dealer final outcomes</caption>
              <thead><tr><th scope="col">Result</th><th scope="col">Chance</th></tr></thead>
              <tbody>{['17', '18', '19', '20', '21 (not blackjack)', 'Bust', 'Blackjack'].map((label, index) => (
                <tr key={label}><th scope="row">{label}</th><td>{pct(analysis.dealerOutcomes[index])}</td></tr>
              ))}</tbody>
            </table>
          </details>
        </div>
      )}
      <details className="how-to-play">
        <summary>How to play</summary>
        <p>Get closer to 21 than the dealer without going over. Face cards count as 10; an ace counts as 1 or 11.</p>
        <dl>
          <dt>Hit</dt><dd>Take another card.</dd>
          <dt>Stand</dt><dd>Keep your total and let the dealer play.</dd>
          <dt>Double</dt><dd>Double your bet, take exactly one card, then stand. Available on your first two cards with enough chips. In Free Play, no chips are needed.</dd>
          <dt>Split</dt><dd>Turn a pair into two hands, each with its own bet. Allowed once per hand; any two ten-value cards count as a pair.</dd>
          <dt>Surrender</dt><dd>Give up your first two cards and get half your bet back. Not available after a hit or a split, or when the dealer has blackjack.</dd>
          <dt>Soft total</dt><dd>A hand with an ace counting as 11.</dd>
          <dt>Push</dt><dd>A tie. Your bet is returned.</dd>
        </dl>
        <p>Free Play lets you practice without betting. Change modes between hands.</p>
      </details>
    </aside>
  );
}
