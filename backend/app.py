import hmac
import json
import os
import re
import secrets
import sqlite3
import sys
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from threading import BoundedSemaphore, Condition, Lock

from dotenv import load_dotenv
from flask import Flask, Response, g, jsonify, request, stream_with_context

BACKEND_DIR = Path(__file__).resolve().parent
ROOT = BACKEND_DIR.parent
for p in (str(BACKEND_DIR), str(ROOT)):
    if p not in sys.path:
        sys.path.insert(0, p)

from engine import MODALITIES, identify, run_scan
from forensics.fixtures import milestone1_fixture
from forensics.judge.openai_agents_client import OpenAIAgentError
from presenter import sanitize_report_for_user, sanitize_summary


load_dotenv(ROOT / ".env")
app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 150 * 1024 * 1024 + 262_144
MAX_FILE_BYTES = {
    "image": 10 * 1024 * 1024,
    "audio": 10 * 1024 * 1024,
    "video": 150 * 1024 * 1024,
}
MAX_FILE_LABELS = {"image": "10 MB", "audio": "10 MB", "video": "150 MB"}
demo = os.getenv("TRUESCAN_DEMO", "0") == "1"
gac = os.getenv("GOOGLE_APPLICATION_CREDENTIALS")
if gac and not Path(gac).exists():
    os.environ.pop("GOOGLE_APPLICATION_CREDENTIALS", None)

project = os.getenv("FIREBASE_PROJECT_ID")
firebase = None
if project:
    import firebase_admin
    from firebase_admin import auth, firestore

    firebase = firebase_admin.initialize_app(options={"projectId": project})
cloud = None
if firebase and os.getenv("TRUESCAN_STORE") == "firestore":
    try:
        cloud = firestore.client(app=firebase)
    except Exception:
        cloud = None
if os.getenv("TRUESCAN_STORE") == "firestore" and cloud is None and not os.getenv("VERCEL"):
    raise RuntimeError("Configure FIREBASE_PROJECT_ID and Application Default Credentials for Firestore.")
data_folder = Path("/tmp/.truescan") if os.getenv("VERCEL") else (ROOT / ".truescan")
data_folder.mkdir(parents=True, exist_ok=True)
db_path = data_folder / "reports.sqlite3"
executor = ThreadPoolExecutor(max_workers=2)
capacity = BoundedSemaphore(4)

_BUS_LOCK = Lock()
_STREAM_BUS = {}


def _get_stream_channel(scan_id, create=True):
    with _BUS_LOCK:
        # Prune stale finished channels older than 15 minutes
        cutoff = time.monotonic() - 900
        stale = [k for k, v in _STREAM_BUS.items() if v["done"] and v["updated"] < cutoff]
        for k in stale:
            _STREAM_BUS.pop(k, None)
        ch = _STREAM_BUS.get(scan_id)
        if ch is None and create:
            ch = {"events": [], "done": False, "cond": Condition(), "updated": time.monotonic()}
            _STREAM_BUS[scan_id] = ch
        return ch


def _push_stream_event(scan_id, event_name, payload, done=False):
    ch = _get_stream_channel(scan_id, create=True)
    with ch["cond"]:
        ch["events"].append((event_name, payload))
        if done:
            ch["done"] = True
        ch["updated"] = time.monotonic()
        ch["cond"].notify_all()


def db():
    connection = sqlite3.connect(db_path, isolation_level=None)
    connection.execute("CREATE TABLE IF NOT EXISTS scans (owner TEXT, id TEXT, body TEXT, PRIMARY KEY (owner, id))")
    connection.execute("CREATE TABLE IF NOT EXISTS credits (day TEXT PRIMARY KEY, calls INTEGER)")
    connection.execute("CREATE TABLE IF NOT EXISTS shares (token TEXT PRIMARY KEY, owner TEXT, scan_id TEXT, body TEXT, created_at TEXT)")
    return connection


def collection(owner):
    return cloud.collection("users").document(owner).collection("scans")


