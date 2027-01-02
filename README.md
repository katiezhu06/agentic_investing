Agentic Investing

An AI-powered investment analysis agent that evaluates stock holdings using fundamental analysis, technical indicators, market data, and LLM-based reasoning.

The goal of this project is to build an intelligent investment assistant that analyzes portfolio positions near market close and provides explainable investment insights.

⸻

Project Overview

The AI Closing Bell Investment Agent follows this workflow:

Market Close
      |
      ↓
Retrieve Portfolio Data
      |
      ↓
Collect Market Data
      |
      ↓
Fundamental Analysis
      |
      ↓
Technical Analysis
      |
      ↓
Investment Score Generation
      |
      ↓
AI Explanation & Recommendation

The system evaluates stocks based on multiple dimensions:

* Fundamental strength
* Technical momentum
* Trading activity
* Market conditions
* Portfolio fit

⸻

Features

1. Fundamental Analysis

The fundamental analysis module evaluates company financial health using:

Metric	Description
ROE	Return on Equity
Profit Margin	Company profitability
PE Ratio	Valuation measurement
EPS	Earnings performance

Example output:

{
    "fundamental_score": 26,
    "details": {
        "ROE": 7,
        "Profit Margin": 8,
        "PE Ratio": 4,
        "EPS": 7
    }
}

⸻

2. Technical Analysis

The technical analysis module currently includes:

Moving Average

Compares current price with the 20-day moving average.

Purpose:

* Identify short-term price trends
* Determine whether price momentum is positive or negative

RSI (Relative Strength Index)

Measures recent price momentum.

The RSI score evaluates whether a stock is:

* Oversold
* Neutral
* Overbought

Volume Ratio

Measures current trading volume compared with the average volume.

Formula:

Volume Ratio = Current Volume / Average Volume(20 days)

Higher volume may indicate stronger market interest.

⸻

Example output:

{
    "technical_score": 16,
    "details": {
        "Moving Average": 7,
        "RSI": 8,
        "Volume Score": 1
    }
}

⸻

Investment Score Framework

The final investment score combines multiple categories:

Category	Weight
Fundamental Analysis	30
Technical Analysis	20
News Sentiment	20
Market Environment	10
Portfolio Fit	20
Total	100

⸻

Project Structure

agentic_investing/
│
├── src/
│   ├── main.py
│   ├── storage.py
│   ├── logging_setup.py
│   ├── robinhood_auth.py
│   │
│   ├── data/
│   │   ├── market_data.py
│   │   ├── watchlist.py
│   │   ├── robinhood_client.py
│   │   ├── news_data.py
│   │   └── portfolio_data.py
│   │
│   └── analysis/
│       ├── fundamental_analysis.py
│       ├── technical_analysis.py
│       ├── market_analysis.py
│       ├── news_analysis.py
│       └── investment_score.py
│
├── config.py
├── .env.example
├── requirements.txt
├── PLAN.md
├── README.md
└── .gitignore

⸻

Installation

Clone the repository:

git clone https://github.com/katiezhu06/agentic_investing.git

Create virtual environment:

python -m venv .venv

Activate environment:

Windows:

.venv\Scripts\activate

Mac/Linux:

source .venv/bin/activate

Install dependencies:

python -m pip install -r requirements.txt

Create local config from the example file:

Windows:

copy .env.example .env

Mac/Linux:

cp .env.example .env

Sign in to Robinhood so the app can load your watchlist:

python -m src.robinhood_auth

This writes the Robinhood MCP tokens into `.env`. Add or remove stocks in Robinhood, not in `.env`.

⸻

Running the Project

From the repository root, run:

python -m src.main

The default command scores fundamentals, technicals, and the shared market environment. It does not need a Finnhub key or FinBERT. Each run is saved to `data/runs.json`. If the run itself fails, it is saved with `status: failed`, no scores are printed, and the command exits with code 1. Tickers with missing or insufficient data are skipped.

The market score requires usable S&P 500 and QQQ bars for the current NYSE
session once it opens, or for the previous session before the open and on
non-trading days. If either benchmark is stale or invalid, Market shows `N/A`.

Optional news scores (`--news`)

Install extra packages:

python -m pip install transformers torch

Set `FINNHUB_API_KEY` in your environment or a gitignored `.env` file. The key
is sent in the Finnhub request header, not in the URL. News matching uses the
company name already fetched for fundamentals, known aliases, and explicit
ticker mentions such as `$HD` or `NYSE: HD`. Malformed news rows and invalid
model outputs are skipped; if no articles can be scored, News shows `N/A`
without dropping the other scores.

Then run:

python -m src.main --news

Example:

Ticker  Fundamental (/30)  Technical (/20)  Market (/10)  News (/20)  Total
AAPL    26                 15               10            17          68/80
MSFT    28                 12               10            N/A         50/60 (partial)

