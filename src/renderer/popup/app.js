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

  // Receive async AI result
  window.readcode.onAIResult((result) => {
    document.getElementById('ai-status').style.display = 'none';
    if (result && result.error) {
      renderAIError(result.error);
    } else if (result && result.disabled) {
      renderAIDisabled();
    } else if (result) {
      renderAIResult(result);
    } else {
      renderAIDisabled();
    }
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

// ── Render: Initial AST Data ──────────────────────────────────────

function renderPopup(data) {
  const ast = data.ast;

  // Breadcrumb
  document.getElementById('breadcrumb').textContent = ast ? ast.breadcrumb : (data.filePath || '');

  // Tree view — store original tree for AI update later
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

  // Show AI loading state
  document.getElementById('ai-status').style.display = 'flex';
  document.getElementById('summary-skeleton').style.display = '';
  document.getElementById('summary-text').style.display = 'none';
  document.getElementById('detail-skeleton').style.display = '';
  document.getElementById('detail-table').style.display = 'none';

  // Expand detail block by default (will be populated by AI)
  document.getElementById('block-detail').classList.add('collapsed');
}

// ── Render: AI Result ─────────────────────────────────────────────

function renderAIResult(result) {
  // Summary
  if (result.summary) {
    document.getElementById('summary-skeleton').style.display = 'none';
    const summaryEl = document.getElementById('summary-text');
    summaryEl.textContent = result.summary;
    summaryEl.style.display = '';
  } else {
    document.getElementById('summary-skeleton').style.display = 'none';
    document.getElementById('summary-text').style.display = 'none';
  }

  // Parent explanations — update tree nodes
  if (result.parentExplains && result.parentExplains.length > 0 && codeData && codeData.ast && codeData.ast.tree) {
    const tree = codeData.ast.tree;
    const parentNodes = tree.filter(n => n.type !== 'selection');
    result.parentExplains.forEach((explain, i) => {
      if (i < parentNodes.length) {
        parentNodes[i].aiExplain = explain;
      }
    });
    document.getElementById('tree-view').innerHTML = renderTree(tree);
  }

  // Line-by-line detail
  if (result.lineDetail) {
    document.getElementById('detail-skeleton').style.display = 'none';
    const detailEl = document.getElementById('detail-table');
    detailEl.innerHTML = renderLineDetail(result.lineDetail);
    detailEl.style.display = '';
    // Auto expand
    document.getElementById('block-detail').classList.remove('collapsed');
  } else {
    document.getElementById('detail-skeleton').style.display = 'none';
  }
}

// ── Error / Disabled States ────────────────────────────────────────

function renderAIError(errorMsg) {
  document.getElementById('summary-skeleton').style.display = 'none';
  const summaryEl = document.getElementById('summary-text');
  summaryEl.textContent = '⚠️ ' + errorMsg;
  summaryEl.style.display = '';
  summaryEl.style.color = 'var(--color-text-weak)';

  document.getElementById('detail-skeleton').style.display = 'none';
  document.getElementById('detail-table').innerHTML =
    '<p style="color:var(--color-text-weak);font-size:12px">AI 解释暂时不可用，请检查 API Key 配置或网络连接</p>';
  document.getElementById('detail-table').style.display = '';
  document.getElementById('block-detail').classList.remove('collapsed');
}

function renderAIDisabled() {
  document.getElementById('summary-skeleton').style.display = 'none';
  const summaryEl = document.getElementById('summary-text');
  summaryEl.textContent = '💡 配置 AI 后端即可获得代码解释';
  summaryEl.style.display = '';
  summaryEl.style.color = 'var(--color-text-weak)';

  document.getElementById('detail-skeleton').style.display = 'none';
  document.getElementById('detail-table').innerHTML =
    '<p style="color:var(--color-text-weak);font-size:12px">在知识库窗口设置中配置 OpenAI / Claude / Ollama API Key，即可开启 AI 解释功能</p>';
  document.getElementById('detail-table').style.display = '';
}

// ── Tree Renderer ──────────────────────────────────────────────────

function renderTree(tree) {
  return tree.map((node, i) => {
    const isLast = i === tree.length - 1;
    const cls = [
      'tree-node',
      node.selected ? 'selected' : '',
      node.indent > 0 ? `tree-node-indent-${Math.floor(node.indent / 16)}` : '',
      node.aiExplain ? 'has-ai-explain' : ''
    ].filter(Boolean).join(' ');

    const dotSize = node.selected ? 'tree-node-dot selected-dot' : 'tree-node-dot';
    const lineHtml = isLast ? '' : '<div class="tree-node-line"></div>';

    let html = `<div class="${cls}">`;
    html += `<span class="${dotSize}"></span>`;
    html += `<span class="tree-node-title">${escapeHtml(node.name)}</span>`;

    // AST type label (e.g., "函数", "类")
    if (node.desc) {
      html += `<div class="tree-node-desc">${escapeHtml(node.desc)}</div>`;
    }

    // AI通俗解释 — this is the new part
    if (node.aiExplain) {
      html += `<div class="tree-node-explain">💬 ${escapeHtml(node.aiExplain)}</div>`;
    }

    // File meta (for selection leaf)
    if (node.meta) {
      html += `<div class="tree-node-meta">${escapeHtml(node.meta)}</div>`;
    }

    html += lineHtml;
    html += `</div>`;
    return html;
  }).join('');
}

// ── Line Detail Renderer ──────────────────────────────────────────

function renderLineDetail(markdown) {
  // Simple markdown → HTML conversion
  let html = escapeHtml(markdown);

  // Bold: **text** → <strong>text</strong>
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

  // Inline code: `code` → <code>code</code>
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

  // Newlines → <br> or <p>
  html = html
    .split(/\n\n+/)
    .map(para => para.trim())
    .filter(Boolean)
    .map(para => `<p>${para.replace(/\n/g, '<br>')}</p>`)
    .join('');

  return `<div class="detail-content">${html}</div>`;
}

// ── Helpers ────────────────────────────────────────────────────────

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
