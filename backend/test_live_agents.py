"""CLI verification script for Live OpenAI Agents Platform (v1) integration.

Usage:
    python backend/test_live_agents.py

Sends 1 compact ForensicEvidencePacket JSON payload to TITAN
(agent_6b170daf55008191ba22be9bb787e6e3) and ALEXANDER
(agent_6b1878e105b481919163d5faa1eec89c) using environment={"type": "none"}
(no hosted sandbox), printing the returned openai_session_id and parsed JSON verdict.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

load_dotenv(ROOT / ".env")

from forensics.judge.openai_agents_client import (  # noqa: E402
    AGENT_IDS,
    OpenAIAgentError,
    get_agent_id,
    invoke_agent,
)


SAMPLE_TINY_PACKET = {
    "scan_id": "live_smoke_001",
    "modality": "text",
    "mode": "standard",
    "file_meta": {"word_count": 92, "signal_quality": "PRISTINE"},
    "walls": [
        {
            "wall_id": 1,
            "code": "TXT_TOKEN_CURVATURE",
            "status": "CLEARED",
            "ai_probability": 0.14,
            "reliability_weight": 0.9,
            "plain_english": "Natural token entropy variation observed.",
        },
        {
            "wall_id": 8,
            "code": "TXT_UNICODE_TRAP",
            "status": "CLEARED",
            "ai_probability": 0.0,
            "reliability_weight": 1.0,
            "plain_english": "No invisible zero-width or homoglyph characters detected.",
        },
    ],
    "instructions": (
        "Respond ONLY with valid JSON: "
        '{"verdict_code":"AUTHENTIC|AI_GENERATED|HUMANIZED_AI|HYBRID|LOW_SIGNAL_UNVERIFIABLE",'
        '"confidence_pct":number,"headline":string,"why_verdict_reasons":[string],"argument":string}'
    ),
}


def main() -> int:
    print("Configured OpenAI Agent IDs:")
    for name in ("TITAN", "MARS", "JUPITER", "ORION", "ALEXANDER"):
        aid = get_agent_id(name)
        assert aid == AGENT_IDS[name], f"Mismatch for {name}: {aid} != {AGENT_IDS[name]}"
        print(f"  - {name}: {aid}")

    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    if not api_key or api_key.startswith("sk-your-"):
        print("\n[DIAGNOSTIC] OPENAI_API_KEY is not set in .env.")
        print("Verifying strict no-silent-mock error behavior when OPENAI_API_KEY is missing...")
        try:
            invoke_agent("TITAN", SAMPLE_TINY_PACKET)
        except OpenAIAgentError as exc:
            print(f"PASS: Refused silent mock fallback cleanly -> {exc}")
            print("To execute live OpenAI sessions, add your real OPENAI_API_KEY to .env and re-run:")
            print("  f:\\true-scan\\.venv\\Scripts\\python.exe backend\\test_live_agents.py")
            return 0
        raise AssertionError("Expected OpenAIAgentError when OPENAI_API_KEY is missing")

    print("\n[1/2] Invoking live OpenAI Agent TITAN...")
    titan_res = invoke_agent("TITAN", SAMPLE_TINY_PACKET)
    print(json.dumps({
        "agent": titan_res["agent"],
        "execution_source": titan_res["execution_source"],
        "openai_agent_id": titan_res["openai_agent_id"],
        "openai_session_id": titan_res["openai_session_id"],
        "tokens_used": titan_res["tokens_used"],
        "latency_ms": titan_res["latency_ms"],
        "parsed_verdict": titan_res["parsed"],
    }, indent=2))

    print("\n[2/2] Invoking live OpenAI Agent ALEXANDER...")
    alex_payload = {
        **SAMPLE_TINY_PACKET,
        "mode": "swarm",
        "round_1_positions": {"TITAN": titan_res.get("parsed") or titan_res.get("raw_text")},
    }
    alex_res = invoke_agent("ALEXANDER", alex_payload)
    print(json.dumps({
        "agent": alex_res["agent"],
        "execution_source": alex_res["execution_source"],
        "openai_agent_id": alex_res["openai_agent_id"],
        "openai_session_id": alex_res["openai_session_id"],
        "tokens_used": alex_res["tokens_used"],
        "latency_ms": alex_res["latency_ms"],
        "parsed_verdict": alex_res["parsed"],
    }, indent=2))
    print("\nPASS: Live OpenAI Agents v1 smoke test succeeded.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
