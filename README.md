# Blackjack Trainer

## Project Description

Blackjack Trainer is a web app for learning and practicing blackjack in your browser. You can play full hands against an animated computer dealer in **Casino Table** mode, practice basic strategy, Hi-Lo card counting, and timed speed drills in **Strategy & Counting** mode, and track your performance in **Your Stats**.

## Play here

Play it in your browser, no install needed: https://relaxed-smakager-47ce0e.netlify.app/

## Test Credentials
email: test@gmail.com
password: password

## Installation Instructions

1. Install [Node.js](https://nodejs.org/) version 20.19 or newer. npm comes with it.
2. Download the project and install its dependencies:

   ```bash
   git clone https://github.com/cis3296-f26/blackjack-trainer.git
   cd blackjack-trainer
   npm install
   ```
3. Configure Firebase environment variables for authentication and account stats by copying `.env.example` to `.env` and filling in your `VITE_FIREBASE_*` values:

   ```bash
   cp .env.example .env
   ```

## Build Instructions

```bash
npm run build
```

This checks the code for errors and creates a ready-to-host website in the `dist/` folder.

## Run Instructions

Start the app:

```bash
npm run dev
```

Then open the address it prints (usually http://localhost:5173) in your browser.

How to play:

1. Log in or create an account, then choose **Casino Table**, **Strategy & Counting** (Basic Strategy, Hi-Lo Counter, and Speed Drill), or **Your Stats** from the main menu. In **Casino Table**, select chips and click **Deal $amount**, or choose **Free Play** between hands to practice without betting.
2. **Hit** takes another card; **Stand** lets the dealer play. **Double** adds the same wager, takes one final card, and stands. It is available on the first two cards when you have enough chips (or without chips in Free Play).
3. Open **Show hint** for a recommendation. **Compare moves** explains the expected return and outcome probabilities. Hints start hidden each hand.
4. The result explains what happened and shows the bet, returned chips, and net gain/loss. **Rebet $amount & deal** repeats your opening wager, excluding any doubling. Use **Change bet** to choose a different amount, or **Next hand** in Free Play.

Open **Table rules** to choose deck count, penetration, dealer soft-17 behavior, blackjack payout, peek or European no-hole-card (ENHC) play, and eligible doubling totals. Settings save on this device and can be changed between hands; changing decks starts a fresh shoe. Splitting is allowed once, including doubles on eligible split hands; split aces receive one card and split 21 pays 1:1. Late surrender returns half the bet, rounded down. Under ENHC, dealer blackjack loses all wagers and late surrender is unavailable against an ace or ten-value upcard. Insurance is not offered.

Hints and trainer feedback use the same strategy engine and legal actions, including bankroll limits, Free Play, and credit mode. **Compare moves** displays EV, win/tie/loss probabilities, and dealer outcomes (with blackjack separate from ordinary 21). Natural-blackjack payouts and surrender EV use the table payout and whole-chip rounding. The engine uses a fresh shoe minus currently visible cards; it does not count earlier rounds or inspect the hidden hole card. Penetration controls reshuffling rather than directly changing these basic-strategy probabilities. Split EV includes eligible doubles but estimates the two hands independently, without modeling the other hand's card consumption or bankroll spending. The Hi-Lo bet spread is a practice example, not a table-specific house-edge estimate.

On desktop, the table and a compact control column share the available browser height, keeping betting and play actions on screen. Expanded guidance scrolls within its own panel. The table adapts to phones with readable cards and a sticky action area. Long hands scroll horizontally; focus a hand and use the arrow keys to see additional cards. **How to play** explains actions and hand totals. **Account** contains your name and Log out.

## Checks

```bash
npm test
npm run test:coverage
npm run build
npm run lint
```

Engine tests (`src/engine/tests/*.test.mjs`) cover hand evaluation, house rules, Hi-Lo card counting, strategy recommendations, game state and settlement summaries (including rebet guards, doubled wagers, and free play), shoe indicators for each deck setting, and account stats tracking.
