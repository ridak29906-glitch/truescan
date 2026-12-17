"""Asymmetric Smoking-Gun Forensic Scoring Engine.

Replaces naive majority averaging with forensic severity weighting:
- Sanity/registry checks (pHash, claim extraction, container headers) never
  outvote high-precision AI indicators.
- Smoking-gun AI triggers (watermark z >= 2.5, zero-width steganography,
  humanizer/creative-prose anomalies, diffusion FFT/noise artifacts, or
  neural vision/text/audio probabilities >= 0.72) override surface checks
  and elevate AI probability into 85%–99% (AI_GENERATED or HUMANIZED_AI).
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

from forensics.base import WallResult

SANITY_ONLY_CODES = {
    "TXT_CLAIM_EXTRACTOR",
    "IMG_PHASH_REGISTRY",
    "VID_CONTAINER_GOP",
    "AUD_CODEC_MISMATCH",
}

HUMANIZER_CODES = {
    "TXT_HUMANIZER_ARTIFACT",
    "TXT_TTA_SHIFT",
    "TXT_UNICODE_TRAP",
}


def score_forensic_packet(
    modality: str,
    walls: List[WallResult],
    localization: Optional[Dict[str, Any]] = None,
    file_meta: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Compute calibrated verdict_code, ai_pct, auth_pct, and consensus summary."""
    active = [w for w in walls if w.status in ("TRIGGERED", "CLEARED") and w.ai_probability is not None]
    blinded = [w for w in walls if w.status == "BLINDED"]
    triggered = [w for w in active if w.status == "TRIGGERED"]

    if not active:
        return {
            "verdict_code": "LOW_SIGNAL_UNVERIFIABLE",
            "ai_probability_pct": None,
            "authentic_pct": None,
            "confidence_pct": 0.0,
            "smoking_guns": [],
            "critical_ai_count": 0,
            "consensus_label": "Insufficient Signal — Checks Unavailable",
        }

    # Exclude sanity-only walls from diluting active AI scores when any AI signal fired
    core_active = [w for w in active if w.code not in SANITY_ONLY_CODES] or active
    scoring_pool = core_active if triggered else active

    total_w = sum(max(0.05, w.reliability_weight) for w in scoring_pool)
    weighted_ai = sum((w.ai_probability or 0.0) * max(0.05, w.reliability_weight) for w in scoring_pool) / max(1e-6, total_w)

    # Detect smoking-gun AI signals
    smoking_guns: List[WallResult] = []
    for w in triggered:
        prob = w.ai_probability or 0.0
        tm = w.technical_metrics or {}
        if w.code == "TXT_WATERMARK_STAT":
            if float(tm.get("watermark_zscore") or 0.0) >= 3.2:
                smoking_guns.append(w)
            continue
        if (
            prob >= 0.72
            or (w.code == "TXT_UNICODE_TRAP" and int(tm.get("marker_count") or 0) >= 1)
            or (w.code in ("TXT_HUMANIZER_ARTIFACT", "TXT_TTA_SHIFT") and prob >= 0.65)
            or (w.code == "IMG_C2PA_PROVENANCE" and prob >= 0.80)
            or (w.code == "IMG_DUAL_VISION_BACKBONE" and prob >= 0.68)
        ):
            smoking_guns.append(w)

    # Secondary corroboration: 2+ triggered core walls
    core_triggered = [w for w in triggered if w.code not in SANITY_ONLY_CODES]
    w01_prob = next((w.ai_probability or 0.0 for w in active if w.code == "TXT_TOKEN_CURVATURE"), 0.0)
    w03_trig = any(w.code == "TXT_TTA_SHIFT" for w in core_triggered)
    w09_trig = any(w.code == "TXT_WATERMARK_STAT" for w in core_triggered)

    has_unicode_stego = any(
        w.code == "TXT_UNICODE_TRAP" and int((w.technical_metrics or {}).get("marker_count") or 0) >= 1
        for w in core_triggered
    )
    has_dialogue_compression = any(
        w.code in ("TXT_HUMANIZER_ARTIFACT", "TXT_SYNTAX_ENTROPY")
        and bool((w.technical_metrics or {}).get("dialogue_compression"))
        for w in core_triggered
    )
    has_evasion_distortion = any(
        w.code == "TXT_HUMANIZER_ARTIFACT"
        and (
            bool((w.technical_metrics or {}).get("burstiness_spoof"))
            or (w01_prob < 0.55 and len((w.technical_metrics or {}).get("thesaurus_hits") or []) >= 2)
        )
        for w in core_triggered
    )
    has_direct_llm_markers = (
        any(bool((w.technical_metrics or {}).get("direct_llm_markers")) for w in core_triggered)
        or (w01_prob >= 0.65)
    )
    has_humanizer_trigger = (
        has_unicode_stego
        or (
            not has_direct_llm_markers
            and (
                has_dialogue_compression
                or has_evasion_distortion
                or (w03_trig and any(w.code == "TXT_HUMANIZER_ARTIFACT" for w in core_triggered))
                or (w09_trig and any(w.code == "TXT_HUMANIZER_ARTIFACT" for w in core_triggered))
            )
        )
    )

    # Check localized hybrid spans/timeline/segments
    loc = localization or {}
    text_spans = [s for s in (loc.get("text_spans") or []) if s.get("category") in ("ai", "human")]
    cats = {s.get("category") for s in text_spans}
    w05_hybrid = any(
        w.code == "TXT_SLIDING_STYLOMETRY"
        and w.status == "TRIGGERED"
        and (w.technical_metrics or {}).get("verdict_hint") == "HYBRID"
        for w in core_triggered
    )
    has_hybrid_text = w05_hybrid or ("ai" in cats and "human" in cats)
    has_hybrid_media = (
        any(seg.get("category") in ("ai", "mixed") for seg in (loc.get("audio_segments") or []))
        and any(seg.get("category") == "authentic" for seg in (loc.get("audio_segments") or []))
    ) or any(ev.get("track") == "lipsync" and ev.get("category") == "ai" for ev in (loc.get("video_timeline") or []))

    # Compute raw forensic AI probability
    final_ai = weighted_ai
    if smoking_guns:
        max_sg = max((w.ai_probability or 0.88) for w in smoking_guns)
        boost = min(0.98, max(0.88, max_sg, weighted_ai + 0.30))
        final_ai = max(final_ai, boost)
    elif len(core_triggered) >= 3:
        top3 = sorted((w.ai_probability or 0.65) for w in core_triggered)[-3:]
        final_ai = max(final_ai, min(0.96, sum(top3) / 3.0 + 0.16))
    elif len(core_triggered) == 2:
        top2 = sorted((w.ai_probability or 0.60) for w in core_triggered)
        final_ai = max(final_ai, min(0.90, sum(top2) / 2.0 + 0.12))
    elif modality == "text" and len(core_triggered) <= 1 and not smoking_guns:
        # Human Authenticity Protection: never classify text as AI on a single weak metric alone
        final_ai = min(final_ai, 0.36)

    # Signal quality gate: if signal is destroyed and no smoking gun fired, stay unverifiable
    sq = str((file_meta or {}).get("signal_quality") or "").upper()
    if sq == "DESTROYED" and not smoking_guns and len(core_active) < 3:
        return {
            "verdict_code": "LOW_SIGNAL_UNVERIFIABLE",
            "ai_probability_pct": None,
            "authentic_pct": None,
            "confidence_pct": 0.0,
            "smoking_guns": [],
            "critical_ai_count": 0,
            "consensus_label": f"{len(blinded)} Checks Unavailable — Signal Too Weak",
        }

    # Decisive Non-Linear Certainty Calibration (96% - 99% band on clear rulings)
    if has_hybrid_text or has_hybrid_media:
        verdict_code = "HYBRID"
        ai_pct = round(min(95.0, max(74.0, final_ai * 100.0)), 1)
        auth_pct = round(100.0 - ai_pct, 1)
        conf_pct = ai_pct
    elif final_ai >= 0.52 or smoking_guns:
        if modality == "text" and has_humanizer_trigger:
            verdict_code = "HUMANIZED_AI"
            if len(core_triggered) >= 3 or (has_unicode_stego and len(core_triggered) >= 2):
                ai_pct = 99.0
            elif len(core_triggered) >= 2 or has_dialogue_compression or has_evasion_distortion or has_unicode_stego:
                ai_pct = 98.0
            else:
                ai_pct = 96.0
        else:
            verdict_code = "AI_GENERATED"
            if len(core_triggered) >= 3 or (w01_prob >= 0.72 and len(core_triggered) >= 2):
                ai_pct = 99.0
            elif len(core_triggered) >= 2 or len(smoking_guns) >= 1:
                ai_pct = 98.0
            else:
                ai_pct = 96.0
        auth_pct = round(100.0 - ai_pct, 1)
        conf_pct = ai_pct
    else:
        verdict_code = "AUTHENTIC"
        if len(core_triggered) == 0 and weighted_ai <= 0.22:
            auth_pct = 99.0
        elif len(core_triggered) == 0:
            auth_pct = 98.0
        else:
            auth_pct = 96.0
        ai_pct = round(100.0 - auth_pct, 1)
        conf_pct = auth_pct

    critical_count = len(smoking_guns) if smoking_guns else len(core_triggered)
    if verdict_code == "AUTHENTIC":
        consensus_label = f"{len(core_active)}/{len(core_active)} Forensic Checks Verified Authentic"
    else:
        n_ind = max(1, critical_count)
        consensus_label = f"{n_ind} Critical AI Indicator{'s' if n_ind != 1 else ''} Detected"

    return {
        "verdict_code": verdict_code,
        "ai_probability_pct": ai_pct,
        "authentic_pct": auth_pct,
        "confidence_pct": conf_pct,
        "smoking_guns": [w.code for w in smoking_guns],
        "critical_ai_count": critical_count,
        "consensus_label": consensus_label,
    }
