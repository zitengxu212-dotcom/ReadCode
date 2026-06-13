// ReadCode — Shared State Store
// Uses Electron IPC (main process) when available, falls back to localStorage.

const STORE_KEY = 'readcode-state';
let _state = null;
let _ready = false;

// ── Init (call once on page load) ──────────────────────────────────

async function initStore() {
  if (window.readcode && window.readcode.getState) {
    try {
      _state = await window.readcode.getState();
      // Migrate if needed
      if (_state && !_state.version) {
        _state = migrateV1toV2(_state);
        await window.readcode.saveState(_state);
      }
      if (!_state || !_state.favorites) {
        _state = initializeState();
      }
      _ready = true;
      console.log('[Store] IPC ready —', _state.favorites.length, 'favorites');
      return;
    } catch (e) {
      console.log('[Store] IPC failed, using localStorage:', e.message);
    }
  }
  // Fallback: localStorage
  _state = loadFromLocalStorage();
  _ready = true;
  console.log('[Store] localStorage ready —', _state.favorites.length, 'favorites');
}

// Listen for cross-window state changes from main process
if (window.readcode && window.readcode.onStateChanged) {
  window.readcode.onStateChanged((newState) => {
    console.log('[Store] State changed by other window');
    _state = newState;
  });
}

// ── Core: Load / Save (synchronous after init) ────────────────────

function getState() {
  if (!_ready) {
    // Emergency fallback: read directly
    return loadFromLocalStorage();
  }
  return _state;
}

function saveState(state) {
  console.log('[Store] saveState() called, IPC available:', !!(window.readcode && window.readcode.saveState));
  if (state) {
    state.version = 2;
    _state = state;
  }
  // Persist via IPC to main process (returns Promise for callers that need to await)
  let promise = Promise.resolve();
  if (window.readcode && window.readcode.saveState) {
    promise = window.readcode.saveState(JSON.parse(JSON.stringify(_state)))
      .then(() => { console.log('[Store] IPC saveState succeeded'); })
      .catch(err => {
        console.error('[Store] IPC saveState failed:', err);
        throw err;
      });
  }
  // Also write to localStorage for offline resilience
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(_state));
  } catch (e) { console.error('[Store] localStorage saveState failed:', e); }
  return promise;
}

// ── localStorage fallback ─────────────────────────────────────────

function loadFromLocalStorage() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return initializeState();
    const data = JSON.parse(raw);
    if (!data.version) return migrateV1toV2(data);
    return {
      version: 2,
      favorites: data.favorites || [],
      history: data.history || [],
      commands: data.commands || [],
      stats: {
        today: data.stats?.today || 0,
        total: data.stats?.total || 0,
        wordFrequency: data.stats?.wordFrequency || {},
        languageDistribution: data.stats?.languageDistribution || {},
        dailyHistory: data.stats?.dailyHistory || {}
      }
    };
  } catch (e) {
    return initializeState();
  }
}

// ── Initial State ─────────────────────────────────────────────────

function initializeState() {
  return {
    version: 2,
    favorites: [],
    history: [],
    commands: [],
    stats: {
      today: 0,
      total: 0,
      wordFrequency: {},
      languageDistribution: {},
      dailyHistory: {}
    }
  };
}

// ── Migration: v1 → v2 ───────────────────────────────────────────

