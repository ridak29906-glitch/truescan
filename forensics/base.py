"""Canonical frozen schemas and 40-wall registry for True Scan AI."""

from __future__ import annotations

import hashlib
import json
from abc import ABC, abstractmethod
from dataclasses import asdict, dataclass, field
from typing import Any, Dict, List, Optional


VALID_WALL_STATUSES = ("TRIGGERED", "CLEARED", "BLINDED", "SKIPPED")
VALID_MODES = ("standard", "deep_swarm")
VALID_MODALITIES = ("text", "image", "video", "audio")
LADDER_ORDER = ("TITAN", "MARS", "JUPITER", "ORION")

ASSISTIVE_DISCLAIMER = (
    "True Scan AI provides probabilistic multi-layer forensic likelihood analysis "
    "for assistive verification and is not legal proof."
)


@dataclass(frozen=True)
class WallSpec:
    wall_id: int
    code: str
    name: str
    category: str
    tier: int
    modality: str


WALL_REGISTRY: Dict[int, WallSpec] = {
    # TEXT ENGINE (W01-W10)
    1: WallSpec(1, "TXT_TOKEN_CURVATURE", "Token Log-Probability Curvature", "Statistical & Entropy", 1, "text"),
    2: WallSpec(2, "TXT_HUMANIZER_ARTIFACT", "Paraphrase & Humanizer Footprint", "Adversarial Detection", 1, "text"),
    3: WallSpec(3, "TXT_TTA_SHIFT", "Distribution Entropy Variance", "Statistical & Entropy", 1, "text"),
    4: WallSpec(4, "TXT_SEMANTIC_SKELETON", "Rhetorical Discourse Skeleton", "Semantic Structure", 1, "text"),
    5: WallSpec(5, "TXT_SLIDING_STYLOMETRY", "Sliding-Window Stylometry", "Hybrid Localization", 1, "text"),
    6: WallSpec(6, "TXT_SYNTAX_ENTROPY", "Syntactic Dependency Entropy", "Linguistic Geometry", 1, "text"),
    7: WallSpec(7, "TXT_LONGTAIL_IDIOM", "Idiom & Rare Collocation Tail", "Lexical Forensics", 1, "text"),
    8: WallSpec(8, "TXT_UNICODE_TRAP", "Invisible Unicode & Homoglyph Audit", "Cryptographic & Encoding", 0, "text"),
    9: WallSpec(9, "TXT_WATERMARK_STAT", "Token Partition Watermark Test", "Watermark Detection", 1, "text"),
    10: WallSpec(10, "TXT_CLAIM_EXTRACTOR", "Claim, DOI & Citation Extractor", "OSINT Extraction", 1, "text"),
    # IMAGE ENGINE (W11-W20)
    11: WallSpec(11, "IMG_C2PA_PROVENANCE", "C2PA Content Credentials Manifest", "Cryptographic Provenance", 0, "image"),
    12: WallSpec(12, "IMG_EXIF_DQT", "EXIF Consistency & JPEG DQT Fingerprint", "Container & Metadata", 0, "image"),
    13: WallSpec(13, "IMG_PHASH_REGISTRY", "Perceptual Hash Provenance Registry", "Registry Lookup", 0, "image"),
    14: WallSpec(14, "IMG_PRNU_TRUFOR", "Sensor Noise & Tamper Localization", "Signal & Physics", 1, "image"),
    15: WallSpec(15, "IMG_DIFFUSION_RECON", "Diffusion Reconstruction Error", "Generative Footprint", 1, "image"),
    16: WallSpec(16, "IMG_FFT_DCT_SPECTRUM", "2D FFT & DCT Spectral Power Audit", "Frequency Physics", 1, "image"),
    17: WallSpec(17, "IMG_ELA_GHOSTING", "Multi-Quality ELA & JPEG Ghosting", "Compression Physics", 1, "image"),
    18: WallSpec(18, "IMG_CFA_CHROMATIC", "Bayer CFA & Chromatic Aberration", "Optics & Sensor Physics", 1, "image"),
    19: WallSpec(19, "IMG_DUAL_VISION_BACKBONE", "Degradation-Hardened Vision Backbone", "Neural Representation", 1, "image"),
    20: WallSpec(20, "IMG_LIGHTING_PHYSICS", "Lighting Gradient & Shadow Geometry", "Scene Physics", 1, "image"),
    # VIDEO ENGINE (W21-W30)
    21: WallSpec(21, "VID_CONTAINER_GOP", "MP4/MOV Container & GOP Cadence", "Container & Metadata", 0, "video"),
    22: WallSpec(22, "VID_RPPG_PULSE", "Remote Photoplethysmography (rPPG) Pulse", "Biological Signal", 1, "video"),
    23: WallSpec(23, "VID_OPTICAL_FLOW", "Dense Optical-Flow Micro-Temporal Stability", "Temporal Motion", 1, "video"),
    24: WallSpec(24, "VID_FACE_BOUNDARY", "3D Facial Seam & Boundary Alignment", "Geometric Integrity", 1, "video"),
    25: WallSpec(25, "VID_OCULAR_BIOMECH", "Ocular Blink & Saccade Biomechanics", "Biological Signal", 1, "video"),
    26: WallSpec(26, "VID_OBJECT_PERMANENCE", "Occlusion & Object Permanence Tracking", "Scene Continuity", 1, "video"),
    27: WallSpec(27, "VID_LIP_SYNC", "Phoneme-to-Viseme Lip-Sync Alignment", "Audio-Visual Sync", 1, "video"),
    28: WallSpec(28, "VID_NOISE_CONTINUITY", "Inter-Frame Sensor Noise Continuity", "Signal & Physics", 1, "video"),
    29: WallSpec(29, "VID_WORST_KEYFRAME_CASCADE", "High-Motion Keyframe Cascade", "Spatial Frame Cascade", 1, "video"),
    30: WallSpec(30, "VID_CROSS_MODAL_FUSION", "Cross-Modal Audio & Transcript Fusion", "Cross-Modal Fusion", 1, "video"),
    # AUDIO ENGINE (W31-W40)
    31: WallSpec(31, "AUD_SSL_AASIST", "Spectro-Temporal SSL Speech Encoder", "Neural Speech", 1, "audio"),
    32: WallSpec(32, "AUD_MOE_ACOUSTIC", "Acoustic SNR Environment Routing", "Calibration & SNR", 1, "audio"),
    33: WallSpec(33, "AUD_VOCODER_HF_CUTOFF", "High-Frequency Vocoder Cutoff Audit", "Frequency Physics", 1, "audio"),
    34: WallSpec(34, "AUD_PHASE_COHERENCE", "Instantaneous Phase & Group Delay", "Phase Signal", 1, "audio"),
    35: WallSpec(35, "AUD_LFCC_CQCC", "LFCC & CQCC Cepstral Sub-Band Audit", "Spectral Forensics", 1, "audio"),
    36: WallSpec(36, "AUD_GLOTTAL_BIOMETRICS", "Glottal Pulse, Jitter & HNR Biometrics", "Voice Physiology", 1, "audio"),
    37: WallSpec(37, "AUD_ROOMTONE_SPLICE", "Room-Tone & Reverb Splice Localization", "Splice & Hybrid", 1, "audio"),
    38: WallSpec(38, "AUD_RESPIRATORY_MICRO", "Respiratory Breath & Plosive Physics", "Voice Physiology", 1, "audio"),
    39: WallSpec(39, "AUD_CODEC_MISMATCH", "Container vs. Spectral Bandwidth Audit", "Container & Metadata", 0, "audio"),
    40: WallSpec(40, "AUD_WATERMARK_SCAN", "Neural Audio Watermark Scanner", "Watermark Detection", 1, "audio"),
}


