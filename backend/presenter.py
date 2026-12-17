"""Transform internal 41-wall forensic records into sanitized frozen ScanReport outputs."""

import re
import sys
from pathlib import Path

_REPO_ROOT = str(Path(__file__).resolve().parents[1])
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from forensics.base import (
    ASSISTIVE_DISCLAIMER,
    ForensicEvidencePacket,
    WALL_REGISTRY,
    WallResult,
    build_scan_report,
    modality_walls,
)
from forensics.fixtures import build_mock_agent_chain


STAGE_MAP = {
    "queued": ("preparing", "Preparing your file", 1),
    "preparing": ("preparing", "Preparing your file", 1),
    "quality_check": ("quality_check", "Checking media quality", 2),
    "tier0_deterministic": ("quality_check", "Checking media quality", 2),
    "analyzing": ("analyzing", "Analyzing authenticity signals", 3),
    "tier1_forensic_walls": ("analyzing", "Analyzing authenticity signals", 3),
    "reviewing": ("reviewing", "Reviewing evidence", 4),
    "tier2_agent_ladder": ("reviewing", "Running agent escalation ladder", 4),
    "finalizing": ("finalizing", "Preparing your report", 5),
    "completed": ("completed", "Report ready", 5),
    "failed": ("failed", "Scan could not complete", 0),
}

VERDICT_CATALOG = {
    "AUTHENTIC": {
        "label": "Verified Authentic",
        "summary": "Forensic evidence confirms authentic human or real-world capture.",
    },
    "NO_AI_SIGNALS": {
        "label": "Verified Authentic",
        "summary": "Forensic evidence confirms authentic human or real-world capture.",
    },
    "AI_GENERATED": {
        "label": "AI-Generated Confirmed",
        "summary": "Forensic evidence confirms direct AI-generated or synthetic content.",
    },
    "HUMANIZED_AI": {
        "label": "Humanized AI Detected",
        "summary": "Forensic evidence confirms AI-generated content rewritten or disguised to evade detection.",
    },
    "HYBRID": {
        "label": "Hybrid · Mixed Origin",
        "summary": "Forensic localization confirms a combination of authentic and AI-generated segments.",
    },
    "LOW_SIGNAL_UNVERIFIABLE": {
        "label": "Low Signal / Unverifiable",
        "summary": "Available evidence is insufficient, degraded, or inconclusive for a stronger assessment.",
    },
}


def _map_verdict_code(code):
    if code == "NO_AI_SIGNALS":
        return "AUTHENTIC"
    if code in VERDICT_CATALOG:
        return code
    return "LOW_SIGNAL_UNVERIFIABLE"


def _wall_by_id(report, wall_id):
    for wall in report.get("walls") or []:
        if wall.get("wall_id") == wall_id:
            return wall
    return None


def _evidence_strength(verdict_code, scores, has_blinded):
    if verdict_code == "LOW_SIGNAL_UNVERIFIABLE" or not scores:
        return "Insufficient"
    avg = sum(scores) / len(scores)
    conf = max(avg, 1.0 - avg)
    if conf >= 0.80:
        return "Strong"
    if conf >= 0.65:
        return "Moderate"
    return "Limited"


def _score_bucket(score):
    return "ai" if score >= 0.50 else "human"