def save(owner, report):
    if cloud and not owner.startswith("demo-"):
        collection(owner).document(report["scan_id"]).set(report)
    else:
        with db() as connection:
            connection.execute("INSERT OR REPLACE INTO scans VALUES (?,?,?)", (owner, report["scan_id"], json.dumps(report)))


def load(owner, scan_id):
    if cloud and not owner.startswith("demo-"):
        return collection(owner).document(scan_id).get().to_dict()
    with db() as connection:
        row = connection.execute("SELECT body FROM scans WHERE owner=? AND id=?", (owner, scan_id)).fetchone()
    return json.loads(row[0]) if row else None


def spend_credit():
    cap = int(os.getenv("TRUESCAN_DEEP_DAILY_CAP", "0"))
    if cap <= 0:
        return False
    day = datetime.now(timezone.utc).date().isoformat()
    if cloud:
        transaction = cloud.transaction()
        ledger = cloud.collection("internal_scan_budgets").document(day)

        @firestore.transactional
        def reserve(tx):
            used = (ledger.get(transaction=tx).to_dict() or {}).get("calls", 0)
            if used >= cap:
                return False
            tx.set(ledger, {"calls": used + 1})
            return True

        return reserve(transaction)
    with db() as connection:
        result = connection.execute(
            "INSERT INTO credits VALUES (?,1) ON CONFLICT(day) DO UPDATE SET calls=calls+1 WHERE calls<?",
            (day, cap),
        )
        return result.rowcount == 1


@app.before_request
def authenticate_request():
    if request.path.startswith("/api/v1/shared/") or request.path.startswith("/api/v1/reports/public/"):
        return
    g.claims = {}
    token = request.headers.get("Authorization", "")
    if token.startswith("Bearer ") and (firebase or project):
        id_token_str = token[7:]
        decoded = None
        try:
            if firebase and not os.getenv("VERCEL"):
                decoded = auth.verify_id_token(id_token_str, app=firebase)
        except Exception as exc:
            if "DefaultCredentialsError" not in type(exc).__name__:
                return {"error": "Your session has expired. Sign in again."}, 401
        if decoded is None:
            try:
                from google.auth.transport import requests as google_requests
                from google.oauth2 import id_token as google_id_token

                decoded = google_id_token.verify_firebase_token(
                    id_token_str, google_requests.Request(), audience=project
                )
            except Exception:
                return {"error": "Your session has expired. Sign in again."}, 401
        uid = decoded.get("uid") or decoded.get("user_id") or decoded.get("sub")
        if not uid:
            return {"error": "Your session has expired. Sign in again."}, 401
        g.owner = uid
        g.claims = decoded
        return
    local_key = request.headers.get("X-TrueScan-Demo", "")
    if (demo or not firebase) and request.remote_addr in ("127.0.0.1", "::1") and re.fullmatch(r"[a-f0-9-]{36}", local_key):
        g.owner = "demo-" + local_key
        return
    return {"error": "Sign in to access the scan service."}, 401


def is_admin_request():
    claims = getattr(g, "claims", {}) or {}
    if claims.get("admin") is True or claims.get("role") == "admin":
        return True
    admin_uids = {u.strip() for u in os.getenv("TRUESCAN_ADMIN_UIDS", "").split(",") if u.strip()}
    if getattr(g, "owner", None) in admin_uids:
        return True
    configured_token = os.getenv("TRUESCAN_ADMIN_TOKEN", "")
    supplied_token = request.headers.get("X-TrueScan-Admin", "")
    if configured_token and request.remote_addr in ("127.0.0.1", "::1") and hmac.compare_digest(supplied_token, configured_token):
        return True
    return False


@app.errorhandler(413)
def too_large(_error):
    return {"error": "Upload exceeds maximum size (10 MB for image/audio, 150 MB for video)."}, 413


AGENT_CREDITS = {"TITAN": 5, "MARS": 10, "JUPITER": 15, "ORION": 20, "SWARM": 30}


