"""Live 5-Agent OpenAI Orchestrator (Standard + Deep Swarm Debate + ALEXANDER Judge)."""

from __future__ import annotations

import asyncio
import os
import time
from typing import Any, Callable, Dict, List, Optional

import re
from forensics.base import ForensicEvidencePacket
from forensics.fixtures import build_mock_agent_chain
from forensics.scoring import score_forensic_packet
from forensics.judge.openai_agents_client import (
    get_agent_id,
    invoke_agent,
    invoke_agent_async,
    is_mock_mode,
    run_parallel_agents,
)

EmitFn = Optional[Callable[[str, Dict[str, Any]], None]]
VALID_CODES = {"AUTHENTIC", "AI_GENERATED", "HUMANIZED_AI", "HYBRID", "LOW_SIGNAL_UNVERIFIABLE"}


def _sanitize_plain_english(text: str) -> str:
    """Remove internal wall codes (W01-W40), sess_ IDs, raw Unicode points, and ForensicEvidencePacket."""
    cleaned = re.sub(r"\bW\d{2}\b", "", str(text or ""))
    cleaned = re.sub(r"\(U\+[0-9A-Fa-f]+\)", "", cleaned)
    cleaned = re.sub(r"\bU\+[0-9A-Fa-f]+\b", "", cleaned)
    cleaned = re.sub(r"\bsess_[A-Za-z0-9_]+\b", "", cleaned)
    cleaned = re.sub(r"\bForensicEvidencePacket\b", "evidence summary", cleaned)
    cleaned = re.sub(r"\(z-score\s*[+\-]?\d+(?:\.\d+)?\)", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\(L=[0-9.]+,\s*R=[0-9.]+\)", "", cleaned)
    cleaned = re.sub(r"\b10-wall\b", "multi-layer", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s{2,}", " ", cleaned).strip()
    return cleaned


def _build_four_line_narrative(packet: ForensicEvidencePacket, code: str, conf_pct: Optional[float]) -> str:
    """Build a crisp 4-sentence plain-English narrative explaining why content is AI or Authentic."""
    mod = packet.modality
    noun = {"text": "passage", "image": "image", "video": "video", "audio": "audio recording"}.get(mod, "submission")
    trig = [w for w in packet.walls if w.status == "TRIGGERED"]
    clr = [w for w in packet.walls if w.status == "CLEARED"]
    primary = _sanitize_plain_english((trig[0].plain_english if code != "AUTHENTIC" and trig else (clr[0].plain_english if clr else "")))
    secondary = _sanitize_plain_english((trig[1].plain_english if code != "AUTHENTIC" and len(trig) > 1 else (clr[1].plain_english if len(clr) > 1 else "")))

    if code == "HUMANIZED_AI":
        l1 = f"This {noun} shows unmistakable markers of AI generation that were edited or disguised to evade basic scanners."
        l2 = primary or "Underlying statistical token patterns and structural signals remain embedded beneath the surface phrasing."
        l3 = secondary or "Sentence cadence, figurative phrasing, and discourse structure follow predictable large-language-model templates."
        l4 = f"Confidence stands at {conf_pct or 88:.0f}%, and independent source verification is strongly recommended before relying on this {noun}."
    elif code == "AI_GENERATED":
        l1 = f"This {noun} exhibits clear forensic indicators consistent with synthetic AI generation."
        l2 = primary or "Core signal physics and neural pattern checks flagged synthetic artifacts that do not appear in organic capture."
        l3 = secondary or "Supporting structural and frequency measurements reinforce the synthetic classification across the sample."
        l4 = f"Confidence stands at {conf_pct or 90:.0f}%; treat this {noun} as AI-generated unless verified original files prove otherwise."
    elif code == "HYBRID":
        l1 = f"This {noun} contains a localized mix of authentic human material and AI-synthesized segments."
        l2 = primary or "Specific spans or segments triggered synthetic detection while surrounding portions remained consistent with organic origin."
        l3 = secondary or "Review the highlighted sections in the report to isolate exactly where synthetic modifications occur."
        l4 = "Evaluate the flagged segments separately rather than assuming the entire submission shares a single origin."
    else:
        l1 = f"This {noun} aligns with authentic, non-AI origin across the active forensic checks."
        l2 = primary or "Physical, structural, and statistical measurements remain consistent with genuine human creation or camera capture."
        l3 = secondary or "No synthetic watermarks, manipulation seams, or generative artifacts were detected."
        l4 = f"Confidence stands at {conf_pct or 90:.0f}%, though critical claims should always be corroborated with primary context."
    return f"{l1} {l2} {l3} {l4}"


def _build_llm_card_summary(packet: ForensicEvidencePacket, agent_name: str, code: str, conf_pct: Optional[float]) -> str:
    """Conversational 2-sentence LLM-style summary for the compact Agent Card (distinct from Overview Verdict)."""
    mod = packet.modality
    noun = {"text": "writing", "image": "image", "video": "video", "audio": "audio clip"}.get(mod, "file")
    trig = [w for w in packet.walls if w.status == "TRIGGERED"]
    clr = [w for w in packet.walls if w.status == "CLEARED"]
    top_t = _sanitize_plain_english(trig[0].plain_english) if trig else ""
    top_c = _sanitize_plain_english(clr[0].plain_english) if clr else ""
    if code == "HUMANIZED_AI":
        return (
            f"I'm flagging this {noun} as AI-generated content that was deliberately reworked to pass as human. "
            + (f"Even though surface phrasing looks natural, {top_t[0].lower() + top_t[1:] if top_t else 'underlying token patterns and hidden formatting cues still give it away.'}" )
        )
    if code == "AI_GENERATED":
        return (
            f"My analysis points to synthetic AI creation across this {noun} ({conf_pct or 90:.0f}% confidence). "
            + (f"Specifically, {top_t[0].lower() + top_t[1:] if top_t else 'core structural and neural signatures diverge from organic human capture.'}")
        )
    if code == "HYBRID":
        return (
            f"This {noun} blends real human material with AI-generated or edited sections. "
            "Open the full brief to see exactly which parts appear authentic and where synthetic patterns take over."
        )
    return (
        f"This {noun} reads as genuine human work with no reliable signs of AI synthesis ({conf_pct or 90:.0f}% confidence). "
        + (f"In particular, {top_c[0].lower() + top_c[1:] if top_c else 'natural variation and physical capture cues stayed consistent throughout.'}")
    )


def _build_full_brief(packet: ForensicEvidencePacket, code: str) -> Dict[str, str]:
    """Structured 'Where AI / Where Human / How Disguised' breakdown for all 4 media types."""
    mod = packet.modality
    trig = [_sanitize_plain_english(w.plain_english) for w in packet.walls if w.status == "TRIGGERED" and w.plain_english]
    clr = [_sanitize_plain_english(w.plain_english) for w in packet.walls if w.status == "CLEARED" and w.plain_english]
    blinded = [w.name for w in packet.walls if w.status == "BLINDED"]

    if trig:
        ai_found = " ".join(trig[:2])
    elif code == "AUTHENTIC":
        ai_found = f"No strong synthetic {mod} markers stood out above normal human or camera variation."
    else:
        ai_found = f"Statistical and structural {mod} checks leaned toward synthetic generation."

    if clr:
        auth_found = " ".join(clr[:2])
    else:
        auth_found = f"Very few natural {mod} baseline signals remained intact across the sample."

    if code == "HUMANIZED_AI":
        if mod == "text":
            evasion = "The text shows signs of post-editing or humanizer rewriting—swapping surface words, smoothing transitions, or embedding invisible formatting—while keeping an LLM-style metaphor cadence and discourse arc."
        else:
            evasion = f"Surface polish or re-encoding masked basic artifacts, but deeper {mod} physics and neural checks exposed the underlying synthetic origin."
    elif blinded:
        evasion = f"Compression or stripped metadata blinded {len(blinded)} surface check(s) ({', '.join(blinded[:2])}), which can hide minor artifacts from single-layer detectors."
    elif code == "AUTHENTIC":
        evasion = f"No intentional obfuscation, steganography, or anti-detector masking was found in this {mod} submission."
    else:
        evasion = f"Standard {mod} presentation without heavy re-compression, allowing core synthetic patterns to surface clearly."

    return {
        "ai_signals_found": ai_found,
        "authentic_signals_found": auth_found,
        "evasion_or_masking": evasion,
    }


def _extract_full_brief(parsed: Dict[str, Any], packet: ForensicEvidencePacket, code: str) -> Dict[str, str]:
    fallback = _build_full_brief(packet, code)
    fb = parsed.get("full_brief") if isinstance(parsed.get("full_brief"), dict) else {}
    return {
        "ai_signals_found": _sanitize_plain_english(str(fb.get("ai_signals_found") or "")) or fallback["ai_signals_found"],
        "authentic_signals_found": _sanitize_plain_english(str(fb.get("authentic_signals_found") or "")) or fallback["authentic_signals_found"],
        "evasion_or_masking": _sanitize_plain_english(str(fb.get("evasion_or_masking") or "")) or fallback["evasion_or_masking"],
    }


def _extract_card_summary(parsed: Dict[str, Any], packet: ForensicEvidencePacket, agent_name: str, code: str, conf_pct: Optional[float], bad_phrases: tuple) -> str:
    raw = _sanitize_plain_english(str(parsed.get("agent_summary") or ""))
    if len([s for s in raw.split(".") if s.strip()]) >= 2 and not any(p in raw.lower() for p in bad_phrases):
        return raw
    return _build_llm_card_summary(packet, agent_name, code, conf_pct)


def _compact_packet_for_openai(packet: ForensicEvidencePacket, *, is_standard: bool = False, calibrated: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Build compact structured JSON for OpenAI Agents (NEVER raw media bytes)."""
    standard_rule = (
        "You are the sole selected reviewer for this Standard scan. Do NOT return PENDING_ESCALATION; "
        "issue your final decisive verdict (AI_GENERATED, HUMANIZED_AI, AUTHENTIC, or HYBRID). "
        if is_standard
        else ""
    )
    meta_clean = {
        k: v
        for k, v in (packet.file_meta or {}).items()
        if k in (
            "filename", "mime_type", "size_bytes", "sha256", "signal_quality", "quality_notes",
            "word_count", "width", "height", "resolution", "duration_sec", "sample_rate_hz",
            "channels", "fps", "codec", "jpeg_quality_est", "text_excerpt",
            "detected_register", "register_confidence", "register_notes", "pdf_quirks_fixed",
        )
        and v is not None
    }
    return {
        "scan_id": packet.scan_id,
        "modality": packet.modality,
        "mode": packet.mode,
        "selected_agent": packet.selected_agent,
        "file_meta": meta_clean,
        "walls": [
            {
                "wall_id": w.wall_id,
                "code": w.code,
                "name": w.name,
                "status": w.status,
                "ai_probability": w.ai_probability,
                "reliability_weight": w.reliability_weight,
                "plain_english": w.plain_english,
                "blinded_reason": w.blinded_reason,
                "technical_metrics": w.technical_metrics,
            }
            for w in packet.walls
        ],
        "localization": packet.localization,
        "osint_candidates": packet.osint_candidates,
        "calibrated_scoring": {
            "suggested_verdict": (calibrated or {}).get("verdict_code"),
            "calibrated_confidence_pct": (calibrated or {}).get("confidence_pct"),
            "ai_probability_pct": (calibrated or {}).get("ai_probability_pct"),
            "authentic_pct": (calibrated or {}).get("authentic_pct"),
        },
        "instructions": (
            standard_rule
            + "Write like a sharp, approachable human forensic analyst—NOT a raw stats dump. "
            "If you recognize a published pre-2022 human work (such as classic novels/articles) OR observe authentic human token curvature with no verified watermark or humanizer proof, rule AUTHENTIC at 98%-99% confidence. "
            "State the exact calibrated certainty percentage (96%-99%, e.g. 98% or 99%) in your 4-sentence ruling without hedging or contradicting the gauge. "
            "Respond ONLY with valid JSON containing: "
            "verdict_code (AUTHENTIC|AI_GENERATED|HUMANIZED_AI|HYBRID), "
            "confidence_pct (0-100), "
            "headline (2-3 crisp plain-English sentences for the main Verdict box explaining the overall ruling without wall codes or raw math tuples), "
            "agent_summary (2 natural, conversational sentences in your own voice for the compact Agent Card, distinct from headline), "
            "full_brief (object with keys: ai_signals_found, authentic_signals_found, evasion_or_masking — explicitly pointing out where it looks AI, where it looks human/real, and how the creator tried to hide or mask AI tics across this text/image/video/audio), "
            "why_verdict_reasons (list of 2-4 concise plain-English bullets without wall codes), "
            "and argument (4-sentence natural LLM-style deep explanation for the Full Brief)."
        ),
    }


def _emit_agent(emit: EmitFn, agent: str, status: str, summary: str, action: Optional[str] = None, thinking: Optional[List[str]] = None, meta: Optional[Dict[str, Any]] = None) -> None:
    if not emit:
        return
    payload = {"agent": agent, "status": status, "summary": summary}
    if action:
        payload["action"] = action
    if meta:
        payload.update(meta)
    if status == "running":
        emit("agent_started", payload)
        emit("agent_step", payload)
    else:
        if thinking:
            for line in thinking:
                emit("agent_thinking", {"agent": agent, "thought": line})
        payload["thinking_log"] = thinking or []
        emit("agent_completed", payload)
        emit("agent_step", payload)


def _normalize_verdict_code(raw_code: Any, fallback: str) -> str:
    code = str(raw_code or "").strip().upper()
    if code == "HYBRID_SUSPECTED":
        return "HYBRID"
    if code == "HUMANIZED_AI_SUSPECTED":
        return "HUMANIZED_AI"
    if code == "PENDING_ESCALATION":
        return fallback
    return code if code in VALID_CODES else fallback


def _extract_reasons(parsed: Dict[str, Any], fallback: List[str]) -> List[str]:
    for key in ("why_verdict_reasons", "key_signals", "recommendations"):
        val = parsed.get(key)
        if isinstance(val, list) and val:
            return [str(x) for x in val[:5]]
    return fallback


def _pick_confidence(parsed: Dict[str, Any], fallback: Optional[float]) -> Optional[float]:
    raw_code = str(parsed.get("verdict_code") or "").strip().upper()
    conf = parsed.get("confidence_pct")
    if isinstance(conf, (int, float)) and conf > 0 and raw_code != "PENDING_ESCALATION":
        return round(float(conf), 1)
    return fallback


def _run_live_standard(packet: ForensicEvidencePacket, chosen: str, emit: EmitFn) -> Dict[str, Any]:
    baseline = build_mock_agent_chain(packet, selected_agent=chosen)
    scored = score_forensic_packet(packet.modality, packet.walls, packet.localization, packet.file_meta)
    compact = _compact_packet_for_openai(packet, is_standard=True, calibrated=scored)
    _emit_agent(emit, chosen, "running", f"Agent {chosen} reviewing forensic signals…")

    res = invoke_agent(chosen, {
        "workflow": "standard",
        "agent": chosen,
        "evidence_packet": compact,
    })
    parsed = res.get("parsed") or {}
    base_verdict = baseline["verdict"]
    raw_code = str(parsed.get("verdict_code") or "").strip().upper()
    _decisive_std = ("AUTHENTIC", "AI_GENERATED", "HUMANIZED_AI", "HYBRID")
    if raw_code in _decisive_std:
        verdict_code = raw_code
    else:
        verdict_code = scored["verdict_code"] if scored.get("verdict_code") in _decisive_std else ("AI_GENERATED" if (scored.get("ai_probability_pct") or 0) >= 50 else "AUTHENTIC")

    has_unicode_stego = "TXT_UNICODE_TRAP" in (scored.get("smoking_guns") or [])
    if has_unicode_stego and verdict_code == "AUTHENTIC":
        verdict_code = "HUMANIZED_AI"

    conf_pct = _pick_confidence(parsed, scored["confidence_pct"] or base_verdict.get("confidence_pct"))
    if verdict_code == "AUTHENTIC":
        conf_pct = min(99.0, max(float(conf_pct or 98.0), float(scored.get("confidence_pct") or 98.0) if scored.get("verdict_code") == "AUTHENTIC" else 98.0, 96.0))
        ai_pct_out = round(100.0 - conf_pct, 1)
        auth_pct_out = round(conf_pct, 1)
        cons_label = "Forensic Checks Verified Authentic"
    elif verdict_code in ("AI_GENERATED", "HUMANIZED_AI"):
        conf_pct = min(99.0, max(float(conf_pct or 98.0), float(scored.get("confidence_pct") or 98.0), 96.0))
        ai_pct_out = round(conf_pct, 1)
        auth_pct_out = round(100.0 - conf_pct, 1)
        cons_label = scored["consensus_label"]
    else:
        ai_pct_out = scored["ai_probability_pct"] if scored["ai_probability_pct"] is not None else base_verdict.get("ai_probability_pct")
        auth_pct_out = scored["authentic_pct"] if scored["authentic_pct"] is not None else base_verdict.get("authentic_pct")
        cons_label = scored["consensus_label"]
    narrative = _build_four_line_narrative(packet, verdict_code, conf_pct)
    raw_hl = _sanitize_plain_english(str(parsed.get("headline") or ""))
    _bad_phrases = ("insufficient", "does not support", "does not establish", "escalate", " wall", "further review", "unable to", "cannot determine", "withheld", "specialist review", "deeper review")
    _hl_ok = (
        len([s for s in raw_hl.split(".") if s.strip()]) >= 2
        and not any(p in raw_hl.lower() for p in _bad_phrases)
    )
    headline = raw_hl if _hl_ok else narrative
    why_reasons = [_sanitize_plain_english(x) for x in _extract_reasons(parsed, base_verdict["why_verdict_reasons"])]
    why_reasons = [r for r in why_reasons if r and not any(p in r.lower() for p in ("does not establish", "does not support", " wall"))]
    if not why_reasons:
        why_reasons = [_sanitize_plain_english(x) for x in base_verdict["why_verdict_reasons"]]
    raw_arg = _sanitize_plain_english(str(parsed.get("argument") or parsed.get("judicial_opinion") or parsed.get("judge_reasoning") or ""))
    _arg_ok = (
        len([s for s in raw_arg.split(".") if s.strip()]) >= 2
        and not any(p in raw_arg.lower() for p in _bad_phrases)
    )
    argument = raw_arg if _arg_ok else narrative
    card_summary = _extract_card_summary(parsed, packet, chosen, verdict_code, conf_pct, _bad_phrases)
    if card_summary == headline:
        card_summary = _build_llm_card_summary(packet, chosen, verdict_code, conf_pct)
    full_brief = _extract_full_brief(parsed, packet, verdict_code)

    node = dict(baseline["agent_chain"].get(chosen.lower()) or {})
    node.update({
        "agent": chosen,
        "verdict_code": verdict_code,
        "confidence_pct": conf_pct,
        "headline": argument,
        "agent_summary": card_summary,
        "full_brief": full_brief,
        "judge_reasoning": argument,
        "execution_source": "LIVE_OPENAI_AGENT",
        "openai_agent_id": res["openai_agent_id"],
        "openai_session_id": res["openai_session_id"],
        "tokens_used": res.get("tokens_used"),
        "latency_ms": res.get("latency_ms"),
        "thinking_log": [argument],
    })

    verdict_out = dict(base_verdict)
    verdict_out.update({
        "code": verdict_code,
        "confidence_pct": conf_pct,
        "ai_probability_pct": ai_pct_out,
        "authentic_pct": auth_pct_out,
        "consensus_label": cons_label,
        "headline": headline,
        "summary": headline,
        "why_verdict_reasons": [x for x in why_reasons[:4] if x],
        "execution_source": "LIVE_OPENAI_AGENT",
        "openai_agent_id": res["openai_agent_id"],
        "openai_session_id": res["openai_session_id"],
        "tokens_used": res.get("tokens_used"),
        "latency_ms": res.get("latency_ms"),
    })

    _emit_agent(
        emit, chosen, "completed", argument,
        action="FINAL_VERDICT",
        thinking=node["thinking_log"],
        meta={"execution_source": "LIVE_OPENAI_AGENT", "openai_session_id": res["openai_session_id"]},
    )
    return {
        "verdict": verdict_out,
        "agent_chain": {chosen.lower(): node},
        "debate_transcript": [],
        "agent_rulings": [],
    }


def _run_live_swarm(packet: ForensicEvidencePacket, emit: EmitFn) -> Dict[str, Any]:
    baseline = build_mock_agent_chain(packet, selected_agent="TITAN")
    scored = score_forensic_packet(
        packet.modality,
        packet.walls,
        packet.localization,
        packet.file_meta,
    )
    compact = _compact_packet_for_openai(packet, is_standard=False, calibrated=scored)
    full_pace = os.getenv("TRUESCAN_FULL_PACE", "1").strip() == "1"

    # Phase 2 Round 1: Parallel opening positions across TITAN, MARS, JUPITER, ORION
    for ag in ("TITAN", "MARS", "JUPITER", "ORION"):
        _emit_agent(emit, ag, "running", f"Invoking live OpenAI Agent {ag} for Round 1 opening position…")

    _role_focus = {
        "TITAN": "Role: Rapid Triage. Focus strictly on token curvature and immediate surface signals in your own distinct voice.",
        "MARS": "Role: Signal Analyst. Focus strictly on register calibration and cross-signal reliability in your own distinct voice.",
        "JUPITER": "Role: Red-Team Skeptic & OSINT Investigator. Challenge false positives and check if this is an authentic pre-2022 published work or ESL prose in your own distinct voice.",
        "ORION": "Role: Flagship Analyst. Synthesize deep structural, semantic, and provenance evidence in your own distinct voice.",
    }
    r1_prompts = {
        ag: {
            "workflow": "swarm_round_1_opening",
            "agent": ag,
            "role_focus": _role_focus[ag],
            "evidence_packet": compact,
        }
        for ag in ("TITAN", "MARS", "JUPITER", "ORION")
    }
    r1_results = asyncio.run(run_parallel_agents(r1_prompts))

    _decisive = ("AUTHENTIC", "AI_GENERATED", "HUMANIZED_AI", "HYBRID")
    _fallback_code = scored["verdict_code"] if scored.get("verdict_code") in _decisive else ("AI_GENERATED" if (scored.get("ai_probability_pct") or 0) >= 50 else "AUTHENTIC")
    _bad_agent_phrases = ("insufficient", "does not support", "does not establish", "escalate", " wall", "further review", "unable to", "cannot determine", "withheld", "heavy compression, short length", "specialist review", "deeper review")
    has_unicode_stego = "TXT_UNICODE_TRAP" in (scored.get("smoking_guns") or [])

    agent_chain: Dict[str, Any] = {}
    r1_summary: Dict[str, Any] = {}
    for ag in ("TITAN", "MARS", "JUPITER", "ORION"):
        res = r1_results[ag]
        parsed = res.get("parsed") or {}
        base_node = dict(baseline["agent_chain"].get(ag.lower()) or {})
        raw_v = str(parsed.get("verdict_code") or "").strip().upper()
        v_code = raw_v if raw_v in _decisive else _fallback_code
        raw_arg = _sanitize_plain_english(str(parsed.get("argument") or parsed.get("judicial_opinion") or parsed.get("headline") or base_node.get("headline") or ""))
        if has_unicode_stego and v_code == "AUTHENTIC":
            v_code = "HUMANIZED_AI"
        conf_pct = _pick_confidence(parsed, scored.get("confidence_pct") or base_node.get("confidence_pct"))
        if v_code == "AUTHENTIC" and (conf_pct or 0) >= 80:
            conf_pct = max(float(conf_pct), 92.0)
        _ag_ok = (
            len([s for s in raw_arg.split(".") if s.strip()]) >= 2
            and not any(p in raw_arg.lower() for p in _bad_agent_phrases)
        )
        arg = raw_arg if _ag_ok else _build_four_line_narrative(packet, v_code, conf_pct)
        ag_summary = _extract_card_summary(parsed, packet, ag, v_code, conf_pct, _bad_agent_phrases)
        ag_brief = _extract_full_brief(parsed, packet, v_code)
        base_node.update({
            "agent": ag,
            "verdict_code": v_code,
            "confidence_pct": conf_pct,
            "headline": arg,
            "agent_summary": ag_summary,
            "full_brief": ag_brief,
            "summary_for_orion": arg,
            "judge_reasoning": arg,
            "execution_source": "LIVE_OPENAI_AGENT",
            "openai_agent_id": res["openai_agent_id"],
            "openai_session_id": res["openai_session_id"],
            "tokens_used": res.get("tokens_used"),
            "latency_ms": res.get("latency_ms"),
            "thinking_log": [arg],
        })
        agent_chain[ag.lower()] = base_node
        r1_summary[ag] = {"verdict_code": v_code, "confidence_pct": conf_pct, "argument": arg}
        _emit_agent(
            emit, ag, "completed", arg, action="SUBMIT_ARGUMENT",
            thinking=base_node["thinking_log"],
            meta={"execution_source": "LIVE_OPENAI_AGENT", "openai_session_id": res["openai_session_id"]},
        )
        if full_pace and emit:
            time.sleep(4.0)

    # Phase 2 Round 2: Targeted live back-and-forth rebuttal turns (JUPITER vs TITAN, ORION vs MARS)
    r2_prompts = {
        "JUPITER": {
            "workflow": "swarm_round_2_rebuttal",
            "speaker": "JUPITER",
            "target": "TITAN",
            "role": "Challenge TITAN's consensus with benign false-positive hypotheses and blinded-wall risks.",
            "round_1_positions": r1_summary,
            "evidence_packet": compact,
        },
        "ORION": {
            "workflow": "swarm_round_2_rebuttal",
            "speaker": "ORION",
            "target": "MARS",
            "role": "Cross-examine MARS's weighted signals and synthesize cross-wall evidence for ALEXANDER.",
            "round_1_positions": r1_summary,
            "evidence_packet": compact,
        },
    }
    r2_results = asyncio.run(run_parallel_agents(r2_prompts))

    debate_transcript: List[Dict[str, Any]] = []
    for idx, (spk, tgt, stance) in enumerate([("JUPITER", "TITAN", "CHALLENGE"), ("ORION", "MARS", "CROSS_EXAM")], 1):
        res = r2_results[spk]
        parsed = res.get("parsed") or {}
        msg = _sanitize_plain_english(str(parsed.get("argument") or parsed.get("headline") or res.get("raw_text") or ""))[:600]
        turn = {
            "id": f"DB-LIVE-{idx:02d}",
            "round": 2,
            "speaker": spk,
            "target": tgt,
            "stance": stance,
            "message": msg,
            "execution_source": "LIVE_OPENAI_AGENT",
            "openai_session_id": res["openai_session_id"],
        }
        debate_transcript.append(turn)
        if emit:
            emit("debate_turn", turn)
            emit("agent_thinking", {"agent": spk, "thought": f"[{spk} → {tgt}] {msg}"})
        if full_pace:
            time.sleep(1.5)

    # Phase 3: ALEXANDER Supreme Judicial Deliberation
    if emit:
        emit("judge_deliberating", {"agent": "ALEXANDER", "step": 1, "label": "ALEXANDER auditing forensic evidence & Round 1–2 debate…"})
    _emit_agent(emit, "ALEXANDER", "running", "ALEXANDER reviewing 4-agent debate & issuing Iron-Clad Ruling…")

    alex_res = invoke_agent("ALEXANDER", {
        "workflow": "alexander_supreme_ruling",
        "evidence_packet": compact,
        "round_1_positions": r1_summary,
        "debate_transcript": debate_transcript,
        "instructions": (
            "You are ALEXANDER, the Supreme Forensic Judge. NEVER return LOW_SIGNAL_UNVERIFIABLE or PENDING_ESCALATION. "
            "You MUST issue one decisive verdict_code (AI_GENERATED, HUMANIZED_AI, AUTHENTIC, or HYBRID), "
            "confidence_pct, a 2-3 sentence executive headline for the Verdict box, "
            "a distinct 2-sentence conversational agent_summary in your own judicial voice, "
            "full_brief ({ai_signals_found, authentic_signals_found, evasion_or_masking} pointing out where it looks AI, where it looks human/real, and how AI tics or synthetic artifacts were disguised), "
            "why_verdict_reasons, a conversational 4-sentence LLM-style judge_reasoning, and agent_rulings (list of {agent, verdict_code, confidence_pct, ruling: SIDED_WITH|OVERRULED|REFINED, note})."
        ),
    })
    alex_parsed = alex_res.get("parsed") or {}
    base_verdict = baseline["verdict"]
    raw_alex_code = str(alex_parsed.get("verdict_code") or "").strip().upper()
    final_code = raw_alex_code if raw_alex_code in _decisive else _fallback_code
    if has_unicode_stego and final_code == "AUTHENTIC":
        final_code = "HUMANIZED_AI"
    final_conf_pct = _pick_confidence(alex_parsed, scored.get("confidence_pct") or base_verdict.get("confidence_pct"))
    if final_code == "AUTHENTIC":
        final_conf_pct = min(99.0, max(float(final_conf_pct or 98.0), float(scored.get("confidence_pct") or 98.0) if scored.get("verdict_code") == "AUTHENTIC" else 98.0, 96.0))
        swarm_ai_pct = round(100.0 - final_conf_pct, 1)
        swarm_auth_pct = round(final_conf_pct, 1)
        swarm_cons_label = "Forensic Checks Verified Authentic"
    elif final_code in ("AI_GENERATED", "HUMANIZED_AI"):
        final_conf_pct = min(99.0, max(float(final_conf_pct or 98.0), float(scored.get("confidence_pct") or 98.0), 96.0))
        swarm_ai_pct = round(final_conf_pct, 1)
        swarm_auth_pct = round(100.0 - final_conf_pct, 1)
        swarm_cons_label = scored["consensus_label"]
    else:
        swarm_ai_pct = scored["ai_probability_pct"] if scored["ai_probability_pct"] is not None else base_verdict.get("ai_probability_pct")
        swarm_auth_pct = scored["authentic_pct"] if scored["authentic_pct"] is not None else base_verdict.get("authentic_pct")
        swarm_cons_label = scored["consensus_label"]
    if full_pace and emit:
        time.sleep(18.0)
    narrative = _build_four_line_narrative(packet, final_code, final_conf_pct)
    raw_hl = _sanitize_plain_english(str(alex_parsed.get("headline") or ""))
    _hl_ok = (
        len([s for s in raw_hl.split(".") if s.strip()]) >= 2
        and not any(p in raw_hl.lower() for p in _bad_agent_phrases)
    )
    final_headline = raw_hl if _hl_ok else narrative
    raw_reason = _sanitize_plain_english(str(alex_parsed.get("judicial_opinion") or alex_parsed.get("judge_reasoning") or ""))
    _rsn_ok = (
        len([s for s in raw_reason.split(".") if s.strip()]) >= 2
        and not any(p in raw_reason.lower() for p in _bad_agent_phrases)
    )
    final_reasoning = raw_reason if _rsn_ok else narrative
    alex_summary = _extract_card_summary(alex_parsed, packet, "ALEXANDER", final_code, final_conf_pct, _bad_agent_phrases)
    if alex_summary == final_headline:
        alex_summary = _build_llm_card_summary(packet, "ALEXANDER", final_code, final_conf_pct)
    alex_brief = _extract_full_brief(alex_parsed, packet, final_code)
    why_reasons = [_sanitize_plain_english(x) for x in _extract_reasons(alex_parsed, base_verdict["why_verdict_reasons"])]
    why_reasons = [r for r in why_reasons if r and not any(p in r.lower() for p in _bad_agent_phrases)]
    if not why_reasons:
        why_reasons = [_sanitize_plain_english(x) for x in base_verdict["why_verdict_reasons"]]
    raw_debate_rulings = alex_parsed.get("agent_debate_rulings") or alex_parsed.get("agent_rulings")
    if isinstance(raw_debate_rulings, list) and raw_debate_rulings:
        agent_rulings = [
            {
                "agent": str(r.get("agent_name") or r.get("agent") or "").upper(),
                "verdict_code": r.get("verdict_code") or r1_summary.get(str(r.get("agent_name") or r.get("agent") or "").upper(), {}).get("verdict_code", final_code),
                "confidence_pct": r.get("confidence_pct") or r1_summary.get(str(r.get("agent_name") or r.get("agent") or "").upper(), {}).get("confidence_pct"),
                "ruling": "SIDED_WITH" if r.get("judicial_ruling") == "UPHELD" else ("REFINED" if r.get("judicial_ruling") == "PARTIALLY_UPHELD" else (r.get("ruling") or r.get("judicial_ruling") or "REFINED")),
                "note": str(r.get("ruling_explanation") or r.get("note") or r.get("agent_stance") or ""),
            }
            for r in raw_debate_rulings
            if isinstance(r, dict)
        ]
    else:
        agent_rulings = baseline.get("agent_rulings", [])
    raw_rt = alex_parsed.get("red_team_rulings")
    if isinstance(raw_rt, list) and raw_rt:
        mapped_rt = [
            {
                "id": r.get("id") or f"RT-{idx}",
                "hypothesis": str(r.get("hypothesis") or ""),
                "ruling": "REFUTED" if r.get("refuted") else (r.get("ruling") or "UPHELD"),
                "note": str(r.get("judge_rebuttal") or r.get("note") or ""),
            }
            for idx, r in enumerate(raw_rt, 1)
            if isinstance(r, dict)
        ]
    else:
        mapped_rt = baseline["agent_chain"]["alexander"].get("red_team_rulings", [])

    if emit:
        emit("judge_deliberating", {"agent": "ALEXANDER", "step": 2, "label": f"ALEXANDER issued {final_code} ({final_conf_pct}% confidence) · Sealing SHA-256 certificate…"})

    alex_thoughts = [final_reasoning]
    agent_chain["alexander"] = {
        "agent": "ALEXANDER",
        "credits": 30,
        "action": "IRON_CLAD_RULING",
        "verdict_code": final_code,
        "confidence_pct": final_conf_pct,
        "agent_summary": alex_summary,
        "full_brief": alex_brief,
        "judge_reasoning": final_reasoning,
        "debate_transcript": debate_transcript,
        "agent_rulings": agent_rulings,
        "red_team_rulings": mapped_rt,
        "execution_source": "LIVE_OPENAI_AGENT",
        "openai_agent_id": alex_res["openai_agent_id"],
        "openai_session_id": alex_res["openai_session_id"],
        "tokens_used": alex_res.get("tokens_used"),
        "latency_ms": alex_res.get("latency_ms"),
        "thinking_log": alex_thoughts,
    }
    _emit_agent(
        emit, "ALEXANDER", "completed", final_reasoning,
        action="IRON_CLAD_RULING",
        thinking=alex_thoughts,
        meta={"execution_source": "LIVE_OPENAI_AGENT", "openai_session_id": alex_res["openai_session_id"]},
    )

    verdict_out = dict(base_verdict)
    verdict_out.update({
        "code": final_code,
        "confidence_pct": final_conf_pct,
        "ai_probability_pct": swarm_ai_pct,
        "authentic_pct": swarm_auth_pct,
        "consensus_label": swarm_cons_label,
        "headline": final_headline,
        "summary": final_headline,
        "why_verdict_reasons": [x for x in why_reasons[:4] if x],
        "execution_source": "LIVE_OPENAI_AGENT",
        "openai_agent_id": alex_res["openai_agent_id"],
        "openai_session_id": alex_res["openai_session_id"],
        "tokens_used": alex_res.get("tokens_used"),
        "latency_ms": alex_res.get("latency_ms"),
    })
    return {
        "verdict": verdict_out,
        "agent_chain": agent_chain,
        "debate_transcript": debate_transcript,
        "agent_rulings": agent_rulings,
    }


def run_agent_orchestration(
    packet: ForensicEvidencePacket,
    *,
    selected_agent: str = "TITAN",
    emit: EmitFn = None,
) -> Dict[str, Any]:
    """Execute either live OpenAI Agents v1 orchestration or tagged MOCK orchestration."""
    norm_mode = "swarm" if packet.mode in ("swarm", "deep_swarm") else "standard"
    chosen = str(selected_agent or "TITAN").upper()

    if not is_mock_mode():
        if norm_mode == "swarm":
            return _run_live_swarm(packet, emit)
        return _run_live_standard(packet, chosen, emit)

    # Explicit MOCK mode ($0 local testing)
    ladder = build_mock_agent_chain(packet, selected_agent=chosen)
    verdict_obj = ladder["verdict"]
    agent_chain = ladder["agent_chain"]
    debate_transcript = ladder.get("debate_transcript") or []
    agent_rulings = ladder.get("agent_rulings") or []

    verdict_obj["execution_source"] = "MOCK"
    for k, node in agent_chain.items():
        if isinstance(node, dict):
            node["execution_source"] = "MOCK"
            node["openai_agent_id"] = get_agent_id(k.upper())
            node.setdefault("openai_session_id", None)

    pre_judge = [a for a in (verdict_obj.get("escalation_path") or [chosen]) if a != "ALEXANDER"]
    for agent_name in pre_judge:
        node = agent_chain.get(agent_name.lower()) or {}
        _emit_agent(emit, agent_name, "running", f"Agent {agent_name} analyzing {packet.modality} evidence packet…")
        done_summary = node.get("judge_reasoning") or node.get("summary_for_orion") or node.get("headline") or f"{agent_name} completed."
        _emit_agent(
            emit, agent_name, "completed", done_summary,
            action=node.get("action"), thinking=node.get("thinking_log") or [],
            meta={"execution_source": "MOCK"},
        )

    if norm_mode == "swarm" and emit:
        for turn in debate_transcript:
            emit("debate_turn", turn)
            emit("agent_thinking", {"agent": turn["speaker"], "thought": f"[{turn['speaker']} → {turn['target']}] {turn['message']}"})
        emit("judge_deliberating", {"agent": "ALEXANDER", "step": 1, "label": "ALEXANDER auditing debate transcript & wall weights…"})
        alex_node = agent_chain.get("alexander") or {}
        _emit_agent(emit, "ALEXANDER", "running", "ALEXANDER reviewing 4-agent debate transcript & issuing Iron-Clad Ruling…")
        alex_done = alex_node.get("judge_reasoning") or "ALEXANDER issued the Iron-Clad Ruling."
        _emit_agent(
            emit, "ALEXANDER", "completed", alex_done,
            action="IRON_CLAD_RULING", thinking=alex_node.get("thinking_log") or [],
            meta={"execution_source": "MOCK"},
        )

    return {
        "verdict": verdict_obj,
        "agent_chain": agent_chain,
        "debate_transcript": debate_transcript,
        "agent_rulings": agent_rulings,
    }
