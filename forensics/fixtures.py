"""Realistic Milestone-1 ScanReport fixtures & mock 4-Agent escalation ladder."""

from __future__ import annotations

import hashlib
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from .base import (
    ASSISTIVE_DISCLAIMER,
    ForensicEvidencePacket,
    WALL_REGISTRY,
    WallResult,
    build_scan_report,
    modality_walls,
)
from .scoring import score_forensic_packet


def make_wall(
    wall_id: int,
    status: str,
    ai_probability: Optional[float],
    reliability_weight: float,
    plain_english: str,
    technical_metrics: Optional[Dict[str, Any]] = None,
    blinded_reason: Optional[str] = None,
    artifacts: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    spec = WALL_REGISTRY[wall_id]
    return WallResult(
        wall_id=spec.wall_id,
        code=spec.code,
        name=spec.name,
        category=spec.category,
        tier=spec.tier,
        status=status,
        ai_probability=ai_probability,
        reliability_weight=reliability_weight,
        blinded_reason=blinded_reason,
        plain_english=plain_english,
        technical_metrics=technical_metrics or {},
        artifacts=artifacts or {},
    ).to_dict()


AGENT_CREDITS = {"TITAN": 5, "MARS": 10, "JUPITER": 15, "ORION": 20, "SWARM": 30}


def build_mock_agent_chain(
    packet: ForensicEvidencePacket,
    *,
    force_verdict_code: Optional[str] = None,
    force_redteam: Optional[List[Dict[str, Any]]] = None,
    hybrid_highlights: Optional[List[Dict[str, Any]]] = None,
    override_ai_pct: Optional[float] = None,
    selected_agent: Optional[str] = None,
) -> Dict[str, Any]:
    """Deterministic $0 mock for Standard (single selected agent) vs Swarm (4-agent debate + ALEXANDER Judge)."""
    consensus = packet.consensus_summary()
    spread = packet.spread()
    active = [w for w in packet.walls if w.status in ("TRIGGERED", "CLEARED") and w.ai_probability is not None]
    blinded = [w for w in packet.walls if w.status == "BLINDED"]

    scored = score_forensic_packet(
        packet.modality,
        packet.walls,
        packet.localization,
        packet.file_meta,
    )
    if active:
        raw_mean_ai = sum((w.ai_probability or 0.0) for w in active) / len(active)
    else:
        raw_mean_ai = 0.5

    has_hybrid = force_verdict_code == "HYBRID" or (
        packet.modality == "video"
        and any(w.wall_id == 30 and w.status == "TRIGGERED" for w in active)
    )
    is_swarm = packet.mode in ("swarm", "deep_swarm")
    chosen = str(selected_agent or packet.selected_agent or "TITAN").upper()
    if chosen not in ("TITAN", "MARS", "JUPITER", "ORION"):
        chosen = "TITAN"

    if force_verdict_code:
        final_code = force_verdict_code
    elif has_hybrid:
        final_code = "HYBRID"
    else:
        final_code = scored["verdict_code"]

    if is_swarm:
        escalation_path = ["TITAN", "MARS", "JUPITER", "ORION", "ALEXANDER"]
        resolved_by = "ALEXANDER"
        credits_used = AGENT_CREDITS["SWARM"]
    else:
        escalation_path = [chosen]
        resolved_by = chosen
        credits_used = AGENT_CREDITS[chosen]

    if override_ai_pct is not None:
        ai_pct = round(override_ai_pct, 1)
    elif scored["ai_probability_pct"] is not None:
        ai_pct = float(scored["ai_probability_pct"])
    else:
        ai_pct = 50.0
    auth_pct = round(100.0 - ai_pct, 1)
    conf_pct = float(scored["confidence_pct"]) if (override_ai_pct is None and scored.get("confidence_pct") is not None) else round(max(auth_pct, ai_pct) if active else 25.0, 1)

    rt1_refuted = final_code in ("AI_GENERATED", "HUMANIZED_AI", "HYBRID")
    default_objections = force_redteam or [
        {
            "id": "RT-01",
            "hypothesis": (
                "Re-compression or social-platform transcoding may mask authentic sensor signals."
                if packet.modality in ("image", "video")
                else "Formal editorial editing or technical domain prose can reduce sentence variance."
                if packet.modality == "text"
                else "Low sample rate or codec compression can roll off upper speech harmonics."
            ),
            "false_positive_risk": "HIGH" if blinded else "LOW",
            "refuted": rt1_refuted,
            "resolution": (
                "Refuted by independent non-blinded corroborating walls."
                if rt1_refuted
                else "Upheld for blinded physics walls; non-blinded walls carry full weight."
                if blinded
                else "Upheld — benign structural characteristics align with authentic media."
            ),
        },
        {
            "id": "RT-02",
            "hypothesis": "Localized manipulation or partial splicing might shift global averages.",
            "false_positive_risk": "MODERATE" if (spread > 0.15 or has_hybrid) else "LOW",
            "refuted": final_code not in ("HYBRID", "HUMANIZED_AI"),
            "resolution": (
                "Upheld — isolated anomalies flagged cleanly under localized spans/segments."
                if final_code in ("HYBRID", "HUMANIZED_AI")
                else "Refuted — evidence remained directionally consistent across active checks."
            ),
        },
    ]

    verdict_headlines = {
        "AUTHENTIC": f"Active checks support authentic {packet.modality} origin ({auth_pct}% authentic signal).",
        "AI_GENERATED": f"Independent detectors identified synthetic generation indicators ({ai_pct}% synthetic signal).",
        "HUMANIZED_AI": "Paraphrase artifacts, rigid discourse skeleton, and formatting markers indicate AI-drafted text rewritten to look human.",
        "HYBRID": "Cross-modal signals confirm a hybrid submission: authentic visual capture paired with synthetic speech/script components.",
        "LOW_SIGNAL_UNVERIFIABLE": "Media quality degraded or missing critical evidence; blinded walls excluded cleanly.",
    }

    verdict_labels = {
        "AUTHENTIC": "Likely Authentic",
        "AI_GENERATED": "AI-Generated Indicators",
        "HUMANIZED_AI": "Humanized AI Indicators",
        "HYBRID": "Mixed / Hybrid Content",
        "LOW_SIGNAL_UNVERIFIABLE": "Low Signal / Unverifiable",
    }

    band = (
        "INSUFFICIENT_SIGNAL"
        if final_code == "LOW_SIGNAL_UNVERIFIABLE"
        else "HIGH_CONFIDENCE"
        if conf_pct >= 80
        else "DECISIVE_MAJORITY"
    )

    sq_grade = str((packet.file_meta or {}).get("signal_quality") or "UNASSESSED")
    trig_walls = [w for w in active if w.status == "TRIGGERED"]
    clear_walls = [w for w in active if w.status == "CLEARED"]
    top_evidence = sorted(
        trig_walls if final_code != "AUTHENTIC" else clear_walls,
        key=lambda w: w.reliability_weight,
        reverse=True,
    )[:3]

    why_verdict_reasons: List[str] = []
    if final_code == "HUMANIZED_AI":
        why_verdict_reasons.append("Paraphrased transition bridges and discourse-skeleton symmetry persisted across multiple text checks.")
    elif final_code == "HYBRID":
        why_verdict_reasons.append("Visual camera frames and the embedded audio/speech stream diverged beyond cross-modal consistency limits.")
    for tw in top_evidence:
        why_verdict_reasons.append(f"{tw.name}: {tw.plain_english}")
    if blinded:
        b_names = ", ".join(w.name for w in blinded[:3])
        why_verdict_reasons.append(
            f"Signal quality ({sq_grade}) excluded {len(blinded)} unavailable check(s) ({b_names}) so degraded media did not skew scoring."
        )
    if resolved_by == "ALEXANDER":
        why_verdict_reasons.append(
            f"Swarm Debate completed across TITAN, MARS, JUPITER, and ORION; ALEXANDER issued the Iron-Clad Ruling ({credits_used} Credits)."
        )
    else:
        why_verdict_reasons.append(
            f"{resolved_by} analyzed {consensus['active_walls']} active checks under Standard mode ({credits_used} Credits) and stamped the SHA-256 certificate."
        )
    why_verdict_reasons = why_verdict_reasons[:5]

    raw_ai_pct = round(raw_mean_ai * 100.0, 1)
    titan_conf = round(max(raw_ai_pct, 100.0 - raw_ai_pct) if active else 30.0, 1)
    titan_code = final_code if not active else ("AI_GENERATED" if raw_mean_ai >= 0.50 else "AUTHENTIC")
    mars_conf = conf_pct
    mars_code = final_code
    jupiter_code = "LOW_SIGNAL_UNVERIFIABLE" if (blinded and spread > 0.35 and not active) else final_code
    jupiter_conf = round(max(45.0, conf_pct - (6.0 if blinded else 2.5)), 1) if active else 32.0
    orion_conf = conf_pct
    orion_code = final_code

    titan_arg = (
        f"Rapid multi-signal pass across {consensus['active_walls']} active checks shows {raw_ai_pct:.1f}% raw synthetic signal (spread {spread:.2f})."
    )
    mars_arg = (
        f"Signal-quality calibration ({sq_grade}) excluded {consensus['blinded_walls']} degraded check(s), settling weighted consensus at {ai_pct:.1f}% AI."
    )
    jupiter_arg = (
        f"Red-team audit tested benign explanations ({default_objections[0]['hypothesis'] if default_objections else 'compression'}); false-positive risk is {'HIGH' if blinded else 'LOW'}."
    )
    orion_arg = (
        f"Full cross-signal synthesis across {len(trig_walls)} flagged vs {len(clear_walls)} cleared checks backs {final_code} at {conf_pct:.1f}% confidence."
    )

    titan_thoughts = [
        f"[TITAN] Auditing {packet.modality.upper()} signals ({consensus['active_walls']} active, {consensus['blinded_walls']} unavailable, quality={sq_grade}).",
        f"[TITAN] Raw consensus={raw_ai_pct:.1f}% AI (spread={spread:.2f}) -> {titan_code}.",
    ]
    mars_thoughts = [
        f"[MARS] Excluding {consensus['blinded_walls']} degraded check(s) under {sq_grade} signal grading.",
        f"[MARS] Calibrated weighted score stabilized at {ai_pct:.1f}% AI across {len(trig_walls)} flagged checks.",
    ]
    jupiter_thoughts = [
        f"[JUPITER] Testing benign counter-hypotheses: {(default_objections[0]['hypothesis'] if default_objections else 'compression artifacts')}",
        f"[JUPITER] Evaluated {len(packet.osint_candidates)} provenance/claim candidate(s) and flagged {len(default_objections)} objection(s).",
    ]
    orion_thoughts = [
        f"[ORION] Reviewing deep physical, statistical, and neural evidence across {consensus['active_walls']} active checks.",
        f"[ORION] Synthesis aligns with {final_code} ({conf_pct:.1f}% confidence).",
    ]

    debate_transcript: List[Dict[str, Any]] = []
    if is_swarm:
        debate_transcript = [
            {
                "id": "DB-01",
                "round": 1,
                "speaker": "JUPITER",
                "target": "TITAN",
                "stance": "CHALLENGE",
                "message": (
                    f"Challenge to TITAN: raw averaging ({raw_ai_pct:.1f}% AI) ignores {len(blinded)} unavailable check(s) under {sq_grade} signal quality "
                    f"and risks false confidence if compression artifacts are misread."
                    if blinded or spread > 0.15
                    else f"Challenge to TITAN: have we ruled out benign formal editing or platform re-encoding before locking {titan_code}?"
                ),
            },
            {
                "id": "DB-02",
                "round": 1,
                "speaker": "TITAN",
                "target": "JUPITER",
                "stance": "DEFENSE",
                "message": f"Response to JUPITER: {len(trig_walls)} flagged vs {len(clear_walls)} cleared checks show spread {spread:.2f}; baseline signal direction remains intact.",
            },
            {
                "id": "DB-03",
                "round": 2,
                "speaker": "ORION",
                "target": "MARS",
                "stance": "CROSS_EXAM",
                "message": f"Cross-examining MARS: after zero-weighting degraded physics checks, does the remaining evidence cleanly separate {final_code} from mixed content?",
            },
            {
                "id": "DB-04",
                "round": 2,
                "speaker": "MARS",
                "target": "ORION",
                "stance": "CORROBORATE",
                "message": f"Confirmed to ORION: weighted evidence stabilizes at {ai_pct:.1f}% AI ({auth_pct:.1f}% authentic) with zero reliance on degraded signals.",
            },
        ]

    agent_chain: Dict[str, Any] = {}
    if is_swarm or chosen == "TITAN":
        agent_chain["titan"] = {
            "agent": "TITAN",
            "credits": 5,
            "action": "SUBMIT_ARGUMENT" if is_swarm else "FINAL_VERDICT",
            "verdict_code": titan_code,
            "confidence_pct": titan_conf,
            "headline": titan_arg,
            "thinking_log": titan_thoughts,
        }
    if is_swarm or chosen == "MARS":
        agent_chain["mars"] = {
            "agent": "MARS",
            "credits": 10,
            "action": "SUBMIT_ARGUMENT" if is_swarm else "FINAL_VERDICT",
            "verdict_code": mars_code,
            "confidence_pct": mars_conf,
            "headline": mars_arg,
            "thinking_log": mars_thoughts,
        }
    if is_swarm or chosen == "JUPITER":
        osint_status = "VERIFIED" if packet.osint_candidates else "NOT_APPLICABLE"
        agent_chain["jupiter"] = {
            "agent": "JUPITER",
            "credits": 15,
            "action": "SUBMIT_ARGUMENT" if is_swarm else "FINAL_VERDICT",
            "verdict_code": jupiter_code,
            "confidence_pct": jupiter_conf,
            "false_positive_risk": "HIGH" if blinded else ("MODERATE" if spread > 0.15 else "LOW"),
            "osint_status": osint_status,
            "red_team_objections": default_objections,
            "headline": jupiter_arg,
            "summary_for_orion": jupiter_arg,
            "thinking_log": jupiter_thoughts,
        }
    if is_swarm or chosen == "ORION":
        agent_chain["orion"] = {
            "agent": "ORION",
            "credits": 20,
            "action": "SUBMIT_ARGUMENT" if is_swarm else "FINAL_VERDICT",
            "verdict_code": orion_code,
            "confidence_pct": orion_conf,
            "headline": orion_arg,
            "judge_reasoning": verdict_headlines[final_code] if not is_swarm else orion_arg,
            "red_team_rulings": [
                {
                    "id": obj["id"],
                    "hypothesis": obj["hypothesis"],
                    "ruling": "REFUTED" if obj.get("refuted") else "UPHELD",
                    "note": obj.get("resolution", ""),
                }
                for obj in default_objections
            ],
            "hybrid_highlights": hybrid_highlights or [],
            "thinking_log": orion_thoughts,
        }

    if is_swarm:
        agent_rulings = [
            {
                "agent": "TITAN",
                "verdict_code": titan_code,
                "confidence_pct": titan_conf,
                "ruling": "SIDED_WITH" if titan_code == final_code else "OVERRULED",
                "note": (
                    "Sided with TITAN's consensus direction; refined confidence using reliability weights."
                    if titan_code == final_code
                    else f"Overruled TITAN's raw {titan_code} lean because unweighted averaging ignored {sq_grade} signal gating."
                ),
            },
            {
                "agent": "MARS",
                "verdict_code": mars_code,
                "confidence_pct": mars_conf,
                "ruling": "SIDED_WITH",
                "note": "Sided with MARS's compression-gated weighting and exclusion of degraded physical checks.",
            },
            {
                "agent": "JUPITER",
                "verdict_code": jupiter_code,
                "confidence_pct": jupiter_conf,
                "ruling": "REFINED" if default_objections else "SIDED_WITH",
                "note": "Evaluated JUPITER's benign counter-hypotheses and resolved each objection against active corroborating signals.",
            },
            {
                "agent": "ORION",
                "verdict_code": orion_code,
                "confidence_pct": orion_conf,
                "ruling": "SIDED_WITH",
                "note": "Sided with ORION's deep multi-signal synthesis and anchored the final ruling.",
            },
        ]
        alex_thoughts = [
            "[ALEXANDER · Swarm Arbiter] Reviewing full 4-agent arguments (TITAN, MARS, JUPITER, ORION) and 4-turn debate transcript.",
            f"[ALEXANDER · Iron-Clad Ruling] Issued final {final_code} verdict ({conf_pct:.1f}% confidence) and sealed SHA-256 certificate.",
        ]
        agent_chain["alexander"] = {
            "agent": "ALEXANDER",
            "credits": 30,
            "action": "IRON_CLAD_RULING",
            "verdict_code": final_code,
            "confidence_pct": conf_pct,
            "judge_reasoning": verdict_headlines[final_code],
            "debate_transcript": debate_transcript,
            "agent_rulings": agent_rulings,
            "red_team_rulings": [
                {
                    "id": obj["id"],
                    "hypothesis": obj["hypothesis"],
                    "ruling": "REFUTED" if obj.get("refuted") else "UPHELD",
                    "note": obj.get("resolution", ""),
                }
                for obj in default_objections
            ],
            "hybrid_highlights": hybrid_highlights or [],
            "thinking_log": alex_thoughts,
        }

    verdict = {
        "code": final_code,
        "label": verdict_labels[final_code],
        "decisiveness_band": band,
        "confidence_pct": conf_pct if active else None,
        "resolved_by": resolved_by,
        "selected_agent": None if is_swarm else chosen,
        "credits_used": credits_used,
        "escalation_path": escalation_path,
        "consensus": consensus,
        "consensus_label": scored.get("consensus_label"),
        "headline": verdict_headlines[final_code],
        "summary": verdict_headlines[final_code],
        "why_verdict_reasons": why_verdict_reasons,
        "assistive_disclaimer": ASSISTIVE_DISCLAIMER,
        "evidence_strength": (
            "Insufficient" if not active else "Strong" if len(active) >= 2 and not blinded else "Moderate"
        ),
        "trust_score_pct": (round(auth_pct) if final_code == "AUTHENTIC" else round(ai_pct)) if active else None,
        "authentic_pct": round(auth_pct) if active else None,
        "ai_probability_pct": round(ai_pct) if active else None,
        "risk_level": "Low" if ai_pct < 30 else ("Moderate" if ai_pct < 50 else "High") if active else "Unavailable",
    }

    return {
        "verdict": verdict,
        "agent_chain": agent_chain,
        "debate_transcript": debate_transcript,
        "credits_used": credits_used,
    }


def milestone1_fixture(scenario: str, scan_id: str = "scn_m1_preview") -> Dict[str, Any]:
    """Return realistic frozen ScanReport for any of the 6 Milestone-1 verification scenarios."""
    now = datetime.now(timezone.utc).isoformat()
    scenario = scenario.lower().strip()

    if scenario == "text_humanized":
        text_body = (
            "Moreover\u200b, contemporary organizations increasingly utilize nuanced frameworks to navigate operational complexities. "
            "While early tools displayed rigid cadence, bespoke rewriting passes preserve the underlying claim-example-summary skeleton. "
            "On the other hand, handwritten field transcripts from 1998 town-hall notebooks retain unpolished syntax and uneven rhythm."
        )
        walls = [
            make_wall(1, "TRIGGERED", 0.78, 0.85, "Cross-model token log-probability curvature tilts AI-like on paragraphs 1–2.", {"curvature_z": 2.41}),
            make_wall(2, "TRIGGERED", 0.91, 0.92, "Awkward lexical swaps ('increasingly utilize', 'nuanced frameworks') match AI humanizers.", {"humanizer_score": 0.91}),
            make_wall(3, "TRIGGERED", 0.74, 0.70, "Low token-entropy variance detected within opening clauses.", {"tta_shift": 0.74}),
            make_wall(4, "TRIGGERED", 0.86, 0.85, "Claim -> Hedged Nuance -> Counter-Summary rhetorical arc persists despite paraphrasing.", {"discourse_loop_score": 0.86}),
            make_wall(5, "TRIGGERED", 0.72, 0.88, "Intra-document shift: opening section reads humanized AI; closing clause shifts human.", {"span_count": 3}),
            make_wall(6, "CLEARED", 0.34, 0.65, "Clause branching entropy falls near upper-bound academic human prose.", {"mean_tree_depth": 4.8}),
            make_wall(7, "TRIGGERED", 0.79, 0.78, "Low Zipf rare-idiom density across opening 45 words.", {"tail_ratio": 0.04}),
            make_wall(8, "TRIGGERED", 0.88, 0.95, "1 invisible zero-width space (U+200B) detected after 'Moreover'.", {"marker_count": 1}),
            make_wall(9, "SKIPPED", None, 0.0, "Green-list statistical watermark check skipped below 250 tokens.", {"tokens_available": 54}),
            make_wall(10, "CLEARED", 0.15, 0.60, "Extracted 1 historical reference candidate for JUPITER check.", {"claims": ["1998 town-hall notebooks"]}),
        ]
        loc = {
            "text_spans": [
                {"start_char": 0, "end_char": 236, "category": "humanized", "wall_id": 2, "wall_code": "TXT_HUMANIZER_ARTIFACT", "score": 0.91, "reason": "Paraphrased LLM skeleton & synonym substitution markers."},
                {"start_char": 8, "end_char": 9, "category": "unicode", "wall_id": 8, "wall_code": "TXT_UNICODE_TRAP", "score": 0.88, "reason": "Hidden U+200B zero-width space embedded in token boundary."},
                {"start_char": 237, "end_char": len(text_body), "category": "human", "wall_id": 5, "wall_code": "TXT_SLIDING_STYLOMETRY", "score": 0.22, "reason": "Authentic unpolished syntactic rhythm."},
            ],
            "image_overlays": {},
            "video_timeline": [],
            "audio_segments": [],
        }
        file_meta = {
            "filename": "editorial-draft-humanized.txt",
            "sha256": hashlib.sha256(text_body.encode("utf-8")).hexdigest(),
            "size_bytes": len(text_body.encode("utf-8")),
            "word_count": 48,
            "signal_quality": "DEGRADED",
            "quality_notes": "Short 48-word excerpt limits statistical watermark testing (W09 skipped); U+200B character flagged.",
        }
        redteam = [
            {"id": "RT-01", "hypothesis": "Human ESL academic writers sometimes overuse formal transitions like 'Moreover'.", "false_positive_risk": "MODERATE", "refuted": True, "resolution": "Refuted — rigid discourse loop + W02 synonym anomaly + invisible U+200B corroborate AI rewriting."},
            {"id": "RT-02", "hypothesis": "Final sentence exhibits genuine human variability and must not be painted purely AI.", "false_positive_risk": "LOW", "refuted": False, "resolution": "Upheld — localized under HUMANIZED_AI / hybrid spans."},
        ]
        packet = ForensicEvidencePacket(scan_id, "text", "deep_swarm", file_meta, [WallResult(**w) for w in walls], loc, [{"claim": "1998 town-hall notebooks"}])
        res = build_mock_agent_chain(packet, force_verdict_code="HUMANIZED_AI", force_redteam=redteam, hybrid_highlights=loc["text_spans"])
        recs = [
            "Inspect highlighted humanized sentences and the hidden U+200B marker in Overview.",
            "Request revision history or pre-rewrite drafts for paragraphs 1–2.",
        ]
        return build_scan_report(
            scan_id=scan_id, status="completed", modality="text", mode="deep_swarm",
            created_at=now, processing_ms=1920, file_meta=file_meta, verdict=res["verdict"],
            agent_chain=res["agent_chain"], localization=loc, walls=walls, recommendations=recs,
            findings={"submitted_text": text_body, "readability": {"word_count": 48, "sentence_count": 3, "avg_words_per_sentence": 16.0, "lexical_diversity": 0.90}, "section_analysis": [
                {"section": "Opening passage", "category": "humanized", "note": "Humanizer footprint & rigid discourse skeleton detected.", "start_char": 0, "end_char": 236},
                {"section": "Closing passage", "category": "human", "note": "Natural sentence cadence observed.", "start_char": 237, "end_char": len(text_body)},
            ], "formatting_highlights": [loc["text_spans"][1]]},
        )

    if scenario == "video_hybrid":
        walls = [
            make_wall(21, "CLEARED", 0.08, 0.80, "Valid iPhone 15 MOV/MP4 atom tree and consistent camera GOP cadence.", {"codec": "h264", "gop": 30, "vfr_jitter": 0.01}),
            make_wall(22, "CLEARED", 0.12, 0.85, "Natural 68 BPM physiological rPPG green-channel pulse detected over 8.2s.", {"bpm": 68, "snr_db": 4.9}),
            make_wall(23, "CLEARED", 0.14, 0.82, "Clean optical-flow continuity across textured background leaves.", {"flow_residual": 0.11}),
            make_wall(24, "CLEARED", 0.11, 0.84, "3D facial jawline and ear geometry remain crisp across head turns.", {"seam_warp": 0.05}),
            make_wall(25, "CLEARED", 0.15, 0.78, "Physiological blink velocity and gaze saccade cadence intact.", {"blinks_per_min": 14}),
            make_wall(26, "CLEARED", 0.10, 0.75, "Foreground hand occlusions restore background wall geometry faithfully.", {"occlusion_drift": 0.03}),
            make_wall(27, "TRIGGERED", 0.95, 0.95, "180 ms phoneme-to-viseme lag on speech interval 4.0s–8.5s indicates dubbed audio.", {"sync_offset_ms": 180, "syncnet_conf": 0.95}),
            make_wall(28, "CLEARED", 0.13, 0.80, "Stationary CMOS temporal noise floor across frames.", {"noise_corr": 0.89}),
            make_wall(29, "CLEARED", 0.10, 0.88, "8 high-motion frames show no diffusion or inpainting signatures.", {"max_frame_ai": 0.14}),
            make_wall(30, "TRIGGERED", 0.92, 0.96, "Cross-modal fusion detected neural cloned voice (W31) reading LLM-structured script (W04).", {"audio_ai": 0.92, "script_ai": 0.84}),
        ]
        loc = {
            "text_spans": [],
            "image_overlays": {},
            "video_timeline": [
                {"track": "visual", "start_sec": 0.0, "end_sec": 12.0, "category": "human", "wall_code": "VID_RPPG_PULSE", "label": "Authentic Camera Capture (0–12s)"},
                {"track": "audio", "start_sec": 0.0, "end_sec": 4.0, "category": "human", "wall_code": "AUD_SSL_AASIST", "label": "Original Room Audio (0–4s)"},
                {"track": "audio", "start_sec": 4.0, "end_sec": 9.5, "category": "ai", "wall_code": "VID_CROSS_MODAL_FUSION", "label": "Cloned Voiceover Splice (4.0s–9.5s)"},
                {"track": "lipsync", "start_sec": 4.0, "end_sec": 9.5, "category": "ai", "wall_code": "VID_LIP_SYNC", "label": "180 ms Phoneme-Viseme Mismatch"},
            ],
            "audio_segments": [{"start_sec": 4.0, "end_sec": 9.5, "category": "ai", "label": "Synthetic voiceover splice", "wall_code": "VID_CROSS_MODAL_FUSION"}],
        }
        file_meta = {
            "filename": "press-briefing-dubbed.mp4",
            "sha256": hashlib.sha256(b"video_hybrid").hexdigest(),
            "size_bytes": 4_250_000,
            "duration_sec": 12.0,
            "resolution": "1280x720",
            "signal_quality": "GOOD",
            "quality_notes": "Clean 720p video stream with 48 kHz AAC audio; 4.0s–9.5s audio track flagged synthetic.",
        }
        redteam = [
            {"id": "RT-01", "hypothesis": "Bluetooth headset latency in social uploads can cause minor audio-video skew.", "false_positive_risk": "MODERATE", "refuted": True, "resolution": "Refuted — constant lag alone wouldn't trigger neural vocoder + voiceover splice from 4.0s to 9.5s."},
            {"id": "RT-02", "hypothesis": "Visual frames remain genuine camera footage and should be classified HYBRID rather than full synthetic.", "false_positive_risk": "LOW", "refuted": False, "resolution": "Upheld — classified HYBRID with exact 3-track timestamp separation."},
        ]
        packet = ForensicEvidencePacket(scan_id, "video", "deep_swarm", file_meta, [WallResult(**w) for w in walls], loc)
        res = build_mock_agent_chain(packet, force_verdict_code="HYBRID", force_redteam=redteam, hybrid_highlights=loc["video_timeline"])
        recs = [
            "Review the 4.0s–9.5s interval in the 3-track synchronized timeline where cloned speech diverges from lip movement.",
            "Preserve camera-original footage separately from the dubbed audio track during editorial verification.",
        ]
        return build_scan_report(
            scan_id=scan_id, status="completed", modality="video", mode="deep_swarm",
            created_at=now, processing_ms=4120, file_meta=file_meta, verdict=res["verdict"],
            agent_chain=res["agent_chain"], localization=loc, walls=walls, recommendations=recs,
            findings={"metadata": {"container_valid": True, "container_boxes_count": 6, "sampled_frame_count": 8, "duration_sec": 12.0, "resolution": "1280x720"}, "frame_analysis": {"status": "No strong indicators", "sampled_count": 8}, "audio_track_analysis": {"available": True, "status": "Synthetic voice indicators"}, "lip_sync_analysis": {"supported": True, "status": "Desync flagged (180 ms offset @ 4.0s–9.5s)"}, "timeline_evidence": loc["video_timeline"]},
        )

    if scenario == "image":
        walls = [
            make_wall(11, "CLEARED", 0.05, 0.70, "No synthetic C2PA assertion; consumer JPEG export lacks Content Credentials.", {"c2pa_present": False}),
            make_wall(12, "CLEARED", 0.16, 0.82, "DQT tables match messaging-app JPEG quality 52 re-compression profile.", {"jpeg_quality": 52, "exif_stripped": True}),
            make_wall(13, "CLEARED", 0.10, 0.65, "Perceptual hash matches no known public synthetic seed registry.", {"phash": "d8f20e4a91c34812"}),
            make_wall(14, "BLINDED", None, 0.0, "CMOS sensor noise blinded by JPEG quality 52 re-compression.", {"jpeg_quality": 52}, blinded_reason="JPEG quality 52 stripped PRNU high-frequency sensor floor."),
            make_wall(15, "CLEARED", 0.18, 0.78, "Diffusion VAE reconstruction error sits in natural photography range.", {"lpips_delta": 0.24}),
            make_wall(16, "CLEARED", 0.12, 0.88, "2D FFT azimuthal power decay follows natural 1/f^2 optical physics.", {"checkerboard_peak": 0.06}),
            make_wall(17, "CLEARED", 0.14, 0.82, "Uniform Error Level residuals across regions; no localized splicing.", {"ela_variance": 0.09}),
            make_wall(18, "BLINDED", None, 0.0, "Bayer CFA demosaicing grid blinded by lossy downscale/re-compression.", {"downscale_factor": 0.55}, blinded_reason="Sub-pixel Bayer CFA interpolation destroyed during transcoding."),
            make_wall(19, "TRIGGERED", 0.61, 0.52, "Vision embedding tilted slightly synthetic due to compression smoothing.", {"vision_logit": 0.45}),
            make_wall(20, "CLEARED", 0.09, 0.85, "Specular shadows and bilateral eye reflections share consistent light source.", {"shadow_angle_std": 2.4}),
        ]
        file_meta = {
            "filename": "whatsapp-field-photo.jpg",
            "sha256": hashlib.sha256(b"image_compressed").hexdigest(),
            "size_bytes": 412090,
            "width": 1280,
            "height": 960,
            "signal_quality": "COMPRESSED",
            "quality_notes": "JPEG quality 52; EXIF stripped and CMOS/CFA physical walls automatically blinded.",
        }
        redteam = [
            {"id": "RT-01", "hypothesis": "WhatsApp JPEG quality 52 smoothing frequently causes false-positive drift on vision backbones (W19).", "false_positive_risk": "HIGH", "refuted": False, "resolution": "Upheld — W16 FFT, W17 ELA, and W20 lighting physics override mild compression smoothing."},
        ]
        packet = ForensicEvidencePacket(scan_id, "image", "deep_swarm", file_meta, [WallResult(**w) for w in walls])
        res = build_mock_agent_chain(packet, force_verdict_code="AUTHENTIC", force_redteam=redteam)
        recs = ["Request the uncompressed original file to unlock EXIF and CMOS sensor-noise walls."]
        return build_scan_report(
            scan_id=scan_id, status="completed", modality="image", mode="deep_swarm",
            created_at=now, processing_ms=3450, file_meta=file_meta, verdict=res["verdict"],
            agent_chain=res["agent_chain"], localization=None, walls=walls, recommendations=recs,
            findings={"metadata": {"width": 1280, "height": 960, "exif_field_count": 0, "exif_fields": [], "compression_tables_detected": True}},
        )

    if scenario == "audio":
        walls = [
            make_wall(31, "TRIGGERED", 0.93, 0.94, "SSL speech graph classifier flagged neural vocoder patterns.", {"aasist_score": 0.93}),
            make_wall(32, "CLEARED", 0.22, 0.65, "Clean studio SNR (31 dB) calibrated under studio acoustic gate.", {"snr_db": 31.2}),
            make_wall(33, "CLEARED", 0.87, 0.85, "Sharp 15.8 kHz high-frequency shelf consistent with neural upsampling.", {"cutoff_khz": 15.8}),
            make_wall(34, "TRIGGERED", 0.84, 0.82, "Instantaneous phase discontinuity observed on voiced fricatives.", {"mgd_anomaly": 0.84}),
            make_wall(35, "TRIGGERED", 0.89, 0.88, "LFCC/CQCC upper sub-band variance indicates synthetic voice generation.", {"cqcc_score": 0.89}),
            make_wall(36, "TRIGGERED", 0.78, 0.80, "Over-uniform pitch jitter & glottal HNR across sustained vowels.", {"jitter_pct": 0.19}),
            make_wall(37, "TRIGGERED", 0.91, 0.90, "Room-tone floor drops cleanly during cloned words at 1.2s–4.8s.", {"rt60_delta": 0.42}),
            make_wall(38, "TRIGGERED", 0.81, 0.76, "Missing physiological micro-breath intake prior to long utterance.", {"breath_events": 0}),
            make_wall(39, "CLEARED", 0.14, 0.78, "WAV PCM header matches spectral bandwidth without spoofing.", {"sample_rate_hz": 44100}),
            make_wall(40, "SKIPPED", None, 0.0, "Optional AudioSeal neural watermark detector disabled in Milestone 1 mock.", {}),
        ]
        loc = {
            "text_spans": [],
            "image_overlays": {},
            "video_timeline": [],
            "audio_segments": [{"start_sec": 1.2, "end_sec": 4.8, "category": "ai", "wall_code": "AUD_ROOMTONE_SPLICE", "label": "Synthetic vocal segment"}],
        }
        file_meta = {
            "filename": "voicemail-clip.wav",
            "sha256": hashlib.sha256(b"audio_ai").hexdigest(),
            "size_bytes": 529244,
            "sample_rate_hz": 44100,
            "duration_sec": 6.0,
            "channels": 1,
            "signal_quality": "GOOD",
            "quality_notes": "44.1 kHz uncompressed PCM WAV; full high-frequency spectral physics active.",
        }
        packet = ForensicEvidencePacket(scan_id, "audio", "standard", file_meta, [WallResult(**w) for w in walls], loc)
        res = build_mock_agent_chain(packet, force_verdict_code="AI_GENERATED")
        return build_scan_report(
            scan_id=scan_id, status="completed", modality="audio", mode="standard",
            created_at=now, processing_ms=2640, file_meta=file_meta, verdict=res["verdict"],
            agent_chain=res["agent_chain"], localization=loc, walls=walls,
            recommendations=["Verify caller identity through an out-of-band trusted channel."],
            findings={"metadata": {"sample_rate_hz": 44100, "duration_sec": 6.0, "channels": 1, "format_label": "WAV"}, "voice_cloning_indicators": "Detected", "sampled_segments": loc["audio_segments"]},
        )

    if scenario == "video":
        walls = [
            make_wall(21, "CLEARED", 0.09, 0.82, "Valid MP4 camera atom tree and stable CFR GOP cadence.", {"gop": 30}),
            make_wall(22, "CLEARED", 0.14, 0.86, "71 BPM green-channel rPPG pulse detected across cheek ROI.", {"bpm": 71}),
            make_wall(23, "CLEARED", 0.12, 0.84, "Temporal optical-flow residual remains smooth.", {"flow_residual": 0.09}),
            make_wall(24, "CLEARED", 0.10, 0.85, "No jawline/hairline warping across head movement.", {"seam_warp": 0.04}),
            make_wall(25, "CLEARED", 0.13, 0.80, "Natural blink cadence and eye aspect curves.", {"blinks_per_min": 16}),
            make_wall(26, "CLEARED", 0.11, 0.78, "Background textures stay coherent after occlusion.", {"occlusion_drift": 0.02}),
            make_wall(27, "CLEARED", 0.08, 0.88, "Phoneme-to-viseme alignment within +-15 ms normal tolerance.", {"sync_offset_ms": 12}),
            make_wall(28, "CLEARED", 0.13, 0.82, "Sensor noise pattern holds temporally consistent across frames.", {"noise_corr": 0.91}),
            make_wall(29, "CLEARED", 0.12, 0.90, "Worst keyframe cascade found zero synthetic traces.", {"max_frame_ai": 0.15}),
            make_wall(30, "CLEARED", 0.11, 0.90, "Audio track & transcript match natural speech.", {"audio_ai": 0.10}),
        ]
        file_meta = {
            "filename": "interview-camera.mp4",
            "sha256": hashlib.sha256(b"video_auth").hexdigest(),
            "size_bytes": 3_180_000,
            "duration_sec": 8.0,
            "resolution": "1920x1080",
            "signal_quality": "GOOD",
            "quality_notes": "1080p MP4 with clear frontal face & synchronized audio.",
        }
        loc = {
            "text_spans": [],
            "image_overlays": {},
            "video_timeline": [
                {"track": "visual", "start_sec": 0.0, "end_sec": 8.0, "category": "human", "wall_code": "VID_RPPG_PULSE", "label": "Natural Visual Capture"},
                {"track": "audio", "start_sec": 0.0, "end_sec": 8.0, "category": "human", "wall_code": "AUD_SSL_AASIST", "label": "Authentic Voice Track"},
                {"track": "lipsync", "start_sec": 0.0, "end_sec": 8.0, "category": "human", "wall_code": "VID_LIP_SYNC", "label": "Viseme Sync Aligned"},
            ],
            "audio_segments": [],
        }
        packet = ForensicEvidencePacket(scan_id, "video", "standard", file_meta, [WallResult(**w) for w in walls], loc)
        res = build_mock_agent_chain(packet, force_verdict_code="AUTHENTIC")
        return build_scan_report(
            scan_id=scan_id, status="completed", modality="video", mode="standard",
            created_at=now, processing_ms=2890, file_meta=file_meta, verdict=res["verdict"],
            agent_chain=res["agent_chain"], localization=loc, walls=walls,
            recommendations=["Preserve original camera recording alongside hash certificate."],
            findings={"metadata": {"container_valid": True, "container_boxes_count": 5, "sampled_frame_count": 8, "duration_sec": 8.0, "resolution": "1920x1080"}, "frame_analysis": {"status": "No strong indicators", "sampled_count": 8}, "audio_track_analysis": {"available": True, "status": "No strong clone indicators"}, "lip_sync_analysis": {"supported": True, "status": "Aligned (+12 ms)"}, "timeline_evidence": loc["video_timeline"]},
        )

    # Default 'text' scenario
    walls = [
        WallResult(
            spec.wall_id, spec.code, spec.name, spec.category, spec.tier,
            "SKIPPED" if spec.wall_id in (9,) else "CLEARED",
            None if spec.wall_id == 9 else 0.11,
            0.0 if spec.wall_id == 9 else 0.82,
            plain_english="Clean human-written stylistic profile." if spec.wall_id != 9 else "Watermark check skipped for short passage.",
        ).to_dict()
        for spec in modality_walls("text")
    ]
    file_meta = {
        "filename": "newsroom-note.txt",
        "sha256": hashlib.sha256(b"text_auth").hexdigest(),
        "size_bytes": 620,
        "word_count": 96,
        "signal_quality": "GOOD",
        "quality_notes": "English prose meets 80+ word statistical threshold.",
    }
    packet = ForensicEvidencePacket(scan_id, "text", "standard", file_meta, [WallResult(**w) for w in walls])
    res = build_mock_agent_chain(packet, force_verdict_code="AUTHENTIC")
    return build_scan_report(
        scan_id=scan_id, status="completed", modality="text", mode="standard",
        created_at=now, processing_ms=1120, file_meta=file_meta, verdict=res["verdict"],
        agent_chain=res["agent_chain"], localization=None, walls=walls,
        recommendations=["Retain original draft revision history if independent audit is needed."],
        findings={"readability": {"word_count": 96, "sentence_count": 4, "avg_words_per_sentence": 24.0, "lexical_diversity": 0.88}},
    )
