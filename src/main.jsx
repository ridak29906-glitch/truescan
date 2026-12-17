import React, {useEffect, useMemo, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {
  ArrowDownToLine, ArrowLeft, ArrowRight, AudioLines, Check, ChevronDown, ChevronRight,
  Clock3, FileText, FolderOpen, Globe, HelpCircle, Home, Image, Layers,
  LoaderCircle, LogOut, Maximize2, MousePointer2, PanelLeftClose, PanelLeftOpen,
  Play, Plus, RefreshCw, ScanLine, Search, ShieldCheck, SlidersHorizontal,
  Sparkles, Trash2, UploadCloud, UserRound, Video, Wand2, X
} from 'lucide-react';
import {api, auth, authenticate, DUMMY_ACCOUNT, logOut, observe, streamScan} from './api';
import {AdminInspector, ReportView, SharedReportPage, verdictInfo} from './forensics';
import './style.css';

function TrueScanBrandMark({size = 24}) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      {/* Right-side smiling face arc */}
      <path
        d="M33 14.5 A19.5 19.5 0 1 1 21 51.5"
        stroke="#0c0e06"
        strokeWidth="4.2"
        strokeLinecap="round"
      />
      {/* Winking eye & smile */}
      <path d="M39 29.5 Q43 25.5 47 29.5" stroke="#0c0e06" strokeWidth="3.6" strokeLinecap="round"/>
      <path d="M36 41.5 Q41.5 46.5 46.5 40.5" stroke="#0c0e06" strokeWidth="3.6" strokeLinecap="round"/>
      {/* OK-hand monocle over inspecting eye */}
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M17.5 19.5 C15.8 14.8 19.8 12.8 22.1 17.3 L24.2 22.3 L23.9 14.2 C23.8 9.4 28.4 9.2 28.8 14.0 L29.5 21.8 L31.6 15.8 C33.1 11.4 37.4 13.0 35.8 17.6 L33.1 25.2 C37.2 26.5 39.2 30.2 38.6 33.4 C38.2 35.2 35.6 35.2 34.9 33.3 C34.1 31.1 31.6 29.4 28.6 29.4 C24.7 29.4 21.8 32.3 21.8 36.1 C21.8 39.9 24.7 42.8 28.6 42.8 C31.3 42.8 33.6 41.4 34.8 39.3 C35.7 37.7 38.2 38.2 38.2 40.3 C38.2 43.9 33.9 48.2 27.6 48.2 C19.5 48.2 13.5 41.8 13.5 33.5 C13.5 29.3 15.0 24.8 17.5 19.5 Z M28.6 31.6 A4.5 4.5 0 1 0 28.6 40.6 A4.5 4.5 0 1 0 28.6 31.6 Z"
        fill="#ff5c28"
        stroke="#0c0e06"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      {/* Inspecting eye pupil + highlight */}
      <circle cx="28.6" cy="36.1" r="3.4" fill="#0c0e06"/>
      <circle cx="29.9" cy="34.7" r="1.2" fill="#ffffff"/>
    </svg>
  );
}

const mediaTypes = {
  text: {
    label: 'Text',
    analysisTitle: 'Text Analysis',
    heroBadge: 'TEXT ANALYSIS',
    heroSub: 'AI-powered text authenticity assessment',
    cover: '/agents/jupiter.jpg',
    Icon: FileText,
    accept: '',
    formats: 'Plain English prose · 80+ words recommended',
    short: 'UTF-8 · 100k / 200k chars',
    maxLabel: 'Up to 100k chars (200k Swarm)',
  },
  image: {
    label: 'Image',
    analysisTitle: 'Image Analysis',
    heroBadge: 'IMAGE ANALYSIS',
    heroSub: 'AI-powered image authenticity assessment',
    cover: '/agents/mars.jpg',
    Icon: Image,
    accept: '.jpg,.jpeg,.png,.webp',
    formats: 'JPG, PNG, WebP · up to 10 MB',
    short: 'JPG · PNG · WebP',
    maxLabel: 'Max 10 MB',
    maxBytes: 10 * 1024 * 1024,
  },
  video: {
    label: 'Video',
    analysisTitle: 'Video Analysis',
    heroBadge: 'VIDEO ANALYSIS',
    heroSub: 'AI-powered video authenticity assessment',
    cover: '/agents/orion.jpg',
    Icon: Video,
    accept: '.mp4,.mov',
    formats: 'MP4, MOV · 1s–3m · up to 150 MB',
    short: 'MP4 · MOV',
    maxLabel: 'Max 150 MB',
    maxBytes: 150 * 1024 * 1024,
  },
  audio: {
    label: 'Audio',
    analysisTitle: 'Audio Analysis',
    heroBadge: 'AUDIO ANALYSIS',
    heroSub: 'AI-powered audio authenticity assessment',
    cover: '/agents/titan.jpg',
    Icon: AudioLines,
    accept: '.wav,.mp3',
    formats: 'WAV, MP3 · up to 3m · up to 10 MB',
    short: 'WAV · MP3',
    maxLabel: 'Max 10 MB',
    maxBytes: 10 * 1024 * 1024,
  },
};

const SHOWCASE_CARDS = [
  {id: 'text', label: 'TEXT', title: 'TEXT ANALYSIS', Icon: FileText, img: '/agents/jupiter.jpg'},
  {id: 'image', label: 'IMAGE', title: 'IMAGE ANALYSIS', Icon: Image, img: '/agents/mars.jpg'},
  {id: 'video', label: 'VIDEO', title: 'VIDEO ANALYSIS', Icon: Video, img: '/agents/orion.jpg'},
  {id: 'audio', label: 'AUDIO', title: 'AUDIO ANALYSIS', Icon: AudioLines, img: '/agents/titan.jpg'},
];

const SHUFFLE_DECK = [
  {id: 'image', tag: 'IMAGE', img: '/agents/mars.jpg'},
  {id: 'video', tag: 'VIDEO', img: '/agents/orion.jpg'},
  {id: 'audio', tag: 'AUDIO', img: '/agents/titan.jpg'},
  {id: 'text', tag: 'TEXT', img: '/agents/jupiter.jpg'},
];

const STANDARD_AGENTS = [
  {id: 'TITAN', credits: 5, role: 'Fast', portrait: '/agents/titan.jpg'},
  {id: 'MARS', credits: 10, role: 'Balanced', portrait: '/agents/mars.jpg'},
  {id: 'JUPITER', credits: 15, role: 'Red-Team', portrait: '/agents/jupiter.jpg'},
  {id: 'ORION', credits: 20, role: 'Flagship', portrait: '/agents/orion.jpg'},
];
const AGENT_CREDITS = {TITAN: 5, MARS: 10, JUPITER: 15, ORION: 20, SWARM: 30};

const done = (status) => status === 'completed' || status === 'failed';
const go = (route) => { window.location.hash = route; };
const scanDetail = (id) => '/scans/' + encodeURIComponent(id);
const countWords = (value) => (value.trim() ? value.trim().split(/\s+/).length : 0);

function Logo() {
  return <a href="/" className="brand" aria-label="True Scan AI homepage"><img src="/true-scan-brand/footer-500.png" alt="True Scan AI"/></a>;
}

