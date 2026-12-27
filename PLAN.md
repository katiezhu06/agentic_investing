# Remaining Work Plan

This document is the implementation plan for the next stage of Agentic Investing. It records the current state, the remaining work, and the order of work. No feature work in this plan should start until the open decisions at the end are confirmed.

## Current State

The project is a one-shot command-line scorer.

- `python -m src.main` loads stock symbols from the user's Robinhood watchlists.
- Each ticker is scored with fundamentals, technicals, and market trend from Yahoo Finance.
- Logs are written to the console.
- If any step fails, the run is saved as failed and no scores are printed.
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

- `src/data/news_data.py` is a broken stub and is not imported
- `src/analysis/news_analysis.py` always returns 0 and is not part of the total score
- `src/data/portfolio_data.py` is empty
- Robinhood tokens in `.env` still need to be filled with `python -m src.robinhood_auth`
- There is no scheduler, no trade execution, no LLM reasoning, and no website

The README target is a closing-bell agent that retrieves the portfolio, scores holdings, explains the decision, and can act. The current code covers scoring, config, watchlist loading, and run history.

## Goals

1. Run the agent automatically every day at a chosen time, as a background task.
2. Connect the agent to Robinhood so it can read the real portfolio and, after safety checks, place trades.
3. Build a website that shows operations, agent reasoning, price trends, and gains and losses.

These three goals depend on a shared foundation: saved run history, configuration, and a reasoning record for every decision.

## Guiding Rules

- Keep the current fail-fast rule. If data, scoring, or broker access fails, the agent logs the error and does nothing else.
- Save every run, including failed runs, so the website can show what happened.
- Treat live trading as a later, gated step. The first Robinhood connection should be read-only.
- The website is a viewer of stored results. The daily job is the writer.
- Prefer a small local stack that can run on this Windows machine.

## Phase 0: Foundation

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

## Phase 1: Daily Background Schedule

The current program runs once and exits. The daily agent needs a trigger.

### Target behavior

- A background process or OS task starts the agent every trading day at the configured time.
- The job runs the full analysis, saves the result, and exits.
- A second start while a run is already in progress is skipped and logged.
- Manual runs still work with `python -m src.main`.

### Proposed design

Use Windows Task Scheduler to launch a dedicated entry point, for example `python -m src.scheduler` or `python -m src.jobs.daily_run`.

That entry point should:

1. Set up logging to both console and a daily log file
2. Check that today is a trading day
3. Acquire a lock file so two runs cannot overlap
4. Execute the analysis pipeline
5. Persist the run
6. Release the lock and exit

Keep the long-running website separate from the daily job. The website can stay up; the analysis job should start, finish, and stop.

### Default schedule proposal

Run at **12:45 PM America/Los_Angeles** on trading days, which is 15 minutes before the US cash-market close. This matches the README closing-bell goal and leaves time to review a recommendation before the close.

If the machine is asleep at that time, Task Scheduler should be set to run the job as soon as possible after wake.

### Phase 1 deliverables

- Configured daily trigger
- File logs under something like `data/logs/`
- Saved run records
- A documented way to install, pause, and remove the scheduled task

## Phase 2: Robinhood Connection

The agent cannot invest until it can read the account and submit orders. Cursor MCP is useful for interactive work in the IDE. The daily background job needs its own Robinhood client.

### 2.1 Authenticate and inspect

- Sign in to the Robinhood MCP server
- List the available account, portfolio, quote, and order tools
- Record which tools the background job will need

### 2.2 Read-only integration

Implement `src/data/portfolio_data.py` so the agent can load:

- Account cash and buying power
- Current positions, quantities, average cost, and market value
- Watchlist, if Robinhood exposes one

Replace the hardcoded watchlist with portfolio symbols, with the current list kept as a fallback for local testing.

At this stage the agent still only analyzes and saves results.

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

Build a local website that reads the saved runs. It does not need to trigger trades.

### Pages

**Dashboard**

- Latest run status and time
- Portfolio value, daily gain/loss, and total gain/loss
- Current positions
- Next scheduled run

**Operations**

- Run history with success and failure
- Timeline of each run: data fetch, scoring, decision, order
- Log excerpt for the selected run

**Agent reasoning**

- Per-ticker score breakdown
- Written explanation of buy, sell, or hold
- Blocked actions and the rule that blocked them

**Price trends**

- Price chart for each held or watched symbol
- Markers for buys and sells
- Optional overlay of score history

**Performance**

- Gain and loss by day, by symbol, and for the whole portfolio
- Realized versus unrealized P/L once fills exist

### Proposed stack

- Backend: FastAPI, reading SQLite
- Frontend: a small React or simple server-rendered UI
- Charts: a standard chart library for price and P/L

The website can run as a second background process, for example `python -m src.web`.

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

1. Confirm the open decisions below
2. Phase 0: config, SQLite run history, structured results
3. Phase 1: daily background schedule
4. Phase 3a: website that shows saved scores, logs, and price history
5. Phase 2a: Robinhood read-only portfolio sync
6. Phase 2b: decision policy, reasoning text, dry-run orders
7. Phase 3b: website views for reasoning, operations, and gain/loss
8. Phase 2c: live Robinhood orders behind a safety flag
9. Phase 4: news, portfolio fit, and score cleanup

The website can start after Phase 0 and Phase 1, using analysis results only. Trading views come after Robinhood dry-run data exists.

## Open Decisions

Confirm these before implementation:

1. **Daily run time.** Proposed default: 12:45 PM Pacific on trading days.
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