def modality_walls(modality: str) -> List[WallSpec]:
    if modality not in VALID_MODALITIES:
        raise ValueError(f"Unsupported modality: {modality!r}")
    return [spec for spec in WALL_REGISTRY.values() if spec.modality == modality]


def wall_by_code(code: str) -> Optional[WallSpec]:
    for spec in WALL_REGISTRY.values():
        if spec.code == code:
            return spec
    return None


@dataclass
class WallResult:
    wall_id: int
    code: str
    name: str
    category: str
    tier: int
    status: str
    ai_probability: Optional[float]
    reliability_weight: float
    blinded_reason: Optional[str] = None
    plain_english: str = ""
    technical_metrics: Dict[str, Any] = field(default_factory=dict)
    artifacts: Dict[str, Any] = field(default_factory=dict)
    elapsed_ms: Optional[int] = None

    def __post_init__(self) -> None:
        if self.status not in VALID_WALL_STATUSES:
            raise ValueError(f"Invalid wall status: {self.status!r}")
        # Signal-quality gating invariant: BLINDED/SKIPPED signals carry 0 weight.
        if self.status in ("BLINDED", "SKIPPED"):
            self.reliability_weight = 0.0
            if self.status == "BLINDED" and not self.blinded_reason:
                self.blinded_reason = "Degraded media quality blinded physical signal measurement."
        if self.ai_probability is not None:
            prob = float(self.ai_probability)
            if not (0.0 <= prob <= 1.0):
                raise ValueError(f"ai_probability out of [0, 1] range: {prob}")
            self.ai_probability = round(prob, 4)
        self.reliability_weight = round(max(0.0, min(1.0, float(self.reliability_weight))), 4)

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class ForensicEvidencePacket:
    """Compact JSON packet sent to TITAN / MARS / JUPITER / ORION / ALEXANDER (never raw media)."""

    scan_id: str
    modality: str
    mode: str
    file_meta: Dict[str, Any]
    walls: List[WallResult]
    localization: Dict[str, Any] = field(default_factory=dict)
    osint_candidates: List[Dict[str, Any]] = field(default_factory=list)
    selected_agent: Optional[str] = None

    def consensus_summary(self) -> Dict[str, int]:
        active = [w for w in self.walls if w.status in ("TRIGGERED", "CLEARED")]
        blinded = sum(1 for w in self.walls if w.status == "BLINDED")
        triggered = sum(1 for w in active if w.status == "TRIGGERED")
        cleared = sum(1 for w in active if w.status == "CLEARED")
        agreeing = max(triggered, cleared) if active else 0
        return {"agreeing_walls": agreeing, "active_walls": len(active), "blinded_walls": blinded}

    def spread(self) -> float:
        probs = [w.ai_probability for w in self.walls if w.status in ("TRIGGERED", "CLEARED") and w.ai_probability is not None]
        return round(max(probs) - min(probs), 4) if len(probs) >= 2 else 0.0

    def to_prompt_dict(self) -> Dict[str, Any]:
        # Strip base64 visual overlay URLs so agents never receive raw pixels/media payloads.
        safe_loc = dict(self.localization or {})
        if isinstance(safe_loc.get("image_overlays"), dict):
            safe_loc["image_overlays"] = {
                k: v for k, v in safe_loc["image_overlays"].items()
                if not (isinstance(v, str) and v.startswith("data:"))
            }
        return {
            "scan_id": self.scan_id,
            "modality": self.modality,
            "mode": self.mode,
            "file_meta": self.file_meta,
            "consensus": self.consensus_summary(),
            "wall_spread": self.spread(),
            "walls": [w.to_dict() for w in self.walls],
            "localization": safe_loc,
            "osint_candidates": self.osint_candidates,
        }