function SignIn() {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState(!auth ? DUMMY_ACCOUNT.email : '');
  const [password, setPassword] = useState(!auth ? DUMMY_ACCOUNT.password : '');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const title = {login: 'Sign in', register: 'Create an account', reset: 'Reset your password'}[mode];
  const changeMode = (next) => { setNotice(''); setMode(next); };

  async function submit(event) {
    event.preventDefault();
    setNotice('');
    setBusy(true);
    try {
      await authenticate(mode, email, password);
      if (mode === 'reset') setNotice('Password reset instructions noted for this account.');
      else go('studio');
    } catch (error) {
      setNotice(error.code === 'auth/invalid-credential' ? 'Check your email and password.' : error.message);
    } finally {
      setBusy(false);
    }
  }

  async function quickDummySignIn() {
    setEmail(DUMMY_ACCOUNT.email);
    setPassword(DUMMY_ACCOUNT.password);
    setNotice('');
    setBusy(true);
    try {
      await authenticate('login', DUMMY_ACCOUNT.email, DUMMY_ACCOUNT.password);
      go('studio');
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  }

  return <main className="auth-page">
    <header><Logo/><a href="#studio" className="auth-back-pill"><ArrowLeft size={15}/> Back to studio</a></header>
    <div className="auth-layout">
      <section className="auth-card">
        <h1>{title}.</h1>
        <p>{mode === 'reset' ? 'We’ll send a reset link to the email on your account.' : 'Access your workspace and saved verification reports.'}</p>

        <form onSubmit={submit}>
          <label>Email address<input name="email" type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" required/></label>
          {mode !== 'reset' && (
            <label>Password<input name="password" type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={6}/></label>
          )}
          {notice && <p role="status" className="form-note">{notice}</p>}
          <button className="primary auth-submit-btn" disabled={busy}>{busy ? 'Please wait…' : mode === 'reset' ? 'Send reset link' : title}<ArrowRight size={16}/></button>
        </form>
        <div className="auth-links">
          <button type="button" onClick={() => changeMode(mode === 'login' ? 'register' : 'login')}>{mode === 'login' ? 'Create an account' : 'Back to sign in'}</button>
          {mode === 'login' && <button type="button" onClick={() => changeMode('reset')}>Forgot password?</button>}
        </div>
        <div className="auth-footer-row">
          <a href="#studio" className="subtle-link local-link">Continue to Studio <ArrowRight size={15}/></a>
        </div>
      </section>
      <div className="auth-art">
        <img src="/forensic-portrait.png" alt="True Scan biometric verification visual"/>
        <div className="auth-art-vignette"/>
        <ScanLine size={42}/>
        <div className="auth-art-caption">
          <span className="auth-art-pill">MULTI-AGENT WORKSPACE</span>
          <strong>Verify Text, Images, Video &amp; Audio</strong>
        </div>
      </div>
    </div>
  </main>;
}

/* =========================================================================
   FIRST SCREEN: LAUNCHER VIEW (Clean Commercial Scan Interface)
   ========================================================================= */
function LauncherSidebar({historyPage, collapsed, setCollapsed, rows, open, onNewScan, onFullWindow, user, onSignOut}) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter(row => !q || (row.file_meta?.filename || row.modality).toLowerCase().includes(q)).slice(0, 6);
  }, [rows, query]);

  return <aside className={'sidebar' + (collapsed ? ' is-collapsed' : '')}>
    <div className="sidebar-scroll">
      <div className="sidebar-top">
        {!collapsed && (
          <a href="#studio" onClick={onNewScan} className="space-switcher">
            <span className="space-mark"><TrueScanBrandMark size={20}/></span>
            <span>TRUE SCAN AI</span>
          </a>
        )}
        <button type="button" className="sidebar-collapse" onClick={() => setCollapsed(c => !c)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
          {collapsed ? <PanelLeftOpen size={16}/> : <PanelLeftClose size={16}/>}
        </button>
      </div>

      <nav className="sidebar-menu" aria-label="Studio navigation">
        <a href="#studio/launcher" onClick={onNewScan} className={!historyPage ? 'is-active' : ''}>
          <span className="nav-badge"><Home size={14}/></span>
          {!collapsed && <span>Home</span>}
        </a>
        <a href="#studio/history" className={historyPage ? 'is-active' : ''}>
          <span className="nav-badge"><Clock3 size={14}/></span>
          {!collapsed && <span>History</span>}
        </a>
        <button type="button" onClick={onFullWindow}>
          <span className="nav-badge"><Maximize2 size={14}/></span>
          {!collapsed && <span>Full Window</span>}
        </button>
        <a href="/">
          <span className="nav-badge"><Globe size={14}/></span>
          {!collapsed && <span>Website</span>}
        </a>
      </nav>

      {!collapsed && (
        <div className="sidebar-projects">
          <button type="button" className="new-project-btn" onClick={() => { onNewScan(); go('studio/launcher'); }}>
            <span className="glass-plus"><Plus size={14}/></span>
            <span>New Scan</span>
          </button>

          <div className="projects-head">
            <p>RECENT SCANS</p>
            <button type="button" onClick={() => setSearchOpen(s => !s)} aria-label="Search scans">
              <Search size={13}/>
            </button>
          </div>
          {searchOpen && (
            <label className="projects-search">
              <Search size={13}/>
              <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Find scan…" aria-label="Find scan"/>
            </label>
          )}
          {filtered.length > 0 && (
            <div className="recent-list">
              {filtered.map(row => {
                const v = row.status === 'completed' ? verdictInfo(row) : {tone: 'uncertain'};
                return <button type="button" key={row.scan_id} className="recent-item" onClick={() => open(row)}>
                  <span>{row.file_meta?.filename || (mediaTypes[row.modality]?.label + ' scan')}</span>
                  <i className={'dot ' + v.tone}/>
                </button>;
              })}
            </div>
          )}
        </div>
      )}
    </div>

    <div className="sidebar-footer">
      {!collapsed && (
        <button type="button" className="promo-row" onClick={onFullWindow}>
          <ShieldCheck size={15}/>
          <span>Full Window Studio</span>
        </button>
      )}
      {user ? (
        <div className="sidebar-account-bar">
          {!collapsed && (
            <div className="sab-user" title={user.email}>
              <UserRound size={13}/>
              <span>{user.email}</span>
            </div>
          )}
          <button type="button" className="sidebar-signout-btn" onClick={onSignOut} title="Sign out">
            <LogOut size={14}/>
            {!collapsed && <span>Sign out</span>}
          </button>
        </div>
      ) : (
        <a href="#login" className="sidebar-cta">
          <UserRound size={15}/>{!collapsed && <span>Sign in</span>}
        </a>
      )}
    </div>
  </aside>;
}

