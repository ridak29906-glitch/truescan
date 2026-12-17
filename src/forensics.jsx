import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  Activity, ArrowDownToLine, ArrowLeft, AudioLines, Award, BarChart3, BookOpen, Check, ChevronDown,
  ChevronRight, ChevronUp, CircleAlert, CircleHelp, Clock3, Copy, Cpu, Eye, EyeOff, FileCheck2,
  FileText, Film, Filter, Gauge, GitBranch, Globe, Image, Info, Layers, LoaderCircle, Lock, Mic,
  Pause, Play, Plus, RefreshCw, ScanLine, Share2, ShieldAlert, ShieldCheck, SlidersHorizontal,
  Sparkles, TriangleAlert, UserRound, Video, X
} from 'lucide-react';
import {api} from './api';
import {downloadForensicPdf} from './pdfReport';

export const LADDER_ORDER = ['TITAN', 'MARS', 'JUPITER', 'ORION'];
export const ALL_AGENTS = ['TITAN', 'MARS', 'JUPITER', 'ORION', 'ALEXANDER'];
export const LADDER_AGENTS = {
  TITAN: {name: 'TITAN', shortRole: 'Rapid Triage', role: 'Rapid Triage · All Modalities', portrait: '/agents/titan.jpg', credits: 5},
  MARS: {name: 'MARS', shortRole: 'Signal Analyst', role: 'Signal Analyst · All Modalities', portrait: '/agents/mars.jpg', credits: 10},
  JUPITER: {name: 'JUPITER', shortRole: 'Red-Team Skeptic', role: 'Red-Team Skeptic · All Modalities', portrait: '/agents/jupiter.jpg', credits: 15},
  ORION: {name: 'ORION', shortRole: 'Flagship Analyst', role: 'Flagship Analyst · All Modalities', portrait: '/agents/orion.jpg', credits: 20},
  ALEXANDER: {name: 'ALEXANDER', shortRole: 'Supreme Judge', role: 'Supreme Swarm Arbiter · All Modalities', portrait: '/agents/alexander.jpg', credits: 30},
};

export const PROCESSING_STAGES = [
  {id: 'preparing', label: 'Preparing your file'},
  {id: 'quality_check', label: 'Checking media quality'},
  {id: 'analyzing', label: 'Analyzing authenticity signals'},
  {id: 'reviewing', label: 'Reviewing evidence'},
  {id: 'finalizing', label: 'Preparing your report'},
];

export const VERDICT_META = {
  AUTHENTIC: {
    label: 'Human Authentic',
    short: 'Human Authentic',
    tone: 'authentic',
    color: '#d1fe17',
    Icon: ShieldCheck,
    detail: 'Forensic evidence confirms authentic human or real-world capture.',
  },
  AI_GENERATED: {
    label: 'AI-Generated Confirmed',
    short: 'AI-Generated',
    tone: 'ai',
    color: '#ff7b72',
    Icon: Sparkles,
    detail: 'Forensic evidence confirms direct AI-generated or synthetic content.',
  },
  HUMANIZED_AI: {
    label: 'Humanized AI Detected',
    short: 'Humanized AI',
    tone: 'humanized',
    color: '#f0c97a',
    Icon: Sparkles,
    detail: 'Forensic evidence confirms AI-generated content rewritten or disguised to evade detection.',
  },
  HYBRID: {
    label: 'Hybrid · Mixed Origin',
    short: 'Hybrid',
    tone: 'mixed',
    color: '#f0c97a',
    Icon: Layers,
    detail: 'Forensic localization confirms a combination of authentic and AI-generated segments.',
  },
  LOW_SIGNAL_UNVERIFIABLE: {
    label: 'Low Signal / Unverifiable',
    short: 'Low Signal',
    tone: 'uncertain',
    color: '#8c96a4',
    Icon: CircleHelp,
    detail: 'Available evidence is insufficient, degraded, or contradictory.',
  },
};

const STRENGTH_META = {
  Strong: {pct: 90, badge: 'STRONG EVIDENCE'},
  Moderate: {pct: 68, badge: 'MODERATE EVIDENCE'},
  Limited: {pct: 44, badge: 'LIMITED EVIDENCE'},
  Insufficient: {pct: 22, badge: 'INSUFFICIENT SIGNAL'},
};

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'have', 'when', 'were',
  'they', 'their', 'what', 'which', 'into', 'than', 'more', 'only', 'also', 'such',
  'about', 'been', 'will', 'each', 'many', 'most', 'some', 'these', 'those', 'often',
  'where', 'while', 'does', 'before', 'without', 'other', 'can', 'are', 'was',
]);

export function verdictInfo(report) {
  const code = report?.verdict?.code;
  if (code === 'NO_AI_SIGNALS') return VERDICT_META.AUTHENTIC;
  return VERDICT_META[code] || VERDICT_META.LOW_SIGNAL_UNVERIFIABLE;
}