Totals use each row's `max_score`: `/80` when market and news are both available, `/70` when only news is available, `/60` when only market is available, and `/50` when neither is available. Requested but unavailable components are marked `(partial)` and shown as `N/A`, not as a neutral score.

### Read-only Robinhood portfolio (Phase 2)

After signing in, set `ROBINHOOD_ACCOUNT_NUMBER` in your local, gitignored
`.env` to the brokerage account you want to inspect. Keep `DRY_RUN=true` and
`LIVE_TRADING=false`. The command verifies the selected account with
`get_accounts` before reading balances or positions.

```bash
python -m src.data.portfolio_data            # Position and missing-quote counts
python -m src.data.portfolio_data --details  # Show private amounts and tickers locally
```

The portfolio command reads cash, buying power, and total account value from
`get_portfolio`. It loads stock and ETF positions with `get_equity_positions`
and estimates each position's value using the last regular-session trade from
`get_equity_quotes`. Missing prices and costs appear as `N/A`. Account totals
can include other asset classes. This command keeps the snapshot in memory.
If a quote request fails, the command warns on stderr and still shows balances
and holdings. Only positions without a quote show `N/A` for price and estimated
value. The scheduled analysis continues to use the Robinhood watchlist.

### Daily background schedule

The scheduler runs the same read-only analysis as the manual command. In
`.env`, set `RUN_TIME` (24-hour `HH:MM`) and `TIMEZONE` (IANA name). The
defaults are `12:45` and `America/Los_Angeles`. With `SKIP_WEEKENDS=true` and
`SKIP_MARKET_HOLIDAYS=true`, it runs on NYSE trading days only. Early-close
days still use the configured time.

Run these commands from the repository root with the project environment active:

```bash
python -m src.scheduler --check  # Check the time and market calendar without scoring
python -m src.scheduler         # Run one scheduler tick, then exit
```

Configure the OS to call the second command once a minute. The Python entry
point checks the configured timezone and can catch up later that same day if
the machine was asleep. It does not backfill earlier dates. Manual and scheduled
runs share a lock to prevent overlap. A saved success ends automatic attempts
for that date. A saved failure is retried on later due ticks, up to 3 scheduled
attempts for that date. After the third failure, use `python -m src.main` to
retry manually. If the process exits while its record is still `running`, the
next due tick that acquires the analysis lock marks it as interrupted
(`failed`) and starts a fresh attempt for that same day, counting the
interrupted record toward the 3-attempt limit.
Scheduled attempts log to the console and `data/logs/YYYY-MM-DD.log`, and
their results are stored in `data/runs.json`. Add `--news` to the scheduled
command if you want the optional news score. To see timing and calendar skip
reasons, use `--check` or set `LOG_LEVEL=DEBUG`. On macOS, debug output from
background ticks goes to `data/logs/launchd.stderr.log` with the example setup.

**macOS (launchd).** The example `.plist` is a LaunchAgent template. It tells
macOS to run one scheduler tick every minute; the Python scheduler decides
whether to start analysis. Copy it and replace all `/absolute/path/to/agentic_investing`
placeholders in the copy with your repository's absolute path:

```bash
mkdir -p "$HOME/Library/LaunchAgents" data/logs
cp examples/com.agentic-investing.scheduler.plist "$HOME/Library/LaunchAgents/"
# Edit the copy before running these commands.
plutil -lint "$HOME/Library/LaunchAgents/com.agentic-investing.scheduler.plist"
launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/com.agentic-investing.scheduler.plist"
```

To pause, run `launchctl bootout "gui/$(id -u)/com.agentic-investing.scheduler"`.
To resume, run the `bootstrap` command again. To remove the job, pause it and
delete the copied plist. The LaunchAgent runs while your user is logged in.

**Windows (Task Scheduler).** Create a task that runs under your user account.
Set a daily trigger starting at midnight, repeating every minute for one day,
and enable **Run task as soon as possible after a scheduled start is missed**.
Set the action's program to the absolute path of `.venv\Scripts\python.exe`,
arguments to `-m src.scheduler`, and **Start in** to the repository root.
For overlapping task instances, choose **Do not start a new instance**. Use
**Disable** to pause, **Enable** to resume, and **Delete** to remove the task.

### You vs. Pulse — play five simulated rounds

Pulse is a rules-based agent. It evaluates only the holdings and buy candidates
you select. Search 200 companies across 11 sectors by ticker, name or alias
(e.g. Google), then narrow the results by sector, QQQ or S&P 500. Both players
see the same simulated prices, scores and news. No live quotes or trades.