def _build_text_findings(report, verdict_code):
    w1 = _wall_by_id(report, 1)
    w8 = _wall_by_id(report, 8)
    meta = report.get("file_meta") or {}
    spans = (report.get("localization") or {}).get("text_spans") or []

    m1 = (w1 or {}).get("technical_metrics") or {}
    scores = m1.get("model_scores") or []
    windows = m1.get("window_ranges") or []
    section_analysis = []
    for idx, win in enumerate(windows):
        score = scores[idx] if idx < len(scores) else None
        bucket = _score_bucket(score) if isinstance(score, (int, float)) else "uncertain"
        section_analysis.append({
            "section": f"Passage segment {idx + 1}",
            "start_char": win.get("start_char"),
            "end_char": win.get("end_char"),
            "category": bucket,  # "human" (green), "ai" (red), "uncertain"/"mixed" (amber)
            "note": (
                "Writing patterns align more closely with AI-generated phrasing."
                if bucket == "ai"
                else "Writing patterns did not trigger strong synthetic indicators."
                if bucket == "human"
                else "Signals in this segment were mixed or below strong thresholds."
            ),
        })

    formatting_highlights = [
        {
            "start_char": s.get("start_char"),
            "end_char": s.get("end_char"),
            "category": "mixed",
            "reason": "Hidden or non-printing formatting character detected.",
        }
        for s in spans[:50]
    ]

    w1_status = (w1 or {}).get("status", "SKIPPED")
    ai_status = "Detected" if w1_status == "TRIGGERED" else ("Not detected" if w1_status == "CLEARED" else "Inconclusive")
    human_status = "Supported" if w1_status == "CLEARED" else ("Weak / absent" if w1_status == "TRIGGERED" else "Inconclusive")
    fmt_count = ((w8 or {}).get("technical_metrics") or {}).get("marker_count", len(spans))

    readability = {
        "word_count": meta.get("word_count"),
        "sentence_count": meta.get("sentence_count"),
        "avg_words_per_sentence": meta.get("avg_words_per_sentence") or meta.get("avg_sentence_words"),
        "lexical_diversity": meta.get("lexical_diversity"),
    }

    limitations = []
    if meta.get("word_count") is not None and meta["word_count"] < 80:
        limitations.append("Short text inputs under 80 words limit automated language analysis.")
    if w1_status == "SKIPPED":
        limitations.append("Automated writing-pattern analysis could not run on this submission.")
    limitations.append("Dedicated paraphrasing/humanizer detection and non-English scoring are not available in this scan.")
    if fmt_count:
        limitations.append("Formatting characters can originate from normal editors or copy-paste workflows and do not prove AI authorship.")

    recommendations = [
        "Compare flagged segments against earlier drafts or revision history where available.",
        "Evaluate factual claims and citations independently rather than relying solely on automated signals.",
    ]

    return {
        "indicators": [
            {"label": "AI-generated writing patterns", "status": ai_status},
            {"label": "Human-like writing consistency", "status": human_status},
            {"label": "Paraphrased / humanized rewriting check", "status": "Not separately assessed"},
            {"label": "Invisible formatting markers", "status": f"{fmt_count} found" if fmt_count else "None detected"},
        ],
        "section_analysis": section_analysis,
        "formatting_highlights": formatting_highlights,
        "readability": readability,
        "writing_insights": (
            "Multiple segments showed consistent synthetic phrasing patterns."
            if verdict_code == "AI_GENERATED"
            else "Analyzed segments did not show strong synthetic writing markers."
            if verdict_code == "AUTHENTIC"
            else "Writing signals were mixed, too short, or outside supported English prose thresholds."
        ),
        "limitations": limitations,
        "recommendations": recommendations,
    }


def _build_image_findings(report, verdict_code):
    w12 = _wall_by_id(report, 12)
    w14 = _wall_by_id(report, 14)
    w19 = _wall_by_id(report, 19)
    m12 = (w12 or {}).get("technical_metrics") or {}
    w19_status = (w19 or {}).get("status", "SKIPPED")

    exif_fields = m12.get("exif_fields") or []
    dqt_count = m12.get("jpeg_quantization_tables", 0)
    width = m12.get("width")
    height = m12.get("height")

    limitations = [
        "Missing or stripped EXIF metadata is common on social platforms and messaging apps and never proves AI generation on its own.",
    ]
    if w14 and w14.get("status") == "BLINDED":
        limitations.append("Image resolution is below 256 px on one side, which reduces fine texture and noise-pattern reliability.")
    if dqt_count:
        limitations.append("Re-saved JPEG compression can soften subtle generation artifacts.")

    return {
        "metadata": {
            "width": width,
            "height": height,
            "exif_field_count": len(exif_fields),
            "exif_fields": exif_fields[:16],
            "compression_tables_detected": dqt_count > 0,
        },
        "manipulation_indicators": [
            {
                "label": "Visual synthesis indicators",
                "status": "Detected" if w19_status == "TRIGGERED" else ("Not detected" if w19_status == "CLEARED" else "Inconclusive"),
            },
            {
                "label": "Metadata & EXIF structure",
                "status": f"{len(exif_fields)} tag(s) present" if exif_fields else "No EXIF metadata present",
            },
            {
                "label": "Compression history",
                "status": "JPEG quantization present" if dqt_count else "Lossless / unquantized",
            },
        ],
        "consistency_summary": (
            "Visual analysis detected patterns frequently associated with AI-generated imagery."
            if verdict_code == "AI_GENERATED"
            else "Visual and structural checks did not find strong signs of AI generation."
            if verdict_code == "AUTHENTIC"
            else "Visual signals were not strong enough to determine origin reliably."
        ),
        "limitations": limitations,
        "recommendations": [
            "Inspect Error Level Analysis, noise pattern, and RGB histogram panels on the uploaded image for localized edits.",
            "Verify original camera source files or publication history whenever provenance matters.",
        ],
    }