@app.post("/api/v1/scans")
def queue():
    if request.is_json:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict) or not isinstance(payload.get("text"), str):
            return {"error": "Enter text to inspect."}, 400
        raw_text = payload["text"]
        mode = payload.get("mode", "standard")
        mode_norm = "swarm" if mode in ("swarm", "deep_swarm") else mode
        max_chars = 200_000 if mode_norm == "swarm" else 100_000
        if not raw_text.strip():
            return {"error": "Enter nonempty text to inspect."}, 400
        if len(raw_text) > max_chars:
            return {"error": f"Text limit is {max_chars:,} characters for {mode_norm} mode."}, 400
        try:
            data = raw_text.encode("utf-8")
        except UnicodeError:
            return {"error": "Text must be valid UTF-8."}, 400
        modality, name = "text", "Text submission"
        selected_agent = payload.get("selected_agent")
    else:
        upload = request.files.get("file")
        expected = request.form.get("modality")
        mode = request.form.get("mode", "standard")
        selected_agent = request.form.get("selected_agent")
        if not upload or expected not in MODALITIES or expected == "text":
            return {"error": "Choose a file and matching media type."}, 400
        limit_bytes = MAX_FILE_BYTES[expected]
        data = upload.stream.read(limit_bytes + 1)
        if len(data) > limit_bytes:
            return {"error": f"{expected.capitalize()} upload limit is {MAX_FILE_LABELS[expected]}."}, 413
        modality = identify(data)
        if modality != expected:
            return {"error": "File format does not match the selected media type."}, 400
        name = upload.filename.replace("\\", "/").rsplit("/", 1)[-1][:120]

    if mode == "deep_swarm":
        mode = "swarm"
    if mode not in ("standard", "swarm"):
        return {"error": "Invalid scan mode."}, 400

    if mode == "standard":
        chosen_agent = str(selected_agent or "TITAN").strip().upper()
        if chosen_agent not in ("TITAN", "MARS", "JUPITER", "ORION"):
            return {"error": "Select a valid agent (TITAN, MARS, JUPITER, or ORION)."}, 400
        credits_used = AGENT_CREDITS[chosen_agent]
    else:
        chosen_agent = None
        credits_used = AGENT_CREDITS["SWARM"]

    if not capacity.acquire(blocking=False):
        return {"error": "The scan queue is full. Try again shortly."}, 429
    report = {
        "scan_id": uuid.uuid4().hex,
        "status": "queued",
        "created_at": datetime.now(timezone.utc).isoformat(),
        "modality": modality,
        "mode": mode,
        "selected_agent": chosen_agent,
        "credits_used": credits_used,
        "file_meta": {"filename": name},
    }
    try:
        save(g.owner, report)
        if os.getenv("VERCEL"):
            process(g.owner, report, data, name, time.monotonic())
            out = sanitize_report_for_user(report, include_owner=True)
            return out, (500 if report.get("status") == "failed" else 200)
        executor.submit(process, g.owner, dict(report), data, name, time.monotonic())
    except Exception:
        capacity.release()
        raise
    out = sanitize_report_for_user(report, include_owner=True)
    out["status"] = "queued"
    return out, 202


def process(owner, report, data, name, started):
    scan_id = report["scan_id"]

    def progress(status):
        report["status"] = status
        save(owner, report)

    def emit(event_name, payload):
        _push_stream_event(scan_id, event_name, payload, done=False)

    try:
        result = run_scan(
            report["modality"],
            data,
            name,
            started,
            progress,
            report["mode"],
            emit=emit,
            scan_id=scan_id,
            selected_agent=report.get("selected_agent") or "TITAN",
            credits_used=report.get("credits_used") or 5,
        )
        report.update(result)
        progress("completed")
        final_clean = sanitize_report_for_user(report, include_owner=True)
        _push_stream_event(scan_id, "completed", final_clean, done=True)
    except ValueError as exc:
        report["error"] = str(exc)
        report["error_code"] = "VALIDATION_ERROR"
        progress("failed")
        _push_stream_event(scan_id, "failed", {"error": str(exc), "error_code": "VALIDATION_ERROR"}, done=True)
    except OpenAIAgentError as exc:
        app.logger.exception("Live OpenAI Agents call failed (%s)", exc.error_code)
        safe_msg = re.sub(r"sk-[A-Za-z0-9_-]{8,}", "sk-***", str(exc))
        report["error"] = f"{exc.error_code}: {safe_msg}"
        report["error_code"] = exc.error_code
        progress("failed")
        _push_stream_event(scan_id, "failed", {"error": report["error"], "error_code": exc.error_code}, done=True)
    except Exception as exc:
        app.logger.exception("Scan job failed")
        safe_msg = re.sub(r"sk-[A-Za-z0-9_-]{8,}", "sk-***", str(exc))
        report["error"] = f"SCAN_EXECUTION_ERROR: {type(exc).__name__}: {safe_msg}"
        report["error_code"] = "SCAN_EXECUTION_ERROR"
        progress("failed")
        _push_stream_event(scan_id, "failed", {"error": report["error"], "error_code": "SCAN_EXECUTION_ERROR"}, done=True)
    finally:
        capacity.release()