function ScanDock({
  modality, changeModality, text, setText, file, previewUrl, fileDetails, pick, mode, setMode,
  selectedAgent, setSelectedAgent, activeCredits, submit, busy, running, onFullWindow
}) {
  const [dragging, setDragging] = useState(false);
  const kind = mediaTypes[modality];
  const locked = busy || running;
  const words = useMemo(() => countWords(text), [text]);
  const textReady = words >= 80;
  const isSwarm = mode === 'swarm' || mode === 'deep_swarm';

  return <form className="dock-layout is-single" onSubmit={submit}>
    <section className="composer-panel" aria-label="Content verification input">
      <div className="composer-toolbar">
        <div className="composer-toolbar-left">
          <span className="composer-mod-pill"><kind.Icon size={14}/><span>{kind.analysisTitle}</span></span>
        </div>
        <div
          className="composer-mode-seg"
          role="tablist"
          aria-label="Scan mode"
          title="Swarm runs all 4 agents in a back-and-forth debate reviewed by ALEXANDER (30 Credits)"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!isSwarm}
            className={'composer-mode-btn' + (!isSwarm ? ' is-selected' : '')}
            onClick={() => setMode('standard')}
          >
            Standard
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isSwarm}
            className={'composer-mode-btn' + (isSwarm ? ' is-selected' : '')}
            onClick={() => setMode('swarm')}
          >
            Swarm
          </button>
        </div>
      </div>

      {/* Full-Width 4-Modality Selector Bar */}
      <div className={'agent-credit-bar is-full-grid' + (isSwarm ? ' is-swarm-active' : '')} aria-label="Media type selector">
        <div className="acb-pills" role="tablist" aria-label="Choose media type">
          {Object.entries(mediaTypes).map(([id, m]) => {
            const active = modality === id;
            return <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              className={'acb-pill' + (active ? ' is-active' : '')}
              onClick={() => changeModality(id)}
            >
              <m.Icon size={14}/>
              <strong>{m.analysisTitle}</strong>
            </button>;
          })}
        </div>
      </div>

      <div className="composer-input-area">
        {modality === 'text' ? (
          <textarea
            value={text}
            onChange={event => setText(event.target.value)}
            placeholder="Paste or type English text to verify (minimum 80 words recommended)…"
            maxLength={isSwarm ? 200000 : 100000}
          />
        ) : (
          <div
            className={'media-drop is-spacious' + (dragging ? ' is-dragging' : '')}
            onDragOver={event => { event.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={event => { event.preventDefault(); setDragging(false); pick(event.dataTransfer.files[0]); }}
          >
            {!file ? (
              <label className="drop-label">
                <input
                  key={modality}
                  type="file"
                  aria-label={'Choose ' + kind.label.toLowerCase() + ' file'}
                  accept={kind.accept}
                  onChange={event => { pick(event.target.files[0]); event.target.value = ''; }}
                />
                <UploadCloud size={22}/>
                <strong>Drop {kind.label.toLowerCase()} file or click to browse</strong>
                <span>{kind.formats}</span>
              </label>
            ) : (
              <div className="file-chip-preview">
                {modality === 'image' && previewUrl && <img src={previewUrl} alt={file.name} className="mini-thumb"/>}
                {modality === 'video' && previewUrl && <video src={previewUrl} className="mini-thumb"/>}
                {modality === 'audio' && previewUrl && <audio src={previewUrl} controls className="mini-audio"/>}
                <div className="mini-meta">
                  <strong>{file.name}</strong>
                  <small>{(file.size / 1024 / 1024).toFixed(2)} MB{fileDetails ? ` · ${fileDetails}` : ''} · Validated</small>
                </div>
                <button type="button" className="mini-remove" onClick={() => pick(null)} aria-label="Remove file"><X size={13}/></button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="composer-footer">
        <div className="composer-footer-left">
          <button type="button" className="split-studio-btn" onClick={onFullWindow}>
            <Maximize2 size={13}/>
            <span>Split Studio</span>
          </button>
          {(text || file) && (
            <button type="button" className="mini-pill is-btn" onClick={() => modality === 'text' ? setText('') : pick(null)}>Clear</button>
          )}
        </div>

        <button
          className="composer-run-cta"
          disabled={locked || (modality === 'text' ? !text.trim() : !file)}
        >
          {locked ? <LoaderCircle size={15} className="spin"/> : <Sparkles size={15}/>}
          <span>{busy ? 'Starting…' : running ? 'Scanning…' : `Run Scan (${activeCredits} Credits)`}</span>
        </button>
      </div>
    </section>
  </form>;
}

/* =========================================================================
   SECOND SCREEN: FULL WINDOW STUDIO (Clean Commercial Split Workspace)
   ========================================================================= */
function FullWindowWorkspace({
  modality, changeModality, text, setText, file, previewUrl, fileDetails, pick, mode, setMode,
  selectedAgent, setSelectedAgent, activeCredits,
  user, submit, busy, running, report, statusError, liveWalls, liveAgents, telemetry, rows, open, remove, loading,
  notice, setNotice, onOpenLauncher, onSignOut, submittedMedia, onRetry
}) {
  const [rightTab, setRightTab] = useState(report || busy ? 'report' : 'guide');
  const [dragging, setDragging] = useState(false);
  const [shuffleIdx, setShuffleIdx] = useState(0);
  const [deckPaused, setDeckPaused] = useState(false);
  const [agentPickerOpen, setAgentPickerOpen] = useState(false);

  const kind = mediaTypes[modality];
  const locked = busy || running;
  const words = useMemo(() => countWords(text), [text]);
  const textReady = words >= 80;
  const activeMode = (mode === 'swarm' || mode === 'deep_swarm') ? 'swarm' : 'standard';
  const heroAgentId = activeMode === 'swarm' ? 'alexander' : selectedAgent.toLowerCase();
  const activeAgentObj = STANDARD_AGENTS.find(a => a.id === selectedAgent) || STANDARD_AGENTS[0];
  const isCockpit = rightTab === 'report' && report?.status === 'completed' && !telemetry?.theaterActive;

  useEffect(() => {
    if (report || busy || telemetry?.theaterActive) setRightTab('report');
  }, [report?.scan_id, busy, telemetry?.theaterActive]);

  useEffect(() => {
    if (rightTab !== 'guide' || deckPaused) return;
    const id = setInterval(() => setShuffleIdx(i => (i + 1) % SHUFFLE_DECK.length), 3200);
    return () => clearInterval(id);
  }, [rightTab, deckPaused]);

  return <div className="hf-app-shell">
    {/* Clean Global Top Navigation Header */}
    <header className="hf-header">
      <div className="hf-header-left">
        <a href="/" className="hf-brand-tile" aria-label="True Scan AI homepage">
          <TrueScanBrandMark size={24}/>
        </a>
        <nav className="hf-topnav" aria-label="Workspace navigation">
          <button type="button" onClick={onOpenLauncher}>Home</button>
          {Object.entries(mediaTypes).map(([id, t]) => (
            <button
              type="button"
              key={id}
              className={id === modality && rightTab !== 'history' ? 'is-active' : ''}
              onClick={() => { changeModality(id); setRightTab('guide'); }}
            >
              {t.label}
            </button>
          ))}
          <button type="button" className={rightTab === 'report' ? 'is-active' : ''} onClick={() => setRightTab('report')}>Report</button>
          <button type="button" className={rightTab === 'history' ? 'is-active' : ''} onClick={() => setRightTab('history')}>History</button>
          <a href="/">Website</a>
        </nav>
      </div>

      <div className="hf-header-right">
        <button type="button" className="hf-hdr-ghost" onClick={onOpenLauncher} title="Switch to compact view">
          <Maximize2 size={13}/><span>Compact View</span>
        </button>
        {user ? (
          <>
            <span className="hf-hdr-user" title={user.email}><UserRound size={12}/><span>{user.email}</span></span>
            <button type="button" className="hf-hdr-cta" onClick={onSignOut}>Sign out</button>
          </>
        ) : (
          <a href="#login" className="hf-hdr-cta">Sign in</a>
        )}
      </div>
    </header>

    {/* Split Full-Window Workspace (expands to full-width cockpit when report completed) */}
    <main className={'hf-main-split' + (isCockpit ? ' is-cockpit-mode' : '')}>
      {/* Left Fixed 332px Control Rail */}
      {!isCockpit && <section className="hf-left-rail" aria-label="Media verification controls">
        {/* Top Modality Tabs */}
        <div className="hf-rail-top-tabs" role="tablist" aria-label="Media type">
          {Object.entries(mediaTypes).map(([id, t]) => (
            <button
              type="button"
              role="tab"
              aria-selected={modality === id}
              key={id}
              className={'hf-tab-pill' + (modality === id ? ' is-selected' : '')}
              onClick={() => changeModality(id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <form className="hf-rail-form" onSubmit={submit}>
          <div className="hf-rail-scroll">
            {/* Hero Cover Card (updates dynamically with selected agent) */}
            <div className="hf-hero-card">
              <div className="hf-hero-cover">
                {['titan', 'mars', 'jupiter', 'orion', 'alexander'].map(agId => (
                  <img
                    key={agId}
                    src={`/agents/${agId}.jpg`}
                    alt=""
                    className={'hf-hero-img' + (agId === heroAgentId ? ' is-current' : '')}
                  />
                ))}
                <div className="hf-hero-scrim"/>
                <div className="hf-hero-overlay">
                  <strong>{kind.heroBadge}</strong>
                  <span>{activeMode === 'swarm' ? 'ALEXANDER · Swarm Supreme Judge' : `${selectedAgent} · ${activeAgentObj.role} Agent`}</span>
                </div>
              </div>
            </div>

            {/* Appropriate Input Interface per Selected Modality */}
            {modality !== 'text' ? (
              <div
                className={'hf-drop-card' + (dragging ? ' is-dragging' : '')}
                onDragOver={event => { event.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={event => {
                  event.preventDefault();
                  setDragging(false);
                  pick(event.dataTransfer.files[0]);
                }}
              >
                <span className={'hf-optional-tag' + (file ? ' is-valid' : '')}>{file ? 'Valid file' : kind.maxLabel}</span>

                {file ? (
                  <div className="hf-loaded-file">
                    {modality === 'image' && previewUrl && <img src={previewUrl} alt={file.name}/>}
                    {modality === 'video' && previewUrl && <video src={previewUrl} controls/>}
                    {modality === 'audio' && previewUrl && <audio src={previewUrl} controls/>}
                    <div className="hf-loaded-meta">
                      <strong>{file.name}</strong>
                      <small>{(file.size / 1024 / 1024).toFixed(2)} MB{fileDetails ? ` · ${fileDetails}` : ''}</small>
                      <button type="button" onClick={() => pick(null)}><X size={12}/> Remove</button>
                    </div>
                  </div>
                ) : (
                  <div className="hf-drop-inner">
                    <div className="hf-drop-icons">
                      <button type="button" className={modality === 'image' ? 'is-on' : ''} onClick={() => changeModality('image')} title="Image Analysis"><Image size={14}/></button>
                      <button type="button" className={modality === 'video' ? 'is-on' : ''} onClick={() => changeModality('video')} title="Video Analysis"><Video size={14}/></button>
                      <button type="button" className={modality === 'audio' ? 'is-on' : ''} onClick={() => changeModality('audio')} title="Audio Analysis"><AudioLines size={14}/></button>
                    </div>
                    <label className="hf-drop-trigger">
                      <input
                        key={modality}
                        type="file"
                        aria-label={'Choose ' + kind.label.toLowerCase() + ' file'}
                        accept={kind.accept}
                        onChange={event => { pick(event.target.files[0]); event.target.value = ''; }}
                      />
                      <strong>Upload {kind.label.toLowerCase()}</strong>
                      <small>{kind.formats}</small>
                    </label>
                  </div>
                )}
              </div>
            ) : (
              <div className="hf-prompt-card is-solo">
                <div className="hf-prompt-top">
                  <span>Text to verify</span>
                </div>
                <textarea
                  value={text}
                  onChange={event => setText(event.target.value)}
                  placeholder="Paste or type English prose here (minimum 80 words recommended)…"
                  maxLength={activeMode === 'swarm' ? 200000 : 100000}
                />
                <div className="hf-prompt-meta">
                  <span className={textReady ? 'is-ready' : ''}>
                    {words} words {textReady ? '· Minimum met' : '· 80+ words recommended'}
                  </span>
                  {text && <button type="button" onClick={() => setText('')}>Clear</button>}
                </div>
              </div>
            )}
          </div>

          {/* Bottom Mode + Interactive Agent Selector + Run Scan Button */}
          <div className="hf-rail-bottom">
            <div className="hf-bottom-agent-dock">
              <div className="hf-seg-fill" role="tablist" aria-label="Scan mode" title="Swarm runs 4-Agent Debate + ALEXANDER Judge (30 Credits)">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeMode === 'standard'}
                  className={'hf-seg-btn' + (activeMode === 'standard' ? ' is-selected' : '')}
                  onClick={() => setMode('standard')}
                >
                  Standard
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeMode === 'swarm'}
                  className={'hf-seg-btn' + (activeMode === 'swarm' ? ' is-selected' : '')}
                  onClick={() => setMode('swarm')}
                >
                  Swarm
                </button>
              </div>

              <button
                type="button"
                className={'hf-agent-picker-btn' + (activeMode === 'swarm' ? ' is-swarm' : '')}
                onClick={() => setAgentPickerOpen(true)}
                aria-haspopup="dialog"
              >
                <img src={`/agents/${heroAgentId}.jpg`} alt={activeMode === 'swarm' ? 'ALEXANDER' : selectedAgent}/>
                <div className="hap-copy">
                  <strong>{activeMode === 'swarm' ? 'SWARM · ALEXANDER' : selectedAgent}</strong>
                  <span>{activeMode === 'swarm' ? '4 Agents Debate + Judge' : `${activeAgentObj.role} · Solo`}</span>
                </div>
                <span className="hap-badge">{activeCredits} cr</span>
                <ChevronDown size={14} className="hap-chevron"/>
              </button>
            </div>

            <div className="hf-cta-shell">
              <button
                className="hf-generate-btn"
                disabled={locked || (modality === 'text' ? !text.trim() : !file)}
              >
                {locked ? <LoaderCircle size={15} className="spin"/> : <Sparkles size={15}/>}
                <span>{busy ? 'Starting Scan…' : running ? 'Scanning…' : `Run Scan (${activeCredits} Credits)`}</span>
              </button>
            </div>
          </div>
        </form>
      </section>}

      {/* Right Full-Window Stage */}
      <section className="hf-right-stage" aria-label="Verification workspace and report">
        <header className="hf-stage-header">
          <div className="hf-stage-tabs" role="tablist" aria-label="Workspace view">
            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'report'}
              className={'hf-tab-pill' + (rightTab === 'report' ? ' is-selected' : '')}
              onClick={() => setRightTab('report')}
            >
              <FolderOpen size={14}/> Report
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'guide'}
              className={'hf-tab-pill' + (rightTab === 'guide' ? ' is-selected' : '')}
              onClick={() => setRightTab('guide')}
            >
              <HelpCircle size={14}/> How it works
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'history'}
              className={'hf-tab-pill' + (rightTab === 'history' ? ' is-selected' : '')}
              onClick={() => setRightTab('history')}
            >
              <Clock3 size={14}/> History ({rows.length})
            </button>
          </div>

          <div className="hf-stage-actions">
            {isCockpit && (
              <button type="button" className="hf-stage-action-btn" onClick={() => setRightTab('guide')}>
                <ArrowLeft size={14}/> Scan Inputs
              </button>
            )}
          </div>
        </header>

        {notice && (
          <div role="alert" className="inline-error stage-error">
            <span>{notice}</span>
            <button type="button" className="icon-button" aria-label="Dismiss message" onClick={() => setNotice('')}><X size={14}/></button>
          </div>
        )}

        <div className="hf-stage-scroll">
          {rightTab === 'guide' && (
            <div className="hf-three-steps">
              <div className="hf-steps-heading">
                <h1>VERIFY DIGITAL MEDIA IN THREE STEPS</h1>
                <p>Analyze digital content and discover potential signs of AI generation or manipulation.</p>
              </div>

              <ol
                className="hf-steps-grid"
                onMouseEnter={() => setDeckPaused(true)}
                onMouseLeave={() => setDeckPaused(false)}
              >
                {/* STEP 01 — Interactive Shuffling Card Stack */}
                <li
                  className="hf-step-card"
                  onClick={() => changeModality(SHUFFLE_DECK[shuffleIdx].id)}
                >
                  <div className="hf-step-visual visual-refs">
                    <button
                      type="button"
                      className="shuffle-trigger-pill"
                      aria-label="Shuffle media cards"
                      onClick={e => { e.stopPropagation(); setShuffleIdx(i => (i + 1) % SHUFFLE_DECK.length); }}
                    >
                      <RefreshCw size={11}/><span>Shuffle</span>
                    </button>
                    <div className="shuffle-deck" aria-hidden="true">
                      {SHUFFLE_DECK.map((card, i) => {
                        const slot = (i - shuffleIdx + SHUFFLE_DECK.length) % SHUFFLE_DECK.length;
                        return (
                          <div key={card.id} className={'shuffle-card slot-' + slot}>
                            <img src={card.img} alt=""/>
                            <span className="mock-badge">{card.tag}</span>
                            {slot === 0 && <MousePointer2 size={16} className="mock-cursor"/>}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  <div className="hf-step-copy">
                    <span className="step-circle">01</span>
                    <h2>SUBMIT CONTENT</h2>
                    <p>Drop an image, video, audio clip, or paste text for instant authenticity verification.</p>
                  </div>
                </li>

                {/* STEP 02 — Animated Signal Sweep */}
                <li className="hf-step-card" onClick={() => changeModality('text')}>
                  <div className="hf-step-visual visual-prompt">
                    <div className="scan-beam" aria-hidden="true"/>
                    <div className="mock-prompt-sheet">
                      <small>Content Input</small>
                      <p>TrueScan AI inspects metadata, signal physics, and neural synthesis patterns bit by bit.</p>
                    </div>
                    <div className="mock-dock-bar">
                      <span>Text</span>
                      <span>Image</span>
                      <span className="is-lit">Run Scan <MousePointer2 size={14} className="mock-cursor-2"/></span>
                      <span>Swarm</span>
                    </div>
                  </div>
                  <div className="hf-step-copy">
                    <span className="step-circle">02</span>
                    <h2>MULTI-LAYER FORENSICS</h2>
                    <p>True Scan inspects metadata, signal physics, and neural synthesis patterns bit by bit.</p>
                  </div>
                </li>

                {/* STEP 03 — Crossfading Report Preview */}
                <li className="hf-step-card" onClick={() => setRightTab(report ? 'report' : 'history')}>
                  <div className="hf-step-visual visual-export">
                    <div className="mock-report-frame">
                      {SHUFFLE_DECK.map((card, i) => (
                        <img
                          key={card.id}
                          src={card.img}
                          alt=""
                          className={'mock-frame-img' + (i === (shuffleIdx + 1) % SHUFFLE_DECK.length ? ' is-current' : '')}
                        />
                      ))}
                      <div className="mock-frame-scrim"/>
                      <span className="mock-status-chip"><ShieldCheck size={11}/> Evidence ready</span>
                      <span className="mock-play"><Play size={14}/></span>
                      <div className="mock-action-dock">
                        <span><ArrowDownToLine size={11}/></span>
                        <span><RefreshCw size={11}/></span>
                        <span><Check size={11}/></span>
                        <span><Trash2 size={11}/></span>
                      </div>
                    </div>
                  </div>
                  <div className="hf-step-copy">
                    <span className="step-circle">03</span>
                    <h2>SWARM &amp; ALEXANDER VERDICT</h2>
                    <p>Choose an agent solo (5–20 cr) or run Swarm (30 cr) where TITAN, MARS, JUPITER, and ORION debate before ALEXANDER rules.</p>
                  </div>
                </li>
              </ol>

              {/* Unified 5-Agent Verification Engine Strip */}
              <section className="verification-engine-strip" aria-label="Verification Engine">
                <div className="ves-head">
                  <span className="ves-kicker">VERIFICATION ENGINE</span>
                  <strong>Click any specialist to run solo (5–20 cr) or select ALEXANDER for Swarm Debate (30 cr)</strong>
                </div>
                <div className="ves-flow is-five">
                  {STANDARD_AGENTS.map(ag => {
                    const isSelected = mode === 'standard' && selectedAgent === ag.id;
                    return (
                      <button
                        key={ag.id}
                        type="button"
                        className={'ves-card' + (isSelected ? ' is-selected' : '') + (mode === 'swarm' ? ' is-swarm-member' : '')}
                        onClick={() => { setMode('standard'); setSelectedAgent(ag.id); }}
                      >
                        <img src={`/agents/${ag.id.toLowerCase()}.jpg`} alt={ag.id}/>
                        <div className="ves-meta">
                          <div className="ves-title-row">
                            <strong>{ag.id}</strong>
                            <em className="ves-cr">{ag.credits} cr</em>
                          </div>
                          <span>{ag.role}</span>
                        </div>
                      </button>
                    );
                  })}
                  <span className="ves-arrow-wrap" aria-hidden="true">
                    <ChevronRight size={16} className="ves-arrow"/>
                  </span>
                  <button
                    type="button"
                    className={'ves-card is-judge' + (mode === 'swarm' ? ' is-selected' : '')}
                    onClick={() => setMode('swarm')}
                  >
                    <img src="/agents/alexander.jpg" alt="ALEXANDER"/>
                    <div className="ves-meta">
                      <div className="ves-title-row">
                        <strong>ALEXANDER</strong>
                        <em className="ves-cr is-lime">30 cr</em>
                      </div>
                      <span>Supreme Judge</span>
                    </div>
                  </button>
                </div>
              </section>
            </div>
          )}

          {rightTab === 'report' && (
            !report && !busy ? (
              <div className="stage-empty">
                <div className="empty-badge"><ScanLine size={24}/></div>
                <h2>Ready to analyze your content</h2>
                <p>Choose Standard (5–20 Credits) or Swarm Debate + ALEXANDER Judge (30 Credits) on the left panel.</p>
                <div className="empty-actions">
                  <button type="button" className="primary" onClick={() => setRightTab('guide')}>How it works <ArrowRight size={14}/></button>
                  <button type="button" className="hf-stage-action-btn" onClick={() => setRightTab('history')}>View History</button>
                </div>
              </div>
            ) : (
              <ReportView
                report={report}
                busy={busy}
                statusError={statusError}
                liveWalls={liveWalls}
                liveAgents={liveAgents}
                telemetry={telemetry}
                submittedMedia={submittedMedia}
                onRetry={onRetry}
                onNewScan={() => { setRightTab('guide'); }}
                onHistory={() => setRightTab('history')}
              />
            )
          )}

          {rightTab === 'history' && (
            <div className="stage-history">
              {loading ? <p className="history-empty"><LoaderCircle size={18} className="spin"/> Loading history…</p>
                : rows.length ? <div className="history-list">
                  {rows.map(row => {
                    const type = mediaTypes[row.modality];
                    const state = row.status === 'completed' ? verdictInfo(row) :
                      {label: row.status === 'failed' ? 'Failed' : 'In progress', tone: 'uncertain'};
                    const name = row.file_meta?.filename || type.label + ' submission';
                    return <div className="history-row" key={row.scan_id}>
                      <div className="history-item"><span className="history-type"><type.Icon size={17}/></span><div><strong>{name}</strong><small>{type.label} · {new Date(row.created_at).toLocaleDateString()}</small></div></div>
                      <span className={'history-verdict ' + state.tone}>{state.label}</span>
                      <button className="mini-pill is-btn" onClick={() => open(row)}>Open report <ArrowRight size={13}/></button>
                      <button className="icon-button delete-report" onClick={() => remove(row)} disabled={!done(row.status)} aria-label={'Delete ' + name}><Trash2 size={15}/></button>
                    </div>;
                  })}
                </div> : <div className="history-empty"><Clock3 size={26}/><h3>No saved scans yet</h3></div>}
            </div>
          )}
        </div>

        <button type="button" className="hf-help-fab" onClick={() => setRightTab('guide')} aria-label="How TrueScan works">
          <HelpCircle size={15}/>
        </button>
      </section>
    </main>

    {agentPickerOpen && (
      <div className="vis-modal-backdrop" role="dialog" aria-modal="true" aria-label="Select verification agent" onClick={() => setAgentPickerOpen(false)}>
        <div className="agent-picker-modal" onClick={e => e.stopPropagation()}>
          <div className="apm-head">
            <div>
              <span className="apm-kicker">VERIFICATION ENGINE</span>
              <h3>Choose Agent or Swarm Debate</h3>
            </div>
            <button type="button" className="apm-close" onClick={() => setAgentPickerOpen(false)} aria-label="Close selector">
              <X size={16}/>
            </button>
          </div>

          <div className="apm-grid">
            {STANDARD_AGENTS.map(ag => {
              const isSelected = activeMode === 'standard' && selectedAgent === ag.id;
              return (
                <button
                  key={ag.id}
                  type="button"
                  className={'apm-card' + (isSelected ? ' is-selected' : '')}
                  onClick={() => { setMode('standard'); setSelectedAgent(ag.id); setAgentPickerOpen(false); }}
                >
                  <img src={`/agents/${ag.id.toLowerCase()}.jpg`} alt={ag.id}/>
                  <div className="apm-card-body">
                    <div className="apm-card-top">
                      <strong>{ag.id}</strong>
                      <span className="apm-cr">{ag.credits} cr</span>
                    </div>
                    <small>{ag.role} · Solo</small>
                    <p>{ag.summary}</p>
                  </div>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            className={'apm-swarm-card' + (activeMode === 'swarm' ? ' is-selected' : '')}
            onClick={() => { setMode('swarm'); setAgentPickerOpen(false); }}
          >
            <img src="/agents/alexander.jpg" alt="ALEXANDER"/>
            <div className="apm-swarm-copy">
              <div className="apm-card-top">
                <strong>SWARM DEBATE · ALEXANDER SUPREME JUDGE</strong>
                <span className="apm-cr is-lime">30 Credits</span>
              </div>
              <p>Convenes TITAN, MARS, JUPITER &amp; ORION for adversarial debate, then hands off to ALEXANDER for the final Iron-Clad Ruling.</p>
            </div>
          </button>
        </div>
      </div>
    )}
  </div>;
}

function Studio({route, user}) {
  const routeType = route.split('/')[1];
  const historyPage = routeType === 'history';
  const [fullWindow, setFullWindow] = useState(routeType !== 'launcher');
  const [collapsed, setCollapsed] = useState(false);
  const [modality, setModality] = useState(mediaTypes[routeType] ? routeType : 'text');
  const [text, setText] = useState('');
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [fileDetails, setFileDetails] = useState('');
  const [submittedMedia, setSubmittedMedia] = useState(null);
  const [mode, setMode] = useState('standard');
  const [selectedAgent, setSelectedAgent] = useState('TITAN');
  const activeCredits = (mode === 'swarm' || mode === 'deep_swarm') ? AGENT_CREDITS.SWARM : (AGENT_CREDITS[selectedAgent] || 5);
  const [report, setReport] = useState(null);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [statusError, setStatusError] = useState('');
  const [liveWalls, setLiveWalls] = useState([]);
  const [liveAgents, setLiveAgents] = useState({});
  const [liveDebate, setLiveDebate] = useState([]);
  const [intakeInfo, setIntakeInfo] = useState(null);
  const [decompStep, setDecompStep] = useState({step: 0, label: 'Queued for intake…', progress_pct: 6});
  const [liveLogs, setLiveLogs] = useState([]);
  const [theaterActive, setTheaterActive] = useState(false);
  const [hasCompletedPayload, setHasCompletedPayload] = useState(false);
  const [busy, setBusy] = useState(false);
  const telemetryQueueRef = useRef([]);
  const pendingReportRef = useRef(null);
  const pumpTimerRef = useRef(null);
  const skipHandlerRef = useRef(() => {});
  const running = Boolean(report && !done(report.status));
  const activeId = running ? report.scan_id : null;

  useEffect(() => {
    if (!file) { setPreviewUrl(null); setFileDetails(''); return; }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    setFileDetails('');
    if (file.type.startsWith('image/')) {
      const img = new window.Image();
      img.onload = () => setFileDetails(`${img.width}×${img.height}`);
      img.src = url;
    } else if (file.type.startsWith('video/')) {
      const vid = document.createElement('video');
      vid.onloadedmetadata = () => setFileDetails(`${vid.videoWidth}×${vid.videoHeight} · ${Math.round(vid.duration)}s`);
      vid.src = url;
    } else if (file.type.startsWith('audio/')) {
      const aud = document.createElement('audio');
      aud.onloadedmetadata = () => setFileDetails(`${Math.round(aud.duration)}s`);
      aud.src = url;
    }
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    const url = submittedMedia?.fileUrl;
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [submittedMedia?.fileUrl]);

  function changeModality(next) {
    setModality(next);
    setFile(null);
    setNotice('');
  }

  function refreshHistory() {
    setLoading(true);
    api('/scans?view=summary').then(items => setRows(items))
      .catch(error => { if (historyPage) setNotice(error.message); })
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    if (mediaTypes[routeType]) {
      changeModality(routeType);
      setFullWindow(true);
    } else if (routeType === 'launcher') {
      setFullWindow(false);
    } else if (!historyPage) {
      setFullWindow(true);
    }
  }, [routeType]);

  useEffect(() => {
    refreshHistory();
  }, [historyPage, user]);

  useEffect(() => {
    if (!activeId) return;
    let active = true;
    let timer;
    const ctrl = new AbortController();

    telemetryQueueRef.current = [];
    pendingReportRef.current = null;
    if (pumpTimerRef.current) { clearTimeout(pumpTimerRef.current); pumpTimerRef.current = null; }

    function applyWallState(w) {
      setLiveWalls(prev => {
        const idx = prev.findIndex(x => x.wall_id === w.wall_id);
        if (idx >= 0) {
          const next = prev.slice();
          next[idx] = {...next[idx], ...w};
          return next;
        }
        return [...prev, w];
      });
    }

    function flushToFinal() {
      telemetryQueueRef.current = [];
      if (pumpTimerRef.current) { clearTimeout(pumpTimerRef.current); pumpTimerRef.current = null; }
      const fin = pendingReportRef.current;
      if (fin) {
        pendingReportRef.current = null;
        setHasCompletedPayload(false);
        setTheaterActive(false);
        setReport(fin);
        refreshHistory();
      } else {
        setTheaterActive(false);
      }
    }

    function pumpQueue() {
      if (!active) return;
      if (!telemetryQueueRef.current.length) {
        pumpTimerRef.current = null;
        if (pendingReportRef.current) {
          pumpTimerRef.current = setTimeout(() => {
            if (!active) return;
            flushToFinal();
          }, 320);
        }
        return;
      }
      const next = telemetryQueueRef.current.shift();
      if (next.kind === 'intake') {
        setIntakeInfo(next.payload);
      } else if (next.kind === 'step') {
        setDecompStep(next.payload);
      } else if (next.kind === 'wall_start') {
        applyWallState({...next.payload, status: 'ANALYZING'});
      } else if (next.kind === 'wall_done') {
        applyWallState(next.payload);
      } else if (next.kind === 'agent_start') {
        setLiveAgents(prev => ({
          ...prev,
          [next.payload.agent]: {...(prev[next.payload.agent] || {}), ...next.payload, status: 'running'},
        }));
        setLiveLogs(prev => [...prev.slice(-36), {id: `${Date.now()}-${Math.random()}`, agent: next.payload.agent, text: next.payload.summary}]);
      } else if (next.kind === 'thought') {
        setLiveAgents(prev => {
          const cur = prev[next.payload.agent] || {agent: next.payload.agent, status: 'running'};
          return {...prev, [next.payload.agent]: {...cur, thoughts: [...(cur.thoughts || []), next.payload.thought]}};
        });
        setLiveLogs(prev => [...prev.slice(-36), {id: `${Date.now()}-${Math.random()}`, agent: next.payload.agent, text: next.payload.thought}]);
      } else if (next.kind === 'agent_done') {
        setLiveAgents(prev => ({
          ...prev,
          [next.payload.agent]: {...(prev[next.payload.agent] || {}), ...next.payload, status: 'completed'},
        }));
      } else if (next.kind === 'debate') {
        setLiveDebate(prev => [...prev, next.payload]);
        setLiveLogs(prev => [...prev.slice(-40), {
          id: `${Date.now()}-${Math.random()}`,
          agent: `${next.payload.speaker} → ${next.payload.target}`,
          text: next.payload.message,
        }]);
      }
      pumpTimerRef.current = setTimeout(pumpQueue, next.delayMs);
    }

    function enqueue(kind, payload, delayMs) {
      telemetryQueueRef.current.push({kind, payload, delayMs});
      if (!pumpTimerRef.current) {
        pumpTimerRef.current = setTimeout(pumpQueue, 30);
      }
    }

    async function fallbackPoll() {
      if (!active) return;
      try {
        const item = await api(scanDetail(activeId));
        if (!active) return;
        setStatusError('');
        if (!done(item.status)) {
          setReport(item);
          timer = setTimeout(fallbackPoll, 650);
        } else {
          pendingReportRef.current = item;
          setHasCompletedPayload(true);
          if (!telemetryQueueRef.current.length && !pumpTimerRef.current) {
            flushToFinal();
          }
        }
      } catch {
        if (!active) return;
        setStatusError('Reconnecting to verification service…');
        timer = setTimeout(fallbackPoll, 2000);
      }
    }

    skipHandlerRef.current = flushToFinal;

    streamScan(
      activeId,
      {
        onIntake: (info) => { if (active) enqueue('intake', info, 120); },
        onStep: (st) => { if (active) enqueue('step', st, 90); },
        onWallStarted: (w) => { if (active) enqueue('wall_start', w, 75); },
        onWallCompleted: (w) => { if (active) enqueue('wall_done', w, 175); },
        onWall: (w) => {
          // Only enqueue fallback wall_update if wall_completed wasn't already queued
          if (active && w && !w.plain_english) enqueue('wall_done', w, 175);
        },
        onAgentStarted: (a) => { if (active) enqueue('agent_start', a, 240); },
        onAgentThinking: (t) => { if (active) enqueue('thought', t, 220); },
        onAgentCompleted: (a) => { if (active) enqueue('agent_done', a, 380); },
        onDebate: (d) => { if (active) enqueue('debate', d, 260); },
        onCompleted: (finalReport) => {
          if (!active) return;
          setStatusError('');
          pendingReportRef.current = finalReport;
          setHasCompletedPayload(true);
          if (!telemetryQueueRef.current.length && !pumpTimerRef.current) {
            flushToFinal();
          }
        },
        onFailed: (err) => {
          if (!active) return;
          telemetryQueueRef.current = [];
          pendingReportRef.current = null;
          setHasCompletedPayload(false);
          setTheaterActive(false);
          setStatusError('');
          setReport(prev => ({...(prev || {}), status: 'failed', error: err?.error || 'Scan could not complete.'}));
        },
      },
      ctrl.signal
    ).then(completed => {
      if (active && !completed) timer = setTimeout(fallbackPoll, 350);
    }).catch(() => {
      if (active) timer = setTimeout(fallbackPoll, 350);
    });

    return () => {
      active = false;
      ctrl.abort();
      clearTimeout(timer);
      if (pumpTimerRef.current) { clearTimeout(pumpTimerRef.current); pumpTimerRef.current = null; }
    };
  }, [activeId]);

  function pick(picked) {
    const limit = mediaTypes[modality]?.maxBytes || 10 * 1024 * 1024;
    const limitLabel = mediaTypes[modality]?.maxLabel || 'Max 10 MB';
    const tooLarge = picked && picked.size > limit;
    setNotice(tooLarge ? `${mediaTypes[modality]?.label || 'File'} upload limit is ${limitLabel.replace('Max ', '')}.` : '');
    setFile(tooLarge ? null : picked || null);
  }

  async function runSubmission() {
    if (busy || running) return;
    const maxChars = (mode === 'swarm' || mode === 'deep_swarm') ? 200000 : 100000;
    if (modality === 'text' && text.length > maxChars) {
      setNotice(`Text limit is ${maxChars.toLocaleString()} characters for ${(mode === 'swarm' || mode === 'deep_swarm') ? 'Swarm' : 'Standard'} mode.`);
      return;
    }
    setNotice('');
    setStatusError('');
    setLiveWalls([]);
    setLiveAgents({});
    setLiveDebate([]);
    setIntakeInfo(null);
    setDecompStep({step: 5, label: 'Validating magic bytes & signal quality…', progress_pct: 8});
    setLiveLogs([]);
    setHasCompletedPayload(false);
    setTheaterActive(true);
    setBusy(true);
    setFullWindow(true);
    setSubmittedMedia({
      modality,
      text: modality === 'text' ? text : '',
      fileUrl: file ? URL.createObjectURL(file) : null,
    });
    try {
      const scanMode = (mode === 'swarm' || mode === 'deep_swarm') ? 'swarm' : 'standard';
      const body = new FormData();
      body.append('mode', scanMode);
      body.append('selected_agent', selectedAgent);
      body.append('modality', modality);
      if (file) body.append('file', file);
      const options = modality === 'text'
        ? {headers: {'Content-Type': 'application/json'}, body: JSON.stringify({text, mode: scanMode, selected_agent: selectedAgent})}
        : {body};
      const result = await api('/scans', {method: 'POST', ...options});
      if (result?.status === 'completed' || result?.status === 'failed') {
        setTheaterActive(false);
        setHasCompletedPayload(false);
        refreshHistory();
      }
      setReport(result);
    } catch (error) {
      setTheaterActive(false);
      setHasCompletedPayload(false);
      setNotice(error.message);
    } finally {
      setBusy(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    runSubmission();
  }

  async function open(row) {
    try {
      const result = await api(scanDetail(row.scan_id));
      setTheaterActive(false);
      setHasCompletedPayload(false);
      setReport(result);
      setFullWindow(true);
      go('studio');
    } catch (error) { setNotice(error.message); }
  }

  async function remove(row) {
    if (!window.confirm('Delete this saved report?')) return;
    try {
      await api('/scans/' + encodeURIComponent(row.scan_id), {method: 'DELETE'});
      setRows(current => current.filter(item => item.scan_id !== row.scan_id));
      setReport(current => current?.scan_id === row.scan_id ? null : current);
    } catch (error) { setNotice(error.message); }
  }

  if (fullWindow && !historyPage) {
    return <FullWindowWorkspace
      modality={modality}
      changeModality={changeModality}
      text={text}
      setText={setText}
      file={file}
      previewUrl={previewUrl}
      fileDetails={fileDetails}
      pick={pick}
      mode={mode}
      setMode={setMode}
      selectedAgent={selectedAgent}
      setSelectedAgent={setSelectedAgent}
      activeCredits={activeCredits}
      user={user}
      submit={submit}
      busy={busy}
      running={running}
      report={report}
      statusError={statusError}
      liveWalls={liveWalls}
      liveAgents={liveAgents}
      telemetry={{
        intakeInfo,
        decompStep,
        liveLogs,
        liveDebate,
        theaterActive,
        hasCompletedPayload,
        onSkipAnimation: () => skipHandlerRef.current?.(),
      }}
      rows={rows}
      open={open}
      remove={remove}
      loading={loading}
      notice={notice}
      setNotice={setNotice}
      onOpenLauncher={() => { setFullWindow(false); setReport(null); go('studio/launcher'); }}
      onSignOut={() => logOut().then(() => go('login')).catch(error => setNotice(error.message))}
      submittedMedia={submittedMedia}
      onRetry={runSubmission}
    />;
  }

  return <div className={'studio-shell' + (collapsed ? ' is-collapsed' : '')}>
    <LauncherSidebar
      historyPage={historyPage}
      collapsed={collapsed}
      setCollapsed={setCollapsed}
      rows={rows}
      open={open}
      onNewScan={() => { setReport(null); setFullWindow(false); setNotice(''); }}
      onFullWindow={() => { setFullWindow(true); go('studio'); }}
      user={user}
      onSignOut={() => logOut().then(() => go('login')).catch(error => setNotice(error.message))}
    />

    <main className="main-frame">
      <div className="main-scroll">
        {notice && <div role="alert" className="inline-error"><span>{notice}</span><button type="button" className="icon-button" aria-label="Dismiss message" onClick={() => setNotice('')}><X size={14}/></button></div>}

        {historyPage ? (
          <section className="history-panel">
            <div className="history-head">
              <div><h1>SCAN HISTORY</h1><p>Open a previous verification report in Full Window Studio or remove it.</p></div>
              <a href="#studio" className="primary">Full Window <ArrowRight size={15}/></a>
            </div>
            {loading ? <p className="history-empty"><LoaderCircle size={18} className="spin"/> Loading history…</p>
              : rows.length ? <div className="history-list">
                {rows.map(row => {
                  const type = mediaTypes[row.modality];
                  const state = row.status === 'completed' ? verdictInfo(row) :
                    {label: row.status === 'failed' ? 'Failed' : 'In progress', tone: 'uncertain'};
                  const name = row.file_meta?.filename || type.label + ' submission';
                  return <div className="history-row" key={row.scan_id}>
                    <div className="history-item"><span className="history-type"><type.Icon size={17}/></span><div><strong>{name}</strong><small>{type.label} · {new Date(row.created_at).toLocaleDateString()}</small></div></div>
                    <span className={'history-verdict ' + state.tone}>{state.label}</span>
                    <button className="mini-pill is-btn" onClick={() => open(row)}>Open <ArrowRight size={13}/></button>
                    <button className="icon-button delete-report" onClick={() => remove(row)} disabled={!done(row.status)} aria-label={'Delete ' + name}><Trash2 size={15}/></button>
                  </div>;
                })}
              </div> : <div className="history-empty"><Clock3 size={26}/><h3>No saved scans yet</h3><a className="subtle-link" href="#studio">Start a scan <ArrowRight size={15}/></a></div>}
          </section>
        ) : (
          <div className="home-stage">
            <div className="showcase-grid" aria-label="Verification agents">
              {STANDARD_AGENTS.map(ag => {
                const isSwarmMode = mode === 'swarm' || mode === 'deep_swarm';
                const active = isSwarmMode || selectedAgent === ag.id;
                return (
                  <button
                    type="button"
                    key={ag.id}
                    className={'modality-card' + (active ? ' is-active' : '')}
                    onClick={() => { if (isSwarmMode) setMode('standard'); setSelectedAgent(ag.id); }}
                  >
                    <img src={ag.portrait} alt="" className="card-bg"/>
                    <div className="card-foot-copy">
                      <strong>{ag.id}</strong>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="hero-header">
              <h1 className="hero-title">VERIFY DIGITAL MEDIA</h1>
              <p className="hero-subtitle">Analyze digital content and discover potential signs of AI generation or manipulation.</p>
            </div>

            <ScanDock
              modality={modality}
              changeModality={changeModality}
              text={text}
              setText={setText}
              file={file}
              previewUrl={previewUrl}
              fileDetails={fileDetails}
              pick={pick}
              mode={mode}
              setMode={setMode}
              selectedAgent={selectedAgent}
              setSelectedAgent={setSelectedAgent}
              activeCredits={activeCredits}
              submit={submit}
              busy={busy}
              running={running}
              onFullWindow={() => { setFullWindow(true); go('studio'); }}
            />
          </div>
        )}
      </div>
    </main>
  </div>;
}

function App() {
  const [route, setRoute] = useState(window.location.hash.slice(1));
  const [user, setUser] = useState(null);

  useEffect(() => {
    const updateRoute = () => { setRoute(window.location.hash.slice(1)); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', updateRoute);
    const unsubscribe = observe(setUser);
    return () => { window.removeEventListener('hashchange', updateRoute); unsubscribe(); };
  }, []);

  if (route === 'login') return <SignIn/>;
  if (route === 'admin') return <AdminInspector/>;
  if (route.startsWith('report/')) return <SharedReportPage token={route.slice(7)}/>;
  return <Studio route={route} user={user}/>;
}

createRoot(document.getElementById('root')).render(<App/>);