function migrateV1toV2(v1) {
  const v2 = initializeState();

  if (Array.isArray(v1.favorites)) {
    v2.favorites = v1.favorites.map(f => ({
      id: generateUUID(),
      code: f.code || '',
      language: detectLanguage(f.file || ''),
      title: f.title || (f.code || '').slice(0, 40),
      summary: f.summary || '',
      detail: f.explanation || '',
      words: [],
      parents: [],
      file: f.file || '',
      time: f.time || '',
      addedAt: f.time ? (new Date(f.time).toISOString()) : new Date().toISOString()
    }));
  }

  if (Array.isArray(v1.history)) {
    v2.history = v1.history.map(h => ({
      id: generateUUID(),
      code: h.code || '',
      language: detectLanguage(h.file || ''),
      title: h.title || '',
      summary: '',
      detail: '',
      words: [],
      parents: [],
      file: h.file || '',
      time: h.time || '',
      viewedAt: h.time ? (new Date(h.time).toISOString()) : new Date().toISOString()
    }));
  }

  if (v1.stats) {
    v2.stats.today = v1.stats.today || 0;
    v2.stats.total = v1.favorites ? v1.favorites.length : 0;
    if (v1.stats.topCommand) {
      v2.stats.wordFrequency = { [v1.stats.topCommand]: v2.stats.total };
    }
  }

  saveState(v2);
  console.log('[Store] Migrated v1 → v2:', v2.favorites.length, 'favorites');
  return v2;
}

// ── Helpers ───────────────────────────────────────────────────────

function detectLanguage(filePath, langId) {
  if (langId) {
    const n = langId.toLowerCase();
    if (n.includes('type')) return 'ts';
    if (n.includes('python')) return 'py';
    if (n.includes('html')) return 'html';
    if (n.includes('css')) return 'css';
    if (n.includes('json')) return 'json';
    if (n.includes('tsx') || n.includes('typescript')) return 'ts';
    if (n.includes('jsx') || n.includes('javascript')) return 'js';
  }
  if (!filePath) return 'js';
  const ext = filePath.split('.').pop().toLowerCase();
  const map = { js: 'js', jsx: 'js', ts: 'ts', tsx: 'ts', py: 'py', html: 'html', css: 'css', json: 'json' };
  return map[ext] || 'js';
}

function generateUUID() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

// ── Public API ────────────────────────────────────────────────────

function addFavorite(fav) {
  const state = getState();
  if (!fav.id) fav.id = generateUUID();
  const codePrefix = (fav.code || '').slice(0, 80);
  if (!state.favorites.some(f => (f.code || '').slice(0, 80) === codePrefix)) {
    state.favorites.unshift(fav);
  }
  state.stats.total = state.favorites.length;
  saveState(state);
}

function removeFavorite(id) {
  const state = getState();
  state.favorites = state.favorites.filter(f => f.id !== id);
  state.stats.total = state.favorites.length;
  saveState(state);
}

function addHistory(entry) {
  const state = getState();
  if (!entry.id) entry.id = generateUUID();
  state.history.unshift(entry);
  if (state.history.length > 200) state.history = state.history.slice(0, 200);
  saveState(state);
}

function addCommand(cmd) {
  const state = getState();
  if (!cmd.id) cmd.id = generateUUID();
  if (!state.commands.some(c => c.word === cmd.word)) {
    state.commands.push(cmd);
  }
  saveState(state);
}

function removeCommand(word) {
  const state = getState();
  state.commands = state.commands.filter(c => c.word !== word);
  saveState(state);
}

function recordView(language, words) {
  const state = getState();
  state.stats.today = (state.stats.today || 0) + 1;

  if (words && words.length) {
    words.forEach(w => {
      const name = w.name || w;
      state.stats.wordFrequency[name] = (state.stats.wordFrequency[name] || 0) + 1;
    });
  }

  if (language) {
    state.stats.languageDistribution[language] = (state.stats.languageDistribution[language] || 0) + 1;
  }

  const today = new Date().toISOString().slice(0, 10);
  state.stats.dailyHistory[today] = (state.stats.dailyHistory[today] || 0) + 1;

  saveState(state);
}

function getTopWords(n = 5) {
  const state = getState();
  const freq = state.stats.wordFrequency || {};
  return Object.entries(freq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([name, count]) => ({ name, count }));
}

function getTodayViews() {
  const state = getState();
  const today = new Date().toISOString().slice(0, 10);
  return (state.stats.dailyHistory || {})[today] || 0;
}
