"""Stage 1: Pre-scoring text normalization, PDF/OCR artifact separation, sliding windows & register classification."""

from __future__ import annotations

import re
from typing import Any, Dict, List, Tuple

_SMART_TRANS = str.maketrans({
    "\u2018": "'",
    "\u2019": "'",
    "\u201c": '"',
    "\u201d": '"',
    "\u2013": "-",
    "\u2014": " -- ",
    "\u00a0": " ",
})


def normalize_text_for_analysis(raw_text: str) -> Dict[str, Any]:
    """Separate benign PDF/OCR formatting quirks from the raw buffer for clean analysis."""
    text = raw_text or ""
    quirks_fixed = 0

    # 1. Strip deliberate zero-width / directional characters from the normalized analysis buffer
    #    (W08 still inspects raw_text directly!)
    cleaned = re.sub(r"[\u00ad\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]", "", text)

    # 2. Repair PDF line-wrap hyphenation: e.g. "impor-\ntant" -> "important"
    cleaned, n_hyph = re.subn(r"([A-Za-z]{2,})-\r?\n([a-z]{2,})", r"\1\2", cleaned)
    quirks_fixed += n_hyph

    # 3. Collapse single PDF hard-line-wraps inside paragraphs while preserving double-newline paragraph breaks
    cleaned = cleaned.replace("\r\n", "\n").replace("\r", "\n")
    cleaned, n_wraps = re.subn(r"(?<![.!?:\n])\n(?=[a-z])", " ", cleaned)
    quirks_fixed += n_wraps

    # 4. Normalize smart quotes, em-dashes, and non-breaking spaces
    cleaned = cleaned.translate(_SMART_TRANS)

    # 5. Repair missing spaces after sentence-ending periods (e.g. "word.Next" -> "word. Next")
    #    while leaving decimals (3.14), URLs, and abbreviations (e.g., i.e., U.S.) untouched
    cleaned, n_period = re.subn(r"([a-z]{2,})\.([A-Z][a-z]{2,})", r"\1. \2", cleaned)
    quirks_fixed += n_period

    # Collapse runs of multiple spaces (preserving newlines)
    cleaned = re.sub(r"[ \t]{2,}", " ", cleaned).strip()

    return {
        "raw": raw_text,
        "normalized": cleaned,
        "pdf_quirks_fixed": quirks_fixed,
    }


def slice_sliding_windows(
    text: str,
    *,
    window_words: int = 120,
    stride_words: int = 60,
) -> List[Dict[str, Any]]:
    """Slice text into overlapping word windows with exact character offsets."""
    matches = list(re.finditer(r"\S+", text or ""))
    total = len(matches)
    if total == 0:
        return []
    if total <= window_words:
        return [{
            "index": 0,
            "start_char": 0,
            "end_char": len(text),
            "word_count": total,
            "text": text,
        }]

    windows: List[Dict[str, Any]] = []
    idx = 0
    pos = 0
    while pos < total:
        end_pos = min(total, pos + window_words)
        start_char = matches[pos].start()
        end_char = matches[end_pos - 1].end()
        windows.append({
            "index": idx,
            "start_char": start_char,
            "end_char": end_char,
            "word_count": end_pos - pos,
            "text": text[start_char:end_char],
        })
        if end_pos >= total:
            break
        pos += stride_words
        idx += 1
    return windows


