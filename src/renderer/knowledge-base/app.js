// ReadCode — Main Window App (Four-Panel)

let state = {};
let activePanel = 'translate';
let commandLibrary = {};
let currentDetailId = null;

// ── Init ───────────────────────────────────────────────────────────
function init() {
  state = getState();
  loadCommandLibrary();
  attachEvents();
  renderAll();
  startPolling();
}

// ── Command Library Load ───────────────────────────────────────────
async function loadCommandLibrary() {
  try {
    const resp = await fetch('../shared/command-library.json');
    commandLibrary = await resp.json();
  } catch (e) {
    console.log('[App] Command library not loaded:', e.message);
    commandLibrary = {};
  }
}

// ── Event Binding ──────────────────────────────────────────────────
function attachEvents() {
  // Sidebar
  document.querySelectorAll('.sidebar-btn').forEach(btn => {
    btn.addEventListener('click', () => switchPanel(btn.dataset.panel));
  });

  // Translate
  document.getElementById('tr-btn1').addEventListener('click', () => doTranslate());
  document.getElementById('tr-btn2').addEventListener('click', () => doTranslate());
  document.getElementById('tr-input1').addEventListener('keydown', e => { if (e.key === 'Enter') doTranslate(); });
  document.getElementById('tr-input2').addEventListener('keydown', e => { if (e.key === 'Enter') doTranslate(); });

  // Favorites
  document.getElementById('fav-search').addEventListener('input', () => renderFavorites());
  document.querySelectorAll('#fav-filters .lang-filter').forEach(btn => {
    btn.addEventListener('click', () => setFilter('fav-filters', btn, () => renderFavorites()));
  });
  document.querySelector('#fav-detail .detail-back').addEventListener('click', closeFavDetail);

  // History
  document.getElementById('hist-search').addEventListener('input', () => renderHistory());
  document.querySelectorAll('#hist-filters .lang-filter').forEach(btn => {
    btn.addEventListener('click', () => setFilter('hist-filters', btn, () => renderHistory()));
  });

  // Commands
  document.getElementById('cmd-search').addEventListener('input', () => renderCommands());
  document.querySelectorAll('#cmd-filters .lang-filter').forEach(btn => {
    btn.addEventListener('click', () => setFilter('cmd-filters', btn, () => renderCommands()));
  });
  document.querySelector('#cmd-detail .detail-back').addEventListener('click', closeCmdDetail);
}

// ── Panel Switching ────────────────────────────────────────────────
function switchPanel(name) {
  activePanel = name;
  document.querySelectorAll('.sidebar-btn').forEach(b => b.classList.toggle('active', b.dataset.panel === name));
  document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + name));
  refreshPanel(name);
}

function refreshPanel(name) {
  if (name === 'favorites') renderFavorites();
  if (name === 'history') renderHistory();
  if (name === 'commands') renderCommands();
}

// ── Render All ─────────────────────────────────────────────────────
function renderAll() {
  renderHotStats();
  renderFavorites();
  renderHistory();
  renderCommands();
}

// ── Hot Stats ──────────────────────────────────────────────────────
function renderHotStats() {
  const top = getTopWords(5);
  const container = document.getElementById('hot-list');
  if (!top.length) {
    container.innerHTML = '<span style="font-size:11px;color:#C0C0C0">暂无高频统计</span>';
    return;
  }
  const max = top[0].count;
  container.innerHTML = top.map((w, i) => `
    <div class="stat-row" data-word="${escapeAttr(w.name)}">
      <span class="stat-rank${i < 3 ? ' top' : ''}">${i + 1}</span>
      <span class="stat-name">${escapeHtml(w.name)}</span>
      <span class="stat-bar-wrap"><span class="stat-bar-fill" style="width:${(w.count / max) * 100}%"></span></span>
      <span class="stat-count">${w.count}</span>
    </div>
  `).join('');

  container.querySelectorAll('.stat-row').forEach(row => {
    row.addEventListener('click', () => {
      switchPanel('favorites');
      const searchBox = document.getElementById('fav-search');
      searchBox.value = row.dataset.word;
      searchBox.dispatchEvent(new Event('input'));
    });
  });
}

