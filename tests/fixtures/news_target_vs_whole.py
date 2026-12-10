# Labeled regression fixture: whole-article vs target-specific scoring.
# This checks that mixed-company text is not sent to FinBERT for AAPL.
# It is not evidence of overall sentiment accuracy.

LABELED_MIXED_ARTICLE = {
    "headline": "Apple beats estimates as Microsoft misses cloud targets",
    "summary": (
        "Apple reported strong quarterly revenue growth. "
        "Microsoft warned of weaker Azure demand and cut guidance."
    ),
    "symbol": "AAPL",
    "target_sentences": [
        "Apple reported strong quarterly revenue growth.",
    ],
}
