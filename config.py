import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv


ROOT_DIR = Path(__file__).resolve().parent
ENV_PATH = ROOT_DIR / ".env"

load_dotenv(ENV_PATH)

_SETTINGS = None


def _get_env(name, default=None):
    value = os.getenv(name)

    if value is None or value.strip() == "":
        return default

    return value.strip()


def _parse_bool(name, default):
    value = _get_env(name)

    if value is None:
        return default

    normalized = value.lower()

    if normalized in {"1", "true", "yes", "on"}:
        return True

    if normalized in {"0", "false", "no", "off"}:
        return False

    raise ValueError(f"{name} must be a boolean value, got {value!r}")


def _parse_int(name, default):
    value = _get_env(name)

    if value is None:
        return default

    try:
        return int(value)
    except ValueError as exc:
        raise ValueError(f"{name} must be an integer, got {value!r}") from exc


def _parse_float(name, default):
    value = _get_env(name)

    if value is None:
        return default

    try:
        return float(value)
    except ValueError as exc:
        raise ValueError(f"{name} must be a number, got {value!r}") from exc


def _parse_run_time(value):
    parts = value.split(":")

    if len(parts) != 2:
        raise ValueError(f"RUN_TIME must use HH:MM format, got {value!r}")

    try:
        hour = int(parts[0])
        minute = int(parts[1])
    except ValueError as exc:
        raise ValueError(f"RUN_TIME must use HH:MM format, got {value!r}") from exc

    if hour < 0 or hour > 23 or minute < 0 or minute > 59:
        raise ValueError(f"RUN_TIME must be a valid 24-hour time, got {value!r}")

    return f"{hour:02d}:{minute:02d}"


@dataclass(frozen=True)
class Settings:
    run_time: str
    timezone: str
    skip_weekends: bool
    skip_market_holidays: bool
    dry_run: bool
    live_trading: bool
    max_dollars_per_trade: float
    max_daily_trades: int
    web_host: str
    web_port: int
    data_dir: Path
    log_level: str
    robinhood_mcp_url: str
    robinhood_client_id: str | None
    robinhood_access_token: str | None
    robinhood_refresh_token: str | None
    robinhood_token_expires_at: int | None
    robinhood_account_number: str | None = field(default=None, repr=False)


def load_settings():
    run_time = _parse_run_time(_get_env("RUN_TIME", "12:45"))
    timezone = _get_env("TIMEZONE", "America/Los_Angeles")
    log_level = (_get_env("LOG_LEVEL", "INFO") or "INFO").upper()
    data_dir = Path(_get_env("DATA_DIR", "data"))

    if not data_dir.is_absolute():
        data_dir = ROOT_DIR / data_dir

    if log_level not in {"DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"}:
        raise ValueError(f"LOG_LEVEL is invalid: {log_level}")

    live_trading = _parse_bool("LIVE_TRADING", False)
    dry_run = _parse_bool("DRY_RUN", True)

    if live_trading and dry_run:
        raise ValueError("LIVE_TRADING=true requires DRY_RUN=false")

    web_port = _parse_int("WEB_PORT", 8000)

    if web_port <= 0 or web_port > 65535:
        raise ValueError(f"WEB_PORT must be between 1 and 65535, got {web_port}")

    max_dollars_per_trade = _parse_float("MAX_DOLLARS_PER_TRADE", 100.0)
    max_daily_trades = _parse_int("MAX_DAILY_TRADES", 3)

    if max_dollars_per_trade <= 0:
        raise ValueError("MAX_DOLLARS_PER_TRADE must be greater than 0")

    if max_daily_trades <= 0:
        raise ValueError("MAX_DAILY_TRADES must be greater than 0")

    expires_at = _get_env("ROBINHOOD_TOKEN_EXPIRES_AT")
    robinhood_token_expires_at = None

    if expires_at is not None:
        try:
            robinhood_token_expires_at = int(expires_at)
        except ValueError as exc:
            raise ValueError("ROBINHOOD_TOKEN_EXPIRES_AT must be a unix timestamp") from exc

    return Settings(
        run_time=run_time,
        timezone=timezone,
        skip_weekends=_parse_bool("SKIP_WEEKENDS", True),
        skip_market_holidays=_parse_bool("SKIP_MARKET_HOLIDAYS", True),
        dry_run=dry_run,
        live_trading=live_trading,
        max_dollars_per_trade=max_dollars_per_trade,
        max_daily_trades=max_daily_trades,
        web_host=_get_env("WEB_HOST", "127.0.0.1"),
        web_port=web_port,
        data_dir=data_dir,
        log_level=log_level,
        robinhood_mcp_url=_get_env(
            "ROBINHOOD_MCP_URL",
            "https://agent.robinhood.com/mcp/trading",
        ),
        robinhood_client_id=_get_env("ROBINHOOD_CLIENT_ID"),
        robinhood_access_token=_get_env("ROBINHOOD_ACCESS_TOKEN"),
        robinhood_refresh_token=_get_env("ROBINHOOD_REFRESH_TOKEN"),
        robinhood_token_expires_at=robinhood_token_expires_at,
        robinhood_account_number=_get_env("ROBINHOOD_ACCOUNT_NUMBER"),
    )


def get_settings():
    global _SETTINGS

    if _SETTINGS is None:
        _SETTINGS = load_settings()

    return _SETTINGS


def reload_settings():
    global _SETTINGS

    load_dotenv(ENV_PATH, override=True)
    _SETTINGS = load_settings()
    return _SETTINGS


def update_env_values(updates):
    """Write credential values back to .env without dropping other settings."""

    existing_lines = []

    if ENV_PATH.exists():
        existing_lines = ENV_PATH.read_text(encoding="utf-8").splitlines()

    remaining = dict(updates)
    new_lines = []

    for line in existing_lines:
        stripped = line.strip()

        if not stripped or stripped.startswith("#") or "=" not in line:
            new_lines.append(line)
            continue

        key = line.split("=", 1)[0].strip()

        if key in remaining:
            new_lines.append(f"{key}={remaining.pop(key)}")
        else:
            new_lines.append(line)

    if remaining:
        if new_lines and new_lines[-1] != "":
            new_lines.append("")
        for key, value in remaining.items():
            new_lines.append(f"{key}={value}")

    ENV_PATH.write_text("\n".join(new_lines) + "\n", encoding="utf-8")
    reload_settings()