// ── Favorites ──────────────────────────────────────────────────────
function renderFavorites() {
  const search = (document.getElementById('fav-search').value || '').toLowerCase();
  const lang = getActiveFilter('fav-filters');
  const items = state.favorites.filter(f => {
    if (lang !== 'all' && f.language !== lang) return false;
    if (search && !(f.title || '').toLowerCase().includes(search) && !(f.summary || '').toLowerCase().includes(search) && !(f.code || '').toLowerCase().includes(search)) return false;
    return true;
  });

  const container = document.getElementById('favorites-list');
  const empty = document.getElementById('fav-empty');

  if (!items.length) {
    container.innerHTML = '';
    empty.style.display = '';
    return;
  }
  empty.style.display = 'none';

  container.innerHTML = items.map(f => `
    <div class="fav-card" data-id="${f.id}">
      <span class="lang-tag ${f.language || 'js'}">${(f.language || 'JS').toUpperCase()}</span>
      <div class="fav-card-info">
        <div class="fav-card-title">${escapeHtml(f.title || f.code?.slice(0, 40) || '')}</div>
        <div class="fav-card-summary">${escapeHtml(f.summary || '')}</div>
        <div class="fav-card-meta">${escapeHtml(f.file || '')} · ${escapeHtml(f.time || '')}</div>
      </div>
      <button class="fav-card-delete"><i data-lucide="x"></i></button>
    </div>
  `).join('');

  container.querySelectorAll('.fav-card').forEach(card => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('.fav-card-delete')) return;
      showFavDetail(card.dataset.id);
    });
  });
  container.querySelectorAll('.fav-card-delete').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.closest('.fav-card').dataset.id;
      removeFavorite(id);
      state = getState();
      renderFavorites();
      renderHotStats();
    });
  });

  lucide.createIcons({ attrs: { 'stroke-width': '1.5', width: '16', height: '16' } });
}

function showFavDetail(id) {
  const fav = state.favorites.find(f => f.id === id);
  if (!fav) return;
  currentDetailId = id;

  document.getElementById('fav-list').style.display = 'none';
  document.getElementById('fav-detail').style.display = 'flex';

  const langTag = document.getElementById('fav-detail-lang');
  langTag.textContent = (fav.language || 'JS').toUpperCase();
  langTag.className = 'lang-tag ' + (fav.language || 'js');

  const content = document.getElementById('fav-detail-content');

  let html = '';
  html += `<div class="detail-code">${escapeHtml(fav.code || '')}</div>`;
  if (fav.summary) {
    html += `<div class="detail-block"><div class="content-subtitle"><i data-lucide="message-circle"></i> 概述</div><div style="font-size:13px;color:#6B6B6B">${escapeHtml(fav.summary)}</div></div>`;
  }
  if (fav.detail) {
    html += `<div class="detail-block"><div class="content-subtitle"><i data-lucide="search"></i> 详解</div><div style="font-size:12px;color:#6B6B6B;line-height:1.6">${fav.detail}</div></div>`;
  }
  if (fav.words && fav.words.length) {
    html += `<div class="detail-block"><div class="content-subtitle"><i data-lucide="file-text"></i> 代码单词</div><div>${fav.words.map(w => `<span class="word-card-sm"><span class="word-name-sm ${w.importance || 'helper'}">${escapeHtml(w.name)}</span>${w.hint ? `<span class="word-hint-sm">${escapeHtml(w.hint)}</span>` : ''}</span>`).join('')}</div></div>`;
  }
  if (fav.parents && fav.parents.length) {
    html += `<div class="detail-block"><div class="content-subtitle"><i data-lucide="git-branch"></i> 父级结构</div><div class="detail-tree">`;
    fav.parents.forEach(p => {
      html += `<div class="dt-node"><span class="dt-dot${p.active ? ' active' : ''}"></span><div class="dt-info"><span class="dt-name">${escapeHtml(p.name)}</span>`;
      if (p.desc) html += `<span class="dt-desc">${escapeHtml(p.desc)}</span>`;
      if (p.active && p.file) html += `<div class="dt-highlight">${escapeHtml(p.file)}</div>`;
      html += `</div></div>`;
    });
    html += `</div></div>`;
  }

  content.innerHTML = html;
  lucide.createIcons({ attrs: { 'stroke-width': '1.2', width: '12', height: '12' } });
}