function formatTime(sec) {
  if (sec == null || !Number.isFinite(sec)) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatClockTime(iso) {
  if (!iso) return 'Current session';
  try {
    return new Date(iso).toLocaleString(undefined, {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function computeTopKeywords(text, limit = 5) {
  if (!text || typeof text !== 'string') return [];
  const freq = new Map();
  const matches = text.toLowerCase().match(/[a-z]{4,}/g) || [];
  for (const w of matches) {
    if (!STOP_WORDS.has(w)) freq.set(w, (freq.get(w) || 0) + 1);
  }
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([word, count]) => ({word, count}));
}

/* =========================================================================
   LIVE CASCADE & 4-AGENT ESCALATION STEPPER (Processing Screen)
   ========================================================================= */
const THEATER_WALL_TEMPLATES = {
  text: [
    [1, 'TXT_TOKEN_CURVATURE', 'Token Probability Curvature'],
    [2, 'TXT_HUMANIZER_ARTIFACT', 'Paraphrase & Register Drift'],
    [3, 'TXT_TTA_SHIFT', 'Internal Entropy Consistency'],
    [4, 'TXT_SEMANTIC_SKELETON', 'Discourse Structure Pattern'],
    [5, 'TXT_SLIDING_STYLOMETRY', 'Sliding-Window Stylometry'],
    [6, 'TXT_SYNTAX_ENTROPY', 'Clause & Syntax Cadence'],
    [7, 'TXT_LONGTAIL_IDIOM', 'Vocabulary & Idiom Variety'],
    [8, 'TXT_UNICODE_TRAP', 'Hidden Characters & Formatting'],
    [9, 'TXT_WATERMARK_STAT', 'Statistical Watermark Pattern'],
    [10, 'TXT_CLAIM_EXTRACTOR', 'Claim & Citation Verification'],
  ],
  image: [
    [11, 'IMG_C2PA_PROVENANCE', 'Provenance & Content Credentials'],
    [12, 'IMG_EXIF_DQT', 'Metadata & Compression Profile'],
    [13, 'IMG_PHASH_REGISTRY', 'Perceptual Hash Match'],
    [14, 'IMG_PRNU_TRUFOR', 'Sensor Noise Consistency'],
    [15, 'IMG_DIFFUSION_RECON', 'Reconstruction Error Pattern'],
    [16, 'IMG_FFT_DCT_SPECTRUM', 'Frequency Spectrum'],
    [17, 'IMG_ELA_GHOSTING', 'Error Level Analysis (ELA)'],
    [18, 'IMG_CFA_CHROMATIC', 'Color Filter & Lens Optics'],
    [19, 'IMG_DUAL_VISION_BACKBONE', 'Neural Vision Synthesis'],
    [20, 'IMG_LIGHTING_PHYSICS', 'Lighting & Shadow Consistency'],
  ],
  video: [
    [21, 'VID_CONTAINER_GOP', 'Container & Frame Cadence'],
    [22, 'VID_RPPG_PULSE', 'Subtle Pulse Signal'],
    [23, 'VID_OPTICAL_FLOW', 'Motion & Frame Stability'],
    [24, 'VID_FACE_BOUNDARY', 'Facial Seam Consistency'],
    [25, 'VID_OCULAR_BIOMECH', 'Eye Blink & Gaze Naturalness'],
    [26, 'VID_OBJECT_PERMANENCE', 'Background Continuity'],
    [27, 'VID_LIP_SYNC', 'Lip-Sync Alignment'],
    [28, 'VID_NOISE_CONTINUITY', 'Inter-Frame Sensor Continuity'],
    [29, 'VID_WORST_KEYFRAME_CASCADE', 'Keyframe Visual Inspection'],
    [30, 'VID_CROSS_MODAL_FUSION', 'Audio-Visual Cross Check'],
  ],
  audio: [
    [31, 'AUD_SSL_AASIST', 'Neural Speech Synthesis'],
    [32, 'AUD_MOE_ACOUSTIC', 'Acoustic Environment Profile'],
    [33, 'AUD_VOCODER_HF_CUTOFF', 'High-Frequency Spectrum'],
    [34, 'AUD_PHASE_COHERENCE', 'Phase Continuity'],
    [35, 'AUD_LFCC_CQCC', 'Sub-Band Spectral Detail'],
    [36, 'AUD_GLOTTAL_BIOMETRICS', 'Pitch Jitter & Harmonics'],
    [37, 'AUD_ROOMTONE_SPLICE', 'Room-Tone Continuity'],
    [38, 'AUD_RESPIRATORY_MICRO', 'Breath & Pause Physics'],
    [39, 'AUD_CODEC_MISMATCH', 'Codec & Bandwidth Alignment'],
    [40, 'AUD_WATERMARK_SCAN', 'Audio Watermark Scan'],
  ],
};

function fmtSize(bytes) {
  if (!bytes && bytes !== 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const formatSignalQuality = (grade) => {
  const g = String(grade || '').toUpperCase();
  if (g === 'PRISTINE') return 'High';
  if (g === 'COMPRESSED') return 'Moderate';
  if (g === 'DEGRADED') return 'Limited';
  if (g === 'DESTROYED') return 'Insufficient';
  if (g === 'CHECKING') return 'Checking';
  return 'Assessed';
};

export function ProcessingView({
  report,
  busy,
  statusError,
  liveWalls = [],
  liveAgents = {},
  submittedMedia = null,
  telemetry = {},
  onRetry,
  onNewScan,
}) {
  const [elapsed, setElapsed] = useState(0);
  const [openWallId, setOpenWallId] = useState(null);
  const logsEndRef = useRef(null);
  const startedAt = useMemo(() => Date.now(), [report?.scan_id, busy]);

  useEffect(() => {
    if (!busy && report?.status !== 'processing' && report?.status !== 'queued' && !telemetry?.theaterActive) return;
    const id = setInterval(() => {
      setElapsed(((Date.now() - startedAt) / 1000).toFixed(1));
    }, 180);
    return () => clearInterval(id);
  }, [startedAt, busy, report?.status, telemetry?.theaterActive]);

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({behavior: 'smooth', block: 'nearest'});
  }, [telemetry?.liveLogs?.length]);

  if (report?.status === 'failed') {
    const rawErr = statusError || report.error || 'The submission could not be verified. Check the file format and try again.';
    const colonIdx = rawErr.indexOf(':');
    const inferredCode = report.error_code || (colonIdx > 0 && colonIdx < 32 && /^[A-Z0-9_]+$/.test(rawErr.slice(0, colonIdx)) ? rawErr.slice(0, colonIdx) : 'SCAN_FAILED');
    const cleanMsg = colonIdx > 0 && colonIdx < 32 && /^[A-Z0-9_]+$/.test(rawErr.slice(0, colonIdx)) ? rawErr.slice(colonIdx + 1).trim() : rawErr;
    return <div className="stage-card proc-failed">
      <div className="proc-icon is-error"><TriangleAlert size={24}/></div>
      <span className="wall-status-pill tone-triggered">{inferredCode}</span>
      <h2>Scan could not be completed</h2>
      <p>{cleanMsg}</p>
      <details className="wall-metrics-wrap" style={{width: '100%', textAlign: 'left', marginTop: '6px'}}>
        <summary className="wall-expand-btn" style={{cursor: 'pointer'}}>Diagnostic details</summary>
        <pre className="wall-metrics-pre">{JSON.stringify({error_code: inferredCode, message: rawErr, scan_id: report.scan_id, mode: report.mode, selected_agent: report.selected_agent}, null, 2)}</pre>
      </details>
      <div className="proc-actions">
        <button type="button" className="primary" onClick={onRetry}><RefreshCw size={14}/> Retry scan</button>
        <button type="button" className="hf-stage-action-btn" onClick={onNewScan}>New scan</button>
      </div>
    </div>;
  }

  const modality = report?.modality || submittedMedia?.modality || 'text';
  const isSwarm = report?.mode === 'swarm' || report?.mode === 'deep_swarm';
  const selectedAgent = report?.selected_agent || 'TITAN';
  const creditsUsed = report?.credits_used || (isSwarm ? 30 : (LADDER_AGENTS[selectedAgent]?.credits || 5));
  const modeLabel = isSwarm ? 'Swarm Mode' : `Standard · ${selectedAgent}`;
  const activeAgentsList = isSwarm ? ALL_AGENTS : [selectedAgent];
  const liveDebate = telemetry?.liveDebate || [];
  const intake = telemetry?.intakeInfo;
  const decomp = telemetry?.decompStep;
  const templates = THEATER_WALL_TEMPLATES[modality] || THEATER_WALL_TEMPLATES.text;
  const fallbackById = new Map((report?.walls || []).filter(w => w.status && w.status !== 'SKIPPED').map(w => [w.wall_id, w]));
  const liveById = new Map(liveWalls.map(w => [w.wall_id, w]));

  const mergedWalls = templates.map(([id, code, name]) => {
    const live = liveById.get(id) || fallbackById.get(id);
    if (live) return {...live, wall_id: id, code: live.code || code, name: live.name || name};
    return {wall_id: id, code, name, status: 'QUEUED', ai_probability: null, reliability_weight: null};
  });

  const finishedCount = mergedWalls.filter(w => ['TRIGGERED', 'CLEARED', 'BLINDED', 'SKIPPED'].includes(w.status)).length;
  const currentIdx = Math.max(1, report?.stage?.index || (finishedCount >= 10 ? 4 : finishedCount > 0 ? 3 : intake ? 2 : 1));
  const stageLabel = decomp?.label || report?.stage?.label || PROCESSING_STAGES[currentIdx - 1]?.label || 'Preparing submission…';
  const progressPct = Math.min(99, Math.max(8, decomp?.progress_pct || Math.round((finishedCount / 10) * 78) + 12));
  const sqGrade = intake?.signal_quality || report?.file_meta?.signal_quality || 'CHECKING';
  const sqClass = String(sqGrade).toLowerCase();
  const dims = intake?.dimensions || {};
  const liveLogs = telemetry?.liveLogs || [];

  return <div className="theater-shell" aria-live="polite">
    {/* Top Command Spine */}
    <header className="theater-spine">
      <div className="theater-spine-top">
        <div className="theater-spine-left">
          <span className="theater-live-dot" aria-hidden="true"/>
          <span className="mini-pill is-agent">Stage {currentIdx} of 5 · {finishedCount}/10 Checks</span>
          <span className={'theater-mode-badge' + (isSwarm ? ' is-deep' : '')}>{modeLabel} · {creditsUsed} cr</span>
          {sqGrade !== 'CHECKING' && <span className={'theater-sq-pill is-' + sqClass}>Signal Quality: {formatSignalQuality(sqGrade)}</span>}
        </div>
        <div className="theater-spine-right">
          <span className="theater-clock"><Clock3 size={12}/> {elapsed}s</span>
          {telemetry?.hasCompletedPayload && telemetry?.onSkipAnimation && (
            <button type="button" className="theater-skip-btn" onClick={telemetry.onSkipAnimation}>
              Jump to Result <ChevronRight size={13}/>
            </button>
          )}
        </div>
      </div>

      <h2>{stageLabel}</h2>
      <p className="theater-sub">{statusError || `${report?.file_meta?.filename || 'Submission'} · Streaming bit-by-bit forensic decomposition`}</p>

      <div className="theater-progress-track" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}>
        <div className="theater-progress-fill" style={{width: `${progressPct}%`}}/>
      </div>

      {/* Intake Strip */}
      {intake && (
        <div className="theater-intake-strip">
          {intake.sha256 && <span>SHA-256: <code>{intake.sha256.slice(0, 14)}…</code></span>}
          {intake.mime_type && <span>MIME: <b>{intake.mime_type}</b></span>}
          {intake.size_bytes != null && <span>Size: <b>{fmtSize(intake.size_bytes)}</b></span>}
          {dims.word_count != null && <span>Words: <b>{dims.word_count}</b></span>}
          {dims.resolution && <span>Dims: <b>{dims.resolution}</b></span>}
          {dims.jpeg_quality_est != null && <span>JPEG Q: <b>~{dims.jpeg_quality_est}</b></span>}
          {dims.duration_sec != null && <span>Duration: <b>{dims.duration_sec}s</b></span>}
          {dims.sample_rate_hz != null && <span>Sample: <b>{dims.sample_rate_hz} Hz</b></span>}
        </div>
      )}
    </header>

    {/* 3-Column Live Forensic Command Theater Grid */}
    <div className="theater-grid">
      {/* LEFT: Live Media Decomposition Stage */}
      <section className="theater-col-stage" aria-label="Live media decomposition">
        <div className="theater-col-head">
          <ScanLine size={14} className="lime-icon"/>
          <span>Live Decomposition Stage</span>
        </div>

        <div className={'theater-media-canvas is-' + modality}>
          {modality === 'image' && submittedMedia?.fileUrl && (
            <div className="theater-img-wrap">
              <img src={submittedMedia.fileUrl} alt={report?.file_meta?.filename || 'Scanning image'}/>
              <div className="theater-scanline" aria-hidden="true"/>
            </div>
          )}

          {modality === 'text' && (
            <div className="theater-text-wrap">
              <div className="theater-token-wave" aria-hidden="true"/>
              <p>{(submittedMedia?.text || 'Analyzing submitted text passage across stylometry, curvature, humanizer syntax, and unicode traps…').slice(0, 620)}</p>
            </div>
          )}

          {modality === 'video' && submittedMedia?.fileUrl && (
            <div className="theater-img-wrap">
              <video src={submittedMedia.fileUrl} muted playsInline autoPlay loop/>
              <div className="theater-scanline" aria-hidden="true"/>
            </div>
          )}

          {modality === 'audio' && (
            <div className="theater-audio-wrap">
              <div className="theater-eq-bars" aria-hidden="true">
                {Array.from({length: 22}, (_, i) => (
                  <span key={i} style={{animationDelay: `${(i % 7) * 90}ms`}}/>
                ))}
              </div>
              <small>Decomposing spectral phase, glottal jitter &amp; 250ms room-tone segments…</small>
            </div>
          )}
        </div>
      </section>

      {/* CENTER: Live Forensic Signal Checks */}
      <section className="theater-col-walls" aria-label="Forensic signal checks">
        <div className="theater-col-head">
          <Cpu size={14} className="lime-icon"/>
          <span>Forensic Signal Checks</span>
        </div>
        <div className="theater-wall-list">
          {mergedWalls.map((w, idx) => {
            const st = String(w.status || 'QUEUED').toLowerCase();
            const isOpen = openWallId === w.wall_id;
            const hasDetails = Boolean(w.plain_english && st !== 'queued' && st !== 'analyzing');
            return <div key={w.wall_id} className={'theater-wall-row tone-' + st}>
              <button
                type="button"
                className="theater-wall-btn"
                disabled={!hasDetails}
                onClick={() => setOpenWallId(isOpen ? null : w.wall_id)}
              >
                <span className="tw-id">{String(idx + 1).padStart(2, '0')}</span>
                <span className="tw-main">
                  <strong>{w.name}</strong>
                  <small>{hasDetails ? 'Technical Details available' : 'Awaiting inspection'}</small>
                </span>
                <span className="tw-right">
                  {typeof w.ai_probability === 'number' && (
                    <span className="tw-prob">{Math.round(w.ai_probability * 100)}% AI</span>
                  )}
                  <span className={'tw-status tone-' + st}>
                    {st === 'analyzing' && <LoaderCircle size={11} className="spin"/>}
                    {w.status === 'BLINDED' ? 'UNAVAILABLE' : w.status}
                  </span>
                </span>
              </button>
              {isOpen && hasDetails && (
                <div className="theater-wall-detail">
                  <p>{w.plain_english}</p>
                  {Object.keys(w.technical_metrics || {}).length > 0 && (
                    <pre>{JSON.stringify({signal_code: w.code, ...w.technical_metrics}, null, 2)}</pre>
                  )}
                </div>
              )}
            </div>;
          })}
        </div>
      </section>

      {/* RIGHT: Live Verification Agents & Audit Log */}
      <section className="theater-col-ladder" aria-label="Verification agents">
        <div className="theater-col-head">
          <GitBranch size={14} className="lime-icon"/>
          <span>Verification Agents · Live Audit</span>
        </div>

        <div className="theater-ladder-stack">
          {activeAgentsList.map((name, i) => {
            const ev = liveAgents?.[name];
            const st = ev?.status || (currentIdx >= 4 && i === 0 ? 'running' : 'waiting');
            const metaInfo = LADDER_AGENTS[name] || LADDER_AGENTS.TITAN;
            return <div key={name} className={'theater-agent-card is-' + st + (name === 'ALEXANDER' ? ' is-judge' : '')}>
              <div className="tac-top">
                <span className="tac-avatar"><img src={metaInfo.portrait} alt={name}/></span>
                <div className="tac-meta">
                  <strong>{name} · {metaInfo.shortRole}</strong>
                  <small>{st === 'completed' ? (ev?.action || 'COMPLETE') : st === 'running' ? (name === 'ALEXANDER' ? 'Weighing swarm debate…' : 'Cross-examining evidence…') : 'Standby'}</small>
                </div>
                <span className={'tac-state is-' + st}>
                  {st === 'running' ? <LoaderCircle size={12} className="spin"/> : st === 'completed' ? <Check size={12}/> : '·'}
                </span>
              </div>
              {ev?.summary && <p className="tac-summary">{ev.summary}</p>}
            </div>;
          })}
        </div>

        {isSwarm && liveDebate.length > 0 && (
          <div className="theater-debate-feed" aria-label="Live swarm debate">
            <div className="tt-head">SWARM DEBATE · LIVE EXCHANGE</div>
            <div className="tdf-list">
              {liveDebate.map((turn, idx) => (
                <div key={turn.id || idx} className="tdf-item">
                  <div className="tdf-speakers">
                    <strong>{turn.speaker}</strong>
                    <span>→ {turn.target}</span>
                    {turn.stance && <em className="tdf-stance">{turn.stance}</em>}
                  </div>
                  <p>{turn.message || turn.statement}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="theater-terminal" aria-label="Agent forensic terminal log">
          <div className="tt-head">LIVE FORENSIC LOG</div>
          <div className="tt-body">
            {liveLogs.length === 0 ? (
              <div className="tt-line is-muted">&gt; Initializing signal decomposition pipelines…</div>
            ) : liveLogs.map(item => (
              <div key={item.id} className="tt-line">
                <span className="tt-agent">[{item.agent}]</span> {item.text}
              </div>
            ))}
            <div ref={logsEndRef}/>
          </div>
        </div>
      </section>
    </div>
  </div>;
}

/* =========================================================================
   RADIAL TRUST SCORE GAUGE (Matches Image-1 Reference Layout Across Modalities)
   ========================================================================= */
function VerdictRingGauge({report, meta}) {
  const strength = report?.verdict?.evidence_strength || 'Insufficient';
  const scorePct = report?.verdict?.trust_score_pct;
  const hasNumeric = typeof scorePct === 'number' && Number.isFinite(scorePct);
  const isUnverifiable = meta.tone === 'uncertain' || !hasNumeric;
  const arcPct = hasNumeric ? scorePct : 22;

  const r = 56;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - arcPct / 100);
  const badgeText = meta.tone === 'authentic'
    ? (hasNumeric
        ? (scorePct >= 80 ? 'High Authenticity' : scorePct >= 65 ? 'Likely Authentic' : 'Leaning Authentic')
        : 'Authentic')
    : meta.tone === 'ai'
      ? (hasNumeric && scorePct <= 20 ? 'Strong AI Signals' : 'AI Indicators Flagged')
      : meta.label;

  return <div className="gauge-box">
    <div className="gauge-ring-wrap">
      <svg viewBox="0 0 136 136" className="gauge-svg" aria-hidden="true">
        <defs>
          <filter id="ts-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="3.5" result="blur"/>
            <feMerge>
              <feMergeNode in="blur"/>
              <feMergeNode in="SourceGraphic"/>
            </feMerge>
          </filter>
        </defs>
        <circle cx="68" cy="68" r={r} className="gauge-track"/>
        <circle
          cx="68"
          cy="68"
          r={r}
          className="gauge-arc"
          style={{
            stroke: meta.color,
            strokeDasharray: isUnverifiable ? '6 6' : `${c} ${c}`,
            strokeDashoffset: isUnverifiable ? 0 : offset,
          }}
          filter={!isUnverifiable ? 'url(#ts-glow)' : undefined}
        />
      </svg>
      <div className="gauge-center">
        {hasNumeric ? (
          <>
            <strong className="gauge-num">{scorePct}%</strong>
            <small>{meta.tone === 'authentic' ? 'Trusted' : meta.tone === 'ai' ? 'AI Signal' : meta.short}</small>
          </>
        ) : (
          <>
            <span className={'gauge-icon-badge tone-' + meta.tone}><meta.Icon size={24}/></span>
            <small>Unverified</small>
          </>
        )}
      </div>
    </div>

    <span className={'gauge-verdict-pill tone-' + meta.tone}>
      <meta.Icon size={13}/>
      <span>{badgeText}</span>
    </span>
  </div>;
}

/* =========================================================================
   TEXT SENTENCE & SEGMENT HIGHLIGHTING (Interactive Popovers + Unicode Toggle)
   ========================================================================= */
const HIDDEN_UNICODE_RE = /([\u00ad\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff])/g;

function renderHiddenChars(str, reveal) {
  if (!reveal || !str) return str;
  return str.replace(HIDDEN_UNICODE_RE, ch => `[U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}]`);
}

const AI_STIFF_RE = /\b(moreover|furthermore|nevertheless|consequently|in conclusion|it is important to note|worth noting|testament to|tapestry|labyrinth|underscores?|stark contrast|ecosystem|as if the (?:sky|air)|with a weight they had not earned|borrowed time|half-truths|like something that had never|that had never held light|forgotten how to breathe|not one of them|not a single)\b/i;
const NEG_TRIPLET_RE = /\b(?:did not|didn't)\s+\w+\s+so much as\b|\bnot\s+\w+\.\s*not\s+\w+\.|^Not\s+(?:one|a|even)\b/i;
const LITRPG_RE = /\[(?:Class|System|Condition|Skill|Alert|Level|Status|Quest|Ability)[^\]\n]{1,70}\]/i;
const HUMANIZER_LEX_RE = /\b(delve|utilize|facilitate|meticulously|paramount|pivotal|seamlessly|myriad|plethora)\b/i;

function classifySentenceVoice(sentence, verdictCode) {
  const trimmed = String(sentence || '').trim();
  if (!trimmed) return null;
  const words = trimmed.split(/\s+/).filter(Boolean);
  const isQuoted = /^[“"']/.test(trimmed);

  if (HIDDEN_UNICODE_RE.test(sentence)) {
    return {
      category: 'mixed',
      wallCode: 'Hidden Unicode Steganography',
      reason: 'Invisible formatting or zero-width marker detected in this line.',
    };
  }
  if (LITRPG_RE.test(trimmed) || AI_STIFF_RE.test(trimmed) || NEG_TRIPLET_RE.test(trimmed)) {
    return {
      category: 'ai',
      wallCode: 'AI Stiffness & Structural Anomaly',
      reason: 'LLM negation parallelism, stacked figurative simile, or system-prompt bracket structure.',
    };
  }
  if (verdictCode === 'AI_GENERATED' && !isQuoted && words.length <= 5 && /[.!]$/.test(trimmed)) {
    return {
      category: 'ai',
      wallCode: 'AI Fragment Cadence',
      reason: 'Short dramatic LLM fragment cadence paired with surrounding synthetic prose.',
    };
  }
  if (HUMANIZER_LEX_RE.test(trimmed) || (verdictCode === 'HUMANIZED_AI' && isQuoted && words.length <= 7)) {
    return {
      category: 'mixed',
      wallCode: 'Humanized / Rewritten Cadence',
      reason: 'Paraphraser lexical substitution or clipped dialogue-ping-pong compression.',
    };
  }
  return {
    category: 'human',
    wallCode: 'Human Voice & Cadence',
    reason: 'Natural narrative phrasing and organic sentence structure.',
  };
}

function splitUnannotatedSentences(slice, verdictCode, aiPct) {
  if (!slice) return [];
  const parts = slice.match(/[^\n.!?"”]+(?:[.!?]+["”']?|\n+)|[^\n]+|\n+/g) || [slice];
  return parts.map(part => {
    const cls = classifySentenceVoice(part, verdictCode, aiPct);
    if (!cls) return {text: part, category: null};
    return {text: part, ...cls};
  });
}

function HighlightedPassage({text, sectionAnalysis, formattingHighlights, textSpans, verdictCode, aiPct}) {
  const [selectedSpan, setSelectedSpan] = useState(null);
  const [showUnicode, setShowUnicode] = useState(false);
  const [activeFilter, setActiveFilter] = useState(null);

  const segments = useMemo(() => {
    if (!text) return [];
    const rawSpans = [];
    (textSpans || []).forEach(sp => {
      if (typeof sp.start_char === 'number' && typeof sp.end_char === 'number' && sp.end_char > sp.start_char) {
        rawSpans.push({
          start: sp.start_char,
          end: Math.min(text.length, sp.end_char),
          category: sp.category === 'unicode' ? 'mixed' : (sp.category === 'authentic' ? 'human' : (sp.category || 'ai')),
          wallCode: sp.wall_code || 'Highlighted Signal',
          reason: sp.reason || 'Detected anomaly span.',
          score: sp.score,
        });
      }
    });
    (sectionAnalysis || []).forEach(sec => {
      if (typeof sec.start_char === 'number' && typeof sec.end_char === 'number' && sec.end_char > sec.start_char) {
        rawSpans.push({
          start: sec.start_char,
          end: Math.min(text.length, sec.end_char),
          category: sec.category === 'humanized' ? 'mixed' : sec.category,
          wallCode: 'Stylistic Cadence',
          reason: sec.note || 'Sliding-window stylistic classification.',
        });
      }
    });
    (formattingHighlights || []).forEach(sp => {
      if (typeof sp.start_char === 'number' && typeof sp.end_char === 'number' && sp.end_char > sp.start_char) {
        rawSpans.push({
          start: sp.start_char,
          end: Math.min(text.length, sp.end_char),
          category: 'mixed',
          wallCode: 'Hidden Characters & Formatting',
          reason: sp.reason || 'Hidden formatting / homoglyph character.',
        });
      }
    });
    if (!rawSpans.length) return splitUnannotatedSentences(text, verdictCode, aiPct);

    rawSpans.sort((a, b) => a.start - b.start || (a.end - a.start) - (b.end - b.start));
    const out = [];
    let cursor = 0;
    for (const sp of rawSpans) {
      if (sp.start > cursor) {
        out.push(...splitUnannotatedSentences(text.slice(cursor, sp.start), verdictCode, aiPct));
      }
      const start = Math.max(cursor, sp.start);
      if (sp.end > start) {
        if (sp.end - start >= text.length * 0.85 && !formattingHighlights?.length) {
          out.push(...splitUnannotatedSentences(text.slice(start, sp.end), verdictCode, aiPct));
        } else {
          out.push({
            text: text.slice(start, sp.end),
            category: sp.category,
            wallCode: sp.wallCode,
            reason: sp.reason,
            score: sp.score,
          });
        }
        cursor = sp.end;
      }
    }
    if (cursor < text.length) {
      out.push(...splitUnannotatedSentences(text.slice(cursor), verdictCode, aiPct));
    }
    return out;
  }, [text, sectionAnalysis, formattingHighlights, textSpans, verdictCode, aiPct]);

  const counts = useMemo(() => ({
    human: segments.filter(s => s.category === 'human').length,
    ai: segments.filter(s => s.category === 'ai').length,
    mixed: segments.filter(s => s.category === 'mixed').length,
  }), [segments]);

  return <div className="passage-box">
    <div className="passage-legend space">
      <div className="passage-chips">
        <button type="button" className={'legend-chip is-btn tone-authentic' + (activeFilter === 'human' ? ' is-active' : '')} onClick={() => setActiveFilter(f => f === 'human' ? null : 'human')}>
          Human voice ({counts.human})
        </button>
        <button type="button" className={'legend-chip is-btn tone-ai' + (activeFilter === 'ai' ? ' is-active' : '')} onClick={() => setActiveFilter(f => f === 'ai' ? null : 'ai')}>
          AI stiffness ({counts.ai})
        </button>
        <button type="button" className={'legend-chip is-btn tone-mixed' + (activeFilter === 'mixed' ? ' is-active' : '')} onClick={() => setActiveFilter(f => f === 'mixed' ? null : 'mixed')}>
          Humanized / Unicode ({counts.mixed})
        </button>
      </div>
      <button
        type="button"
        className={'unicode-toggle-btn' + (showUnicode ? ' is-on' : '')}
        onClick={() => setShowUnicode(u => !u)}
      >
        {showUnicode ? <EyeOff size={12}/> : <Eye size={12}/>}
        <span>{showUnicode ? 'Hide Unicode Markers' : 'Show Hidden Unicode'}</span>
      </button>
    </div>

    <p className="passage-body">
      {segments.map((seg, i) => seg.category
        ? <mark
            key={i}
            className={'hl-' + seg.category + (selectedSpan === seg ? ' is-focused' : '') + (activeFilter && activeFilter !== seg.category ? ' hl-dimmed' : '')}
            onClick={() => setSelectedSpan(cur => cur === seg ? null : seg)}
            title="Click to inspect forensic attribution"
          >{renderHiddenChars(seg.text, showUnicode)}</mark>
        : <span key={i}>{renderHiddenChars(seg.text, showUnicode)}</span>
      )}
    </p>

    {selectedSpan && (
      <div className="span-popover" role="status">
        <div>
          <strong>{selectedSpan.wallCode || 'Wall Signal'}</strong>
          {typeof selectedSpan.score === 'number' && <small> · Score {(selectedSpan.score * 100).toFixed(0)}%</small>}
          <p>{selectedSpan.reason}</p>
        </div>
        <button type="button" onClick={() => setSelectedSpan(null)} aria-label="Close popover"><X size={13}/></button>
      </div>
    )}
  </div>;
}

/* =========================================================================
   IMAGE VISUALIZATIONS: Side-by-Side ELA / Noise / Histogram + Compare Slider
   ========================================================================= */
function ImageForensicDeck({fileUrl, filename, metadata, report}) {
  const elaRef = useRef(null);
  const noiseRef = useRef(null);
  const histRef = useRef(null);
  const [zoom, setZoom] = useState(null);
  const [imgStats, setImgStats] = useState(null);
  const [overlayUrls, setOverlayUrls] = useState({ela: null, noise: null});
  const [compareMode, setCompareMode] = useState(false);
  const [sliderPos, setSliderPos] = useState(52);

  const serverOverlays = report?.localization?.image_overlays || {};
  const activeOverlaySrc = serverOverlays.trufor_heatmap_url || serverOverlays.ela_map_url || serverOverlays.ela_heatmap_data_url || serverOverlays.prnu_heatmap_data_url || overlayUrls.ela || overlayUrls.noise;

  useEffect(() => {
    if (!fileUrl) { setImgStats(null); return; }
    let cancelled = false;
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      const maxDim = 420;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(16, Math.round(img.width * scale));
      const h = Math.max(16, Math.round(img.height * scale));

      const srcCanvas = document.createElement('canvas');
      srcCanvas.width = w;
      srcCanvas.height = h;
      const sctx = srcCanvas.getContext('2d', {willReadFrequently: true});
      sctx.drawImage(img, 0, 0, w, h);
      const origData = sctx.getImageData(0, 0, w, h).data;

      // 1. Filled Translucent RGB Histogram
      if (histRef.current) {
        const hc = histRef.current;
        const hw = hc.width;
        const hh = hc.height;
        const hctx = hc.getContext('2d');
        hctx.clearRect(0, 0, hw, hh);
        const rBins = new Uint32Array(64);
        const gBins = new Uint32Array(64);
        const bBins = new Uint32Array(64);
        for (let i = 0; i < origData.length; i += 4) {
          rBins[origData[i] >> 2]++;
          gBins[origData[i + 1] >> 2]++;
          bBins[origData[i + 2] >> 2]++;
        }
        let maxCount = 1;
        for (let i = 0; i < 64; i++) {
          if (rBins[i] > maxCount) maxCount = rBins[i];
          if (gBins[i] > maxCount) maxCount = gBins[i];
          if (bBins[i] > maxCount) maxCount = bBins[i];
        }
        const denom = Math.log1p(maxCount) || 1;
        const binY = v => hh - (Math.log1p(v) / denom) * (hh - 12) - 4;
        const drawAreaChannel = (bins, stroke, fill) => {
          hctx.beginPath();
          hctx.moveTo(0, hh);
          for (let i = 0; i < 64; i++) {
            const x = (i / 63) * hw;
            hctx.lineTo(x, binY(bins[i]));
          }
          hctx.lineTo(hw, hh);
          hctx.closePath();
          hctx.fillStyle = fill;
          hctx.fill();

          hctx.beginPath();
          for (let i = 0; i < 64; i++) {
            const x = (i / 63) * hw;
            const y = binY(bins[i]);
            if (i === 0) hctx.moveTo(x, y);
            else hctx.lineTo(x, y);
          }
          hctx.strokeStyle = stroke;
          hctx.lineWidth = 1.6;
          hctx.stroke();
        };
        drawAreaChannel(bBins, 'rgba(84, 160, 255, 0.95)', 'rgba(84, 160, 255, 0.25)');
        drawAreaChannel(gBins, 'rgba(130, 255, 110, 0.95)', 'rgba(130, 255, 110, 0.22)');
        drawAreaChannel(rBins, 'rgba(255, 92, 108, 0.95)', 'rgba(255, 92, 108, 0.24)');

        // Calculate factual color balance percentage
        const activeBins = rBins.filter(v => v > 0).length;
        setImgStats({dynamicRange: Math.min(100, Math.round((activeBins / 64) * 100))});
      }

      // 2. Noise Residual Map
      if (noiseRef.current) {
        const nc = noiseRef.current;
        nc.width = w;
        nc.height = h;
        const nctx = nc.getContext('2d');
        const out = nctx.createImageData(w, h);
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const idx = (y * w + x) * 4;
            for (let c = 0; c < 3; c++) {
              const center = origData[idx + c] * 4;
              const neighbors =
                origData[((y - 1) * w + x) * 4 + c] +
                origData[((y + 1) * w + x) * 4 + c] +
                origData[(y * w + x - 1) * 4 + c] +
                origData[(y * w + x + 1) * 4 + c];
              const diff = Math.min(255, Math.abs(center - neighbors) * 4);
              out.data[idx + c] = c === 1 ? Math.min(255, diff * 1.08) : Math.round(diff * 0.85);
            }
            out.data[idx + 3] = 255;
          }
        }
        nctx.putImageData(out, 0, 0);
        try { setOverlayUrls(u => ({...u, noise: nc.toDataURL('image/png')})); } catch {}
      }

      // 3. Error Level Analysis in high-contrast violet-magenta residual heatmap
      const recompUrl = srcCanvas.toDataURL('image/jpeg', 0.72);
      const recomp = new window.Image();
      recomp.onload = () => {
        if (cancelled || !elaRef.current) return;
        const ec = elaRef.current;
        ec.width = w;
        ec.height = h;
        const ectx = ec.getContext('2d', {willReadFrequently: true});
        ectx.drawImage(recomp, 0, 0, w, h);
        const recompData = ectx.getImageData(0, 0, w, h).data;
        const diff = ectx.createImageData(w, h);
        for (let i = 0; i < origData.length; i += 4) {
          const dr = Math.abs(origData[i] - recompData[i]);
          const dg = Math.abs(origData[i + 1] - recompData[i + 1]);
          const db = Math.abs(origData[i + 2] - recompData[i + 2]);
          const mag = Math.min(255, ((dr + dg + db) / 3) * 14);
          // Violet -> Magenta -> Highlight gradient
          diff.data[i] = Math.min(255, 22 + mag * 1.05);
          diff.data[i + 1] = Math.min(255, 8 + mag * 0.32);
          diff.data[i + 2] = Math.min(255, 45 + mag * 1.3);
          diff.data[i + 3] = 255;
        }
        ectx.putImageData(diff, 0, 0);
        try { setOverlayUrls(u => ({...u, ela: ec.toDataURL('image/png')})); } catch {}
      };
      recomp.src = recompUrl;
    };
    img.src = fileUrl;
    return () => { cancelled = true; };
  }, [fileUrl]);

  return <div className="cockpit-media-deck">
    {/* Preview + Metadata Strip */}
    <div className="cockpit-preview-split">
      <div className="cockpit-image-stage is-relative">
        {fileUrl ? (
          compareMode && activeOverlaySrc ? (
            <div className="compare-slider-stage">
              <img src={fileUrl} alt={filename || 'Original image'} className="compare-img-base"/>
              <img
                src={activeOverlaySrc}
                alt="Forensic overlay"
                className="compare-img-overlay"
                style={{clipPath: `inset(0 ${100 - sliderPos}% 0 0)`}}
              />
              <div className="compare-divider" style={{left: `${sliderPos}%`}} aria-hidden="true"/>
              <input
                type="range"
                min="5"
                max="95"
                value={sliderPos}
                onChange={e => setSliderPos(Number(e.target.value))}
                className="compare-range"
                aria-label="Forensic Before and After comparison slider"
              />
            </div>
          ) : (
            <img src={fileUrl} alt={filename || 'Analyzed image'}/>
          )
        ) : (
          <div className="visual-unavailable compact">
            <Image size={20}/>
            <p>Image preview is available during active uploads.</p>
          </div>
        )}
        {fileUrl && activeOverlaySrc && (
          <button
            type="button"
            className={'compare-toggle-pill' + (compareMode ? ' is-on' : '')}
            onClick={() => setCompareMode(c => !c)}
          >
            <SlidersHorizontal size={12}/>
            <span>{compareMode ? 'Exit Compare' : 'Before / After Slider'}</span>
          </button>
        )}
      </div>
      <div className="cockpit-meta-card">
        <div className="meta-file-head">
          <Image size={15} className="lime-icon"/>
          <strong>{filename || 'Uploaded Image'}</strong>
        </div>
        <span className="meta-sub">
          {metadata?.width && metadata?.height ? `${metadata.width} × ${metadata.height} px` : 'Resolution evaluated'}
          {report?.file_meta?.size_bytes ? ` · ${(report.file_meta.size_bytes / 1024).toFixed(1)} KB` : ''}
        </span>
        <div className="meta-detail-box">
          <h5><Info size={12}/> File Metadata</h5>
          <p><strong>EXIF Fields:</strong> {metadata?.exif_field_count ? `${metadata.exif_field_count} embedded tag(s)` : 'No EXIF tags embedded'}</p>
          <p><strong>Compression:</strong> {metadata?.compression_tables_detected ? 'JPEG quantization tables present' : 'Unquantized / lossless structure'}</p>
          {metadata?.exif_fields?.length > 0 && (
            <p><strong>Tags:</strong> {metadata.exif_fields.slice(0, 5).join(', ')}</p>
          )}
        </div>
      </div>
    </div>

    {/* Side-by-Side 3-Panel Visual Inspection */}
    <div className="cockpit-vis-section">
      <div className="vis-section-head">
        <h4><Activity size={14} className="lime-icon"/> Visual &amp; Pixel Inspection</h4>
        {imgStats && <small>Color range utilization: {imgStats.dynamicRange}%</small>}
      </div>

      {fileUrl ? (
        <div className="img-triptych">
          <div className="triptych-card visual-stage">
            <div className="triptych-label">
              <span>Error Level Analysis</span>
              <button type="button" onClick={() => setZoom({title: 'Error Level Analysis (ELA)', src: elaRef.current?.toDataURL()})}>Expand</button>
            </div>
            <canvas ref={elaRef} className="triptych-canvas" aria-label="Error Level Analysis visualization"/>
          </div>

          <div className="triptych-card visual-stage">
            <div className="triptych-label">
              <span>Noise Pattern</span>
              <button type="button" onClick={() => setZoom({title: 'High-Frequency Noise Pattern', src: noiseRef.current?.toDataURL()})}>Expand</button>
            </div>
            <canvas ref={noiseRef} className="triptych-canvas" aria-label="Noise pattern visualization"/>
          </div>

          <div className="triptych-card histogram-box">
            <div className="triptych-label">
              <span>RGB Channel Histogram</span>
            </div>
            <canvas ref={histRef} width={360} height={150} className="triptych-canvas hist-canvas" aria-label="RGB Channel Histogram"/>
          </div>
        </div>
      ) : (
        <div className="visual-unavailable">
          <Eye size={18}/>
          <p>Error Level Analysis, Noise Pattern residuals, and RGB Channel Histogram are rendered locally when inspecting an uploaded image in the active session.</p>
        </div>
      )}
    </div>

    {zoom?.src && (
      <div className="vis-modal-backdrop" onClick={() => setZoom(null)}>
        <div className="vis-modal" onClick={e => e.stopPropagation()}>
          <div className="vis-modal-head">
            <strong>{zoom.title}</strong>
            <button type="button" onClick={() => setZoom(null)} aria-label="Close expanded view"><X size={16}/></button>
          </div>
          <img src={zoom.src} alt={zoom.title}/>
        </div>
      </div>
    )}
  </div>;
}

/* =========================================================================
   AUDIO VISUALIZATIONS: Custom Waveform Player + Magma Spectrogram + Live F0 Pitch
   ========================================================================= */
function estimateF0(frame, sampleRate) {
  const minLag = Math.floor(sampleRate / 340);
  const maxLag = Math.min(frame.length - 1, Math.floor(sampleRate / 65));
  let energy = 0;
  for (let i = 0; i < frame.length; i++) energy += frame[i] * frame[i];
  if (energy / frame.length < 0.0004) return 0;

  let bestLag = 0;
  let bestCorr = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    let norm = 0;
    for (let i = 0; i < frame.length - lag; i++) {
      corr += frame[i] * frame[i + lag];
      norm += frame[i] * frame[i] + frame[i + lag] * frame[i + lag];
    }
    const r = norm > 0 ? (2 * corr) / norm : 0;
    if (r > bestCorr) { bestCorr = r; bestLag = lag; }
  }
  return bestCorr > 0.48 && bestLag > 0 ? sampleRate / bestLag : 0;
}

function AudioForensicDeck({fileUrl, filename, metadata, segments, report}) {
  const audioRef = useRef(null);
  const waveRef = useRef(null);
  const specRef = useRef(null);
  const pitchRef = useRef(null);
  const peaksRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(metadata?.duration_sec || 0);
  const [decodeErr, setDecodeErr] = useState('');

  // Draw / redraw waveform with shaded AI/cloned speech intervals synced to playback ratio
  function paintWaveform(progressRatio = 0) {
    const wc = waveRef.current;
    const peaks = peaksRef.current;
    if (!wc || !peaks) return;
    const ctx = wc.getContext('2d');
    const W = wc.width;
    const H = wc.height;
    ctx.clearRect(0, 0, W, H);
    const totalSec = duration || metadata?.duration_sec || 1;
    const aiRanges = (segments || []).filter(s => s.category === 'ai');

    // Shade synthetic / spliced intervals directly behind bars
    for (const seg of aiRanges) {
      const x1 = Math.max(0, Math.min(W, ((seg.start_sec || 0) / totalSec) * W));
      const x2 = Math.max(x1 + 4, Math.min(W, ((seg.end_sec || (seg.start_sec || 0) + 1) / totalSec) * W));
      ctx.fillStyle = 'rgba(255, 110, 102, 0.22)';
      ctx.fillRect(x1, 0, x2 - x1, H);
    }

    const bars = peaks.length;
    const gap = W / bars;
    const mid = H / 2;
    for (let i = 0; i < bars; i++) {
      const h = Math.max(4, peaks[i] * (H - 8));
      const x = i * gap;
      const frac = i / bars;
      const tAtBar = frac * totalSec;
      const inAi = aiRanges.some(s => tAtBar >= (s.start_sec || 0) && tAtBar <= (s.end_sec || 0));
      const played = frac <= progressRatio;
      ctx.fillStyle = inAi
        ? (played ? '#ff7b72' : 'rgba(255, 123, 114, 0.55)')
        : (played ? '#d1fe17' : 'rgba(209, 254, 23, 0.34)');
      ctx.fillRect(x, mid - h / 2, Math.max(2, gap - 1.5), h);
    }
  }

  useEffect(() => {
    if (!fileUrl) return;
    let cancelled = false;
    setDecodeErr('');
    fetch(fileUrl)
      .then(r => r.arrayBuffer())
      .then(buf => {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) throw new Error('Web Audio API unavailable.');
        const ctx = new Ctx();
        return ctx.decodeAudioData(buf).finally(() => ctx.close().catch(() => {}));
      })
      .then(decoded => {
        if (cancelled) return;
        const data = decoded.getChannelData(0);
        const sr = decoded.sampleRate;
        setDuration(decoded.duration);

        // 1. Symmetric Neon Waveform Bars (110 bars)
        const bars = 110;
        const block = Math.max(1, Math.floor(data.length / bars));
        const peaks = new Float32Array(bars);
        for (let b = 0; b < bars; b++) {
          let peak = 0;
          const start = b * block;
          for (let j = 0; j < block && start + j < data.length; j += 4) {
            const v = Math.abs(data[start + j]);
            if (v > peak) peak = v;
          }
          peaks[b] = Math.min(1, peak * 1.15);
        }
        peaksRef.current = peaks;
        paintWaveform(0);

        // 2. Inferno/Magma-style Frequency Spectrogram
        if (specRef.current) {
          const sc = specRef.current;
          const sctx = sc.getContext('2d');
          const W = sc.width;
          const H = sc.height;
          sctx.clearRect(0, 0, W, H);
          const cols = 78;
          const bins = 36;
          const win = 64;
          const hop = Math.max(win, Math.floor((data.length - win) / cols));
          const colW = W / cols;
          const binH = H / bins;
          for (let c = 0; c < cols; c++) {
            const offset = c * hop;
            for (let k = 0; k < bins; k++) {
              let re = 0;
              let im = 0;
              for (let n = 0; n < win; n++) {
                const s = data[offset + n] || 0;
                const ang = (2 * Math.PI * k * n) / win;
                re += s * Math.cos(ang);
                im -= s * Math.sin(ang);
              }
              const mag = Math.min(1, Math.pow(Math.sqrt(re * re + im * im) / 9, 0.72));
              // Midnight navy -> Electric crimson -> Amber gold ramp
              let r, g, b;
              if (mag < 0.45) {
                const t = mag / 0.45;
                r = Math.round(18 + 140 * t);
                g = Math.round(16 + 20 * t);
                b = Math.round(68 + 85 * t);
              } else {
                const t = (mag - 0.45) / 0.55;
                r = Math.round(158 + 97 * t);
                g = Math.round(36 + 175 * t);
                b = Math.round(153 * (1 - t) + 25 * t);
              }
              sctx.fillStyle = `rgb(${r},${g},${b})`;
              sctx.fillRect(c * colW, H - (k + 1) * binH, Math.ceil(colW), Math.ceil(binH));
            }
          }
        }

        // 3. Real Pitch Contour (F0 Hz across 40 windows)
        if (pitchRef.current) {
          const pc = pitchRef.current;
          const pctx = pc.getContext('2d');
          const W = pc.width;
          const H = pc.height;
          pctx.clearRect(0, 0, W, H);
          pctx.strokeStyle = 'rgba(255,255,255,0.06)';
          pctx.lineWidth = 1;
          for (let g = 1; g < 5; g++) {
            const gy = (g / 5) * H;
            pctx.beginPath(); pctx.moveTo(0, gy); pctx.lineTo(W, gy); pctx.stroke();
          }

          const slices = 42;
          const winLen = Math.min(2048, Math.max(512, Math.floor(sr * 0.045)));
          const stride = Math.max(1, Math.floor((data.length - winLen) / slices));
          const points = [];
          for (let i = 0; i < slices; i++) {
            const start = i * stride;
            if (start + winLen > data.length) break;
            const hz = estimateF0(data.subarray(start, start + winLen), sr);
            const x = (i / (slices - 1)) * (W - 12) + 6;
            const clampedHz = hz > 0 ? Math.max(55, Math.min(310, hz)) : null;
            const y = clampedHz ? H - ((clampedHz - 50) / 270) * (H - 16) - 8 : null;
            points.push({x, y});
          }

          pctx.beginPath();
          let started = false;
          for (const pt of points) {
            if (pt.y === null) { started = false; continue; }
            if (!started) { pctx.moveTo(pt.x, pt.y); started = true; }
            else pctx.lineTo(pt.x, pt.y);
          }
          pctx.strokeStyle = '#d1fe17';
          pctx.lineWidth = 2.4;
          pctx.stroke();
        }
      })
      .catch(() => {
        if (!cancelled) setDecodeErr('Acoustic decoding unavailable for this audio file.');
      });
    return () => { cancelled = true; };
  }, [fileUrl]);

  function togglePlay() {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) a.play().catch(() => {});
    else a.pause();
  }

  function seekTo(e) {
    const a = audioRef.current;
    const wc = waveRef.current;
    if (!a || !wc || !duration) return;
    const rect = wc.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    a.currentTime = frac * duration;
    paintWaveform(frac);
  }

  return <div className="cockpit-media-deck">
    {/* Sleek Audio Player + Waveform Scrubber */}
    <div className="cockpit-audio-player-card">
      <div className="audio-hero-meta">
        <span className="audio-orb-badge"><Mic size={20}/></span>
        <div>
          <strong>{filename || 'Uploaded Audio'}</strong>
          <small>
            {metadata?.format_label || 'Audio'} · {formatTime(duration || metadata?.duration_sec)}
            {metadata?.sample_rate_hz ? ` · ${(metadata.sample_rate_hz / 1000).toFixed(1)} kHz` : ''}
            {report?.file_meta?.size_bytes ? ` · ${(report.file_meta.size_bytes / 1024).toFixed(0)} KB` : ''}
          </small>
        </div>
      </div>

      {fileUrl ? (
        <div className="wave-scrubber-row">
          <button type="button" className="wave-play-btn" onClick={togglePlay} aria-label={playing ? 'Pause audio' : 'Play audio'}>
            {playing ? <Pause size={16}/> : <Play size={16}/>}
          </button>
          <span className="wave-time">{formatTime(currentTime)}</span>
          <canvas
            ref={waveRef}
            width={520}
            height={58}
            className="wave-canvas wave-interactive"
            onClick={seekTo}
            aria-label="Interactive audio waveform"
          />
          <span className="wave-time">{formatTime(duration)}</span>
          <audio
            ref={audioRef}
            src={fileUrl}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onTimeUpdate={() => {
              const t = audioRef.current?.currentTime || 0;
              setCurrentTime(t);
              paintWaveform(duration ? t / duration : 0);
            }}
            style={{display: 'none'}}
          />
        </div>
      ) : (
        <div className="visual-unavailable compact">
          <AudioLines size={18}/>
          <p>Waveform, spectrogram, pitch contour, and playback run locally when uploaded in an active session.</p>
        </div>
      )}
    </div>

    {/* Side-by-Side Spectrogram & Pitch Contour */}
    <div className="cockpit-vis-section">
      <div className="vis-section-head">
        <h4><AudioLines size={14} className="lime-icon"/> Audio Waveform &amp; Spectrogram</h4>
        {decodeErr && <small>{decodeErr}</small>}
      </div>

      {fileUrl ? (
        <div className="audio-duet-grid audio-canvases">
          <div className="triptych-card">
            <div className="triptych-label"><span>Frequency Spectrogram</span><small>0 – 8 kHz</small></div>
            <canvas ref={specRef} width={520} height={126} className="spec-canvas" aria-label="Frequency Spectrogram"/>
          </div>
          <div className="triptych-card">
            <div className="triptych-label"><span>Pitch Contour (F0)</span><small>50 – 300 Hz</small></div>
            <canvas ref={pitchRef} width={520} height={126} className="pitch-canvas" aria-label="Pitch Contour chart"/>
          </div>
        </div>
      ) : (
        <div className="visual-unavailable">
          <AudioLines size={18}/>
          <p>Spectrogram and pitch contour visualizations require active-session audio bytes.</p>
        </div>
      )}

      {segments?.length > 0 && (
        <div className="segment-list">
          <small>Assessed speech intervals {fileUrl ? '(click to seek playback)' : ''}</small>
          <div className="segment-chips">
            {segments.map((seg, i) => (
              <button
                key={i}
                type="button"
                disabled={!fileUrl}
                className={'segment-chip tone-' + (seg.category || 'uncertain')}
                onClick={() => {
                  if (audioRef.current) {
                    audioRef.current.currentTime = seg.start_sec;
                    audioRef.current.play().catch(() => {});
                  }
                }}
              >
                <Play size={11}/>
                <span>{formatTime(seg.start_sec)}–{formatTime(seg.end_sec)}</span>
                <em>{seg.label}</em>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  </div>;
}

/* =========================================================================
   VIDEO VISUALIZATIONS: Player + Real Extracted Keyframe Filmstrip
   ========================================================================= */
function VideoForensicDeck({fileUrl, filename, findings, report}) {
  const videoRef = useRef(null);
  const [frames, setFrames] = useState([]);
  const [playSec, setPlaySec] = useState(0);
  const [vidDur, setVidDur] = useState(findings.metadata?.duration_sec || 0);
  const rawTimeline = report?.localization?.video_timeline?.length
    ? report.localization.video_timeline
    : (findings.timeline_evidence || []);
  const frameEntries = rawTimeline.filter(e => e.kind === 'video_frame' || e.track === 'visual' || (!e.kind && !e.track && (e.timestamp_sec != null || e.start_sec != null)));

  // Extract genuine frame thumbnails cleanly at backend timestamps from uploaded MP4/MOV
  useEffect(() => {
    if (!fileUrl || !frameEntries.length) { setFrames([]); return; }
    let cancelled = false;
    const vid = document.createElement('video');
    vid.muted = true;
    vid.playsInline = true;
    vid.src = fileUrl;

    async function extract() {
      await new Promise(resolve => {
        vid.onloadeddata = resolve;
        vid.onerror = resolve;
      });
      if (cancelled || !vid.videoWidth) return;
      const cw = 240;
      const ch = Math.max(24, Math.round((vid.videoHeight / vid.videoWidth) * cw));
      const canvas = document.createElement('canvas');
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext('2d');
      const captured = [];
      for (let i = 0; i < Math.min(6, frameEntries.length); i++) {
        if (cancelled) return;
        const ev = frameEntries[i];
        vid.currentTime = Math.min(Math.max(0, ev.timestamp_sec ?? ev.start_sec ?? 0), Math.max(0.05, (vid.duration || 1) - 0.05));
        await new Promise(resolve => { vid.onseeked = resolve; });
        ctx.drawImage(vid, 0, 0, cw, ch);
        captured.push({
          ...ev,
          thumbUrl: canvas.toDataURL('image/jpeg', 0.78),
          tag: `F${String(i + 1).padStart(2, '0')}`,
        });
      }
      if (!cancelled) setFrames(captured);
    }

    extract().catch(() => {});
    return () => { cancelled = true; vid.removeAttribute('src'); };
  }, [fileUrl, rawTimeline.length]);

  const totalDur = Math.max(1, vidDur || findings.metadata?.duration_sec || 1);
  const normalizedTracks = useMemo(() => {
    const map = {visual: [], audio: [], lipsync: []};
    rawTimeline.forEach(ev => {
      const start = ev.start_sec ?? ev.timestamp_sec ?? 0;
      const end = ev.end_sec ?? Math.min(totalDur, start + Math.max(0.4, totalDur / 6));
      if (ev.track && map[ev.track]) {
        map[ev.track].push({...ev, start, end});
      } else if (ev.kind === 'video_frame') {
        map.visual.push({...ev, start, end});
      } else if (ev.kind === 'audio_segment') {
        map.audio.push({...ev, start, end});
      }
    });
    if (!map.visual.length) {
      map.visual.push({start: 0, end: totalDur, category: findings.frame_analysis?.status === 'Suspicious indicators' ? 'ai' : 'human', label: findings.frame_analysis?.status || 'Visual Frames'});
    }
    if (!map.audio.length) {
      map.audio.push({start: 0, end: totalDur, category: findings.audio_track_analysis?.available ? (findings.audio_track_analysis?.status === 'Synthetic voice indicators' ? 'ai' : 'human') : 'uncertain', label: findings.audio_track_analysis?.status || 'Audio Unavailable'});
    }
    if (!map.lipsync.length) {
      map.lipsync.push({start: 0, end: totalDur, category: findings.lip_sync_analysis?.supported ? 'human' : 'uncertain', label: findings.lip_sync_analysis?.status || 'Lip-Sync Not Active'});
    }
    return map;
  }, [rawTimeline, totalDur, findings]);

  return <div className="cockpit-media-deck">
    <div className="cockpit-preview-split">
      <div className="cockpit-video-stage media-evidence-box">
        {fileUrl ? (
          <video
            ref={videoRef}
            src={fileUrl}
            controls
            playsInline
            onLoadedMetadata={() => setVidDur(videoRef.current?.duration || vidDur)}
            onTimeUpdate={() => setPlaySec(videoRef.current?.currentTime || 0)}
          />
        ) : (
          <div className="visual-unavailable compact">
            <Video size={20}/>
            <p>Interactive video playback is available during the active upload session.</p>
          </div>
        )}
      </div>

      <div className="cockpit-meta-card">
        <div className="meta-file-head">
          <Video size={15} className="lime-icon"/>
          <strong>{filename || 'Uploaded Video'}</strong>
        </div>
        <span className="meta-sub">
          {findings.metadata?.container_valid ? 'MP4 / MOV' : 'Video'}
          {findings.metadata?.duration_sec ? ` · ${findings.metadata.duration_sec}s` : ''}
          {findings.metadata?.resolution ? ` · ${findings.metadata.resolution}` : ''}
        </span>
        <div className="meta-detail-box">
          <h5><Cpu size={12}/> Stream Details</h5>
          <p><strong>Analyzed Frames:</strong> {findings.frame_analysis?.sampled_count ?? 0}</p>
          <p><strong>Audio Track:</strong> {findings.audio_track_analysis?.status || 'Unavailable'}</p>
          <p><strong>Lip-Sync Check:</strong> {findings.lip_sync_analysis?.status || 'Not supported'}</p>
        </div>
      </div>
    </div>

    {/* Extracted Keyframe Filmstrip / Timeline Evidence */}
    <div className="cockpit-vis-section">
      <div className="vis-section-head">
        <h4><Film size={14} className="lime-icon"/> Video Playback &amp; Timeline Evidence</h4>
        <div className="dot-legend">
          <span><i className="dot tone-authentic"/> No notable sign</span>
          <span><i className="dot tone-mixed"/> Mixed / review</span>
          <span><i className="dot tone-ai"/> Elevated sign</span>
        </div>
      </div>

      {frames.length > 0 ? (
        <div className="filmstrip-grid">
          {frames.map((fr, i) => (
            <button
              key={i}
              type="button"
              className="filmstrip-tile"
              onClick={() => {
                if (videoRef.current) {
                  videoRef.current.currentTime = fr.timestamp_sec || 0;
                  videoRef.current.play().catch(() => {});
                }
              }}
              title={fr.status}
            >
              <span className="filmstrip-thumb-box">
                <img src={fr.thumbUrl} alt={fr.label}/>
              </span>
              <span className="filmstrip-foot">
                <i className={'dot tone-' + (fr.category === 'human' ? 'authentic' : fr.category === 'ai' ? 'ai' : 'mixed')}/>
                <strong>{fr.tag}</strong>
                <small>{fr.timestamp_sec?.toFixed(1)}s</small>
              </span>
            </button>
          ))}
        </div>
      ) : rawTimeline.length > 0 ? (
        <div className="segment-chips">
          {rawTimeline.map((ev, i) => (
            <button
              key={i}
              type="button"
              disabled={!fileUrl}
              className={'segment-chip tone-' + (ev.category || 'uncertain')}
              onClick={() => {
                if (videoRef.current) {
                  videoRef.current.currentTime = ev.start_sec ?? ev.timestamp_sec ?? 0;
                  videoRef.current.play().catch(() => {});
                }
              }}
            >
              <Play size={11}/>
              <span>{ev.label}</span>
              <em>{ev.status || ''}</em>
            </button>
          ))}
        </div>
      ) : (
        <div className="visual-unavailable">
          <Video size={18}/>
          <p>No timestamped video frames were extracted for this file.</p>
        </div>
      )}

      {/* 3-Track Synchronized Timeline: Visual / Audio / Lip-Sync */}
      <div className="sync-timeline-card">
        <div className="sync-timeline-head">
          <span>Synchronized 3-Track Forensic Timeline</span>
          <small>{formatTime(playSec)} / {formatTime(totalDur)}</small>
        </div>
        <div className="sync-tracks-wrap">
          <div className="sync-playhead" style={{left: `calc(76px + ${(Math.min(1, playSec / totalDur) * 100).toFixed(1)}% * 0.84)`}} aria-hidden="true"/>
          {[['visual', 'Visual'], ['audio', 'Audio'], ['lipsync', 'Lip-Sync']].map(([trackKey, trackTitle]) => (
            <div key={trackKey} className="sync-track-row">
              <span className="sync-track-label">{trackTitle}</span>
              <div className="sync-track-lane">
                {normalizedTracks[trackKey].map((blk, bi) => {
                  const leftPct = Math.max(0, Math.min(98, (blk.start / totalDur) * 100));
                  const widthPct = Math.max(4, Math.min(100 - leftPct, ((blk.end - blk.start) / totalDur) * 100));
                  return <button
                    key={bi}
                    type="button"
                    disabled={!fileUrl}
                    className={'sync-seg tone-' + (blk.category || 'uncertain')}
                    style={{left: `${leftPct}%`, width: `${widthPct}%`}}
                    title={blk.label}
                    onClick={() => {
                      if (videoRef.current) {
                        videoRef.current.currentTime = blk.start || 0;
                        videoRef.current.play().catch(() => {});
                      }
                    }}
                  >
                    <span>{blk.label}</span>
                  </button>;
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  </div>;
}

/* =========================================================================
   DATA CHARTS: SVG Segment Donut, Keyword Bars, & Signal Sparkline
   ========================================================================= */
function TextSegmentDonut({sectionAnalysis, report}) {
  const list = sectionAnalysis || [];
  const counts = list.reduce((acc, s) => {
    const k = s.category === 'ai' ? 'ai' : s.category === 'human' ? 'human' : 'mixed';
    acc[k]++;
    return acc;
  }, {human: 0, mixed: 0, ai: 0});
  const total = list.length || 1;
  const authFallback = typeof report?.verdict?.authentic_pct === 'number' ? report.verdict.authentic_pct : null;
  const aiFallback = typeof report?.verdict?.ai_probability_pct === 'number' ? report.verdict.ai_probability_pct : null;
  const humanPct = list.length ? Math.round((counts.human / total) * 100) : (authFallback ?? 100);
  const aiPct = list.length ? Math.round((counts.ai / total) * 100) : (aiFallback ?? 0);
  const mixedPct = Math.max(0, 100 - humanPct - aiPct);
  const segCount = list.length || 1;

  const r = 41;
  const c = 2 * Math.PI * r;
  const segments = [
    {key: 'human', label: 'Human-like', pct: humanPct, stroke: 'url(#seg-grad-human)', dot: '#d1fe17'},
    {key: 'ai', label: 'AI-like', pct: aiPct, stroke: 'url(#seg-grad-ai)', dot: '#ff7b72'},
    {key: 'mixed', label: 'Mixed', pct: mixedPct, stroke: 'url(#seg-grad-mixed)', dot: '#8c96a4'},
  ];
  const activeSegs = segments.filter(s => s.pct > 0);
  const gap = activeSegs.length > 1 ? 4 : 0;
  let offsetAccum = 0;
  const arcData = activeSegs.map(s => {
    const rawLen = (s.pct / 100) * c;
    const drawLen = Math.max(2, rawLen - gap);
    const item = {...s, drawLen, offset: -offsetAccum};
    offsetAccum += rawLen;
    return item;
  });

  const dominant = segments.slice().sort((a, b) => b.pct - a.pct)[0];
  const centerWord = dominant.key === 'human' ? 'Human' : dominant.key === 'ai' ? 'AI' : 'Mixed';

  return <div className="subchart-card subchart-card-rich">
    <div className="subchart-head">
      <span className="subchart-title"><Layers size={14} className="lime-icon"/> Segment Composition</span>
      <span className="seg-badge-pill">{segCount} {segCount === 1 ? 'segment' : 'segments'}</span>
    </div>
    <div className="donut-row">
      <div className="donut-wrap">
        <svg viewBox="0 0 112 112" className="donut-svg" aria-hidden="true">
          <defs>
            <linearGradient id="seg-grad-human" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#65d41f"/>
              <stop offset="100%" stopColor="#d1fe17"/>
            </linearGradient>
            <linearGradient id="seg-grad-ai" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ef4444"/>
              <stop offset="100%" stopColor="#ff8e88"/>
            </linearGradient>
            <linearGradient id="seg-grad-mixed" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#64748b"/>
              <stop offset="100%" stopColor="#cbd5e1"/>
            </linearGradient>
            <filter id="seg-ring-glow" x="-25%" y="-25%" width="150%" height="150%">
              <feGaussianBlur stdDeviation="2.6" result="blur"/>
              <feMerge>
                <feMergeNode in="blur"/>
                <feMergeNode in="SourceGraphic"/>
              </feMerge>
            </filter>
          </defs>
          <circle cx="56" cy="56" r="30" className="donut-inner-tick"/>
          <circle cx="56" cy="56" r={r} className="donut-track"/>
          {arcData.map(seg => (
            <circle
              key={seg.key}
              cx="56"
              cy="56"
              r={r}
              className="donut-seg"
              strokeLinecap={activeSegs.length > 1 ? 'round' : 'butt'}
              filter={seg.key !== 'mixed' ? 'url(#seg-ring-glow)' : undefined}
              style={{
                stroke: seg.stroke,
                strokeDasharray: `${seg.drawLen} ${c}`,
                strokeDashoffset: seg.offset,
              }}
            />
          ))}
        </svg>
        <div className="donut-center">
          <strong>{dominant.pct}%</strong>
          <small className={'tone-' + dominant.key}>{centerWord}</small>
        </div>
      </div>
      <div className="seg-legend-pills">
        {segments.map(s => (
          <div key={s.key} className={'seg-stat-row' + (s.pct > 0 ? ' is-lit' : '')}>
            <div className="seg-stat-top">
              <span className="seg-stat-name"><i style={{background: s.dot}}/>{s.label}</span>
              <strong>{s.pct}%</strong>
            </div>
            <div className="seg-stat-track">
              <div className="seg-stat-bar" style={{width: `${s.pct}%`, background: s.dot}}/>
            </div>
          </div>
        ))}
      </div>
    </div>
  </div>;
}

function buildAgentVerdict(report, meta, rightInsights, rightBars, modality) {
  const resolvedName = report?.verdict?.resolved_by || report?.selected_agent || 'TITAN';
  const agent = LADDER_AGENTS[resolvedName] || LADDER_AGENTS.TITAN;
  const escalationPath = report?.verdict?.escalation_path || [resolvedName];
  const agentChain = report?.agent_chain || {};
  const isSwarm = report?.mode === 'swarm' || report?.mode === 'deep_swarm' || resolvedName === 'ALEXANDER';
  const creditsUsed = report?.credits_used ?? (isSwarm ? 30 : agent.credits);
  const code = report?.verdict?.code;
  const aiPct = report?.verdict?.ai_probability_pct;
  const authPct = report?.verdict?.authentic_pct;
  const hasNums = typeof aiPct === 'number' && typeof authPct === 'number';
  const isUnverifiable = meta.tone === 'uncertain' || (!hasNums && code === 'LOW_SIGNAL_UNVERIFIABLE');
  const isHybrid = code === 'HYBRID';
  const isAi = !isUnverifiable && !isHybrid && (
    code === 'AI_GENERATED' || code === 'HUMANIZED_AI' || meta.tone === 'ai'
  );

  const binaryLabel = isUnverifiable
    ? 'UNVERIFIED'
    : isHybrid
      ? 'HYBRID'
      : code === 'HUMANIZED_AI'
        ? 'HUMANIZED AI'
        : isAi
          ? 'AI'
          : 'NOT AI';
  const binaryTone = isUnverifiable ? 'uncertain' : isHybrid ? 'mixed' : isAi ? 'ai' : 'not-ai';
  const shortDeclaration = isUnverifiable
    ? `${agent.name}: Signal insufficient.`
    : isHybrid
      ? `${agent.name} declares: HYBRID.`
      : isAi
        ? `${agent.name} declares: AI.`
        : `${agent.name} declares: NOT AI.`;

  const summaryLine = report?.verdict?.headline || (
    isUnverifiable
      ? `Submitted ${modality} did not carry enough measurable signal.`
      : isAi
        ? `Synthetic markers flagged${hasNums ? ` (${aiPct}% AI vs ${authPct}% Human)` : ''}.`
        : `Checks support authentic origin${hasNums ? ` (${authPct}% Authentic vs ${aiPct}% AI)` : ''}.`
  );

  const fullStatement =
    agentChain?.alexander?.judge_reasoning ||
    agentChain?.orion?.judge_reasoning ||
    agentChain?.jupiter?.summary_for_orion ||
    agentChain?.mars?.headline ||
    agentChain?.titan?.headline ||
    report?.verdict?.headline ||
    meta.detail;

  const activeAgentNode = agentChain?.[resolvedName.toLowerCase()] || {};
  const cardSummary = activeAgentNode.agent_summary || (
    isUnverifiable
      ? `Submitted ${modality} did not carry enough measurable signal.`
      : isHybrid
        ? `This ${modality} blends real human material with AI-generated or edited segments. Open the full brief to inspect where each signal shifts.`
        : isAi
          ? `My review points to synthetic AI markers across this ${modality} (${aiPct ?? 90}% confidence). Open the full brief to see where it looks AI and how tics were masked.`
          : `My review aligns with authentic human creation across this ${modality} (${authPct ?? 90}% confidence). Open the full brief to inspect the verified signals.`
  );

  const proofPoints = (rightBars
    ? rightBars.map(b => ({label: `${b.label}: ${b.display}`, ok: b.value >= 50}))
    : (rightInsights || []).map(i => ({label: i.label, ok: i.ok, info: i.info}))
  ).slice(0, 4);

  return {
    name: agent.name,
    role: agent.role,
    shortRole: agent.shortRole,
    portrait: agent.portrait,
    isSwarm,
    creditsUsed,
    escalationPath,
    agentChain,
    debateTranscript: report?.debate_transcript || [],
    agentRulings: Array.isArray(report?.agent_rulings) ? report.agent_rulings : (agentChain?.alexander?.agent_rulings || []),
    certSha: report?.verdict?.certificate_sha256 || '',
    binaryLabel,
    binaryTone,
    isAi: isAi || code === 'HUMANIZED_AI',
    isHybrid,
    isUnverifiable,
    aiPct: hasNums ? aiPct : null,
    authPct: hasNums ? authPct : null,
    shortDeclaration,
    summaryLine,
    cardSummary,
    fullStatement,
    proofPoints,
    modality,
  };
}

function AgentVerdictCard({agentVerdict, onOpen}) {
  const Icon = agentVerdict.isUnverifiable
    ? CircleHelp
    : agentVerdict.isHybrid
      ? Layers
      : agentVerdict.isAi
        ? ShieldAlert
        : ShieldCheck;
  return <div className={'cockpit-card agent-verdict-card tone-' + agentVerdict.binaryTone}>
    <img src={agentVerdict.portrait} alt="" className="agent-card-ambient" aria-hidden="true"/>
    <div className="agent-card-scrim" aria-hidden="true"/>
    <div className="agent-card-inner">
      <button type="button" className="agent-card-main-trigger" onClick={() => onOpen(agentVerdict.name)}>
        <div className="agent-card-top">
          <div className="agent-id-cluster">
            <div className="agent-avatar-frame">
              <img src={agentVerdict.portrait} alt={`${agentVerdict.name} portrait`}/>
            </div>
            <div>
              <span className="agent-kicker">{agentVerdict.shortRole || 'All-Rounder'} · {agentVerdict.creditsUsed} cr</span>
              <strong>AGENT {agentVerdict.name}</strong>
            </div>
          </div>
          <span className="agent-open-pill">Full brief <ChevronRight size={13}/></span>
        </div>

        <div className="agent-binary-banner">
          <span className={'agent-binary-stamp tone-' + agentVerdict.binaryTone}>
            <Icon size={16}/>
            <strong>{agentVerdict.binaryLabel}</strong>
          </span>
          <span className="agent-call-tag">
            {agentVerdict.name === 'ALEXANDER' ? 'IRON-CLAD RULING' : agentVerdict.isUnverifiable ? 'INSUFFICIENT' : agentVerdict.isHybrid ? 'LOCALIZED MIX' : 'IRON-CLAD CALL'}
          </span>
        </div>

        <p className="agent-card-copy">
          {String(agentVerdict.fullStatement || '').split('.').filter(s => s.trim()).length >= 3
            ? agentVerdict.fullStatement
            : agentVerdict.cardSummary}
        </p>
      </button>

      {/* Clickable Agent Chain Pills */}
      <div className="escalation-chain-row" aria-label="Click an agent to open its analysis">
        {(agentVerdict.isSwarm ? ALL_AGENTS : [agentVerdict.name]).map((stepName, idx, arr) => {
          const hit = agentVerdict.escalationPath.includes(stepName) || Boolean(agentVerdict.agentChain?.[stepName.toLowerCase()]);
          const isFinal = stepName === agentVerdict.name;
          return <React.Fragment key={stepName}>
            <button
              type="button"
              className={'chain-pill is-btn' + (isFinal ? ' is-final' : hit ? ' is-hit' : '')}
              onClick={() => onOpen(stepName)}
              title={`Inspect ${stepName} reasoning`}
            >{stepName}</button>
            {idx < arr.length - 1 && <span className="chain-arrow">→</span>}
          </React.Fragment>;
        })}
      </div>

      <div className="agent-card-foot">
        <span>{agentVerdict.certSha ? `SHA ${agentVerdict.certSha.slice(0, 8)}` : 'Click any agent for debate'} · {agentVerdict.creditsUsed} cr</span>
        {agentVerdict.authPct != null && (
          <strong className="agent-ratio-chip">
            {agentVerdict.isAi ? `${agentVerdict.aiPct}% AI` : agentVerdict.isHybrid ? `${agentVerdict.aiPct}% AI MIX` : `${agentVerdict.authPct}% NOT AI`}
          </strong>
        )}
      </div>
    </div>
  </div>;
}

function AgentVerdictModal({agentVerdict, initialAgent, report, onClose}) {
  const [selectedAgent, setSelectedAgent] = useState(() => (
    initialAgent && LADDER_AGENTS[initialAgent] ? initialAgent : agentVerdict.name
  ));

  useEffect(() => {
    setSelectedAgent(initialAgent && LADDER_AGENTS[initialAgent] ? initialAgent : agentVerdict.name);
  }, [initialAgent, agentVerdict.name]);

  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const Icon = agentVerdict.isUnverifiable
    ? CircleHelp
    : agentVerdict.isHybrid
      ? Layers
      : agentVerdict.isAi
        ? ShieldAlert
        : ShieldCheck;
  const authBarPct = agentVerdict.authPct ?? 50;
  const aiBarPct = agentVerdict.aiPct ?? 50;
  const chain = agentVerdict.agentChain || {};
  const activeAgentMeta = LADDER_AGENTS[selectedAgent] || LADDER_AGENTS.TITAN;
  const activeNode = chain[selectedAgent.toLowerCase()] || null;
  const rulings = chain?.orion?.red_team_rulings || (chain?.jupiter?.red_team_objections || []).map(o => ({
    id: o.id,
    hypothesis: o.hypothesis,
    ruling: o.refuted ? 'REFUTED' : 'UPHELD',
    note: o.resolution,
  }));

  return <div className="vis-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="agent-modal-title" onClick={onClose}>
    <div className={'agent-modal tone-' + agentVerdict.binaryTone} onClick={e => e.stopPropagation()}>
      <div className="agent-modal-hero">
        <img src={activeAgentMeta.portrait} alt="" className="agent-modal-bg" aria-hidden="true"/>
        <div className="agent-modal-hero-overlay" aria-hidden="true"/>
        <button type="button" className="agent-modal-close" onClick={onClose} aria-label="Close agent verdict">
          <X size={16}/>
        </button>

        <div className="agent-modal-hero-content">
          <div className="agent-modal-portrait">
            <img src={activeAgentMeta.portrait} alt={activeAgentMeta.name}/>
          </div>
          <div className="agent-modal-identity">
            <span className="agent-modal-kicker">VERIFICATION ENGINE · {activeAgentMeta.role.toUpperCase()}</span>
            <h2 id="agent-modal-title">AGENT {activeAgentMeta.name}</h2>
            <div className={'agent-modal-verdict-pill tone-' + agentVerdict.binaryTone}>
              <Icon size={18}/>
              <span>FINAL VERDICT: <strong>{agentVerdict.binaryLabel}</strong> · RESOLVED BY {agentVerdict.name}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Agent Selector Bar */}
      <div className="modal-agent-tabs" role="tablist" aria-label="Inspect verification agent">
        {ALL_AGENTS.map(name => {
          const hit = Boolean(chain[name.toLowerCase()]);
          const isSel = selectedAgent === name;
          return <button
            key={name}
            type="button"
            role="tab"
            aria-selected={isSel}
            className={'modal-agent-tab' + (isSel ? ' is-selected' : '') + (hit ? ' is-active-rung' : ' is-skipped-rung')}
            onClick={() => setSelectedAgent(name)}
          >
            <span className="mat-tier">{LADDER_AGENTS[name].shortRole}</span>
            <strong>{name}</strong>
            <small>{hit ? (name === agentVerdict.name ? 'Final Ruling' : 'Audited') : 'Standby'}</small>
          </button>;
        })}
      </div>

      <div className="agent-modal-body">
        <div className="agent-statement-box">
          <h4>{selectedAgent} Findings &amp; Action</h4>
          <p>
            {activeNode
              ? (activeNode.argument || activeNode.judge_reasoning || activeNode.summary_for_orion || activeNode.headline || agentVerdict.fullStatement)
              : `${selectedAgent} did not run in this ${agentVerdict.isSwarm ? 'Swarm' : 'Standard'} scan (${agentVerdict.name} issued the ruling).`}
          </p>
        </div>

        {activeNode && (
          <div className="modal-deep-brief-grid">
            <div className="modal-brief-card is-ai">
              <span className="mbc-kicker">Where It Looks AI</span>
              <p>{activeNode.full_brief?.ai_signals_found || 'Flagged statistical, structural, or neural generation cues across the active checks.'}</p>
            </div>
            <div className="modal-brief-card is-human">
              <span className="mbc-kicker">Where It Looks Human / Real</span>
              <p>{activeNode.full_brief?.authentic_signals_found || 'Surface phrasing or secondary physical metrics showed natural variation.'}</p>
            </div>
            <div className="modal-brief-card is-mask">
              <span className="mbc-kicker">How AI Tics Were Masked / Disguised</span>
              <p>{activeNode.full_brief?.evasion_or_masking || 'Checked for paraphrasing, steganographic formatting, re-compression, or splicing disguises.'}</p>
            </div>
          </div>
        )}

        {Array.isArray(agentVerdict.agentRulings) && agentVerdict.agentRulings.length > 0 && (
          <div className="agent-debate-block">
            <h4>ALEXANDER&apos;s Supreme Rulings on Each Agent</h4>
            <div className="modal-swarm-rulings">
              {agentVerdict.agentRulings.map((r, i) => (
                <div key={r.agent || i} className="modal-ruling-row">
                  <div className="mrr-head">
                    <strong>{r.agent}</strong>
                    <span className={'ruling-pill ' + (r.ruling === 'OVERRULED' ? 'is-refuted' : 'is-upheld')}>{r.ruling || 'REVIEWED'}</span>
                  </div>
                  {r.note && <p>{r.note}</p>}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Agent Chain Sequence */}
        <div className="agent-ladder-drawer">
          <h4>Agent Execution Sequence ({agentVerdict.escalationPath.join(' → ')})</h4>
          <div className="ladder-trace-list">
            {ALL_AGENTS.map(name => {
              const node = chain[name.toLowerCase()];
              const skipped = !node;
              return <div
                key={name}
                className={'ladder-trace-item' + (skipped ? ' is-skipped' : name === agentVerdict.name ? ' is-winner' : '')}
                onClick={() => setSelectedAgent(name)}
                role="button"
                tabIndex={0}
              >
                <div className="trace-head">
                  <span className="trace-agent"><img src={LADDER_AGENTS[name].portrait} alt=""/>{name}</span>
                  <span className="trace-action-badge">
                    {skipped ? 'STANDBY' : ({AUTHENTIC: 'HUMAN AUTHENTIC', HUMANIZED_AI: 'HUMANIZED AI', AI_GENERATED: 'AI-GENERATED', HYBRID: 'HYBRID'}[node.verdict_code] || node.verdict_code || node.verdict || node.action || 'REVIEWED')}
                  </span>
                </div>
                <p>{skipped ? 'Not invoked for this scan mode.' : (node.argument || node.judge_reasoning || node.summary_for_orion || node.headline)}</p>
              </div>;
            })}
          </div>
        </div>

        {/* JUPITER vs. ORION Adversarial Debate Panel */}
        {rulings.length > 0 && (
          <div className="agent-debate-block">
            <h4>Adversarial Debate Panel · JUPITER Objections vs. ORION Rulings</h4>
            <div className="debate-list">
              {rulings.map((r, i) => (
                <div key={r.id || i} className="debate-row is-side-by-side">
                  <div className="debate-col-obj">
                    <span className="debate-speaker is-jupiter">JUPITER · Red-Team Challenge #{i + 1}</span>
                    <strong>{r.hypothesis}</strong>
                  </div>
                  <div className="debate-col-ruling">
                    <span className={'ruling-pill ' + (r.ruling === 'REFUTED' ? 'is-refuted' : 'is-upheld')}>ORION: {r.ruling}</span>
                    {r.note && <p>{r.note}</p>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {agentVerdict.authPct != null && (
          <div className="agent-split-card">
            <div className="agent-split-head">
              <span className="split-not-ai">NOT AI (Authentic): <strong>{authBarPct}%</strong></span>
              <span className="split-ai">AI (Synthetic): <strong>{aiBarPct}%</strong></span>
            </div>
            <div className="agent-split-track" role="img" aria-label={`Authentic ${authBarPct}% vs AI ${aiBarPct}%`}>
              <div className="split-bar-auth" style={{width: `${authBarPct}%`}}/>
              <div className="split-bar-ai" style={{width: `${aiBarPct}%`}}/>
              <span className="split-mid-tick" title="50% decision threshold"/>
            </div>
            <div className="agent-split-foot">
              <small>Binary threshold: 50% ({report?.mode === 'deep_swarm' ? 'Deep Analysis' : 'Standard'})</small>
              <small>Risk: {report?.verdict?.risk_level || 'Low'}</small>
            </div>
          </div>
        )}

        {agentVerdict.certSha && (
          <div className="cert-hash-bar">
            <Award size={14} className="lime-icon"/>
            <span>Certificate SHA-256: <code>{agentVerdict.certSha}</code></span>
          </div>
        )}
      </div>
    </div>
  </div>;
}

function HorizontalBarsCard({title, rows, suffix = ''}) {
  const maxVal = Math.max(1, ...rows.map(r => r.value));
  return <div className="subchart-card">
    <h5>{title}</h5>
    <div className="hbar-list">
      {rows.map((row, i) => (
        <div key={i} className="hbar-row">
          <div className="hbar-labels">
            <span>{row.label}</span>
            <strong>{row.display ?? `${row.value}${suffix}`}</strong>
          </div>
          <div className="hbar-track">
            <div className="hbar-fill" style={{width: `${Math.min(100, Math.round((row.value / maxVal) * 100))}%`}}/>
          </div>
        </div>
      ))}
    </div>
  </div>;
}

function TrendLineCard({title, labels, values}) {
  const W = 280;
  const H = 96;
  const pad = 12;
  const pts = labels.map((_, i) => {
    const x = labels.length === 1 ? W / 2 : pad + (i / (labels.length - 1)) * (W - pad * 2);
    const y = H - pad - ((values[i] ?? 0.5) * (H - pad * 2));
    return {x, y};
  });
  const path = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return <div className="subchart-card">
    <h5>{title}</h5>
    <svg viewBox={`0 0 ${W} ${H}`} className="trend-svg" aria-hidden="true">
      <line x1={pad} y1={H / 2} x2={W - pad} y2={H / 2} stroke="rgba(255,255,255,.08)" strokeDasharray="3 3"/>
      {pts.length > 1 && <path d={path} fill="none" stroke="#d1fe17" strokeWidth="2.2"/>}
      {pts.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r="3.8" fill="#d1fe17" stroke="#0d1114" strokeWidth="1.5"/>
      ))}
    </svg>
    <div className="trend-xticks">
      {labels.map((lbl, i) => <span key={i}>{lbl}</span>)}
    </div>
  </div>;
}

/* =========================================================================
   MAIN REPORT VIEW (3-Column Cockpit Bento + Print + Share + Tabs)
   ========================================================================= */
export function ReportView({report, busy, statusError, liveWalls = [], liveAgents = {}, telemetry = {}, submittedMedia, onRetry, onNewScan, onHistory}) {
  const [shareState, setShareState] = useState('');
  const [certCopied, setCertCopied] = useState(false);
  const [activeTab, setActiveTab] = useState('overview');
  const [agentModalOpen, setAgentModalOpen] = useState(false);
  const [modalFocusAgent, setModalFocusAgent] = useState(null);
  const [wallFilter, setWallFilter] = useState('ALL');
  const [expandedWallId, setExpandedWallId] = useState(null);

  useEffect(() => {
    setShareState('');
    setCertCopied(false);
    setActiveTab('overview');
    setAgentModalOpen(false);
    setModalFocusAgent(null);
    setWallFilter('ALL');
    setExpandedWallId(null);
  }, [report?.scan_id]);

  const modality = report?.modality || 'text';
  const activeMedia = submittedMedia?.modality === modality ? submittedMedia : null;
  const textKeywords = useMemo(() => {
    const src = activeMedia?.text || report?.findings?.submitted_text || '';
    return computeTopKeywords(src, 5);
  }, [activeMedia?.text, report?.findings?.submitted_text]);

  if (!report && !busy && !telemetry?.theaterActive) return null;
  if (busy || telemetry?.theaterActive || report?.status === 'processing' || report?.status === 'queued' || report?.status === 'failed') {
    return <ProcessingView
      report={report}
      busy={busy}
      statusError={statusError}
      liveWalls={liveWalls}
      liveAgents={liveAgents}
      submittedMedia={submittedMedia}
      telemetry={telemetry}
      onRetry={onRetry}
      onNewScan={onNewScan}
    />;
  }

  const meta = verdictInfo(report);
  const findings = report.findings || {};
  const fileMeta = report.file_meta || {};
  const wallsList = report.walls || [];
  const tier0Walls = wallsList.filter(w => w.tier === 0);
  const limits = report.verdict?.limitations || findings.limitations || [];
  const recs = report.recommendations || report.verdict?.recommendations || findings.recommendations || [];
  const modeLabel = (report.mode === 'swarm' || report.mode === 'deep_swarm') ? 'Deep Swarm' : 'Standard';
  const durationLabel = report.processing_ms ? `${(report.processing_ms / 1000).toFixed(1)}s` : '';

  const MODALITY_ICONS = {text: FileText, image: Image, video: Video, audio: AudioLines};
  const ModalityIcon = MODALITY_ICONS[modality] || ScanLine;
  const headerTitles = {
    text: 'TEXT ANALYSIS REPORT',
    image: 'IMAGE ANALYSIS REPORT',
    video: 'VIDEO ANALYSIS REPORT',
    audio: 'AUDIO ANALYSIS REPORT',
  };

  async function handleShare() {
    setShareState('busy');
    try {
      const res = await api('/scans/' + encodeURIComponent(report.scan_id) + '/share', {method: 'POST'});
      const shareUrl = `${window.location.origin}/studio.html#report/${res.share_token}`;
      await navigator.clipboard?.writeText(shareUrl).catch(() => {});
      setShareState('copied');
      setTimeout(() => setShareState(shareUrl), 1800);
    } catch {
      setShareState('');
    }
  }

  // Build modality-specific Left Sidebar KPI Pill Rows (Image-1 Pattern with Neon Left Icons)
  let leftRows = [];
  let rightInsights = [];
  let rightBars = null;

  const aiPctVal = report?.verdict?.ai_probability_pct;
  const authPctVal = report?.verdict?.authentic_pct;
  const riskLvl = report?.verdict?.risk_level || 'Low';
  const riskTone = riskLvl === 'High' ? 'ai' : riskLvl === 'Moderate' ? 'mixed' : 'authentic';

  if (modality === 'text') {
    const r = findings.readability || {};
    const words = r.word_count ?? fileMeta.word_count ?? '—';
    const sents = r.sentence_count ?? '—';
    const avg = r.avg_words_per_sentence ?? '—';
    const lex = r.lexical_diversity ?? '—';
    const markers = findings.formatting_highlights?.length ?? 0;
    leftRows = [
      {Icon: Cpu, label: 'AI Probability', value: aiPctVal != null ? `${aiPctVal}%` : '—'},
      {Icon: UserRound, label: 'Human Written', value: authPctVal != null ? `${authPctVal}%` : '—'},
      {Icon: BookOpen, label: 'Word Count', value: words},
      {Icon: FileText, label: 'Sentences', value: sents},
      {Icon: Gauge, label: 'Avg Words / Sentence', value: avg},
      {Icon: TriangleAlert, label: 'Risk Level', value: riskLvl, tone: riskTone},
    ];
    const lexPct = typeof r.lexical_diversity === 'number' ? Math.round(r.lexical_diversity * 100) : 50;
    const balancePct = typeof r.avg_words_per_sentence === 'number'
      ? Math.max(20, Math.min(100, Math.round(100 - Math.abs(r.avg_words_per_sentence - 18) * 3))) : 55;
    const lenPct = typeof r.word_count === 'number' ? Math.min(100, Math.round((r.word_count / 120) * 100)) : 50;
    rightBars = [
      {label: 'Vocabulary Variety', value: lexPct, display: typeof lex === 'number' ? `${lex}` : '—'},
      {label: 'Sentence Balance', value: balancePct, display: typeof avg === 'number' ? `${avg} w/s` : '—'},
      {label: 'Text Length Coverage', value: lenPct, display: `${words} w`},
      {label: 'Formatting Integrity', value: markers ? Math.max(20, 100 - markers * 15) : 100, display: markers ? `${markers} flagged` : 'Clean'},
    ];
  } else if (modality === 'image') {
    const m = findings.metadata || {};
    leftRows = [
      {Icon: Cpu, label: 'AI Probability', value: aiPctVal != null ? `${aiPctVal}%` : '—'},
      {Icon: ShieldCheck, label: 'Authentic Score', value: authPctVal != null ? `${authPctVal}%` : '—'},
      {Icon: Image, label: 'Resolution', value: m.width && m.height ? `${m.width} × ${m.height}` : '—'},
      {Icon: Layers, label: 'EXIF Tags', value: m.exif_field_count ?? 0},
      {Icon: FileCheck2, label: 'Compression', value: m.compression_tables_detected ? 'JPEG quantized' : 'Unquantized'},
      {Icon: TriangleAlert, label: 'Risk Level', value: riskLvl, tone: riskTone},
    ];
    rightInsights = [
      {label: findings.manipulation_indicators?.[0]?.status === 'Detected' ? 'Synthetic visual indicators flagged' : 'No strong generation trace flagged', ok: findings.manipulation_indicators?.[0]?.status !== 'Detected'},
      {label: m.exif_field_count ? `${m.exif_field_count} EXIF tag(s) intact` : 'No EXIF metadata embedded', ok: Boolean(m.exif_field_count)},
      {label: m.compression_tables_detected ? 'JPEG quantization tables inspected' : 'Lossless / uncompressed pixel structure', ok: true},
      {label: m.width >= 256 && m.height >= 256 ? 'Resolution meets sensor-noise threshold' : 'Dimensions restrict noise analysis', ok: Boolean(m.width >= 256)},
      {label: 'Client-side ELA, Noise & Histogram available', ok: Boolean(activeMedia?.fileUrl)},
    ];
  } else if (modality === 'audio') {
    const m = findings.metadata || {};
    leftRows = [
      {Icon: Cpu, label: 'AI / Clone Risk', value: aiPctVal != null ? `${aiPctVal}%` : '—'},
      {Icon: ShieldCheck, label: 'Authentic Score', value: authPctVal != null ? `${authPctVal}%` : '—'},
      {Icon: AudioLines, label: 'Sample Rate', value: m.sample_rate_hz ? `${m.sample_rate_hz} Hz` : '—'},
      {Icon: Clock3, label: 'Duration', value: m.duration_sec ? `${m.duration_sec}s` : '—'},
      {Icon: Mic, label: 'Channels', value: m.channels ?? '—'},
      {Icon: TriangleAlert, label: 'Risk Level', value: riskLvl, tone: riskTone},
    ];
    rightInsights = [
      {label: findings.voice_cloning_indicators === 'Detected' ? 'Voice synthesis trace detected' : 'No voice cloning pattern flagged', ok: findings.voice_cloning_indicators !== 'Detected'},
      {label: (m.sample_rate_hz || 0) > 16000 ? 'Full high-frequency spectrum preserved' : 'Sample rate ≤16 kHz limits high-band review', ok: (m.sample_rate_hz || 0) > 16000},
      {label: `${(findings.sampled_segments || []).length} speech window(s) analyzed`, ok: (findings.sampled_segments || []).length > 0},
      {label: 'Pitch & spectrogram contour available locally', ok: Boolean(activeMedia?.fileUrl)},
    ];
  } else {
    const m = findings.metadata || {};
    leftRows = [
      {Icon: Cpu, label: 'AI / Deepfake Risk', value: aiPctVal != null ? `${aiPctVal}%` : '—'},
      {Icon: ShieldCheck, label: 'Authentic Score', value: authPctVal != null ? `${authPctVal}%` : '—'},
      {Icon: Film, label: 'Analyzed Frames', value: findings.frame_analysis?.sampled_count ?? m.sampled_frame_count ?? 0},
      {Icon: Clock3, label: 'Video Duration', value: m.duration_sec ? `${m.duration_sec}s` : '—'},
      {Icon: Video, label: 'Resolution', value: m.resolution || '—'},
      {Icon: TriangleAlert, label: 'Risk Level', value: riskLvl, tone: riskTone},
    ];
    rightInsights = [
      {label: findings.frame_analysis?.status === 'Suspicious indicators' ? 'Visual frame anomalies detected' : 'Analyzed frames visually consistent', ok: findings.frame_analysis?.status !== 'Suspicious indicators'},
      {label: m.container_valid ? 'MP4/MOV container headers validated' : 'Container structure warning', ok: Boolean(m.container_valid)},
      {label: findings.audio_track_analysis?.available ? `Audio track: ${findings.audio_track_analysis.status}` : 'No speech track analyzed', ok: findings.audio_track_analysis?.status !== 'Synthetic voice indicators'},
      {label: `Lip-sync check: ${findings.lip_sync_analysis?.status || 'Unavailable'}`, ok: Boolean(findings.lip_sync_analysis?.supported), info: !findings.lip_sync_analysis?.supported},
    ];
  }

  const resolvedBy = report.verdict?.resolved_by || report.selected_agent || 'TITAN';
  const isSwarmMode = report.mode === 'swarm' || report.mode === 'deep_swarm' || resolvedBy === 'ALEXANDER';
  const creditsUsed = report.credits_used ?? (isSwarmMode ? 30 : (LADDER_AGENTS[resolvedBy]?.credits || 5));
  const agentChain = report.agent_chain || {};
  const alexNode = agentChain.alexander || null;
  const debateTranscript = report.debate_transcript || alexNode?.debate_transcript || [];
  const rawRulings = report.agent_rulings || alexNode?.agent_rulings || [];
  const rulingsByAgent = Array.isArray(rawRulings)
    ? Object.fromEntries(rawRulings.map(r => [String(r.agent || '').toUpperCase(), r]))
    : rawRulings;
  const redTeamRulings = alexNode?.red_team_rulings || agentChain?.orion?.red_team_rulings || (agentChain?.jupiter?.red_team_objections || []).map(o => ({
    id: o.id,
    hypothesis: o.hypothesis,
    ruling: o.refuted ? 'REFUTED' : 'UPHELD',
    note: o.resolution,
  }));
  const consensusObj = report.verdict?.consensus || {
    agreeing_walls: wallsList.filter(w => w.status === (report.verdict?.code === 'AUTHENTIC' ? 'CLEARED' : 'TRIGGERED')).length,
    active_walls: wallsList.filter(w => w.status === 'TRIGGERED' || w.status === 'CLEARED').length,
    blinded_walls: wallsList.filter(w => w.status === 'BLINDED').length,
  };
  const cmdVerdictNames = {
    AUTHENTIC: `HUMAN AUTHENTIC · ${authPctVal ?? 98}% VERIFIED`,
    AI_GENERATED: `AI-GENERATED · ${aiPctVal ?? 98}% CONFIRMED`,
    HUMANIZED_AI: `HUMANIZED AI · ${aiPctVal ?? 98}% DETECTED`,
    HYBRID: 'HYBRID · MIXED ORIGIN',
    LOW_SIGNAL_UNVERIFIABLE: 'LOW SIGNAL — UNVERIFIABLE',
  };
  const cmdBadgeLabel = cmdVerdictNames[report.verdict?.code] || 'INCONCLUSIVE';
  const whyReasons = report.verdict?.why_verdict_reasons || report.why_verdict_reasons || [];
  const certHash = report.verdict?.certificate_sha256 || '';

  async function copyCertSha() {
    if (!certHash) return;
    await navigator.clipboard?.writeText(certHash).catch(() => {});
    setCertCopied(true);
    setTimeout(() => setCertCopied(false), 1800);
  }

  const tabItems = [
    {id: 'overview', label: 'Overview'},
    {id: 'debate', label: "Agent Debate & Alexander's Ruling"},
  ];

  return <article className="cockpit-shell full-report">
    {/* Flagship Top Header Bar */}
    <header className="cockpit-topbar">
      <div className="cockpit-title-cluster">
        <span className="cockpit-badge-icon"><ModalityIcon size={18}/></span>
        <div className="cockpit-title-text">
          <div className="cockpit-heading-row">
            <h1>{headerTitles[modality] || 'VERIFICATION REPORT'}</h1>
            {report.shared && <span className="shared-tag-pill">Shared Verification Report</span>}
          </div>
          <p>{fileMeta.filename || 'Submitted content'} · AI-powered {modality} authenticity assessment{durationLabel ? ` · ${durationLabel}` : ''}</p>
        </div>
      </div>

      <div className="cockpit-top-actions report-actions-bar">
        {!report.shared && (
          <button type="button" className="cockpit-action-btn" onClick={handleShare} disabled={shareState === 'busy'}>
            <Share2 size={14}/> <span>{shareState === 'copied' ? 'Link copied!' : shareState === 'busy' ? 'Sharing…' : 'Share & Copy Link'}</span>
          </button>
        )}
        {shareState && shareState.startsWith('http') && (
          <button type="button" className="cockpit-action-btn" onClick={() => navigator.clipboard?.writeText(shareState)}>
            <Copy size={14}/> <span>Copy link</span>
          </button>
        )}
        <button type="button" className="cockpit-action-btn" onClick={() => downloadForensicPdf(report)}>
          <ArrowDownToLine size={14}/> <span>Download PDF</span>
        </button>
        <button type="button" className="cockpit-action-btn" onClick={onHistory}>
          <Clock3 size={14}/> <span>Return to History</span>
        </button>
        <button type="button" className="cockpit-action-cta" onClick={onNewScan}>
          <Plus size={14}/> <span>New Scan</span>
        </button>
      </div>
    </header>

    {/* Verdict Command Header: Classification · Consensus · Signal Grade · Resolving Agent · Copyable SHA-256 */}
    <section className={'verdict-command-header tone-' + meta.tone} aria-label="Verdict command summary">
      <div className="vch-left">
        <span className={'vch-badge tone-' + meta.tone}>
          <meta.Icon size={15}/>
          <strong>{cmdBadgeLabel}</strong>
        </span>
        <span className="vch-pill">
          {report?.verdict?.consensus_label
            ? <strong>{report.verdict.consensus_label}</strong>
            : <><strong>{consensusObj.agreeing_walls ?? 0} / {consensusObj.active_walls ?? 0}</strong> Active Checks Agree · {consensusObj.blinded_walls ?? 0} Unavailable</>}
        </span>
        <span className={'vch-sq-pill is-' + String(fileMeta.signal_quality || 'assessed').toLowerCase()}>
          Signal Quality: {formatSignalQuality(fileMeta.signal_quality)}
        </span>
      </div>
      <div className="vch-right">
        <span className="vch-credits-pill">{creditsUsed} Credits</span>
        <button
          type="button"
          className={'vch-agent-btn' + (resolvedBy === 'ALEXANDER' ? ' is-iron-clad' : '')}
          onClick={() => { setModalFocusAgent(resolvedBy); setAgentModalOpen(true); }}
        >
          <img src={(LADDER_AGENTS[resolvedBy] || LADDER_AGENTS.TITAN).portrait} alt=""/>
          <span>{resolvedBy === 'ALEXANDER' ? 'IRON-CLAD RULING · ALEXANDER' : resolvedBy === 'ORION' ? 'JUDGED BY ORION' : `RESOLVED BY ${resolvedBy}`}</span>
        </button>
        {certHash && (
          <button type="button" className="vch-cert-btn" onClick={copyCertSha} title={certHash}>
            <Award size={13} className="lime-icon"/>
            <code>{certCopied ? 'SHA-256 Copied!' : `SHA-256 ${certHash.slice(0, 12)}…`}</code>
            {certCopied ? <Check size={12}/> : <Copy size={12}/>}
          </button>
        )}
      </div>
    </section>

    {/* 3-Column Forensic Bento Grid */}
    <div className="cockpit-grid">
      {/* LEFT COLUMN: Image-1 Overall Trust Score Gauge + Icon-Boxed Metric Pills */}
      <aside className="cockpit-card cockpit-col-left" aria-label="Assessment score and file summary">
        <div className="cockpit-card-head space">
          <span><ShieldCheck size={15} className="lime-icon"/> Overall Trust Score</span>
          <span title="Classifier signal confidence paired with structural inspection">{modeLabel}</span>
        </div>

        <VerdictRingGauge report={report} meta={meta}/>

        <div className="cockpit-kv-rows">
          {leftRows.map((row, i) => (
            <div key={i} className="cockpit-kv-pill">
              <span className="kv-left">
                <row.Icon size={14} className="lime-icon"/>
                <span>{row.label}</span>
              </span>
              <strong className={row.tone ? 'tone-' + row.tone : ''}>{row.value}</strong>
            </div>
          ))}
        </div>

        <div className="cockpit-scan-footer">
          <Clock3 size={13}/>
          <div>
            <small>Scan Time</small>
            <strong>{formatClockTime(report.created_at)}</strong>
          </div>
        </div>
      </aside>

      {/* CENTER COLUMN: Media Preview / Visualizations + Interactive Sub-Tabs */}
      <section className="cockpit-col-center" aria-label="Technical inspection and analysis details">
        {/* TEXT: Analyzed Text Card */}
        {modality === 'text' && (
          <div className="cockpit-card">
            <div className="cockpit-card-head space">
              <span><FileText size={15} className="lime-icon"/> {(activeMedia?.text || findings.submitted_text) ? 'Sentence & Segment Highlighting' : 'Analyzed Text Overview'}</span>
              <small>{findings.readability?.word_count ?? fileMeta.word_count ?? 0} words</small>
            </div>
            {(activeMedia?.text || findings.submitted_text) ? (
              <HighlightedPassage
                text={activeMedia?.text || findings.submitted_text}
                sectionAnalysis={findings.section_analysis}
                formattingHighlights={findings.formatting_highlights}
                textSpans={report?.localization?.text_spans}
                verdictCode={report?.verdict?.code}
                aiPct={report?.verdict?.ai_probability_pct}
              />
            ) : (
              <p className="insight-note">{report.verdict?.headline || meta.detail}</p>
            )}
          </div>
        )}

        {/* IMAGE: Preview + Side-by-Side ELA / Noise / Histogram */}
        {modality === 'image' && (
          <ImageForensicDeck fileUrl={activeMedia?.fileUrl} filename={fileMeta.filename} metadata={findings.metadata} report={report}/>
        )}

        {/* AUDIO: Custom Waveform Player + Spectrogram & F0 Pitch */}
        {modality === 'audio' && (
          <AudioForensicDeck fileUrl={activeMedia?.fileUrl} filename={fileMeta.filename} metadata={findings.metadata} segments={findings.sampled_segments} report={report}/>
        )}

        {/* VIDEO: Player + Extracted Keyframe Filmstrip */}
        {modality === 'video' && (
          <VideoForensicDeck fileUrl={activeMedia?.fileUrl} filename={fileMeta.filename} findings={findings} report={report}/>
        )}

        {/* Interactive Report Tabs */}
        <div className="cockpit-card cockpit-tabs-card">
          <div className="cockpit-tab-strip" role="tablist" aria-label="Report detail sections">
            {tabItems.map(t => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={activeTab === t.id}
                className={'cockpit-tab-btn' + (activeTab === t.id ? ' is-active' : '')}
                onClick={() => setActiveTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          {activeTab === 'debate' && (
            <div className="cockpit-tab-body debate-tab-grid">
              {/* Individual Agent Verdicts & Arguments */}
              <div>
                <h5 className="debate-section-title">
                  {isSwarmMode ? 'Multi-Agent Swarm Assessment (TITAN · MARS · JUPITER · ORION)' : `Standard Scan · ${resolvedBy} Assessment`}
                </h5>
                <div className="debate-agent-cards">
                  {LADDER_ORDER.map(name => {
                    const node = agentChain[name.toLowerCase()];
                    const info = LADDER_AGENTS[name];
                    const rulingObj = rulingsByAgent[name];
                    const rulingStatus = typeof rulingObj === 'string' ? rulingObj : rulingObj?.ruling;
                    const rulingNote = typeof rulingObj === 'object' ? rulingObj?.note : '';
                    const rulingClass = rulingStatus === 'OVERRULED' ? 'is-overruled' : rulingStatus === 'REFINED' ? 'is-refined' : 'is-sided';
                    const vCode = node?.verdict_code || node?.verdict;
                    return (
                      <div key={name} className={'debate-agent-card' + (node ? ' is-active' : ' is-standby')}>
                        <div className="dac-head">
                          <img src={info.portrait} alt={name}/>
                          <div className="dac-id">
                            <strong>{name}</strong>
                            <small>{info.shortRole} · {info.credits} cr</small>
                          </div>
                          <div className="dac-badges">
                            {vCode && <span className="dac-verdict-pill">{vCode}</span>}
                            {typeof node?.confidence_pct === 'number' && <span className="dac-conf-pill">{node.confidence_pct}%</span>}
                            {rulingStatus && <span className={'ruling-tag ' + rulingClass}>{rulingStatus.replace('_', ' ')}</span>}
                          </div>
                        </div>
                        <p className="dac-body">
                          {node
                            ? (node.argument || node.judge_reasoning || node.summary_for_orion || node.headline)
                            : `Standby in Standard mode (${resolvedBy} ran this scan). Switch to Swarm Mode (30 Credits) for full 4-agent debate.`}
                        </p>
                        {rulingNote && <p className="dac-ruling-note"><strong>Alexander:</strong> {rulingNote}</p>}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Back-and-Forth Debate Transcript */}
              {debateTranscript.length > 0 && (
                <div>
                  <h5 className="debate-section-title">Back-and-Forth Debate Transcript</h5>
                  <div className="debate-transcript-list">
                    {debateTranscript.map((turn, idx) => (
                      <div key={turn.id || idx} className="debate-turn-card">
                        <div className="dtc-head">
                          <span className="dtc-speaker">{turn.speaker}</span>
                          <span className="dtc-arrow">→</span>
                          <span className="dtc-target">{turn.target}</span>
                          {turn.stance && <span className="dtc-stance">{turn.stance}</span>}
                        </div>
                        <p>{turn.message || turn.statement}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ALEXANDER Supreme Judge Iron-Clad Ruling */}
              <div className="alex-ruling-box">
                <div className="arb-head">
                  <div className="arb-id">
                    <img src={LADDER_AGENTS.ALEXANDER.portrait} alt="ALEXANDER"/>
                    <div>
                      <span className="iron-clad-badge">{alexNode ? 'IRON-CLAD RULING · SUPREME JUDGE' : 'SWARM SUPREME JUDGE'}</span>
                      <h4>ALEXANDER · Final Arbitration</h4>
                    </div>
                  </div>
                  <span className={'vch-badge tone-' + meta.tone}>
                    <meta.Icon size={14}/>
                    <strong>{cmdBadgeLabel}</strong>
                  </span>
                </div>
                <p className="arb-reasoning">
                  {alexNode?.judge_reasoning || alexNode?.headline || (isSwarmMode
                    ? report.verdict?.headline
                    : `Standard Mode ran ${resolvedBy} (${creditsUsed} Credits). Run Swarm Mode (30 Credits) to convene TITAN, MARS, JUPITER, ORION, and ALEXANDER's Supreme Judge arbitration.`)}
                </p>
                {redTeamRulings.length > 0 && (
                  <div className="arb-objections">
                    <h6>Adversarial Objection Rulings</h6>
                    {redTeamRulings.map((r, idx) => (
                      <div key={r.id || idx} className="arb-obj-row">
                        <span className={'ruling-pill ' + (r.ruling === 'REFUTED' ? 'is-refuted' : 'is-upheld')}>{r.ruling}</span>
                        <div>
                          <strong>{r.hypothesis}</strong>
                          {r.note && <p>{r.note}</p>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'overview' && (
            <div className="cockpit-tab-body">
              <p className="overview-lead">{report.verdict?.headline || findings.overall_explanation || meta.detail}</p>

              {/* Bottom Dual Analytics Cards matching mockup parity */}
              {modality === 'text' && (
                <div className="dual-analytics-grid">
                  <TextSegmentDonut sectionAnalysis={findings.section_analysis} report={report}/>
                  <HorizontalBarsCard
                    title="Top Keywords (by Frequency)"
                    rows={textKeywords.length ? textKeywords.map(k => ({label: k.word, value: k.count})) : [{label: 'No keywords extracted', value: 0}]}
                  />
                </div>
              )}

              {modality === 'image' && (
                <div className="dual-analytics-grid">
                  <HorizontalBarsCard
                    title="Structural Quality Signals"
                    rows={[
                      {label: 'Resolution Coverage', value: findings.metadata?.width ? Math.min(100, Math.round((Math.min(findings.metadata.width, findings.metadata.height) / 512) * 100)) : 50, display: findings.metadata?.width ? `${findings.metadata.width}×${findings.metadata.height}` : '—'},
                      {label: 'EXIF Metadata Depth', value: findings.metadata?.exif_field_count ? Math.min(100, findings.metadata.exif_field_count * 12) : 10, display: `${findings.metadata?.exif_field_count ?? 0} tags`},
                      {label: 'Container / Compression Check', value: findings.metadata?.compression_tables_detected ? 90 : 75, display: findings.metadata?.compression_tables_detected ? 'JPEG parsed' : 'Unquantized'},
                    ]}
                  />
                  <div className="subchart-card">
                    <h5>Analysis Summary</h5>
                    <div className="badge-kv-list">
                      {(findings.manipulation_indicators || []).map((ind, i) => (
                        <div key={i}><span>{ind.label}</span><strong className="pill-badge">{ind.status}</strong></div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {modality === 'audio' && (
                <div className="dual-analytics-grid">
                  <HorizontalBarsCard
                    title="Key Acoustic Signals"
                    rows={[
                      {label: 'Sample-Rate Coverage', value: findings.metadata?.sample_rate_hz ? Math.min(100, Math.round((findings.metadata.sample_rate_hz / 44100) * 100)) : 45, display: findings.metadata?.sample_rate_hz ? `${findings.metadata.sample_rate_hz} Hz` : '—'},
                      {label: 'Assessed Speech Windows', value: (findings.sampled_segments || []).length ? Math.min(100, findings.sampled_segments.length * 25) : 20, display: `${(findings.sampled_segments || []).length} seg(s)`},
                      {label: 'Signal Quality', value: fileMeta.signal_quality === 'DEGRADED' ? 42 : 88, display: formatSignalQuality(fileMeta.signal_quality)},
                    ]}
                  />
                  <div className="subchart-card">
                    <h5>Analysis Summary</h5>
                    <div className="badge-kv-list">
                      <div><span>Overall Result</span><strong className="pill-badge is-accent">{meta.label}</strong></div>
                      <div><span>Evidence Strength</span><strong className="pill-badge">{report.verdict?.evidence_strength || 'Limited'}</strong></div>
                      <div><span>Voice-Cloning Signals</span><strong className="pill-badge">{findings.voice_cloning_indicators || '—'}</strong></div>
                    </div>
                  </div>
                </div>
              )}

              {modality === 'video' && (
                <div className="dual-analytics-grid">
                  <TrendLineCard
                    title="Frame Signal Trajectory"
                    labels={(findings.timeline_evidence || []).filter(e => e.kind === 'video_frame').slice(0, 6).map((_, i) => `F0${i + 1}`) || ['F01']}
                    values={(findings.timeline_evidence || []).filter(e => e.kind === 'video_frame').slice(0, 6).map(e => e.category === 'ai' ? 0.85 : e.category === 'human' ? 0.15 : 0.48)}
                  />
                  <div className="subchart-card">
                    <h5>Detection Summary</h5>
                    <div className="badge-kv-list">
                      <div><span>Frame Consistency</span><strong className="pill-badge">{findings.frame_analysis?.status || '—'}</strong></div>
                      <div><span>Audio Track Authenticity</span><strong className="pill-badge">{findings.audio_track_analysis?.status || 'Unavailable'}</strong></div>
                      <div><span>Lip-Sync Alignment</span><strong className="pill-badge">{findings.lip_sync_analysis?.status || 'Not supported'}</strong></div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

        </div>
      </section>

      {/* RIGHT COLUMN: Insights / Text Quality Bars + Glowing Verdict Card + Interactive Agent Verdict */}
      <aside className="cockpit-col-right" aria-label="Detection insights and agent verdict">
        <div className="cockpit-card">
          <div className="cockpit-card-head">
            <BarChart3 size={15} className="lime-icon"/>
            <span>{modality === 'text' ? 'Text Quality & Readability' : 'Detection Insights'}</span>
          </div>

          {modality === 'text' && rightBars ? (
            <div className="hbar-list">
              {rightBars.map((bar, i) => (
                <div key={i} className="hbar-row">
                  <div className="hbar-labels"><span>{bar.label}</span><strong>{bar.display}</strong></div>
                  <div className="hbar-track"><div className="hbar-fill" style={{width: `${bar.value}%`}}/></div>
                </div>
              ))}
            </div>
          ) : (
            <ul className="insights-checklist">
              {rightInsights.map((item, i) => (
                <li key={i}>
                  <span>{item.label}</span>
                  <span className={'insight-dot ' + (item.info ? 'is-info' : item.ok ? 'is-ok' : 'is-warn')}>
                    {item.info ? <Info size={12}/> : item.ok ? <Check size={12}/> : <CircleAlert size={12}/>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Clickable Iron-Clad Agent Verdict Card */}
        {(() => {
          const agentVerdict = buildAgentVerdict(report, meta, rightInsights, rightBars, modality);
          return <>
            <AgentVerdictCard
              agentVerdict={agentVerdict}
              onOpen={(agentName) => {
                setModalFocusAgent(agentName || agentVerdict.name);
                setAgentModalOpen(true);
              }}
            />
            {agentModalOpen && (
              <AgentVerdictModal
                agentVerdict={agentVerdict}
                initialAgent={modalFocusAgent}
                report={report}
                onClose={() => setAgentModalOpen(false)}
              />
            )}
          </>;
        })()}
      </aside>
    </div>
  </article>;
}

/* =========================================================================
   PUBLIC SHARED REPORT ROUTE (#report/<token>)
   ========================================================================= */
export function SharedReportPage({token}) {
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    setReport(null);
    fetch('/api/v1/reports/public/' + encodeURIComponent(token))
      .then(r => r.json().then(d => ({ok: r.ok, d})))
      .then(({ok, d}) => {
        if (!ok) throw new Error(d?.error || 'Shared report not found.');
        setReport(d);
      })
      .catch(e => setError(e.message));
  }, [token]);

  return <main className="shared-page">
    <header className="hf-header">
      <div className="hf-header-left">
        <a href="/" className="hf-brand-tile" aria-label="True Scan AI"><ScanLine size={18}/></a>
        <span className="shared-title">Shared Verification Report</span>
      </div>
      <div className="hf-header-right">
        <a href="#studio" className="hf-hdr-cta">Open Studio</a>
      </div>
    </header>
    <div className="shared-body">
      {error && <div className="inline-error"><TriangleAlert size={16}/>{error}</div>}
      {!error && !report && <div className="stage-empty"><LoaderCircle size={24} className="spin"/><h2>Loading shared report…</h2></div>}
      {report && <ReportView report={report} busy={false} onNewScan={() => { window.location.hash = 'studio'; }} onHistory={() => { window.location.hash = 'studio/history'; }}/>}
    </div>
  </main>;
}

/* =========================================================================
   PROTECTED ADMIN FORENSIC INSPECTOR (#admin) — Role-verified by Backend
   ========================================================================= */
export function AdminInspector() {
  const [adminToken, setAdminToken] = useState('');
  const [scans, setScans] = useState([]);
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function loadAdminScans(e) {
    if (e) e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const headers = adminToken ? {'X-TrueScan-Admin': adminToken} : {};
      const data = await api('/admin/scans', {headers});
      setScans(data);
    } catch (err) {
      setError(err.message || 'Administrator authorization required.');
    } finally {
      setLoading(false);
    }
  }

  return <main className="shared-page">
    <header className="hf-header">
      <div className="hf-header-left">
        <a href="#studio" className="hf-hdr-ghost"><ArrowLeft size={14}/> Studio</a>
        <span className="shared-title"><Lock size={14}/> Internal Forensic Inspector</span>
      </div>
    </header>
    <div className="shared-body">
      <form className="admin-auth-bar" onSubmit={loadAdminScans}>
        <input type="password" value={adminToken} onChange={e => setAdminToken(e.target.value)} placeholder="Admin token (or sign in with admin Firebase claim)"/>
        <button className="primary" disabled={loading}>{loading ? 'Verifying…' : 'Load internal records'}</button>
      </form>
      {error && <div className="inline-error"><ShieldAlert size={16}/>{error}</div>}
      {scans.length > 0 && (
        <div className="admin-grid">
          <div className="history-list">
            {scans.map(s => (
              <button key={s.scan_id} type="button" className="history-row admin-row" onClick={() => setSelected(s)}>
                <strong>{s.file_meta?.filename || s.scan_id}</strong>
                <span>{s.modality}</span>
                <span>{s.status}</span>
              </button>
            ))}
          </div>
          {selected && (
            <div className="evidence-panel">
              <h3>Internal Forensic Payload ({selected.scan_id})</h3>
              <pre className="admin-json">{JSON.stringify(selected, null, 2)}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  </main>;
}
