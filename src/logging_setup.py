import logging

from config import get_settings


def setup_logging():
    """Configure application logging once for CLI entry points."""

    root_logger = logging.getLogger()

    if root_logger.handlers:
        return

    settings = get_settings()

    logging.basicConfig(
        level=getattr(logging, settings.log_level),
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
