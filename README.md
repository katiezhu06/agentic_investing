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
is sent in the Finnhub request header, not in the URL. Malformed news rows
and invalid model outputs are skipped; if no articles can be scored, News
shows `N/A` without dropping the other scores.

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

In Progress

* Momentum indicators
* Optional Finnhub/FinBERT news scores (`python -m src.main --news`)
* Portfolio risk analysis
* LLM investment explanation module
* Daily scheduled runs
* Results website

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