The [static catalog](frontend/src/challenge/catalog.js) uses the
[QQQ holdings list](https://www.zacks.com/funds/etf/QQQ/holding) and
[State Street’s SPY holdings](https://www.ssga.com/us/en/individual/library-content/products/fund-data/etfs/us/holdings-daily-us-en-spy.xlsx)
as a proxy for the S&P 500. This selection includes 100 QQQ and 185 SPY companies,
with 85 in both. Alphabet is represented once (GOOGL). The filters describe
a snapshot, not current membership. Sector labels use the
[S&P company dataset](https://github.com/datasets/s-and-p-500-companies)
and manual classifications for additional companies. Frozen simulation inputs
keep saved rounds reproducible. Original fictional games resume with their
own companies and rules. Editing one starts a new selection.

Company logos are local 64px PNGs from [CompaniesMarketCap](https://companiesmarketcap.com/),
using GOOG for Alphabet and FER.MC for Ferrovial. Brand marks belong to their
respective owners. The demo makes no external requests for logos or market data.

From the repository root with Node 22.14 or later:

```bash
npm --prefix frontend ci
npm --prefix frontend run build:demo
npm --prefix frontend run preview:demo
```

In the demo, choose **Start Challenge** or open `/challenge`. Build a portfolio
or choose **Try a sample**, verify both starting accounts, then choose **Start**.
Set your orders, choose **Confirm & Reveal** to lock both plans, and choose
**Next Day** to see the fills. In the sample, sell the first holding and
leave all other actions on Hold. Pulse waits and leads by $100 at the first
settlement. Use **Continue to round 2** to plan the next session. Each new
round starts with Hold selected. The fifth settlement ends the challenge.
The history groups fills by round, including running cash and Pulse’s reasons.
**Restart challenge** resets all rounds; **Edit Portfolio** returns to setup.

Play is memory-only by default. To resume on this browser, check **Save progress
in this browser** before choosing **Start**. The browser keeps your simulated
opening portfolio and confirmed orders locally; it does not save unconfirmed
order drafts or send the save to a service. Refresh before confirming, after
revealing, or after settlement to return to the last saved screen without
duplicating a fill. Clearing site data removes the save.

Confirming **Restart challenge** removes the save without changing your other site
preferences. An incompatible save can be cleared from the challenge screen.
If storage is unavailable or another tab changed the save, you can continue
playing in memory, but those changes will be lost on refresh.

New saves use schema 2 and require both exposure limits. The storage key stays
the same to find older games. A schema 1 game with limits can continue for five
rounds. A pre-limit game finishes its original single round under its old rules;
choose **Edit Portfolio** to start a new five-round game. Restoring replays
confirmed actions against the same scenario and checks the phase and round.

#### Portfolio Fit

New challenges start with a 25% stock limit and a 35% sector limit. You can
edit both before **Start**. They then apply to both accounts and are saved
with the challenge if you opt in. Starting positions over a limit are
highlighted and left as entered. Older saves keep their original rules;
choose **Edit Portfolio** to start a new challenge with limits.

A proposed purchase earns 10 points for staying within the stock limit and
10 for staying within the sector limit. Both checks must pass. This score is
separate from the stock's research score. Cash is checked separately.
If a projected weight would round to its limit, the preview shows extra
decimals or a comparison sign. This does not change the limits.
Fit includes existing holdings and earlier buys, using whole shares at the
decision close for preview and the opening price for settlement. Same-round
sells do not free up cash or exposure for buys. Missing valuation or sector
data prevents buying rather than awarding points.

To try a sector limit, start with 18 shares of JPM and $8,069.50 in cash.
Add V as a watchlist-only stock and enable buys. At a 35% sector limit,
V scores 64/80 on research but just 10/20 on Fit: buying it would take
Financials exposure to 39.12%. Edit the portfolio and change the sector
limit to 40%; the same purchase now passes at 20/20.

To inspect the decision rules separately in the terminal:

```bash
node frontend/src/challenge/preview.js --list
node frontend/src/challenge/preview.js
node frontend/src/challenge/preview.js AAPL:10 MSFT:20 XOM:40 JNJ:0
```

Each argument is a ticker and a whole-share count. Zero opts a symbol into buying.
The preview starts with $4,000 simulated cash and prints every proposed order,
its evidence and the unreserved cash. The last default example mixes exits and
entries. Pulse ranks buys by fundamentals plus technicals, using ticker order for
ties. News is informational.

Both participants confirm one ordered list per round. Each ticker can appear
once. Visitors set buy priority. Each buy reserves up to 20% of starting equity
from the cash still available at the decision close. Sales, cancelled orders and
whole-share rounding cannot fund additional purchases until the next round.
Orders settle at the next simulated open. A missing opening quote cancels only
that order. An empty list means wait.

### Local React dashboard (Phase 3)

**Public preview:** See [the public launch plan](PUBLIC_LAUNCH_PLAN.md) for
the mobile-friendly simulation. Run `npm --prefix frontend run dev:demo`
with dependencies installed. Only `frontend/dist-demo/` from
`npm --prefix frontend run build:demo` is intended for static demo hosting.
Keep the following private dashboard on loopback.

From the repository root, with the Python environment active and Node.js
installed (tested with Node 22):

```bash
python -m pip install -r requirements-web.txt
npm --prefix frontend ci
npm --prefix frontend run build
python -m src.web
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000). Set `WEB_PORT` in `.env`
if that port is in use. The server binds to this Mac only. Keep the Robinhood
account selected, `DRY_RUN=true`, and `LIVE_TRADING=false`.

- **Portfolio:** Account value (including cash), changes between saved
  snapshots, and the Robinhood watchlist plus any held stocks. The chart
  shows change in account value, not investment return adjusted for deposits
  or withdrawals. Prices are the latest regular-session trades provided by
  Robinhood; a quote timestamp is shown when available. Dashboard requests
  reuse data for up to 30 seconds; this is not a streaming quote feed.
- **Today's Analysis:** The latest saved run for the current market date,
  ranked by base points (fundamental 30 + technical 20 + market 10).
  **Buy** starts at 48/60, **Sell** applies below 24/60 and **Hold** covers
  the range in between. Missing market data yields **Insufficient data**.
  Each stock card shows the saved total (out of 80 when both market and news
  are available), the news score out of 20, and the base score out of 60.
  Missing requested components leave the total marked partial. Saved run
  details use the same display; news does not affect ranking or suggestions.
  The dashboard never sends orders.
  Choose **Unscored** to inspect skipped symbols. Reasons are saved for new
  runs, including failures where all symbols were skipped. Older runs may
  have no recorded reason.
- **Unscored holdings** on Portfolio filters current positions against the
  latest run for today's New York date. A partial result counts as scored.
  The table distinguishes skipped symbols from holdings outside that run.
  Analysis still processes the watchlist only.
- **Portfolio controls:** Search by ticker or company name in the loaded
  table. Combine search with **Unscored holdings** and use **Clear filters**
  to reset both. Sort alphabetically or by estimated position value (shares
  times latest quote, highest first). Quotes and position estimates use USD
  even when the account summary uses another currency. Missing values sort last. The browser
  saves only the sort preference for this table.
- **Score review:** In today's analysis or a saved run, enter either or both
  base-score limits (0–60, inclusive). A range of 40–50 includes both endpoints.
  The range counts matches among complete scores and reports hidden incomplete
  and unscored rows. Clearing the range restores those rows. Expand a
  score to see the component points and largest absolute gap to full marks.
  The dashboard validates the component sum against the saved total, including
  news when the maximum is 80. Missing components or conflicting totals show
  **Insufficient data** and are excluded from base-score ranking and filtering.
- **Score changes:** Today's analysis and saved run details compare each
  symbol with its nearest earlier successful run with a validated base score.
  Open the card for both New York session dates, a link to the earlier run,
  and signed fundamental, technical and market changes. News stays separate.
  Multiple analyses on the same date can be compared. A missing baseline
  shows a message instead of implying a zero change.
- **Mobile holdings:** At 760 CSS pixels or less, tap a symbol to expand its
  company name, source, estimated value, quote and quote time. The compact
  list and desktop table share search, sorting and coverage filters.
- **Operations:** Browse saved analysis runs, including failures, for the
  last 7 or 30 calendar days. Search by ticker or date. Each run has its own
  details page. These are analysis records, not executed brokerage trades.

To collect the chart data, add `--portfolio-snapshot` to the scheduler's
once-per-minute command. On macOS add `<string>--portfolio-snapshot</string>`
to `ProgramArguments` after `src.scheduler` in the installed LaunchAgent,
then pause and resume it. This does not change `RUN_TIME` for the analysis
job. The snapshot is attempted at the midpoint of the NYSE session (12:45 PM
Eastern on regular days, earlier on short sessions) or within the following
15 minutes. It records the actual capture time and does not backfill missed
days. The chart needs at least two recorded sessions to draw a line.

⸻

Development Roadmap

Completed

* Connect market data API
* Fundamental analysis module
* Moving Average indicator
* RSI indicator
* Volume Ratio indicator
* Technical scoring system
* Market environment analysis
* Configuration from `.env`
* Robinhood watchlist loading
* JSON run history
* Structured run output
* Local React dashboard and per-run details

In Progress

* Momentum indicators
* Optional Finnhub/FinBERT news scores (`python -m src.main --news`)
* Portfolio risk analysis
* LLM investment explanation module
* Daily scheduled runs

⸻

Technologies

* Python
* Pandas
* NumPy
* yfinance
* python-dotenv
* requests
* Git/GitHub
* Model Context Protocol (MCP)
* Large Language Models (LLMs)

⸻

Author

Katie Zhu