@app.get("/api/v1/scans/<scan_id>")
def scan(scan_id):
    report = load(g.owner, scan_id)
    if not report:
        return {"error": "Report not found."}, 404
    return sanitize_summary(report) if request.args.get("view") == "summary" else sanitize_report_for_user(report, include_owner=True)


@app.get("/api/v1/scans")
def history():
    if cloud and not g.owner.startswith("demo-"):
        scans = [item.to_dict() for item in collection(g.owner).order_by("created_at", direction="DESCENDING").limit(50).stream()]
    else:
        with db() as connection:
            scans = [json.loads(row[0]) for row in connection.execute("SELECT body FROM scans WHERE owner=? ORDER BY rowid DESC LIMIT 50", (g.owner,))]
    if request.args.get("view") == "summary":
        scans = [sanitize_summary(report) for report in scans]
    else:
        scans = [sanitize_report_for_user(report, include_owner=True) for report in scans]
    return jsonify(scans)


@app.post("/api/v1/scans/<scan_id>/share")
def share_scan(scan_id):
    report = load(g.owner, scan_id)
    if not report:
        return {"error": "Report not found."}, 404
    if report.get("status") != "completed":
        return {"error": "Only completed reports can be shared."}, 409
    token = report.get("share_token") or secrets.token_urlsafe(16)
    public_payload = sanitize_report_for_user(report, include_owner=False)
    public_payload["shared"] = True
    if cloud and not g.owner.startswith("demo-"):
        cloud.collection("shared_reports").document(token).set(public_payload)
    else:
        with db() as connection:
            connection.execute(
                "INSERT OR REPLACE INTO shares VALUES (?,?,?,?,?)",
                (token, g.owner, scan_id, json.dumps(public_payload), datetime.now(timezone.utc).isoformat()),
            )
    if not report.get("share_token"):
        report["share_token"] = token
        save(g.owner, report)
    return {"share_token": token, "report": public_payload}


def _sse_event(name, payload):
    return f"event: {name}\ndata: {json.dumps(payload)}\n\n"


