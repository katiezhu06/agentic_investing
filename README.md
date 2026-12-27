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

Optional news scores (`--news`)

Install extra packages:

python -m pip install transformers torch

Set `FINNHUB_API_KEY` in your environment or a gitignored `.env` file. The key is not printed in logs.

Then run:

python -m src.main --news

Example:

Ticker  Fundamental (/30)  Technical (/20)  Market (/10)  News (/20)  Total
AAPL    26                 15               10            17          68/80
MSFT    28                 12               10            N/A         50/60 (partial)

Totals use each row's `max_score`: `/80` when market and news are both available, `/70` when only news is available, `/60` when only market is available, and `/50` when neither is available. Requested but unavailable components are marked `(partial)` and shown as `N/A`, not as a neutral score.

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