function closeFavDetail() {
  document.getElementById('fav-detail').style.display = 'none';
  document.getElementById('fav-list').style.display = '';
  currentDetailId = null;
}

// ── History ────────────────────────────────────────────────────────
function renderHistory() {
  const search = (document.getElementById('hist-search').value || '').toLowerCase();
  const lang = getActiveFilter('hist-filters');
  const items = state.history.filter(h => {
    if (lang !== 'all' && h.language !== lang) return false;
    if (search && !(h.title || '').toLowerCase().includes(search) && !(h.code || '').toLowerCase().includes(search)) return false;
    return true;
  });

  const container = document.getElementById('history-list');
  const empty = document.getElementById('hist-empty');

  if (!items.length) {
    container.innerHTML = '';
    empty.style.display = '';
    return;
  }
  empty.style.display = 'none';

  container.innerHTML = items.map(h => `
    <div class="hist-item">
      <div class="hist-header">
        <span class="lang-tag ${h.language || 'js'}">${(h.language || 'JS').toUpperCase()}</span>
        <div class="hist-info">
          <div class="hist-title">${escapeHtml(h.title || h.code?.slice(0, 40) || '')}</div>
          <div class="hist-meta">${escapeHtml(h.file || '')} · ${escapeHtml(h.time || '')}</div>
        </div>
      </div>
      <div class="hist-body">
        ${h.summary ? `<div class="content-subtitle"><i data-lucide="message-circle"></i> 概述</div><p>${escapeHtml(h.summary)}</p>` : ''}
        ${h.detail ? `<div class="content-subtitle"><i data-lucide="search"></i> 详解</div><p>${escapeHtml(h.detail)}</p>` : ''}
      </div>
    </div>
  `).join('');

  container.querySelectorAll('.hist-header').forEach(header => {
    header.addEventListener('click', () => {
      header.closest('.hist-item').classList.toggle('expanded');
    });
  });

  lucide.createIcons({ attrs: { 'stroke-width': '1.2', width: '12', height: '12' } });
}

// ── Commands ───────────────────────────────────────────────────────
function renderCommands() {
  const search = (document.getElementById('cmd-search').value || '').toLowerCase();
  const lang = getActiveFilter('cmd-filters');
  const items = state.commands.filter(c => {
    if (lang !== 'all' && c.language !== lang) return false;
    if (search && !(c.word || '').toLowerCase().includes(search) && !(c.hint || '').toLowerCase().includes(search)) return false;
    return true;
  });

  const container = document.getElementById('commands-list');
  const empty = document.getElementById('cmd-empty');

  if (!items.length) {
    container.innerHTML = '';
    empty.style.display = '';
    return;
  }
  empty.style.display = 'none';

  container.innerHTML = items.map(c => `
    <div class="cmd-card" data-id="${c.id}">
      <span class="lang-tag ${c.language || 'js'}">${(c.language || 'JS').toUpperCase()}</span>
      <div class="cmd-card-info">
        <div class="cmd-card-name">${escapeHtml(c.word)}</div>
        <div class="cmd-card-hint">${escapeHtml(c.hint || '')}</div>
        <div class="cmd-card-meta">${escapeHtml(c.sourceFile || '')}</div>
      </div>
      <button class="cmd-card-delete"><i data-lucide="x"></i></button>
    </div>
  `).join('');

  container.querySelectorAll('.cmd-card').forEach(card => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('.cmd-card-delete')) return;
      showCmdDetail(card.dataset.id);
    });
  });

  container.querySelectorAll('.cmd-card-delete').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.closest('.cmd-card').dataset.id;
      const cmd = state.commands.find(c => c.id === id);
      if (cmd) removeCommand(cmd.word);
      state = getState();
      renderCommands();
    });
  });

  lucide.createIcons({ attrs: { 'stroke-width': '1.5', width: '16', height: '16' } });
}

