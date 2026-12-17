import json
import logging
import subprocess
import sys
import time
from pathlib import Path

from PIL import Image

_REPO_ROOT = str(Path(__file__).resolve().parents[1])
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from forensics.base import ForensicEvidencePacket, WallResult  # noqa: E402
from forensics.extractors import assess_intake, extract_all_walls  # noqa: E402
from forensics.judge.orchestrator import run_agent_orchestration  # noqa: E402


CATALOG = json.loads(Path(__file__).with_name("walls.json").read_text(encoding="utf-8-sig"))
Image.MAX_IMAGE_PIXELS = 16_000_000
DISCLAIMER = "Assistive verification only. Independently corroborate any consequential finding."
MODALITIES = ("text", "image", "video", "audio")
SCAN_BUDGET_SECONDS = 240
DEADLINE_HEADLINE = "The scan reached its time limit before it could reach a verdict."
NO_MODEL_HEADLINE = "The local detector could not complete a check for this submission."


def make_walls(modality):
    return [
        {
            "wall_id": item["id"],
            "code": item["code"],
            "name": item["code"].split("_", 1)[-1].replace("_", " ").title(),
            "modality": item["modality"],
            "status": "SKIPPED",
            "ai_probability": None,
            "reliability_weight": 0,
            "plain_english": "Detector unavailable in this installation."
            if item["modality"] in (modality, "all")
            else "Applies to a different media type.",
            "technical_metrics": {},
            "evidence_artifacts": {},
        }
        for item in CATALOG
    ]


def identify(data):
    if data.startswith((b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff")) or (data.startswith(b"RIFF") and data[8:12] == b"WEBP"):
        return "image"
    if data[4:8] == b"ftyp":
        return "video"
    if data.startswith(b"ID3") or (data.startswith(b"RIFF") and data[8:12] == b"WAVE") or (len(data) > 2 and data[0] == 255 and data[1] & 0xE6 == 0xE2):
        return "audio"
    return None


def inconclusive(headline):
    return {"code": "LOW_SIGNAL_UNVERIFIABLE", "headline": headline}


def run_detector(modality, data, mode, deadline):
    remaining = deadline - time.monotonic() - 3
    if remaining <= 0:
        return inconclusive(DEADLINE_HEADLINE), []
    command = [sys.executable, str(Path(__file__).with_name("detector_worker.py")), modality, mode]
    try:
        worker = subprocess.run(
            command,
            input=data,
            capture_output=True,
            check=True,
            timeout=remaining,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        response = json.loads(worker.stdout)
        return response["verdict"], response["detections"]
    except subprocess.TimeoutExpired:
        return inconclusive(DEADLINE_HEADLINE), []
    except (subprocess.CalledProcessError, OSError, ValueError, KeyError) as exc:
        logging.getLogger(__name__).warning("Local detector failed for %s: %s", modality, type(exc).__name__)
        return inconclusive(NO_MODEL_HEADLINE), []


def run_scan(modality, data, name, started, progress, mode, emit=None, scan_id="scn_live", selected_agent="TITAN", credits_used=5):
    progress("preparing")
    walls = make_walls(modality)
    localization = {"text_spans": [], "image_overlays": {}, "video_timeline": [], "audio_segments": []}
    deadline = started + SCAN_BUDGET_SECONDS
    phase_start = time.monotonic()
    norm_mode = "swarm" if mode in ("swarm", "deep_swarm") else "standard"
    chosen_agent = str(selected_agent or "TITAN").upper()
    detector_mode = "deep_swarm" if (norm_mode == "swarm" or chosen_agent == "ORION") else "standard"

    progress("tier0_deterministic")
    meta = assess_intake(modality, data, name)
    if emit:
        emit("intake_complete", {
            "scan_id": scan_id,
            "modality": modality,
            "mode": norm_mode,
            "selected_agent": None if norm_mode == "swarm" else chosen_agent,
            "credits_used": credits_used,
            "sha256": meta.get("sha256"),
            "size_bytes": meta.get("size_bytes"),
            "mime_type": meta.get("mime_type"),
            "signal_quality": meta.get("signal_quality"),
            "quality_notes": meta.get("quality_notes"),
            "dimensions": {
                k: meta[k]
                for k in ("word_count", "width", "height", "resolution", "duration_sec", "sample_rate_hz", "channels", "fps", "codec", "jpeg_quality_est")
                if k in meta
            },
        })

    progress("tier1_forensic_walls")
    if emit:
        emit("decomposition_step", {"step": 10, "label": f"Starting {modality} forensic signal checks…", "progress_pct": 10})

    verdict_det, detections = run_detector(modality, data, detector_mode, deadline)
    detector_scores = []
    for det in detections:
        scores = (det.get("metrics") or {}).get("model_scores")
        if isinstance(scores, list):
            detector_scores.extend(float(s) for s in scores)

    def _onnx_audio_scores(wav_bytes):
        _v, d_list = run_detector("audio", wav_bytes, "standard", deadline)
        out = []
        for item in d_list:
            sc = (item.get("metrics") or {}).get("model_scores")
            if isinstance(sc, list):
                out.extend(float(x) for x in sc)
        return out

    mod_walls, localization, osint_candidates = extract_all_walls(
        modality,
        data,
        meta,
        detector_mode,
        detector_scores,
        verdict_det,
        onnx_audio_fn=_onnx_audio_scores if modality == "video" else None,
        emit=emit,
    )

    for mw in mod_walls:
        wid = mw["wall_id"]
        if 1 <= wid <= len(walls):
            walls[wid - 1] = {**walls[wid - 1], **mw}

    progress("tier2_agent_ladder")
    if emit:
        emit("decomposition_step", {
            "step": 95,
            "label": "Running 4-Agent Swarm Debate & Alexander Judge…" if norm_mode == "swarm" else f"Delivering packet to Agent {chosen_agent}…",
            "progress_pct": 95,
        })

    packet_meta = {**meta, "text_excerpt": data[:1400]} if (modality == "text" and isinstance(data, str)) else meta
    packet = ForensicEvidencePacket(
        scan_id=scan_id,
        modality=modality,
        mode=norm_mode,
        file_meta=packet_meta,
        walls=[WallResult(**w) for w in mod_walls],
        localization=localization,
        osint_candidates=osint_candidates,
        selected_agent=None if norm_mode == "swarm" else chosen_agent,
    )
    ladder = run_agent_orchestration(packet, selected_agent=chosen_agent, emit=emit)
    verdict_obj = ladder["verdict"]
    agent_chain = ladder["agent_chain"]
    debate_transcript = ladder.get("debate_transcript") or []
    agent_rulings = ladder.get("agent_rulings") or []

    # Populate internal Wall 41 entry cleanly (never exposed verbatim outside /admin)
    walls[40]["status"] = "CLEARED" if verdict_obj["code"] == "AUTHENTIC" else "TRIGGERED"
    walls[40]["plain_english"] = verdict_obj.get("headline") or "Verification completed."
    progress("finalizing")

    return {
        "file_meta": meta,
        "walls": walls,
        "localization": localization,
        "osint_candidates": osint_candidates,
        "selected_agent": None if norm_mode == "swarm" else chosen_agent,
        "credits_used": credits_used,
        "debate_transcript": debate_transcript,
        "agent_rulings": agent_rulings,
        "processing_ms": round((time.monotonic() - phase_start) * 1000),
        "verdict": verdict_obj,
        "agent_chain": agent_chain,
        "wall_41_debate": {"judge_reasoning": verdict_obj.get("headline")},
    }