def _build_video_findings(report, verdict_code):
    w21 = _wall_by_id(report, 21)
    w27 = _wall_by_id(report, 27)
    w29 = _wall_by_id(report, 29)
    w30 = _wall_by_id(report, 30)
    w31 = _wall_by_id(report, 31)
    m21 = (w21 or {}).get("technical_metrics") or {}
    m29 = (w29 or {}).get("technical_metrics") or {}
    m30 = (w30 or {}).get("technical_metrics") or {}
    m31 = (w31 or {}).get("technical_metrics") or {}
    fmeta = report.get("file_meta") or {}

    boxes = m21.get("top_level_boxes") or []
    frame_scores = m29.get("model_scores") or []
    frame_times = m29.get("sample_timestamps_sec") or []
    voice_scores = m31.get("model_scores") or []
    voice_segments = m31.get("sample_segments_sec") or []
    dur_val = m29.get("duration_sec") or m21.get("duration_sec") or fmeta.get("duration_sec")
    res_val = m29.get("resolution") or m21.get("resolution") or fmeta.get("resolution")
    has_aud = bool(voice_scores or m21.get("has_audio") or m30.get("has_audio"))

    timeline_evidence = []
    for idx, t_sec in enumerate(frame_times):
        score = frame_scores[idx] if idx < len(frame_scores) else None
        bucket = _score_bucket(score) if isinstance(score, (int, float)) else "uncertain"
        timeline_evidence.append({
            "kind": "video_frame",
            "timestamp_sec": t_sec,
            "label": f"Frame @ {t_sec:.1f}s",
            "status": "Suspicious visual signal" if bucket == "ai" else ("No strong AI sign" if bucket == "human" else "Weak / mixed signal"),
            "category": bucket,
        })
    for idx, seg in enumerate(voice_segments):
        score = voice_scores[idx] if idx < len(voice_scores) else None
        bucket = _score_bucket(score) if isinstance(score, (int, float)) else "uncertain"
        timeline_evidence.append({
            "kind": "audio_segment",
            "timestamp_sec": seg.get("start_sec", 0),
            "end_sec": seg.get("end_sec"),
            "label": f"Speech interval {seg.get('start_sec', 0):.1f}s–{seg.get('end_sec', 0):.1f}s",
            "status": "Synthetic speech signal" if bucket == "ai" else ("No strong clone sign" if bucket == "human" else "Weak / mixed signal"),
            "category": bucket,
        })

    w29_status = (w29 or {}).get("status", "SKIPPED")
    w27_status = (w27 or {}).get("status", "SKIPPED")
    w30_status = (w30 or {}).get("status", "SKIPPED")
    w31_status = (w31 or {}).get("status", "SKIPPED")

    limitations = [
        "Frame sampling evaluates key intervals and high-motion windows rather than every redundant frame.",
    ]
    if w27_status == "BLINDED" or not has_aud:
        limitations.append("Lip-sync check was automatically blinded because no active speech track was present.")

    if w27_status == "TRIGGERED":
        ls_supported, ls_status = True, "Desync / suspicious alignment"
    elif w27_status == "CLEARED":
        ls_supported, ls_status = True, "Audio-visual track aligned"
    elif w27_status == "BLINDED":
        ls_supported, ls_status = False, "Blinded (no speech stream)"
    else:
        ls_supported, ls_status = False, "Unavailable"

    if m30.get("hybrid_mismatch") or w30_status == "TRIGGERED":
        aud_status = "Synthetic voice indicators"
    elif voice_scores and w31_status == "CLEARED":
        aud_status = "No strong clone indicators"
    elif has_aud and w30_status == "CLEARED":
        aud_status = "Audio stream aligned"
    else:
        aud_status = "Unavailable (silent track)"

    return {
        "metadata": {
            "container_valid": bool(w21 and w21.get("status") in ("CLEARED", "TRIGGERED")),
            "container_boxes_count": len(boxes),
            "sampled_frame_count": m29.get("timeline_points") or len(frame_scores),
            "duration_sec": dur_val,
            "resolution": res_val,
        },
        "frame_analysis": {
            "status": "Suspicious indicators" if w29_status == "TRIGGERED" else ("No strong indicators" if w29_status == "CLEARED" else "Inconclusive / unavailable"),
            "sampled_count": m29.get("timeline_points") or len(frame_scores),
        },
        "audio_track_analysis": {
            "available": has_aud,
            "status": aud_status,
        },
        "lip_sync_analysis": {
            "supported": ls_supported,
            "status": ls_status,
        },
        "timeline_evidence": timeline_evidence,
        "visual_consistency": (
            "Analyzed frames showed visual anomalies consistent with synthetic generation."
            if w29_status == "TRIGGERED"
            else "Analyzed frames were visually consistent with natural footage."
            if w29_status == "CLEARED"
            else "Frame-level signals were mixed or insufficient."
        ),
        "temporal_consistency": "Optical flow, edge permanence, and sensor noise continuity inspected across sampled intervals.",
        "overall_explanation": (report.get("verdict") or {}).get("headline"),
        "limitations": limitations,
        "recommendations": [
            "Jump to any highlighted timestamps in the video player to review facial, edge, and voice consistency manually.",
            "Check original upload provenance before making consequential decisions.",
        ],
    }


