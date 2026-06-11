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
  const ast = data.ast;

  // Breadcrumb
  document.getElementById('breadcrumb').textContent = ast ? ast.breadcrumb : (data.filePath || '');

  // Tree view
  if (ast && ast.tree && ast.tree.length > 0) {
    document.getElementById('tree-view').innerHTML = renderTree(ast.tree);
  } else {
    document.getElementById('tree-view').innerHTML = `
      <div class="tree-node">
        <span class="tree-node-dot"></span>
        <span class="tree-node-title">解析中...</span>
        <div class="tree-node-desc">${(data.filePath || 'unknown').split(/[\\/\\\\]/).pop()}</div>
      </div>`;
  }

  // API list
  if (ast && ast.apis && ast.apis.length > 0) {
    document.getElementById('api-list').innerHTML = ast.apis.map(api => `
      <li><span class="api-name">${escapeHtml(api.name)}</span> — ${escapeHtml(api.desc)}</li>
    `).join('');
    document.getElementById('api-more').style.display = 'none';
  } else {
    document.getElementById('api-list').innerHTML = `
      <li style="color:var(--color-text-weak)">未检测到函数调用</li>`;
    document.getElementById('api-more').style.display = 'none';
  }

  // Summary skeleton (Phase 4: AI)
  document.getElementById('summary-skeleton').style.display = '';
  document.getElementById('summary-text').style.display = 'none';

  // Detail skeleton (Phase 4: AI)
  document.getElementById('detail-skeleton').style.display = '';
  document.getElementById('detail-table').style.display = 'none';
}

function renderTree(tree) {
  return tree.map((node, i) => {
    const isLast = i === tree.length - 1;
    const cls = [
      'tree-node',
      node.selected ? 'selected' : '',
      node.indent > 0 ? `tree-node-indent-${Math.floor(node.indent / 16)}` : ''
    ].filter(Boolean).join(' ');

    const dotSize = node.selected ? 'tree-node-dot selected-dot' : 'tree-node-dot';
    const lineHtml = isLast ? '' : '<div class="tree-node-line"></div>';

    let html = `<div class="${cls}">`;
    html += `<span class="${dotSize}"></span>`;
    html += `<span class="tree-node-title">${escapeHtml(node.name)}</span>`;
    if (node.desc) {
      html += `<div class="tree-node-desc">${escapeHtml(node.desc)}</div>`;
    }
    if (node.meta) {
      html += `<div class="tree-node-meta">${escapeHtml(node.meta)}</div>`;
    }
    html += lineHtml;
    html += `</div>`;
    return html;
  }).join('');
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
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
