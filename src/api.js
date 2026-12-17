import {initializeApp} from 'firebase/app';
import {
  browserSessionPersistence, createUserWithEmailAndPassword, getAuth, onAuthStateChanged,
  sendPasswordResetEmail, setPersistence, signInWithEmailAndPassword, signOut
} from 'firebase/auth';

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID
};
export const auth = Object.values(config).every(Boolean) ? getAuth(initializeApp(config)) : null;
export const DUMMY_ACCOUNT = {email: 'demo@truescan.ai', password: 'truescan123'};

const LOCAL_USER_KEY = 'truescan-local-user';
const LOCAL_ACCOUNTS_KEY = 'truescan-local-accounts';
const localSubscribers = new Set();

function readJsonStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function getLocalUser() {
  return readJsonStorage(LOCAL_USER_KEY, null);
}

function notifyLocal(user) {
  try {
    if (user) localStorage.setItem(LOCAL_USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(LOCAL_USER_KEY);
  } catch {}
  localSubscribers.forEach(cb => cb(user));
}

export const observe = (callback) => {
  if (auth) return onAuthStateChanged(auth, callback);
  callback(getLocalUser());
  localSubscribers.add(callback);
  return () => { localSubscribers.delete(callback); };
};

export async function authenticate(mode, email, password) {
  if (auth) {
    if (mode === 'reset') return sendPasswordResetEmail(auth, email);
    await setPersistence(auth, browserSessionPersistence);
    return mode === 'register'
      ? createUserWithEmailAndPassword(auth, email, password)
      : signInWithEmailAndPassword(auth, email, password);
  }
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPass = String(password || '');
  if (mode === 'reset') return Promise.resolve();
  const saved = readJsonStorage(LOCAL_ACCOUNTS_KEY, {});
  const accounts = {...saved, [DUMMY_ACCOUNT.email]: DUMMY_ACCOUNT.password};
  if (mode === 'register') {
    if (!cleanEmail.includes('@') || cleanPass.length < 6) {
      throw new Error('Enter a valid email and at least 6 characters.');
    }
    try {
      localStorage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify({...saved, [cleanEmail]: cleanPass}));
    } catch {}
    const userObj = {email: cleanEmail, uid: 'local-' + cleanEmail, isLocal: true};
    notifyLocal(userObj);
    return {user: userObj};
  }
  if (!accounts[cleanEmail] || accounts[cleanEmail] !== cleanPass) {
    throw new Error(`Invalid credentials. Dummy login: ${DUMMY_ACCOUNT.email} / ${DUMMY_ACCOUNT.password}`);
  }
  const userObj = {email: cleanEmail, uid: 'local-' + cleanEmail, isLocal: true};
  notifyLocal(userObj);
  return {user: userObj};
}

export const logOut = () => {
  if (auth) return signOut(auth);
  notifyLocal(null);
  return Promise.resolve();
};
async function buildAuthHeaders(extraHeaders) {
  const token = await auth?.currentUser?.getIdToken();
  const headers = new Headers(extraHeaders);
  if (token) headers.set('Authorization', 'Bearer ' + token);
  else {
    let demoKey = localStorage.getItem('truescan-local-session');
    if (!demoKey) {
      demoKey = crypto.randomUUID();
      localStorage.setItem('truescan-local-session', demoKey);
    }
    headers.set('X-TrueScan-Demo', demoKey);
  }
  return headers;
}

export async function api(path, options = {}) {
  const headers = await buildAuthHeaders(options.headers);
  const response = await fetch('/api/v1' + path, {...options, headers});
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || 'The scan service is unavailable.');
  return data;
}

export async function streamScan(scanId, handlers = {}, signal) {
  const {
    onIntake, onStep, onWallStarted, onWall, onWallCompleted,
    onAgentStarted, onAgentThinking, onAgent, onAgentCompleted,
    onDebate, onJudgeDeliberating, onCompleted, onFailed,
  } = handlers;
  const headers = await buildAuthHeaders();
  const response = await fetch('/api/v1/scans/' + encodeURIComponent(scanId) + '/stream', {headers, signal});
  if (!response.ok || !response.body) {
    throw new Error('SSE stream unavailable');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let completed = false;

  while (true) {
    const {value, done} = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, {stream: true});
    const frames = buffer.split('\n\n');
    buffer = frames.pop() || '';
    for (const raw of frames) {
      let eventName = 'message';
      const dataLines = [];
      for (const line of raw.split('\n')) {
        if (!line || line.startsWith(':')) continue;
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
      }
      if (!dataLines.length) continue;
      let payload;
      try { payload = JSON.parse(dataLines.join('\n')); } catch { continue; }
      if (eventName === 'intake_complete') onIntake?.(payload);
      else if (eventName === 'decomposition_step') onStep?.(payload);
      else if (eventName === 'wall_started') onWallStarted?.(payload);
      else if (eventName === 'wall_completed') { onWallCompleted?.(payload); onWall?.(payload); }
      else if (eventName === 'wall_update') onWall?.(payload);
      else if (eventName === 'agent_started') { onAgentStarted?.(payload); onAgent?.(payload); }
      else if (eventName === 'agent_thinking') onAgentThinking?.(payload);
      else if (eventName === 'agent_completed') { onAgentCompleted?.(payload); onAgent?.(payload); }
      else if (eventName === 'debate_turn') onDebate?.(payload);
      else if (eventName === 'judge_deliberating') onJudgeDeliberating?.(payload);
      else if (eventName === 'agent_step') onAgent?.(payload);
      else if (eventName === 'completed') { completed = true; onCompleted?.(payload); }
      else if (eventName === 'failed') { completed = true; onFailed?.(payload); }
    }
  }
  return completed;
}
