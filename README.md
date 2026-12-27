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
│   │
│   ├── data/
│   │   ├── market_data.py
│   │   ├── news_data.py
│   │   └── portfolio_data.py
│   │
│   ├── analysis/
│   │   ├── fundamental_analysis.py
│   │   └── technical_analysis.py
│
├── README.md
├── requirements.txt
└── .gitignore

⸻

Installation

Clone the repository:

git clone https://github.com/katiezhu06/agentic_investing.git

Create virtual environment:

python -m venv .venv

Activate environment:

Mac/Linux:

source .venv/bin/activate

Install dependencies:

python -m pip install -r requirements.txt

⸻

Running the Project

From the repository root, run:

python -m src.main

The default command scores fundamentals, technicals, and the shared market environment. It does not need a Finnhub key or FinBERT.

Optional news scores (`--news`)

Install extra packages:

python -m pip install requests python-dotenv transformers torch

Set `FINNHUB_API_KEY` in your environment or a gitignored `.env` file. The key is not printed in logs.

Then run:

python -m src.main --news

Example:

Ticker  Fundamental (/30)  Technical (/20)  Market (/10)  News (/20)  Total
AAPL    26                 15               10            17          68/80
MSFT    28                 12               10            N/A         50/60 (partial)

Totals use each row's `max_score`: `/80` when market and news are both available, `/70` when only news is available, `/60` when only market is available, and `/50` when neither is available. Requested but unavailable components are marked `(partial)` and shown as `N/A`, not as a neutral score.

### Local browser dashboard

From the repository root, install the base dependencies and start the demo:

```bash
python -m pip install -r requirements.txt
python -m src.web
```

Open [the local dashboard](http://127.0.0.1:8000). Select a ticker to inspect its
score breakdown and sample headlines, or try spending $500 or $1,000 in the
portfolio simulator. The dashboard uses synthetic watchlist inputs and
`examples/sample_portfolio.csv` for a repeatable demo. It runs offline without
API keys or a FinBERT download. Use `python -m src.web --port 8001` if the default
port is occupied.

### Standalone portfolio purchase simulator

From the repository root, run:

```bash
python -m src.analysis.portfolio_fit --holdings examples/sample_portfolio.csv --ticker NVDA --amount 1000
```

The CSV uses `symbol,sector,market_value` and one `CASH` row. The ticker must
already be in the portfolio, and the purchase amount must be positive and no
greater than available cash. Cash counts toward total portfolio value but not
toward any stock sector.

The sample reallocates 1,000 from cash to NVDA, leaving the total at 10,000.
NVDA goes from 15.0% to 25.0%, Information Technology from 70.0% to 80.0%, and
cash from 10.0% to 0.0%. The simulation runs locally, leaves the CSV unchanged,
and does not affect the watchlist or investment scores.

⸻

Development Roadmap

Completed

* Connect market data API
* Fundamental analysis module
* Moving Average indicator
* RSI indicator
* Volume Ratio indicator
* Technical scoring system

In Progress

* Momentum indicators
* Market environment analysis
* Optional Finnhub/FinBERT news scores (`python -m src.main --news`)
* Portfolio risk analysis
* LLM investment explanation module

⸻

Technologies

* Python
* Pandas
* NumPy
* yfinance
* Git/GitHub
* Model Context Protocol (MCP)
* Large Language Models (LLMs)

⸻

Author

Katie Zhu
