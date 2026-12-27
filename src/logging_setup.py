import logging

from config import get_settings


def setup_logging(*, log_date=None):
    """Configure application logging once for CLI entry points."""

    root_logger = logging.getLogger()

    settings = get_settings()
    log_format = "%(asctime)s %(levelname)s %(name)s: %(message)s"
    if not root_logger.handlers:
        logging.basicConfig(level=settings.log_level, format=log_format)

    if log_date is not None:
        log_path = settings.data_dir / "logs" / f"{log_date.isoformat()}.log"
        log_path.parent.mkdir(parents=True, exist_ok=True)
        if not any(
            isinstance(handler, logging.FileHandler)
            and handler.baseFilename == str(log_path.resolve())
            for handler in root_logger.handlers
        ):
            handler = logging.FileHandler(log_path, encoding="utf-8")
            handler.setLevel(settings.log_level)
            handler.setFormatter(logging.Formatter(log_format))
            root_logger.addHandler(handler)