function showCmdDetail(id) {
  const cmd = state.commands.find(c => c.id === id);
  if (!cmd) return;
  currentDetailId = id;

  const lib = (commandLibrary[cmd.language] || {})[cmd.word] || {};

  document.getElementById('cmd-list-view').style.display = 'none';
  document.getElementById('cmd-detail').style.display = 'flex';

  document.getElementById('cmd-detail-name').textContent = cmd.word;

  const definition = cmd.definition || lib.definition || '暂无定义';
  const analogy = cmd.analogy || lib.analogy || '暂无类比';
  const scenario = cmd.scenario || lib.scenario || '暂无场景说明';
  const template = cmd.template || lib.template || '';
  const example = cmd.example || lib.example || '';
  const exampleSrc = cmd.exampleSrc || lib.exampleSrc || cmd.sourceFile || '';
  const related = (lib.related || []).concat(cmd.related || []);

  let html = '';
  html += `<div class="cmd-detail-block"><div class="content-subtitle"><i data-lucide="book-open"></i> 是什么</div><p style="font-size:12px;color:#6B6B6B;line-height:1.6">${escapeHtml(definition)}</p></div>`;
  html += `<div class="cmd-detail-block"><div class="content-subtitle"><i data-lucide="message-circle"></i> 就像</div><p style="font-size:12px;color:#6B6B6B;line-height:1.6">${escapeHtml(analogy)}</p></div>`;
  html += `<div class="cmd-detail-block"><div class="content-subtitle"><i data-lucide="crosshair"></i> 用在</div><p style="font-size:12px;color:#6B6B6B;line-height:1.6">${escapeHtml(scenario)}</p></div>`;

  if (template) {
    html += `<div class="cmd-detail-block"><div class="content-subtitle"><i data-lucide="file-code"></i> 写法模板</div><pre class="cmd-detail-template">${escapeHtml(template)}</pre></div>`;
  }
  if (example) {
    html += `<div class="cmd-detail-block"><div class="content-subtitle"><i data-lucide="eye"></i> 示例</div><pre class="cmd-detail-example">${escapeHtml(example)}</pre>${exampleSrc ? `<div class="cmd-detail-example-src">${escapeHtml(exampleSrc)}</div>` : ''}</div>`;
  }
  if (related.length) {
    html += `<div class="cmd-detail-block"><div class="content-subtitle"><i data-lucide="link"></i> 常搭配</div><div class="cmd-related-tags">${related.map(r => `<button class="cmd-related-tag">${escapeHtml(r)}</button>`).join('')}</div></div>`;
  }

  document.getElementById('cmd-detail-content').innerHTML = html;
  lucide.createIcons({ attrs: { 'stroke-width': '1.2', width: '12', height: '12' } });
}

function closeCmdDetail() {
  document.getElementById('cmd-detail').style.display = 'none';
  document.getElementById('cmd-list-view').style.display = '';
  currentDetailId = null;
}

// ── Translate ──────────────────────────────────────────────────────
function doTranslate() {
  const input1 = document.getElementById('tr-input1');
  const input2 = document.getElementById('tr-input2');
  const lang1 = document.getElementById('tr-lang1');
  const lang2 = document.getElementById('tr-lang2');

  const code = (input1.value || input2.value || '').trim();
  if (!code) return;
  const language = lang1.value || lang2.value || 'js';

  input1.value = code;
  input2.value = code;
  lang1.value = language;
  lang2.value = language;

  showTranslateResult(null, language, code);

  if (window.readcode && window.readcode.translateCode) {
    window.readcode.translateCode(code, language).then(result => {
      showTranslateResult(result, language, code);
    }).catch(err => {
      showTranslateResult({ error: err.message }, language, code);
    });
  } else {
    showTranslateResult({
      ast: { breadcrumb: '(粘贴模式)', tree: [{ name: '代码片段', desc: '粘贴模式，无文件上下文', indent: 0, selected: true }], apis: [], words: [] },
      ai: { summary: '翻译功能将在配置 AI 后端后可用', parentExplains: [], lineDetail: '', words: [] }
    }, language, code);
  }
}

