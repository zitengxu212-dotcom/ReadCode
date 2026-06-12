// ReadCode — Shared State Store
// Included by both popup and main-window via <script> tag.
// Handles localStorage persistence, v1→v2 migration, and cross-window polling.

const STORE_KEY = 'readcode-state';

// ── Core: Load / Save ────────────────────────────────────────────

function loadState() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return initializeState();

    const data = JSON.parse(raw);

    // Migration: detect old format (no version field)
    if (!data.version) {
      return migrateV1toV2(data);
    }

    // Ensure all fields exist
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
    console.log('[Store] Load error:', e);
    return initializeState();
  }
}

function saveState(state) {
  try {
    state.version = 2;
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch (e) {
    console.log('[Store] Save error:', e);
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

  // Migrate favorites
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

  // Migrate history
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

  // Migrate stats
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

/**
 * Get the full state object.
 */
function getState() {
  return loadState();
}

/**
 * Add a favorite entry.
 */
function addFavorite(fav) {
  const state = loadState();
  if (!fav.id) fav.id = generateUUID();
  // Avoid duplicates by code prefix
  const codePrefix = (fav.code || '').slice(0, 80);
  if (!state.favorites.some(f => (f.code || '').slice(0, 80) === codePrefix)) {
    state.favorites.unshift(fav);
  }
  state.stats.total = state.favorites.length;
  saveState(state);
}

/**
 * Remove a favorite by id.
 */
function removeFavorite(id) {
  const state = loadState();
  state.favorites = state.favorites.filter(f => f.id !== id);
  state.stats.total = state.favorites.length;
  saveState(state);
}

/**
 * Add a history entry.
 */
function addHistory(entry) {
  const state = loadState();
  if (!entry.id) entry.id = generateUUID();
  state.history.unshift(entry);
  // Keep last 200
  if (state.history.length > 200) state.history = state.history.slice(0, 200);
  saveState(state);
}

/**
 * Add a command to the library.
 */
function addCommand(cmd) {
  const state = loadState();
  if (!cmd.id) cmd.id = generateUUID();
  // Avoid dupes by word name
  if (!state.commands.some(c => c.word === cmd.word)) {
    state.commands.push(cmd);
  }
  saveState(state);
}

/**
 * Remove a command from the library.
 */
function removeCommand(word) {
  const state = loadState();
  state.commands = state.commands.filter(c => c.word !== word);
  saveState(state);
}

/**
 * Update stats after a view.
 */
function recordView(language, words) {
  const state = loadState();
  state.stats.today = (state.stats.today || 0) + 1;

  // Word frequency
  if (words && words.length) {
    words.forEach(w => {
      const name = w.name || w;
      state.stats.wordFrequency[name] = (state.stats.wordFrequency[name] || 0) + 1;
    });
  }

  // Language distribution
  if (language) {
    state.stats.languageDistribution[language] = (state.stats.languageDistribution[language] || 0) + 1;
  }

  // Daily history
  const today = new Date().toISOString().slice(0, 10);
  state.stats.dailyHistory[today] = (state.stats.dailyHistory[today] || 0) + 1;

  saveState(state);
}

/**
 * Compute top N words from frequency stats.
 */
function getTopWords(n = 5) {
  const state = loadState();
  const freq = state.stats.wordFrequency || {};
  return Object.entries(freq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([name, count]) => ({ name, count }));
}

/**
 * Get today's view count.
 */
function getTodayViews() {
  const state = loadState();
  const today = new Date().toISOString().slice(0, 10);
  return (state.stats.dailyHistory || {})[today] || 0;
}

console.log('[Store] Loaded —', getState().favorites.length, 'favorites,', getState().commands.length, 'commands');