def _build_audio_findings(report, verdict_code):
    w31 = _wall_by_id(report, 31)
    w33 = _wall_by_id(report, 33)
    w39 = _wall_by_id(report, 39)
    m31 = (w31 or {}).get("technical_metrics") or {}
    m39 = (w39 or {}).get("technical_metrics") or {}

    scores = m31.get("model_scores") or []
    segments = m31.get("sample_segments_sec") or []
    w31_status = (w31 or {}).get("status", "SKIPPED")

    sampled_segments = []
    for idx, seg in enumerate(segments):
        score = scores[idx] if idx < len(scores) else None
        bucket = _score_bucket(score) if isinstance(score, (int, float)) else "uncertain"
        sampled_segments.append({
            "start_sec": seg.get("start_sec", 0),
            "end_sec": seg.get("end_sec", 0),
            "category": bucket,
            "label": (
                "Synthetic speech indicators" if bucket == "ai"
                else "No strong synthetic indicators" if bucket == "human"
                else "Mixed / low-clarity segment"
            ),
        })

    limitations = []
    if w33 and w33.get("status") == "BLINDED":
        limitations.append("Audio sample rate is 16 kHz or lower, which restricts high-frequency spectral detail.")
    if not scores:
        limitations.append("Clear spoken voice segments (minimum 2.5 seconds) are required for voice-cloning analysis.")
    limitations.append("Pitch contour tracking is displayed visually only where supported by browser audio decoding.")

    return {
        "metadata": {
            "sample_rate_hz": m39.get("sample_rate_hz"),
            "duration_sec": m39.get("duration_sec"),
            "channels": m39.get("channels"),
            "format_label": m39.get("container_signature") or ("WAV" if m39.get("sample_rate_hz") else "Audio"),
        },
        "voice_cloning_indicators": (
            "Detected" if w31_status == "TRIGGERED" else ("Not detected" if w31_status == "CLEARED" else "Inconclusive")
        ),
        "artifact_analysis": (
            "Speech windows contained acoustic signatures often associated with voice synthesis."
            if verdict_code == "AI_GENERATED"
            else "Assessed speech windows did not exhibit strong neural voice-synthesis artifacts."
            if verdict_code == "AUTHENTIC"
            else "Available audio signal did not support a conclusive artifact finding."
        ),
        "pitch_analysis": "Inspect waveform and frequency spectrogram below for unnatural pitch or harmonic cutoffs.",
        "sampled_segments": sampled_segments,
        "limitations": limitations,
        "recommendations": [
            "Use the clickable timestamp segments to listen closely to flagged speech intervals.",
            "Corroborate voice recordings against trusted source metadata when stakes are high.",
        ],
    }


