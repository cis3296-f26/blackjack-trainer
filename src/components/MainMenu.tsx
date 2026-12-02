import "./MainMenu.css";

interface MainMenuProps {
  onStartSimulation: () => void;
  onStartTrainer: () => void;
  onShowStats?: () => void;
}

export default function MainMenu({
  onStartSimulation,
  onStartTrainer,
  onShowStats,
}: MainMenuProps) {
  return (
    <section className="main-menu" aria-labelledby="main-menu-heading">
      <div className="main-menu__intro">
        <h2 id="main-menu-heading" className="main-menu__title">
          Choose your mode
        </h2>
        <p className="main-menu__subtitle">
          Play full casino hands with animated dealing, or practice basic strategy and Hi-Lo card counting.
        </p>
      </div>

      <div className="main-menu__grid">
        <article className="mode-card mode-card--primary">
          <div className="mode-card__top">
            <span className="mode-card__suit" aria-hidden="true">♠</span>
            <span className="eyebrow">FULL SESSION</span>
          </div>
          <h3 className="mode-card__title">Casino Table</h3>
          <p className="mode-card__desc">
            Play authentic rounds with animated dealing, customizable house rules, and optional move EV hints.
          </p>
          <ul className="mode-card__tags" aria-label="Casino Table highlights">
            <li>Animated Dealer</li>
            <li>Chip Betting</li>
            <li>EV Hints</li>
          </ul>
          <button
            type="button"
            className="button button--primary mode-card__cta"
            onClick={onStartSimulation}
          >
            Enter Casino Table
          </button>
        </article>

        <article className="mode-card">
          <div className="mode-card__top">
            <span className="mode-card__suit" aria-hidden="true">♦</span>
            <span className="eyebrow">GUIDED PRACTICE</span>
          </div>
          <h3 className="mode-card__title">Strategy &amp; Counting</h3>
          <p className="mode-card__desc">
            Build sharp instincts with our Basic Strategy Trainer, Hi-Lo running &amp; true count tracking, and timed speed drills.
          </p>
          <ul className="mode-card__tags" aria-label="Strategy and Counting highlights">
            <li>Basic Strategy</li>
            <li>Hi-Lo Counter</li>
            <li>Speed Drill</li>
          </ul>
          <button
            type="button"
            className="button button--action mode-card__cta"
            onClick={onStartTrainer}
          >
            Start Training
          </button>
        </article>
      </div>

      {onShowStats && (
        <button
          type="button"
          className="button button--secondary"
          onClick={onShowStats}
        >
          Your Stats
        </button>
      )}
    </section>
  );
}
