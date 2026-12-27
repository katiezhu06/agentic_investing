# Remaining Work Plan

This document records the remaining work and its order. Phase 0 is complete; Phase 1 is in progress. Decisions about trading, portfolio scope, and the website remain open for their respective phases.

## Current State

The project is a one-shot command-line scorer.

- `python -m src.main` loads stock symbols from the user's Robinhood watchlists.
- Each ticker is scored with fundamentals, technicals, and market trend from Yahoo Finance.
- Logs are written to the console.
- Tickers with insufficient data are skipped; a run-level failure is saved as failed.
- Successful and failed runs are saved to `data/runs.json`.

What is already in place:

- Configuration from `.env`
- Market data fetch with fail-fast errors
- Fundamental, technical, and market scoring
- Combined investment score
- Logging and stop-on-error behavior
- Robinhood watchlist loading
- JSON run history
- Structured run output
- `requirements.txt` and README run instructions

What is unfinished or unused:

- News scoring is optional via `--news`; it needs Finnhub credentials and FinBERT
- Read-only portfolio loading is implemented separately. Verification with an
  explicitly selected Robinhood account and integration with scoring remain open.
- There is no trade execution, LLM reasoning, or results website

The README target is a closing-bell agent that retrieves the portfolio, scores holdings, explains the decision, and can act. The current code covers scoring, config, watchlist loading, and run history.

## Goals

1. Run the agent automatically every day at a chosen time, as a background task.
2. Connect the agent to Robinhood so it can read the real portfolio and, after safety checks, place trades.
3. Build a website that shows operations, agent reasoning, price trends, and gains and losses.

These three goals depend on a shared foundation: saved run history, configuration, and a reasoning record for every decision.

## Guiding Rules

- Keep run-level failures explicit and preserve per-ticker skips for missing data.
- Save every run, including failed runs, so the website can show what happened.
- Treat live trading as a later, gated step. The first Robinhood connection should be read-only.
- The website is a viewer of stored results. The daily job is the writer.
- Prefer a small local stack that can run on macOS and Windows.

## Phase 0: Foundation (complete)

Do this before scheduling, trading, or the website.

### 0.1 Configuration

Fill `config.py` and load settings from environment variables or a local `.env` file.

Needed settings:

- Daily run time and timezone
- Market calendar handling, including weekends and US market holidays
- Watchlist source: hardcoded list now, Robinhood later
- Dry-run versus live-trade flag
- Maximum dollars per trade, maximum daily trades, and allowed symbols
- Website host and port
- Data directory for logs and run history

### 0.2 Persistence

Add a local store, starting with JSON files. SQLite can replace this later.

Each run should save:

- Run id, start time, end time, status (`success` or `failed`)
- Trigger source (`manual` or `schedule`)
- Watchlist used
- Per-ticker scores and raw details
- Market snapshot
- Errors
- Later: reasoning text, proposed orders, submitted orders, fills, and portfolio value

Also save daily portfolio snapshots so the website can compute gain and loss over time.

### 0.3 Structured run output

Change `main()` so a run returns a structured result and writes it to the store. Console printing can stay for local debugging.

### 0.4 Dependencies and docs

- Put real packages in `requirements.txt`.
- Document the actual run command: `python -m src.main`.

## Phase 1: Daily Background Schedule (in progress)

The analysis runs once and exits. A scheduler tick decides whether to start it.

### Target behavior

- A background process or OS task starts the agent every trading day at the configured time.
- The job runs the full analysis, saves the result, and exits.
- A second start while a run is already in progress is skipped and logged.
- Manual runs still work with `python -m src.main`.

### Implementation

Use macOS `launchd` or Windows Task Scheduler to call `python -m src.scheduler`
once a minute. The entry point checks `RUN_TIME`, `TIMEZONE`, weekend settings,
and the NYSE holiday calendar. A shared lock prevents both manual and scheduled
runs from overlapping. A due attempt writes a daily log and saves its result
and scheduled date to `data/runs.json`. Refer to the README for OS setup.

Keep the long-running website separate from the daily job. The website can stay up; the analysis job should start, finish, and stop.

### Default schedule

Run at **12:45 PM America/Los_Angeles** on trading days, 15 minutes before a
regular US cash-market close. The first due tick after wake can catch up the
same day; old dates are not backfilled. Early-close days keep the configured time.

### Phase 1 deliverables

- Scheduler entry point and OS setup instructions
- File logs under `data/logs/`
- Saved run records
- Install, pause, and remove instructions in the README
- macOS LaunchAgent installed and polling successfully in dry-run mode.
- Remaining: verify one unattended trading-day run against the daily log and
  a successful `trigger_source: "schedule"` record in `data/runs.json`.

## Phase 2: Robinhood Connection (read-only work started)

The agent cannot invest until it can read the account and submit orders. Cursor MCP is useful for interactive work in the IDE. The daily background job needs its own Robinhood client.

### 2.1 Authenticate and inspect

- Verified the signed-in tool catalog and inspected the read-only portfolio,
  position and quote schemas. Watchlist access already works with the client.

### 2.2 Read-only integration