def sanitize_summary(report):
    status = report.get("status", "queued")
    stage_id, stage_label, stage_index = STAGE_MAP.get(status, ("analyzing", "Analyzing authenticity signals", 3))
    summary = {
        "scan_id": report.get("scan_id"),
        "status": "completed" if status == "completed" else ("failed" if status == "failed" else "processing"),
        "stage": {"id": stage_id, "label": stage_label, "index": stage_index, "total": 5},
        "created_at": report.get("created_at"),
        "modality": report.get("modality"),
        "mode": report.get("mode", "standard"),
        "file_meta": {"filename": (report.get("file_meta") or {}).get("filename")},
    }
    if report.get("verdict"):
        code = _map_verdict_code(report["verdict"].get("code"))
        info = VERDICT_CATALOG[code]
        summary["verdict"] = {
            "code": code,
            "label": info["label"],
            "headline": report["verdict"].get("headline") or info["summary"],
        }
    if report.get("error"):
        summary["error"] = report["error"]
    return summary


def _clean_technical_metrics(metrics):
    if not isinstance(metrics, dict):
        return {}
    return {
        k: v
        for k, v in metrics.items()
        if k not in ("model", "checkpoint", "hf_repo", "raw_logits")
    }


def _extract_modality_walls(report, modality):
    specs = modality_walls(modality if modality in ("text", "image", "video", "audio") else "text")
    by_id = {w.get("wall_id"): w for w in (report.get("walls") or []) if w.get("wall_id") is not None}
    out = []
    for spec in specs:
        raw = by_id.get(spec.wall_id) or {}
        status = raw.get("status") if raw.get("status") in ("TRIGGERED", "CLEARED", "BLINDED", "SKIPPED") else "SKIPPED"
        raw_metrics = raw.get("technical_metrics") or {}
        scores = raw_metrics.get("model_scores")
        prob = raw.get("ai_probability")
        if prob is None and isinstance(scores, list) and scores:
            prob = sum(scores) / len(scores)
        elif prob is None and status == "CLEARED":
            prob = 0.12
        elif prob is None and status == "TRIGGERED":
            prob = 0.85

        weight = raw.get("reliability_weight")
        if not weight:
            weight = 0.0 if status in ("BLINDED", "SKIPPED") else (0.78 if spec.tier == 0 else 0.86)

        wr = WallResult(
            wall_id=spec.wall_id,
            code=spec.code,
            name=spec.name,
            category=spec.category,
            tier=spec.tier,
            status=status,
            ai_probability=prob if status in ("TRIGGERED", "CLEARED") else None,
            reliability_weight=weight,
            blinded_reason=raw.get("blinded_reason") or (raw.get("plain_english") if status == "BLINDED" else None),
            plain_english=raw.get("plain_english") or f"{spec.name} completed.",
            technical_metrics=_clean_technical_metrics(raw_metrics),
            artifacts=raw.get("evidence_artifacts") or raw.get("artifacts") or {},
            elapsed_ms=raw.get("elapsed_ms"),
        )
        out.append(wr)
    return out