class BaseWall(ABC):
    """Unified interface for all 40 forensic signal extractors."""

    spec: WallSpec

    @abstractmethod
    def analyze(self, payload: Any, context: Dict[str, Any]) -> WallResult:
        """Execute deterministic or ML inspection and return calibrated WallResult."""


def compute_certificate_sha256(verdict: Dict[str, Any], file_sha256: str, walls: List[Dict[str, Any]]) -> str:
    canonical = json.dumps(
        {
            "file_sha256": file_sha256,
            "verdict_code": verdict.get("code"),
            "resolved_by": verdict.get("resolved_by"),
            "confidence_pct": verdict.get("confidence_pct"),
            "wall_statuses": [(w.get("wall_id"), w.get("status"), w.get("ai_probability")) for w in walls],
        },
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def build_scan_report(
    *,
    scan_id: str,
    status: str,
    modality: str,
    mode: str,
    created_at: str,
    processing_ms: Optional[int],
    file_meta: Dict[str, Any],
    verdict: Optional[Dict[str, Any]],
    agent_chain: Optional[Dict[str, Any]],
    localization: Optional[Dict[str, Any]],
    walls: List[Dict[str, Any]],
    recommendations: Optional[List[str]] = None,
    stage: Optional[Dict[str, Any]] = None,
    error: Optional[str] = None,
    shared: bool = False,
    findings: Optional[Dict[str, Any]] = None,
    selected_agent: Optional[str] = None,
    credits_used: Optional[int] = None,
    debate_transcript: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """Build the frozen ScanReport JSON shape."""
    loc = localization or {}
    normalized_loc = {
        "text_spans": loc.get("text_spans", []),
        "image_overlays": loc.get("image_overlays", {}),
        "video_timeline": loc.get("video_timeline", []),
        "audio_segments": loc.get("audio_segments", []),
    }
    chain = agent_chain or {}
    alex = chain.get("alexander") or {}
    orion = chain.get("orion") or {}
    report: Dict[str, Any] = {
        "scan_id": scan_id,
        "status": status,
        "modality": modality,
        "mode": mode,
        "selected_agent": selected_agent,
        "credits_used": credits_used,
        "created_at": created_at,
        "processing_ms": processing_ms,
        "file_meta": {
            "filename": file_meta.get("filename"),
            "sha256": file_meta.get("sha256"),
            "size_bytes": file_meta.get("size_bytes"),
            "mime_type": file_meta.get("mime_type"),
            "signal_quality": file_meta.get("signal_quality", "UNASSESSED"),
            "quality_notes": file_meta.get("quality_notes") or "",
            **{k: v for k, v in file_meta.items() if k in ("word_count", "width", "height", "duration_sec", "resolution", "sample_rate_hz", "channels", "fps", "codec", "jpeg_quality_est")},
        },
        "verdict": verdict,
        "agent_chain": chain,
        "debate_transcript": debate_transcript or alex.get("debate_transcript") or [],
        "agent_rulings": alex.get("agent_rulings") or [],
        "localization": normalized_loc,
        "walls": walls,
        "why_verdict_reasons": (verdict or {}).get("why_verdict_reasons") or [],
        "red_team_rulings": alex.get("red_team_rulings") or orion.get("red_team_rulings") or [],
        "recommendations": recommendations or [],
    }
    if stage is not None:
        report["stage"] = stage
    if error is not None:
        report["error"] = error
    if shared:
        report["shared"] = True
    if findings is not None:
        report["findings"] = findings
    if report["verdict"] and not report["verdict"].get("certificate_sha256"):
        report["verdict"]["certificate_sha256"] = compute_certificate_sha256(
            report["verdict"],
            str(report["file_meta"].get("sha256") or ""),
            walls,
        )
    return report