The standalone `python -m src.data.portfolio_data` command uses `get_accounts`
to validate the configured account, `get_portfolio` for cash and buying power,
`get_equity_positions` for holdings, and `get_equity_quotes` for estimated
position values. Offline checks cover pagination, missing data and account selection.
Next, verify the read-only response for the selected account and decide which
symbols should enter daily scoring.

The existing scheduled workflow scores Robinhood watchlists. Keep the portfolio
command separate until the scoring universe is decided.

### 2.3 Decision policy

The current output is a numeric score. Trading needs an explicit action: `buy`, `sell`, or `hold`, plus size.

Add a decision module that turns scores, current position, cash, and risk limits into a proposed order. Start with conservative rules, for example:

- Hold unless the score is clearly high or clearly low
- Never spend more than the configured cash or position limit
- Never trade a symbol outside the allowed list
- Never trade when the run status is failed

### 2.4 Reasoning record

The website needs to show agent thinking. Add an explanation step that writes, for each ticker:

- The scores that mattered
- The proposed action
- Why that action was chosen
- Why a trade was blocked, if it was blocked

This can start as a template built from the score details. An LLM explanation can be added after the template exists.

### 2.5 Paper trading, then live trading

1. Dry-run: save proposed orders and do not send them
2. Review several scheduled dry-runs on the website
3. Enable live orders only behind a config flag
4. Log every submitted order, broker response, and fill

Live trading stays off until dry-run results look correct.

### Phase 2 safety rules

- Read-only mode is the default
- Live mode requires an explicit config change
- A failed run places no orders
- The website can show proposed orders; order placement stays in the daily job
- Secrets stay in `.env` and out of git

## Phase 3: Results Website

The first version uses React and a local-only FastAPI server. It reads saved
analysis runs and account-value snapshots from JSON and never places trades.

### Pages

**Dashboard**

- Account-value line chart using snapshots captured near each NYSE session
  midpoint. Changes are not deposit-adjusted returns.
- Combined Robinhood watchlist and holdings with the latest available prices
  and share quantities.

**Operations**

- Saved runs and failures, with 7- and 30-day filters and ticker/date search
- Separate detail page for each saved run

**Agent reasoning**

- Today's saved market and per-ticker score breakdowns
- Rules-based Buy / Hold / Sell suggestions with the threshold explained
- Insufficient-data label for incomplete scores

**Price trends (future)**

- Price chart for each held or watched symbol
- Markers for buys and sells
- Optional overlay of score history

**Performance (future)**

- Gain and loss by day, by symbol, and for the whole portfolio
- Realized versus unrealized P/L once fills exist

### Stack

- Backend: FastAPI reading JSON run history; SQLite can be evaluated later
- Frontend: React and Vite

Run the site with `python -m src.web`. The existing scheduler can collect
midpoint snapshots separately from scoring with `--portfolio-snapshot`.

### Phase 3 deliverables

- Local site at a configured port
- Views for the latest run and historical runs
- Empty and error states, including “no runs yet” and “last run failed”

## Phase 4: Scoring Gaps That Affect Decisions

These items are not the three main requests, but they affect trade quality and the website.

- Wire news only after `news_data.py` can fetch real headlines
- Add portfolio-fit scoring using actual positions and cash
- Compute the market score once per run
- Align README weights with the live total
- Fix leftover scoring comments and the unused news stub

Until news and portfolio fit exist, the website should label the total as a partial score.

## Suggested Build Order

1. Confirm decisions for each phase before starting that phase
2. Phase 0: config, JSON run history, structured results (complete)
3. Phase 1: daily background schedule
4. Phase 3a: website that shows saved scores, logs, and price history
5. Phase 2a: Robinhood read-only portfolio sync
6. Phase 2b: decision policy, reasoning text, dry-run orders
7. Phase 3b: website views for reasoning, operations, and gain/loss
8. Phase 2c: live Robinhood orders behind a safety flag
9. Phase 4: news, portfolio fit, and score cleanup

The website can start after Phase 0 and Phase 1, using analysis results only. Trading views come after Robinhood dry-run data exists.

## Open Decisions

Confirm the remaining decisions before their respective phases:

1. **Daily run time.** Phase 1 uses the existing configurable default: 12:45 PM Pacific on trading days.
2. **First trading mode.** Proposed default: analyze and display only, then dry-run orders, then live orders.
3. **Universe.** Score current Robinhood holdings only, the hardcoded watchlist, or both.
4. **Website stack.** Proposed default: FastAPI plus a simple local UI.
5. **LLM reasoning.** Start with template explanations from scores, or require an LLM in the first website version.
6. **Approval.** Should a live order require a click on the website, or may the scheduled job trade on its own after dry-run review?

## Out of Scope for the First Pass

- Multi-user accounts
- Cloud hosting
- Options, crypto, or margin
- Automatic strategy optimization
- Mobile app

## Success Criteria

The plan is complete when:

- The agent runs on a schedule without a manual command
- A failed run is logged, saved, and produces no trade
- Robinhood holdings can be read into the analysis
- Dry-run decisions are stored with a written reason
- The website shows the latest operations, reasoning, price trend, and gain/loss
- Live trading, if enabled later, uses the same saved decision record the website displays