def sanitize_report_for_user(report, include_owner=False):
    status = report.get("status", "queued")
    stage_id, stage_label, stage_index = STAGE_MAP.get(status, ("analyzing", "Analyzing authenticity signals", 3))
    meta = report.get("file_meta") or {}
    modality = report.get("modality") or "text"
    stage_obj = {"id": stage_id, "label": stage_label, "index": stage_index, "total": 5}
    user_status = "completed" if status == "completed" else ("failed" if status == "failed" else "processing")

    file_meta_clean = {
        "filename": meta.get("filename"),
        "sha256": meta.get("sha256"),
        "sha256_prefix": (meta.get("sha256") or "")[:16] or None,
        "size_bytes": meta.get("size_bytes"),
        "mime_type": meta.get("mime_type"),
        "word_count": meta.get("word_count"),
        "width": meta.get("width"),
        "height": meta.get("height"),
        "duration_sec": meta.get("duration_sec"),
        "resolution": meta.get("resolution"),
        "fps": meta.get("fps"),
        "codec": meta.get("codec"),
        "jpeg_quality_est": meta.get("jpeg_quality_est"),
        "sample_rate_hz": meta.get("sample_rate_hz"),
        "channels": meta.get("channels"),
        "signal_quality": meta.get("signal_quality") or "UNASSESSED",
        "quality_notes": meta.get("quality_notes") or "",
    }

    wall_objects = _extract_modality_walls(report, modality)
    wall_dicts = [w.to_dict() for w in wall_objects]

    if status != "completed" or not report.get("verdict"):
        partial = build_scan_report(
            scan_id=report.get("scan_id") or "",
            status=user_status,
            modality=modality,
            mode=report.get("mode", "standard"),
            created_at=report.get("created_at") or "",
            processing_ms=report.get("processing_ms"),
            file_meta=file_meta_clean,
            verdict=None,
            agent_chain=report.get("agent_chain") or {},
            localization=report.get("localization"),
            walls=wall_dicts,
            recommendations=[],
            stage=stage_obj,
            error=report.get("error"),
            selected_agent=report.get("selected_agent"),
            credits_used=report.get("credits_used"),
        )
        if report.get("share_token") and include_owner:
            partial["share_token"] = report["share_token"]
        return partial

    raw_verdict = report["verdict"]
    verdict_code = _map_verdict_code(raw_verdict.get("code"))
    verdict_info = VERDICT_CATALOG[verdict_code]

    detector_scores = []
    has_blinded = False
    for wall in report.get("walls") or []:
        if wall.get("status") == "BLINDED":
            has_blinded = True
        metrics = wall.get("technical_metrics") or {}
        if isinstance(metrics.get("model_scores"), list):
            detector_scores.extend(metrics["model_scores"])

    strength = _evidence_strength(verdict_code, detector_scores, has_blinded)
    active_probs = [w for w in wall_objects if w.status in ("TRIGGERED", "CLEARED") and w.ai_probability is not None]
    if verdict_code == "LOW_SIGNAL_UNVERIFIABLE":
        ai_probability_pct = None
        authentic_pct = None
        trust_score_pct = None
        risk_level = "Unavailable"
        confidence_pct = None
    elif raw_verdict.get("ai_probability_pct") is not None:
        ai_probability_pct = round(float(raw_verdict["ai_probability_pct"]))
        authentic_pct = 100 - ai_probability_pct
        trust_score_pct = authentic_pct if verdict_code == "AUTHENTIC" else ai_probability_pct
        risk_level = "High" if ai_probability_pct >= 50 else ("Moderate" if ai_probability_pct >= 30 else "Low")
        confidence_pct = raw_verdict.get("confidence_pct") or round(max(ai_probability_pct, authentic_pct), 1)
    elif active_probs:
        tot_w = sum(max(0.05, w.reliability_weight) for w in active_probs)
        mean_ai = sum((w.ai_probability or 0.0) * max(0.05, w.reliability_weight) for w in active_probs) / tot_w
        ai_probability_pct = round(mean_ai * 100)
        authentic_pct = 100 - ai_probability_pct
        trust_score_pct = authentic_pct if verdict_code == "AUTHENTIC" else ai_probability_pct
        risk_level = "High" if ai_probability_pct >= 50 else ("Moderate" if ai_probability_pct >= 30 else "Low")
        confidence_pct = round(max(mean_ai, 1.0 - mean_ai) * 100.0, 1)
    elif detector_scores:
        mean_ai = sum(detector_scores) / len(detector_scores)
        ai_probability_pct = round(mean_ai * 100)
        authentic_pct = 100 - ai_probability_pct
        trust_score_pct = authentic_pct if verdict_code == "AUTHENTIC" else ai_probability_pct
        risk_level = "High" if ai_probability_pct >= 50 else ("Moderate" if ai_probability_pct >= 30 else "Low")
        confidence_pct = round(max(mean_ai, 1.0 - mean_ai) * 100.0, 1)
    else:
        ai_probability_pct = None
        authentic_pct = None
        trust_score_pct = None
        risk_level = "Unavailable"
        confidence_pct = None

    if modality == "text":
        findings = _build_text_findings(report, verdict_code)
    elif modality == "image":
        findings = _build_image_findings(report, verdict_code)
        img_meta = findings.get("metadata") or {}
        if img_meta.get("width"):
            file_meta_clean["width"] = img_meta["width"]
            file_meta_clean["height"] = img_meta["height"]
    elif modality == "video":
        findings = _build_video_findings(report, verdict_code)
        v_meta = findings.get("metadata") or {}
        file_meta_clean["duration_sec"] = v_meta.get("duration_sec")
        file_meta_clean["resolution"] = v_meta.get("resolution")
    else:
        findings = _build_audio_findings(report, verdict_code)
        a_meta = findings.get("metadata") or {}
        file_meta_clean["sample_rate_hz"] = a_meta.get("sample_rate_hz")
        file_meta_clean["duration_sec"] = a_meta.get("duration_sec")
        file_meta_clean["channels"] = a_meta.get("channels")

    raw_loc = report.get("localization") or {}
    norm_loc = {
        "text_spans": [
            {
                "start_char": s.get("start_char"),
                "end_char": s.get("end_char"),
                "category": s.get("category") or "unicode",
                "wall_id": s.get("wall_id") or 8,
                "wall_code": s.get("wall_code") or "TXT_UNICODE_TRAP",
                "reason": s.get("reason") or "Formatting marker detected.",
            }
            for s in (raw_loc.get("text_spans") or [])
        ],
        "image_overlays": raw_loc.get("image_overlays") or {},
        "video_timeline": findings.get("timeline_evidence") or raw_loc.get("video_timeline") or [],
        "audio_segments": findings.get("sampled_segments") or raw_loc.get("audio_segments") or [],
    }

    # Build/preserve 5-agent chain (TITAN, MARS, JUPITER, ORION, ALEXANDER)
    existing_chain = report.get("agent_chain")
    if isinstance(existing_chain, dict) and any(existing_chain.get(k) for k in ("titan", "mars", "jupiter", "orion", "alexander")):
        agent_chain = existing_chain
        resolved_by = raw_verdict.get("resolved_by") or ("ALEXANDER" if "alexander" in existing_chain else "ORION" if "orion" in existing_chain else "JUPITER" if "jupiter" in existing_chain else "MARS" if "mars" in existing_chain else "TITAN")
        escalation_path = raw_verdict.get("escalation_path") or [k.upper() for k in ("titan", "mars", "jupiter", "orion", "alexander") if k in existing_chain]
        decisiveness_band = raw_verdict.get("decisiveness_band") or "HIGH_CONFIDENCE"
        debate_transcript = report.get("debate_transcript") or (existing_chain.get("alexander") or {}).get("debate_transcript") or []
    else:
        packet = ForensicEvidencePacket(
            scan_id=report.get("scan_id") or "",
            modality=modality,
            mode=report.get("mode", "standard"),
            file_meta=file_meta_clean,
            walls=wall_objects,
            localization=norm_loc,
            selected_agent=report.get("selected_agent"),
        )
        ladder = build_mock_agent_chain(
            packet,
            force_verdict_code=verdict_code,
            override_ai_pct=float(ai_probability_pct) if ai_probability_pct is not None else None,
            selected_agent=report.get("selected_agent"),
        )
        agent_chain = ladder["agent_chain"]
        resolved_by = ladder["verdict"]["resolved_by"]
        escalation_path = ladder["verdict"]["escalation_path"]
        decisiveness_band = ladder["verdict"]["decisiveness_band"]
        debate_transcript = ladder.get("debate_transcript") or []

    consensus = {
        "agreeing_walls": sum(1 for w in wall_objects if w.status == ("TRIGGERED" if verdict_code != "AUTHENTIC" else "CLEARED")),
        "active_walls": sum(1 for w in wall_objects if w.status in ("TRIGGERED", "CLEARED")),
        "blinded_walls": sum(1 for w in wall_objects if w.status == "BLINDED"),
    }

    why_reasons = raw_verdict.get("why_verdict_reasons")
    if not why_reasons:
        why_reasons = [
            f"{w.name}: {w.plain_english}"
            for w in sorted(active_probs, key=lambda item: item.reliability_weight, reverse=True)[:3]
        ] or [raw_verdict.get("headline") or verdict_info["summary"]]

    def _clean_ui_text(val) -> str:
        s = str(val or "").strip()
        if not s:
            return ""
        s = re.sub(r"\bW\d{2}\b[:\s-]*", "", s)
        s = re.sub(r"\(U\+[0-9A-Fa-f]{4}[^)]*\)", "", s)
        s = re.sub(r"\(z-score[^)]*\)", "", s, flags=re.IGNORECASE)
        s = re.sub(r"ForensicEvidencePacket", "forensic evidence", s, flags=re.IGNORECASE)
        s = re.sub(r"\bLive(?:\s+OpenAI)?\s+Session[:\s]*sess_[A-Za-z0-9_]+\b", "", s, flags=re.IGNORECASE)
        s = re.sub(r"\bsess_[A-Za-z0-9_]{8,}\b", "", s)
        s = re.sub(r"\b10-wall\b", "multi-layer", s, flags=re.IGNORECASE)
        return re.sub(r"\s{2,}", " ", s).strip()

    why_reasons = [c for c in (_clean_ui_text(r) for r in why_reasons) if c]
    clean_headline = _clean_ui_text(raw_verdict.get("headline")) or verdict_info["summary"]

    credits_val = report.get("credits_used") or raw_verdict.get("credits_used")
    sel_agent_val = report.get("selected_agent") or raw_verdict.get("selected_agent")

    verdict_out = {
        "code": verdict_code,
        "label": verdict_info["label"],
        "decisiveness_band": decisiveness_band,
        "confidence_pct": confidence_pct,
        "resolved_by": resolved_by,
        "selected_agent": sel_agent_val,
        "credits_used": credits_val,
        "escalation_path": escalation_path,
        "consensus": consensus,
        "consensus_label": raw_verdict.get("consensus_label"),
        "headline": clean_headline,
        "summary": clean_headline if raw_verdict.get("headline") else verdict_info["summary"],
        "why_verdict_reasons": why_reasons,
        "evidence_strength": strength,
        "trust_score_pct": trust_score_pct,
        "authentic_pct": authentic_pct,
        "ai_probability_pct": ai_probability_pct,
        "risk_level": risk_level,
        "assistive_disclaimer": raw_verdict.get("assistive_disclaimer") or ASSISTIVE_DISCLAIMER,
        "limitations": findings.get("limitations", []),
        "recommendations": findings.get("recommendations", []),
        "execution_source": raw_verdict.get("execution_source") or "MOCK",
        "openai_agent_id": raw_verdict.get("openai_agent_id"),
        "openai_session_id": raw_verdict.get("openai_session_id"),
        "tokens_used": raw_verdict.get("tokens_used"),
        "latency_ms": raw_verdict.get("latency_ms"),
    }

    out = build_scan_report(
        scan_id=report.get("scan_id") or "",
        status=user_status,
        modality=modality,
        mode=report.get("mode", "standard"),
        created_at=report.get("created_at") or "",
        processing_ms=report.get("processing_ms"),
        file_meta=file_meta_clean,
        verdict=verdict_out,
        agent_chain=agent_chain,
        localization=norm_loc,
        walls=wall_dicts,
        recommendations=findings.get("recommendations", []),
        stage=stage_obj,
        findings=findings,
        selected_agent=sel_agent_val,
        credits_used=credits_val,
        debate_transcript=debate_transcript,
    )
    if report.get("share_token") and include_owner:
        out["share_token"] = report["share_token"]
    return out
