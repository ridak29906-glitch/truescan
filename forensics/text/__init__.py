"""Universal, register-adaptive text normalization and classification utilities."""

from .normalizer import (
    classify_writing_register,
    normalize_text_for_analysis,
    slice_sliding_windows,
)

__all__ = [
    "classify_writing_register",
    "normalize_text_for_analysis",
    "slice_sliding_windows",
]
