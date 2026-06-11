// ReadCode — Popup App

let codeData = null;
let isFaved = false;

// --- Close button ---
document.getElementById('close-btn').addEventListener('click', () => {
  window.close();
});

// --- Receive explain data from main process ---
if (window.readcode) {
  window.readcode.onExplain((data) => {
    codeData = data;
    renderPopup(data);
  });
}

// --- Code text toggle ---
document.getElementById('code-text').addEventListener('click', function() {
  this.classList.toggle('expanded');
  if (this.classList.contains('expanded') && codeData) {
    this.textContent = codeData.code || codeData.selectedText || '';
  } else if (codeData) {
    const code = codeData.code || codeData.selectedText || '';
    this.textContent = code.length > 80 ? code.slice(0, 80) + '...' : code;
  }
});

// --- Favorite button ---
document.getElementById('fav-btn').addEventListener('click', function() {
  isFaved = !isFaved;
  this.textContent = isFaved ? '★' : '☆';
  if (isFaved) {
    this.classList.add('faved', 'bounce');
    setTimeout(() => this.classList.remove('bounce'), 200);
  } else {
    this.classList.remove('faved');
  }

  // Save to localStorage for knowledge base to read
  if (isFaved && codeData) {
    const fav = {
      code: codeData.code || codeData.selectedText || '',
      title: extractTitle(codeData),
      summary: document.getElementById('summary-text').textContent || '',
      file: codeData.filePath || '',
      time: new Date().toLocaleString('zh-CN'),
      explanation: buildFullExplanation()
    };
    saveFavorite(fav);
  }
});

// --- Detail collapsible ---
document.getElementById('detail-header').addEventListener('click', function() {
  document.getElementById('block-detail').classList.toggle('collapsed');
});

// --- Render ---
function renderPopup(data) {
  // Code text
  const code = data.code || data.selectedText || '';
  const codeEl = document.getElementById('code-text');
  codeEl.textContent = code.length > 80 ? code.slice(0, 80) + '...' : code;

  // Parent structure (placeholder — will be filled by AST in Phase 3)
  document.getElementById('breadcrumb').textContent = data.filePath || '';
  document.getElementById('tree-view').innerHTML = renderTreePlaceholder(data);

  // APIs (placeholder)
  document.getElementById('api-list').innerHTML = `
    <li><span class="api-name">Loading...</span> — 解析中</li>
  `;

  // Summary skeleton → will be replaced when AI responds
  // (Phase 4 will populate this via IPC or direct HTTP)

  // Detail skeleton
  document.getElementById('detail-skeleton').style.display = '';
  document.getElementById('detail-table').style.display = 'none';
}

function renderTreePlaceholder(data) {
  const file = data.filePath || 'unknown';
  return `
    <div class="tree-node">
      <span class="tree-node-dot"></span>
      <span class="tree-node-title">Loading AST...</span>
      <div class="tree-node-desc">文件: ${file.split('/').pop() || file.split('\\\\').pop()}</div>
    </div>
  `;
}

function extractTitle(data) {
  const code = data.code || data.selectedText || '';
  const firstLine = code.split('\n')[0].trim();
  const match = firstLine.match(/(?:function\s+)?(\w+)\s*\(/);
  if (match) return match[1] + '()';
  return firstLine.slice(0, 40);
}

function buildFullExplanation() {
  const parts = [];
  const summary = document.getElementById('summary-text').textContent;
  if (summary) parts.push('📍 ' + summary);

  const breadcrumb = document.getElementById('breadcrumb').textContent;
  if (breadcrumb) parts.push('📦 ' + breadcrumb);

  return parts.join('\n');
}

function saveFavorite(fav) {
  try {
    const saved = JSON.parse(localStorage.getItem('readcode-state') || '{}');
    if (!saved.favorites) saved.favorites = [];
    saved.favorites.unshift(fav);

    // Update stats
    if (!saved.stats) saved.stats = { today: 0, total: 0, topCommand: null };
    saved.stats.today = (saved.stats.today || 0) + 1;
    saved.stats.total = saved.favorites.length;

    localStorage.setItem('readcode-state', JSON.stringify(saved));
  } catch (e) {
    // Ignore
  }
}

console.log('ReadCode Popup ready');
