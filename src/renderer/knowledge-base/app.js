// ReadCode — Knowledge Base App

// --- State ---
const state = {
  activePanel: 'favorites',
  favorites: [],
  history: [],
  stats: {
    today: 0,
    total: 0,
    topCommand: null
  }
};

// Load persisted state from localStorage
function loadState() {
  try {
    const saved = localStorage.getItem('readcode-state');
    if (saved) {
      const parsed = JSON.parse(saved);
      state.favorites = parsed.favorites || [];
      state.history = parsed.history || [];
      state.stats = parsed.stats || state.stats;
    }
  } catch (e) {
    // Ignore parse errors
  }
}

function saveState() {
  localStorage.setItem('readcode-state', JSON.stringify({
    favorites: state.favorites,
    history: state.history,
    stats: state.stats
  }));
}

// --- Sidebar ---
document.querySelectorAll('.sidebar-icon[data-panel]').forEach(icon => {
  icon.addEventListener('click', () => {
    const panel = icon.dataset.panel;
    switchPanel(panel);
  });
});

function switchPanel(panel) {
  state.activePanel = panel;

  document.querySelectorAll('.sidebar-icon').forEach(i => i.classList.remove('active'));
  document.querySelector(`.sidebar-icon[data-panel="${panel}"]`).classList.add('active');

  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  document.getElementById(`panel-${panel}`).classList.add('active');

  if (panel === 'favorites') renderFavorites();
  if (panel === 'history') renderHistory();
  if (panel === 'stats') renderStats();
}

// --- Hot Commands ---
function getHotCommands() {
  const counts = {};
  state.favorites.forEach(f => {
    const name = f.title || f.code?.split('\n')[0]?.trim();
    if (name) counts[name] = (counts[name] || 0) + 1;
  });

  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, count], i) => ({ rank: i + 1, name, count }));
}

function renderHotCommands() {
  const hot = getHotCommands();
  const el = document.getElementById('hot-list');

  if (hot.length === 0) {
    el.innerHTML = '<div class="empty-state" style="padding:12px 0;text-align:left;font-size:12px">收藏代码后，这里会显示最常查询的命令</div>';
    return;
  }

  el.innerHTML = hot.map(h => `
    <div class="bar-item" data-name="${h.name}">
      <span class="bar-rank">${h.rank}</span>
      <span class="bar-label">${h.name}</span>
      <span class="bar-track"><span class="bar-fill" style="width:${(h.count / hot[0].count) * 100}%"></span></span>
      <span class="bar-count">${h.count}次</span>
    </div>
  `).join('');
}

// --- Favorites ---
function renderFavorites() {
  const el = document.getElementById('favorites-list');
  const empty = document.getElementById('fav-empty');
  const count = document.getElementById('fav-count');

  count.textContent = state.favorites.length;

  if (state.favorites.length === 0) {
    el.innerHTML = '';
    empty.style.display = 'block';
  } else {
    empty.style.display = 'none';
    el.innerHTML = state.favorites.map((f, i) => `
      <div class="fav-card" data-index="${i}">
        <div class="fav-card-header">
          <div>
            <div class="fav-card-title">${f.title || f.code?.slice(0, 40) || 'Untitled'}</div>
            <div class="fav-card-summary">${f.summary || '暂无解释'}</div>
          </div>
          <button class="fav-card-delete" data-index="${i}">✕</button>
        </div>
        <div class="fav-card-meta">${f.file || ''} · ${f.time || ''}</div>
        <div class="fav-card-detail">
          ${f.explanation ? `<div style="font-size:13px;color:var(--color-text-muted);white-space:pre-wrap">${f.explanation}</div>` : ''}
        </div>
      </div>
    `).join('');
  }

  renderHotCommands();

  // Click to expand
  el.querySelectorAll('.fav-card').forEach(card => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('.fav-card-delete')) return;
      card.classList.toggle('expanded');
    });
  });

  // Delete
  el.querySelectorAll('.fav-card-delete').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = parseInt(btn.dataset.index);
      state.favorites.splice(idx, 1);
      state.stats.total = state.favorites.length;
      saveState();
      renderFavorites();
    });
  });

  // Hot command click
  document.querySelectorAll('.bar-item').forEach(item => {
    item.addEventListener('click', () => {
      // Show mini explanation — will be implemented in Phase 5
    });
  });
}

// --- History ---
function renderHistory() {
  const el = document.getElementById('history-list');
  const empty = document.getElementById('history-empty');

  if (state.history.length === 0) {
    el.innerHTML = '';
    empty.style.display = 'block';
  } else {
    empty.style.display = 'none';
    el.innerHTML = state.history.map(h => `
      <div class="history-item">
        <div>${h.code?.slice(0, 60) || ''}${(h.code?.length || 0) > 60 ? '...' : ''}</div>
        <div class="time">${h.file || ''} · ${h.time || ''}</div>
      </div>
    `).join('');
  }
}

// --- Stats ---
function renderStats() {
  document.getElementById('stat-today').textContent = state.stats.today;
  document.getElementById('stat-total').textContent = state.stats.total;
  document.getElementById('stat-top').textContent = state.stats.topCommand || '—';
}

// --- Search ---
document.getElementById('search-box').addEventListener('input', (e) => {
  const q = e.target.value.toLowerCase();
  document.querySelectorAll('.fav-card').forEach(card => {
    const text = card.textContent.toLowerCase();
    card.style.display = text.includes(q) ? '' : 'none';
  });
});

// --- Init ---
loadState();
renderFavorites();
switchPanel('favorites');

console.log('ReadCode Knowledge Base ready');