def classify_writing_register(text: str) -> Dict[str, Any]:
    """Classify text into 1 of 6 genres/registers to prevent domain false positives."""
    lower = (text or "").lower()
    words = re.findall(r"[A-Za-z']+", text or "")
    wc = max(1, len(words))

    scores: Dict[str, float] = {
        "ACADEMIC_TECHNICAL": 0.0,
        "JOURNALISM_NONFICTION": 0.0,
        "BUSINESS_PROFESSIONAL": 0.0,
        "CREATIVE_FICTION": 0.0,
        "CASUAL_SOCIAL": 0.0,
        "ESL_NON_NATIVE": 0.0,
    }

    # 1. ACADEMIC_TECHNICAL
    acad_hits = len(re.findall(
        r"\b(et al\.|doi|hypothesis|methodology|empirical|dataset|correlation|regression|abstract|findings|statistically|respectively|figure \d+|table \d+|algorithm|architecture|implementation|protocol)\b",
        lower,
    ))
    cite_hits = len(re.findall(r"\([A-Z][a-z]+,\s*\d{4}\)|\[\d+(?:,\s*\d+)*\]", text or ""))
    scores["ACADEMIC_TECHNICAL"] += acad_hits * 1.4 + cite_hits * 1.8

    # 2. JOURNALISM_NONFICTION
    jour_hits = len(re.findall(
        r'\b(said|told reporters|according to|spokesperson|announced|meanwhile|investigators|officials|minister|court|percent|billion|million)\b',
        lower,
    ))
    date_hits = len(re.findall(r"\b(?:19\d{2}|20[0-2]\d|january|february|march|april|june|july|august|september|october|november|december)\b", lower))
    scores["JOURNALISM_NONFICTION"] += jour_hits * 1.3 + min(3.0, date_hits * 0.7)

    # 3. BUSINESS_PROFESSIONAL
    biz_hits = len(re.findall(
        r"\b(hi |hello |dear |regards|sincerely|best,|team,|stakeholder|deliverable|q[1-4]|roadmap|action items|follow up|please let me know|attached|meeting|schedule|quarter|revenue|client)\b",
        lower,
    ))
    bullet_lines = len(re.findall(r"(?m)^\s*(?:[-*•]|\d+\.)\s+", text or ""))
    scores["BUSINESS_PROFESSIONAL"] += biz_hits * 1.3 + min(3.0, bullet_lines * 0.6)

    # 4. CREATIVE_FICTION
    dialogue_hits = len(re.findall(r'["“][^"\n]{2,120}["”]', text or ""))
    fic_hits = len(re.findall(
        r"\b(whispered|glanced|stared|breath|shadow|sword|rain|sky|door|room|eyes|hands|boots|drizzle|cold|dark|night|chapter)\b",
        lower,
    ))
    scores["CREATIVE_FICTION"] += dialogue_hits * 1.4 + fic_hits * 0.55

    # 5. CASUAL_SOCIAL
    contraction_hits = len(re.findall(r"\b[a-z]+(?:n't|'m|'re|'ve|'ll|'d)\b", lower))
    casual_hits = len(re.findall(
        r"\b(honestly|tbh|btw|kinda|sorta|pretty much|literally|awesome|super|stuff|guys|really think|feels like|lol|haha)\b",
        lower,
    ))
    first_person = len(re.findall(r"\b(i|me|my|mine|we|our)\b", lower))
    scores["CASUAL_SOCIAL"] += casual_hits * 1.5 + min(3.5, (contraction_hits / max(1.0, wc / 40.0)) * 0.9) + min(2.0, first_person * 0.25)

    # 6. ESL_NON_NATIVE (sound ideas with occasional article/preposition/collocation slips)
    esl_patterns = len(re.findall(
        r"\b(make a research|do a mistake|discuss about|explain me|information are|informations|advices|equipments|every peoples|according to my opinion|in the other hand|since \d+ years|am agree|is depend|very much like|more better)\b",
        lower,
    ))
    missing_art = len(re.findall(
        r"\b(?:is|was|have|has|need|wrote|bought|saw)\s+(?:very\s+)?(?:big|good|important|new|small|main)\s+(?:problem|issue|question|report|book|idea|company|city)\b",
        lower,
    ))
    scores["ESL_NON_NATIVE"] += esl_patterns * 2.4 + missing_art * 1.6

    best_reg, best_score = max(scores.items(), key=lambda kv: kv[1])
    if best_score < 1.5:
        best_reg = "JOURNALISM_NONFICTION" if wc >= 80 else "CASUAL_SOCIAL"
        conf = 0.55
    else:
        total_s = sum(scores.values()) or 1.0
        conf = round(min(0.96, max(0.55, best_score / total_s + 0.30)), 2)

    notes_map = {
        "ACADEMIC_TECHNICAL": "Academic/technical register detected; formal passive voice and domain terminology treated as normal.",
        "JOURNALISM_NONFICTION": "Journalistic/non-fiction register detected; attribution quotes and factual dates weighted normally.",
        "BUSINESS_PROFESSIONAL": "Business/professional register detected; concise structure and action-oriented phrasing expected.",
        "CREATIVE_FICTION": "Creative fiction register detected; dialogue, scene pacing, and sensory detail evaluated.",
        "CASUAL_SOCIAL": "Casual/conversational register detected; contractions and informal voice treated as authentic.",
        "ESL_NON_NATIVE": "Non-native (ESL) phrasing patterns detected; non-idiomatic collocations protected from false AI flagging.",
    }
    return {
        "register": best_reg,
        "confidence": conf,
        "notes": notes_map[best_reg],
        "scores": {k: round(v, 2) for k, v in scores.items()},
    }
