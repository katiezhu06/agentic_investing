"""Serve the local React build and read-only dashboard API."""

from pathlib import Path
from threading import Lock
from time import monotonic

import uvicorn
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.staticfiles import StaticFiles

from config import get_settings
from src.dashboard import dashboard_data, operation_detail, operation_history, today_analysis


ROOT = Path(__file__).resolve().parent.parent
DASHBOARD_TTL_SECONDS = 30


def create_app(dist_dir=ROOT / "frontend" / "dist"):
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])
    cache_lock = Lock()
    cached_dashboard = None
    cached_at = 0.0
    cached_account = None

    @app.middleware("http")
    async def prevent_private_data_caching(request, call_next):
        response = await call_next(request)
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.get("/api/dashboard")
    def dashboard():
        nonlocal cached_account, cached_at, cached_dashboard
        account = get_settings().robinhood_account_number
        with cache_lock:
            if (
                cached_dashboard is None
                or cached_account != account
                or monotonic() - cached_at >= DASHBOARD_TTL_SECONDS
            ):
                cached_dashboard = dashboard_data()
                cached_at = monotonic()
                cached_account = account
            return cached_dashboard

    @app.get("/api/analysis/today")
    def analysis():
        return today_analysis()

    @app.get("/api/runs")
    def operations(days: str = "7", q: str = Query("", max_length=80)):
        if days not in {"7", "30"}:
            raise HTTPException(422, "Choose 7 or 30 days.")
        return operation_history(int(days), q)

    @app.get("/api/runs/{run_id}")
    def record(run_id: int):
        detail = operation_detail(run_id)
        if detail is None:
            raise HTTPException(404, "Analysis run not found.")
        return detail

    assets = dist_dir / "assets"
    if assets.is_dir():
        app.mount("/assets", StaticFiles(directory=assets), name="assets")

    @app.get("/")
    @app.get("/analysis")
    @app.get("/operations")
    def frontend():
        index = dist_dir / "index.html"
        if not index.is_file():
            raise HTTPException(503, "Build the React site first: npm --prefix frontend run build")
        return FileResponse(index)

    @app.get("/operations/{run_id}")
    def frontend_record(run_id: int):
        return frontend()

    return app


if __name__ == "__main__":
    uvicorn.run(create_app(), host="127.0.0.1", port=get_settings().web_port)