def _emit_report_cascade(report_json, delay=0.04):
    """Stream full 8-event forensic telemetry cascade followed by completed."""
    started = time.monotonic()
    fmeta = report_json.get("file_meta") or {}
    yield _sse_event("intake_complete", {
        "scan_id": report_json.get("scan_id"),
        "modality": report_json.get("modality"),
        "mode": report_json.get("mode"),
        "sha256": fmeta.get("sha256"),
        "size_bytes": fmeta.get("size_bytes"),
        "mime_type": fmeta.get("mime_type") or f"{report_json.get('modality', 'application')}/stream",
        "signal_quality": fmeta.get("signal_quality") or "UNASSESSED",
        "quality_notes": fmeta.get("quality_notes") or "",
        "dimensions": {
            k: fmeta[k]
            for k in ("word_count", "width", "height", "resolution", "duration_sec", "sample_rate_hz", "channels")
            if fmeta.get(k) is not None
        },
    })
    yield _sse_event("decomposition_step", {"step": 15, "label": "Validating intake & signal quality thresholds…", "progress_pct": 15})

    walls = report_json.get("walls") or []
    total_w = max(1, len(walls))
    for idx, wall in enumerate(walls, 1):
        yield _sse_event("wall_started", {
            "wall_id": wall.get("wall_id"),
            "code": wall.get("code"),
            "name": wall.get("name"),
            "category": wall.get("category"),
            "tier": wall.get("tier"),
            "status": "ANALYZING",
        })
        time.sleep(delay)
        elapsed = round((time.monotonic() - started) * 1000)
        payload = {
            "wall_id": wall.get("wall_id"),
            "code": wall.get("code"),
            "name": wall.get("name"),
            "category": wall.get("category"),
            "tier": wall.get("tier"),
            "status": wall.get("status"),
            "ai_probability": wall.get("ai_probability"),
            "reliability_weight": wall.get("reliability_weight"),
            "plain_english": wall.get("plain_english"),
            "technical_metrics": wall.get("technical_metrics") or {},
            "elapsed_ms": elapsed,
        }
        yield _sse_event("wall_completed", payload)
        yield _sse_event("wall_update", payload)
        if idx in (3, 6, 10):
            yield _sse_event("decomposition_step", {"step": 20 + int((idx / total_w) * 70), "label": f"Completed {idx}/{total_w} programmatic walls…", "progress_pct": 20 + int((idx / total_w) * 70)})

    verdict = report_json.get("verdict") or {}
    chain = report_json.get("agent_chain") or {}
    debate_turns = report_json.get("debate_transcript") or []
    debate_emitted = False
    for agent in verdict.get("escalation_path") or ["TITAN"]:
        if agent == "ALEXANDER" and debate_turns and not debate_emitted:
            for turn in debate_turns:
                yield _sse_event("debate_turn", turn)
                time.sleep(delay * 0.6)
            debate_emitted = True
        agent_key = agent.lower()
        node = chain.get(agent_key) or {}
        tier_num = node.get("tier") or (1 if agent == "TITAN" else 2 if agent == "MARS" else 3 if agent == "JUPITER" else 5 if agent == "ALEXANDER" else 4)
        start_msg = (
            "Reviewing TITAN, MARS, JUPITER & ORION debate to issue the Iron-Clad Ruling…"
            if agent == "ALEXANDER"
            else f"Reviewing forensic signals ({agent})…"
        )
        yield _sse_event("agent_started", {"agent": agent, "tier": tier_num, "status": "running", "summary": start_msg})
        yield _sse_event("agent_step", {"agent": agent, "status": "running", "summary": start_msg})
        for thought in (node.get("thinking_log") or [start_msg]):
            yield _sse_event("agent_thinking", {"agent": agent, "tier": tier_num, "thought": thought})
        time.sleep(delay)
        done_msg = node.get("headline") or node.get("judge_reasoning") or node.get("summary_for_orion") or f"{agent} completed."
        yield _sse_event("agent_completed", {"agent": agent, "tier": tier_num, "status": "completed", "action": node.get("action"), "summary": done_msg, "thinking_log": node.get("thinking_log") or []})
        yield _sse_event("agent_step", {"agent": agent, "status": "completed", "action": node.get("action"), "summary": done_msg})

    yield _sse_event("completed", report_json)


