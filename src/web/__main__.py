import argparse
import json
from decimal import Decimal
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import pandas as pd

from src.analysis.fundamental_analysis import calculate_fundamental_score
from src.analysis.investment_score import combine_investment_scores
from src.analysis.market_analysis import calculate_market_score
from src.analysis.news_analysis import article_score_from_probabilities
from src.analysis.portfolio_fit import simulate_purchase
from src.analysis.technical_analysis import calculate_technical_score
from src.data.portfolio_data import load_holdings


STATIC = Path(__file__).with_name("static")
HOLDINGS = Path(__file__).resolve().parents[2] / "examples" / "sample_portfolio.csv"
ASSETS = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/dashboard.css": ("dashboard.css", "text/css; charset=utf-8"),
    "/dashboard.js": ("dashboard.js", "text/javascript; charset=utf-8"),
}

# Synthetic inputs for a repeatable demo. Each story is paired with illustrative
# positive and negative probabilities, so no credentials or model download are needed.
SAMPLE_STOCKS = (
    ("AAPL", "Apple", (.35, .20, 31, 7), .18, 160, (
        ("Apple reports stronger services revenue", .65, .15),
        ("Apple flags softer demand in its hardware outlook", .10, .70),
    )),
    ("MSFT", "Microsoft", (.32, .30, 34, 12), .24, 130, (
        ("Microsoft reports growth in cloud subscriptions", .70, .10),
        ("Microsoft raises its infrastructure spending forecast", .30, .30),
    )),
    ("NVDA", "NVIDIA", (.42, .32, 32, 8), .30, 185, (
        ("NVIDIA reports higher data center demand", .80, .10),
        ("NVIDIA announces new accelerator orders", .66, .14),
    )),
    ("META", "Meta Platforms", (.33, .25, 22, 16), .10, 110, (
        ("Meta reports stronger advertising demand", .66, .16),
        ("Meta outlines technology investment plans", .38, .26),
    )),
    ("AMZN", "Amazon", (.19, .09, 39, 6), -.10, 95, (
        ("Amazon reports steady sales across its retail business", .41, .22),
        ("Amazon warns that fulfillment costs may rise", .13, .64),
    )),
)


def sample_history(trend, last_volume=100):
    return pd.DataFrame({
        "Close": [100 + trend * day + (day % 2) * .85 for day in range(30)],
        "Volume": [100] * 29 + [last_volume],
    })


def dashboard_data():
    market = calculate_market_score(sample_history(.35), sample_history(-.35))
    watchlist = []
    for symbol, name, metrics, trend, volume, articles in SAMPLE_STOCKS:
        stock_data = dict(zip(("return_on_equity", "profit_margins", "pe_ratio", "eps"), metrics))
        fundamental = calculate_fundamental_score(stock_data)
        technical = calculate_technical_score(sample_history(trend, volume))
        article_scores = [
            article_score_from_probabilities(positive, negative)
            for _, positive, negative in articles
        ]
        news = {
            "available": True,
            "news_score": round(sum(article_scores) / len(article_scores)),
            "headlines": [headline for headline, _, _ in articles],
        }
        result = combine_investment_scores(symbol, fundamental, technical, market, news, True)
        watchlist.append({"name": name, **result})

    holdings = load_holdings(HOLDINGS)
    return {
        "watchlist": watchlist,
        "portfolio": {
            "tickers": [symbol for symbol in holdings if symbol != "CASH"],
            "cash": holdings["CASH"]["market_value"],
            "value": sum(holding["market_value"] for holding in holdings.values()),
        },
        "simulation": simulate_purchase(holdings, "NVDA", "1000"),
    }


def json_decimal(value):
    if isinstance(value, Decimal):
        return str(value)
    raise TypeError(f"Cannot serialize {type(value).__name__}")


class DashboardHandler(BaseHTTPRequestHandler):
    def send_content(self, status, content_type, body):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, payload, status=200):
        body = json.dumps(payload, default=json_decimal).encode("utf-8")
        self.send_content(status, "application/json; charset=utf-8", body)

    def do_GET(self):
        url = urlsplit(self.path)
        if url.path in ASSETS:
            filename, content_type = ASSETS[url.path]
            self.send_content(200, content_type, (STATIC / filename).read_bytes())
        elif url.path == "/api/dashboard":
            self.send_json(dashboard_data())
        elif url.path == "/api/simulate":
            params = parse_qs(url.query, keep_blank_values=True)
            try:
                result = simulate_purchase(
                    load_holdings(HOLDINGS),
                    params.get("ticker", [""])[0],
                    params.get("amount", [""])[0],
                )
            except ValueError as error:
                self.send_json({"error": str(error)}, status=400)
                return
            self.send_json(result)
        else:
            self.send_error(404)


def main():
    parser = argparse.ArgumentParser(description="Run the local Agentic Investing dashboard.")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), DashboardHandler) as server:
        print(f"Agentic Investing dashboard: http://127.0.0.1:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