function showTranslateResult(result, language, code) {
  const empty = document.getElementById('tr-empty');
  const resultEl = document.getElementById('tr-result');
  const scroll = document.getElementById('tr-scroll');

  empty.style.display = 'none';
  resultEl.style.display = 'flex';
  resultEl.classList.add('active');

  if (!result || result.error) {
    scroll.innerHTML = `<p style="color:#9B9B9B;text-align:center;padding:20px">${result?.error || '翻译失败'}</p>`;
    return;
  }

  const ast = result.ast || {};
  const ai = result.ai || {};

  let html = '';
  html += `<div class="detail-code">${escapeHtml(code)}</div>`;

  html += `<div class="detail-block"><div class="content-subtitle"><i data-lucide="message-circle"></i> 概述</div><div style="font-size:13px;color:#6B6B6B">${escapeHtml(ai.summary || 'AI 解释生成中...')}</div></div>`;

  if (ai.lineDetail) {
    html += `<div class="detail-block"><div class="content-subtitle"><i data-lucide="search"></i> 详解</div><div style="font-size:12px;color:#6B6B6B;line-height:1.6">${ai.lineDetail}</div></div>`;
  }

  const words = ai.words && ai.words.length ? ai.words : (ast.words || []);
  if (words.length) {
    html += `<div class="detail-block"><div class="content-subtitle"><i data-lucide="file-text"></i> 代码单词</div><div>${words.map(w => `<span class="word-card-sm"><span class="word-name-sm ${w.importance || 'helper'}">${escapeHtml(w.name)}</span>${w.hint ? `<span class="word-hint-sm">${escapeHtml(w.hint)}</span>` : ''}</span>`).join('')}</div></div>`;
  }

  const tree = ast.tree || [];
  if (tree.length) {
    html += `<div class="detail-block"><div class="content-subtitle"><i data-lucide="git-branch"></i> 父级结构</div><div class="detail-tree">`;
    tree.forEach(n => {
      html += `<div class="dt-node"><span class="dt-dot${n.selected ? ' active' : ''}"></span><div class="dt-info"><span class="dt-name">${escapeHtml(n.name || '')}</span>`;
      if (n.desc) html += `<span class="dt-desc">${escapeHtml(n.desc)}</span>`;
      html += `</div></div>`;
    });
    html += `</div></div>`;
  }

  scroll.innerHTML = html;
  lucide.createIcons({ attrs: { 'stroke-width': '1.2', width: '12', height: '12' } });
}

// ── Helpers ────────────────────────────────────────────────────────
function getActiveFilter(parentId) {
  const active = document.querySelector(`#${parentId} .lang-filter.active`);
  return active ? active.dataset.lang : 'all';
}

function setFilter(parentId, btn, callback) {
  document.querySelectorAll(`#${parentId} .lang-filter`).forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  callback();
}

function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function escapeAttr(str) {
  return (str || '').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

// ── Cross-window Polling ───────────────────────────────────────────
let pollHash = '';
function startPolling() {
  setInterval(() => {
    const newState = getState();
    const hash = newState.favorites.length + '|' + newState.commands.length + '|' + newState.history.length;
    if (hash !== pollHash) {
      pollHash = hash;
      state = newState;
      refreshPanel(activePanel);
      renderHotStats();
    }
  }, 1500);
}

// ── Init Lucide + App ──────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  lucide.createIcons({
    attrs: { 'stroke-width': '1.2', width: '16', height: '16', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }
  });
  document.querySelectorAll('.sidebar-btn i').forEach(icon => {
    icon.setAttribute('width', '18');
    icon.setAttribute('height', '18');
    icon.setAttribute('stroke-width', '1.5');
  });
  lucide.createIcons({
    attrs: { 'stroke-width': '1.5', width: '18', height: '18' }
  });

  init();
});

console.log('ReadCode Main Window ready (v2)');