@app.get("/api/v1/scans/<scan_id>/stream")
def stream_scan(scan_id):
    scenario = request.args.get("scenario")
    mock_allowed = os.getenv("MOCK_AGENTS", "true").lower() == "true"

    if scenario or scan_id.startswith("mock_"):
        if not mock_allowed:
            return {"error": "Mock fixture streams are disabled."}, 403
        target = scenario or scan_id.removeprefix("mock_")
        fixture = milestone1_fixture(target, scan_id=scan_id)
        return Response(
            stream_with_context(_emit_report_cascade(fixture, delay=0.03)),
            mimetype="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    owner = g.owner
    initial = load(owner, scan_id)
    if not initial:
        return {"error": "Report not found."}, 404

    def generate():
        ch = _get_stream_channel(scan_id, create=False)
        if ch is None:
            # Already completed before reconnect or loaded from disk
            cur = load(owner, scan_id)
            if cur and cur.get("status") == "completed":
                yield from _emit_report_cascade(sanitize_report_for_user(cur, include_owner=True), delay=0.02)
                return
            if cur and cur.get("status") == "failed":
                yield _sse_event("failed", {"error": cur.get("error") or "Scan failed."})
                return
            ch = _get_stream_channel(scan_id, create=True)

        idx = 0
        t0 = time.monotonic()
        last_ping = t0
        while time.monotonic() - t0 < 185:
            batch = []
            done = False
            with ch["cond"]:
                if idx < len(ch["events"]):
                    batch = ch["events"][idx:]
                    idx = len(ch["events"])
                    done = ch["done"]
                elif ch["done"]:
                    done = True
                else:
                    ch["cond"].wait(timeout=4.0)
                    if idx < len(ch["events"]):
                        batch = ch["events"][idx:]
                        idx = len(ch["events"])
                    done = ch["done"]

            for ev_name, payload in batch:
                yield _sse_event(ev_name, payload)
                last_ping = time.monotonic()
                if ev_name in ("completed", "failed"):
                    return

            if not batch and time.monotonic() - last_ping >= 10.0:
                yield ": ping\n\n"
                last_ping = time.monotonic()

            if done:
                cur = load(owner, scan_id)
                if cur and cur.get("status") == "completed":
                    yield _sse_event("completed", sanitize_report_for_user(cur, include_owner=True))
                elif cur and cur.get("status") == "failed":
                    yield _sse_event("failed", {"error": cur.get("error") or "Scan failed."})
                return

            if not batch:
                yield ": keepalive\n\n"

        yield _sse_event("failed", {"error": "Verification stream timed out."})

    return Response(
        stream_with_context(generate()),
        mimetype="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


def _serve_public_report(token):
    if not re.fullmatch(r"[A-Za-z0-9_-]{8,64}", token):
        return {"error": "Invalid share link."}, 400
    if cloud:
        doc = cloud.collection("shared_reports").document(token).get()
        if doc.exists:
            return doc.to_dict()
    with db() as connection:
        row = connection.execute("SELECT body FROM shares WHERE token=?", (token,)).fetchone()
    if not row:
        return {"error": "Shared report not found."}, 404
    return json.loads(row[0])


@app.get("/api/v1/shared/<token>")
@app.get("/api/v1/reports/public/<token>")
def shared_scan(token):
    return _serve_public_report(token)


@app.get("/api/v1/admin/scans")
def admin_history():
    if not is_admin_request():
        return {"error": "Administrator role required."}, 403
    if cloud:
        return {"error": "Use Firestore console or query by owner UID."}, 400
    with db() as connection:
        rows = [json.loads(row[0]) for row in connection.execute("SELECT body FROM scans ORDER BY rowid DESC LIMIT 50")]
    return jsonify(rows)


@app.get("/api/v1/admin/scans/<scan_id>")
def admin_scan(scan_id):
    if not is_admin_request():
        return {"error": "Administrator role required."}, 403
    with db() as connection:
        row = connection.execute("SELECT body FROM scans WHERE id=?", (scan_id,)).fetchone()
    if not row:
        return {"error": "Report not found."}, 404
    return json.loads(row[0])


@app.delete("/api/v1/scans/<scan_id>")
def remove(scan_id):
    report = load(g.owner, scan_id)
    if not report:
        return {"error": "Report not found."}, 404
    if report["status"] not in ("completed", "failed"):
        return {"error": "Wait for processing to finish before deleting."}, 409
    if cloud and not g.owner.startswith("demo-"):
        collection(g.owner).document(scan_id).delete()
        if report.get("share_token"):
            cloud.collection("shared_reports").document(report["share_token"]).delete()
    else:
        with db() as connection:
            connection.execute("DELETE FROM scans WHERE owner=? AND id=?", (g.owner, scan_id))
            connection.execute("DELETE FROM shares WHERE owner=? AND scan_id=?", (g.owner, scan_id))
    return {"deleted": True}


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5100)
