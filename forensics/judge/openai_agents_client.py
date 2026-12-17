"""Live OpenAI Agents Platform (OpenAI-Beta: agents=v1) async + sync client.

Enforces:
- No hosted sandboxes: always passes environment={"type": "none"}.
- Never sends raw media: only compact ForensicEvidencePacket / debate JSON.
- Streams OpenAI Agents SSE events (stream=True) to extract the assistant
  message text/JSON, real sess_... session ID, and token usage.
- Explicit provenance: returns execution_source ("LIVE_OPENAI_AGENT" or "MOCK"),
  openai_agent_id, openai_session_id (sess_...), tokens_used, and latency_ms.
- No silent fake fallback when MOCK_AGENTS=false.
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import time
from typing import Any, Dict, List, Optional

import httpx
import openai

AGENT_IDS: Dict[str, str] = {
    "TITAN": "agent_6b170daf55008191ba22be9bb787e6e3",
    "MARS": "agent_6b170ea93d8c8191b5f55ccaebfc4cb6",
    "JUPITER": "agent_6b170ef970d0819181a0c626438c7c3b",
    "ORION": "agent_6b170f3240608191bbdb4b73b4072382",
    "ALEXANDER": "agent_6b1878e105b481919163d5faa1eec89c",
}


class OpenAIAgentError(RuntimeError):
    """Raised when live OpenAI Agents invocation fails while MOCK_AGENTS=false."""

    def __init__(self, message: str, *, error_code: str = "AGENTS_API_ERROR"):
        super().__init__(message)
        self.error_code = error_code


def is_mock_mode() -> bool:
    return os.getenv("MOCK_AGENTS", "true").strip().lower() == "true"


def get_agent_id(agent_name: str) -> str:
    key = agent_name.strip().upper()
    env_val = os.getenv(f"OPENAI_AGENT_{key}_ID", "").strip()
    if env_val:
        return env_val
    if key in AGENT_IDS:
        return AGENT_IDS[key]
    raise OpenAIAgentError(f"Unknown True Scan agent '{agent_name}'.", error_code="UNKNOWN_AGENT")


def _require_live_api_key() -> str:
    key = os.getenv("OPENAI_API_KEY", "").strip()
    if not key or key.startswith("sk-your-"):
        raise OpenAIAgentError(
            "OPENAI_API_KEY is missing or placeholder while MOCK_AGENTS=false. "
            "Set a valid OpenAI project API key in .env or set MOCK_AGENTS=true for local UI testing.",
            error_code="OPENAI_AUTH_ERROR",
        )
    return key


def _extract_json_block(text: str) -> Optional[Dict[str, Any]]:
    if not text:
        return None
    stripped = text.strip()
    try:
        obj = json.loads(stripped)
        if isinstance(obj, dict):
            return obj
    except Exception:
        pass
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", stripped, re.DOTALL)
    if fence:
        try:
            obj = json.loads(fence.group(1))
            if isinstance(obj, dict):
                return obj
        except Exception:
            pass
    start, end = stripped.find("{"), stripped.rfind("}")
    if start != -1 and end > start:
        try:
            obj = json.loads(stripped[start : end + 1])
            if isinstance(obj, dict):
                return obj
        except Exception:
            pass
    return None


def _extract_tokens_dict(usage: Any) -> Optional[int]:
    if usage is None:
        return None
    if isinstance(usage, dict):
        tot = usage.get("total_tokens")
        if tot is not None:
            return int(tot)
        inp = usage.get("input_tokens") or 0
        out = usage.get("output_tokens") or 0
        return int(inp + out) if (inp or out) else None
    tot = getattr(usage, "total_tokens", None)
    if tot is not None:
        return int(tot)
    inp = getattr(usage, "input_tokens", 0) or 0
    out = getattr(usage, "output_tokens", 0) or 0
    return int(inp + out) if (inp or out) else None


def _classify_http_error(status_code: int, body: str) -> str:
    low = body.lower()
    if status_code == 401 or status_code == 403 or "invalid_api_key" in low:
        return "OPENAI_AUTH_ERROR"
    if status_code == 429 or "insufficient_quota" in low or "rate_limit" in low:
        return "OPENAI_QUOTA_ERROR"
    return f"AGENTS_API_{status_code}"


def _consume_event_dict(ev_type: str, ev: Dict[str, Any], state: Dict[str, Any]) -> None:
    if not state["session_id"]:
        state["session_id"] = (
            ev.get("session_id")
            or (ev.get("session") or {}).get("id")
            or ""
        )

    if ev_type == "agent.session.turn.output_text.delta":
        delta = ev.get("delta")
        if isinstance(delta, str):
            state["deltas"].append(delta)
    elif ev_type == "agent.session.turn.output_text.done":
        txt = ev.get("text")
        if isinstance(txt, str) and txt.strip():
            state["final_text"] = txt
    elif ev_type == "agent.session.turn.content_part.done":
        part = ev.get("part") or {}
        if isinstance(part, dict) and isinstance(part.get("text"), str) and part["text"].strip():
            state["final_text"] = part["text"]
    elif ev_type == "agent.session.turn.item.done":
        item = ev.get("item") or {}
        if isinstance(item, dict) and item.get("role") == "assistant":
            for part in (item.get("content") or []):
                if isinstance(part, dict) and isinstance(part.get("text"), str) and part["text"].strip():
                    state["final_text"] = part["text"]
    elif ev_type in ("agent.session.turn.completed", "agent.session.idle"):
        turn = ev.get("turn") or {}
        sess = ev.get("session") or {}
        tok = _extract_tokens_dict(turn.get("usage") or sess.get("usage") or ev.get("usage"))
        if tok is not None:
            state["tokens_used"] = tok
        err = sess.get("error") or turn.get("error") or ev.get("error")
        if err:
            raise OpenAIAgentError(f"OpenAI Agent session error: {err}", error_code="AGENTS_SESSION_ERROR")
    elif ev_type in ("error", "agent.session.failed", "agent.session.turn.failed"):
        err = ev.get("error") or ev.get("message") or ev
        raise OpenAIAgentError(f"OpenAI Agent stream failure: {err}", error_code="AGENTS_STREAM_ERROR")


async def invoke_agent_async(
    agent_name: str,
    prompt_payload: Dict[str, Any],
    *,
    timeout_sec: float = 180.0,
) -> Dict[str, Any]:
    """Invoke a configured OpenAI Platform Agent via /v1/agents/sessions (stream=True, no sandbox)."""
    agent_id = get_agent_id(agent_name)
    api_key = _require_live_api_key()
    compact_input = json.dumps(prompt_payload, ensure_ascii=False, separators=(",", ":"))
    started = time.monotonic()
    state: Dict[str, Any] = {"session_id": "", "deltas": [], "final_text": "", "tokens_used": None}

    try:
        client = openai.AsyncOpenAI(api_key=api_key, timeout=timeout_sec)
        if hasattr(getattr(client, "beta", None), "agents") and hasattr(client.beta.agents, "sessions"):
            stream = await client.beta.agents.sessions.create(
                agent_id=agent_id,
                environment={"type": "none"},
                input=compact_input,
                stream=True,
                timeout=timeout_sec,
            )
            async for ev in stream:
                ev_type = getattr(ev, "type", "") or ""
                ev_dict = ev.model_dump() if hasattr(ev, "model_dump") else (ev if isinstance(ev, dict) else {})
                _consume_event_dict(ev_type, ev_dict, state)
        else:
            async with httpx.AsyncClient(timeout=timeout_sec) as http:
                async with http.stream(
                    "POST",
                    "https://api.openai.com/v1/agents/sessions",
                    headers={
                        "Authorization": f"Bearer {api_key}",
                        "Content-Type": "application/json",
                        "OpenAI-Beta": "agents=v1",
                    },
                    json={
                        "agent_id": agent_id,
                        "environment": {"type": "none"},
                        "input": compact_input,
                        "stream": True,
                    },
                ) as resp:
                    if resp.status_code >= 400:
                        raw_err = (await resp.aread()).decode("utf-8", errors="replace")
                        raise OpenAIAgentError(
                            f"OpenAI Agents HTTP {resp.status_code} for {agent_name}: {raw_err[:400]}",
                            error_code=_classify_http_error(resp.status_code, raw_err),
                        )
                    cur_event = ""
                    async for line in resp.aiter_lines():
                        if not line:
                            continue
                        if line.startswith("event:"):
                            cur_event = line.split(":", 1)[1].strip()
                        elif line.startswith("data:"):
                            raw_data = line.split(":", 1)[1].strip()
                            if raw_data == "[DONE]":
                                break
                            try:
                                ev_dict = json.loads(raw_data)
                            except Exception:
                                continue
                            _consume_event_dict(ev_dict.get("type") or cur_event, ev_dict, state)
    except OpenAIAgentError:
        raise
    except openai.AuthenticationError as exc:
        raise OpenAIAgentError(f"OpenAI authentication failed: {exc}", error_code="OPENAI_AUTH_ERROR") from exc
    except openai.RateLimitError as exc:
        raise OpenAIAgentError(f"OpenAI quota or rate limit exceeded: {exc}", error_code="OPENAI_QUOTA_ERROR") from exc
    except openai.APIStatusError as exc:
        raise OpenAIAgentError(
            f"OpenAI Agents HTTP {exc.status_code} for {agent_name}: {exc.message}",
            error_code=_classify_http_error(exc.status_code, str(exc.message)),
        ) from exc
    except Exception as exc:
        raise OpenAIAgentError(
            f"Live OpenAI Agent {agent_name} ({agent_id}) failed: {exc}",
            error_code="AGENTS_API_ERROR",
        ) from exc

    raw_text = state["final_text"] or "".join(state["deltas"]).strip()
    if not raw_text:
        raise OpenAIAgentError(
            f"OpenAI Agent {agent_name} ({state['session_id'] or agent_id}) completed without assistant output.",
            error_code="AGENTS_EMPTY_OUTPUT",
        )

    latency_ms = round((time.monotonic() - started) * 1000)
    parsed = _extract_json_block(raw_text)
    return {
        "agent": agent_name.upper(),
        "execution_source": "LIVE_OPENAI_AGENT",
        "openai_agent_id": agent_id,
        "openai_session_id": state["session_id"],
        "tokens_used": state["tokens_used"],
        "latency_ms": latency_ms,
        "raw_text": raw_text,
        "parsed": parsed,
    }


def invoke_agent(
    agent_name: str,
    prompt_payload: Dict[str, Any],
    *,
    timeout_sec: float = 180.0,
) -> Dict[str, Any]:
    """Synchronous wrapper around invoke_agent_async for Flask worker threads."""
    return asyncio.run(invoke_agent_async(agent_name, prompt_payload, timeout_sec=timeout_sec))


async def run_parallel_agents(
    agent_prompts: Dict[str, Dict[str, Any]],
    *,
    timeout_sec: float = 180.0,
) -> Dict[str, Dict[str, Any]]:
    """Invoke multiple OpenAI Platform Agents concurrently via asyncio.gather."""
    names = list(agent_prompts.keys())
    results = await asyncio.gather(
        *(invoke_agent_async(name, agent_prompts[name], timeout_sec=timeout_sec) for name in names)
    )
    return dict(zip(names, results))
