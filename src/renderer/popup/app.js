// ReadCode — Popup App (Five-Layer Layout)

let codeData = null;
let isFaved = false;

// ── Wordbank ─────────────────────────────────────────────────────────
let premiumLib = {};       // command-library.json (keyed by lang -> name -> entry)
let skeletonIndex = new Map(); // "lang:name" -> entry

async function loadWordbank() {
  try {
    const [premResp, skelResp] = await Promise.all([
      fetch('../shared/command-library.json'),
      fetch('../shared/wordbank-skeleton.json')
    ]);
    premiumLib = await premResp.json();
    const skeleton = await skelResp.json();

    // Index skeleton: only items with definition filled
    for (const lang of ['js', 'css', 'html', 'py']) {
      const items = skeleton[lang] || [];
      for (const item of items) {
        if (item.definition) {
          const key = `${lang}:${item.name}`;
          if (!skeletonIndex.has(key)) skeletonIndex.set(key, item);
        }
      }
    }
    console.log('[Wordbank] Loaded: premium', Object.values(premiumLib).reduce((s,l)=>s+Object.keys(l).length,0),
                'skeleton indexed:', skeletonIndex.size);
  } catch (e) {
    console.log('[Wordbank] Load error:', e.message);
  }
}

/**
 * Look up a word in the wordbank (premium first, then skeleton).
 * @param {string} name  - scanned word name (e.g. "filter()", ".then()", "await", "<div>")
 * @param {string} language - "js" | "ts" | "py" | "html" | "css"
 * @returns {object|null} wordbank entry or null
 */
function lookupWord(name, language) {
  if (!name) return null;

  // Normalize: strip () suffix and leading dot
  let base = name.replace(/\(\)$/g, '').replace(/^\./, '');
  // Also try without template params: split() -> split
  const baseNoParams = base;

  const lang = language === 'ts' ? 'js' : language; // TS maps to JS wordbank

  // 1. Premium library — try multiple key formats
  const premLang = premiumLib[lang];
  if (premLang) {
    if (premLang[name]) return premLang[name];                 // "filter()"
    if (premLang[base]) return premLang[base];                 // "filter"
    if (premLang[base + '()']) return premLang[base + '()'];   // "filter()"
    // Try with dot prefix for methods
    if (premLang['.' + base]) return premLang['.' + base];
    if (premLang['.' + base + '()']) return premLang['.' + base + '()'];
  }

  // 2. Skeleton index — look up by name
  const skKey = `${lang}:${baseNoParams}`;
  if (skeletonIndex.has(skKey)) return skeletonIndex.get(skKey);

  // Try with () appended
  if (skeletonIndex.has(`${lang}:${baseNoParams}()`)) return skeletonIndex.get(`${lang}:${baseNoParams}()`);

  return null;
}

// ── Close ──────────────────────────────────────────────────────────
document.getElementById('btn-close').addEventListener('click', () => {
  window.close();
});

// ── IPC Listeners ──────────────────────────────────────────────────
if (window.readcode) {
  window.readcode.onExplain((data) => {
    codeData = data;
    renderPhase1(data);
  });

  window.readcode.onAIResult((result) => {
    if (result && result.error) {
      renderAIError(result.error);
    } else if (result && result.disabled) {
      renderAIDisabled();
    } else if (result) {
      renderPhase2(result);
    } else {
      renderAIDisabled();
    }
  });
}

// ── Code Expand/Collapse ───────────────────────────────────────────
document.getElementById('selected-code').addEventListener('click', function() {
  this.classList.toggle('expanded');
  this.title = this.classList.contains('expanded') ? '点击收起' : '点击展开';
});

// ── Bookmark Toggle ────────────────────────────────────────────────
document.getElementById('btn-bookmark').addEventListener('click', function() {
  isFaved = !isFaved;
  const icon = this.querySelector('i');
  if (isFaved) {
    this.classList.add('active');
    icon.setAttribute('data-lucide', 'star');
  } else {
    this.classList.remove('active');
    icon.setAttribute('data-lucide', 'star');
  }
  // Re-render icon
  lucide.createIcons({ attrs: { 'stroke-width': '1.2', width: '16', height: '16', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } });

  if (isFaved && codeData) {
    saveCurrentFavorite();
  }
});

// ── Phase 1: AST Data (immediate) ─────────────────────────────────
function renderPhase1(data) {
  const ast = data.ast;
  const code = data.selectedText || data.code || '';
  const lang = getLangFromPath(data.filePath || '', data.language);
  console.log('[Popup] Phase 1 — code length:', code.length);

  // Layer 1: Code Header
  renderCodeHeader(data);

  // Layer 4: Word Cards — regex quick scan as placeholder, AI fills later
  const quickWords = quickScanWords(code, lang);
  renderWords(quickWords);

  // Layer 5: Parent Structure
  renderParents(ast);

  // Layers 2 & 3: Show skeletons (waiting for AI)
  document.getElementById('summary-skeleton').style.display = '';
  document.getElementById('summary-text').style.display = 'none';
  document.getElementById('detail-skeleton').style.display = '';
  document.getElementById('detail-body').style.display = 'none';
}

// ── Phase 2: AI Result (async) ────────────────────────────────────
function renderPhase2(result) {
  // Layer 2: Summary
  if (result.summary) {
    document.getElementById('summary-skeleton').style.display = 'none';
    const el = document.getElementById('summary-text');
    el.textContent = result.summary;
    el.style.display = '';
  } else {
    document.getElementById('summary-skeleton').style.display = 'none';
    document.getElementById('summary-text').style.display = 'none';
  }

  // Layer 3: Detail
  if (result.lineDetail) {
    document.getElementById('detail-skeleton').style.display = 'none';
    const el = document.getElementById('detail-body');
    el.innerHTML = renderLineDetail(result.lineDetail);
    el.style.display = '';
  } else {
    document.getElementById('detail-skeleton').style.display = 'none';
  }

  // Layer 4: Replace placeholder word cards with AI-enriched words
  if (result.words && result.words.length > 0) {
    renderWords(result.words);
  }

  // Layer 5: Update parent explains from AI
  if (result.parentExplains && result.parentExplains.length > 0 && codeData && codeData.ast && codeData.ast.tree) {
    const tree = codeData.ast.tree;
    const parents = tree.filter(n => n.type !== 'selection');
    result.parentExplains.forEach((explain, i) => {
      if (i < parents.length) {
        parents[i].aiExplain = explain;
      }
    });
    renderParents(codeData.ast);
  }
}

// ── Error / Disabled States ────────────────────────────────────────
function renderAIError(msg) {
  document.getElementById('summary-skeleton').style.display = 'none';
  const el = document.getElementById('summary-text');
  el.textContent = msg;
  el.style.display = '';
  el.style.color = '#9B9B9B';

  document.getElementById('detail-skeleton').style.display = 'none';
  const body = document.getElementById('detail-body');
  body.innerHTML = '<p style="color:#9B9B9B;font-size:12px">AI 解释暂时不可用，请检查 API Key 配置或网络连接</p>';
  body.style.display = '';
}

function renderAIDisabled() {
  document.getElementById('summary-skeleton').style.display = 'none';
  const el = document.getElementById('summary-text');
  el.textContent = '配置 AI 后端即可获得代码解释';
  el.style.display = '';
  el.style.color = '#9B9B9B';

  document.getElementById('detail-skeleton').style.display = 'none';
  const body = document.getElementById('detail-body');
  body.innerHTML = '<p style="color:#9B9B9B;font-size:12px">在知识库窗口设置中配置 OpenAI / Claude / Ollama API Key，即可开启 AI 解释功能</p>';
  body.style.display = '';
}

// ── Layer 1: Code Header ───────────────────────────────────────────
function renderCodeHeader(data) {
  // Language tag
  const lang = getLangFromPath(data.filePath || '', data.language);
  const tag = document.getElementById('lang-tag');
  tag.textContent = lang.toUpperCase();
  tag.className = 'lang-tag ' + lang;

  // Code text
  const code = (data.selectedText || data.code || '').replace(/\n/g, ' ').slice(0, 200);
  const codeEl = document.getElementById('selected-code');
  codeEl.textContent = code;
  codeEl.classList.remove('expanded');
  codeEl.title = '点击展开/收起';
}

// ── Layer 4: Word Cards ────────────────────────────────────────────
function renderWords(words) {
  const container = document.getElementById('word-list');
  if (!words || words.length === 0) {
    container.innerHTML = '<span class="word-empty">未检测到关键代码</span>';
    return;
  }

  // Enrich each word with wordbank data
  const lang = codeData ? getLangFromPath(codeData.filePath || '', codeData.language) : 'js';
  const enriched = words.map(w => {
    const wb = lookupWord(w.name, lang);
    return { ...w, wordbank: wb };
  });

  // Separate: wordbank hits first, then AI-only words
  const withBank = enriched.filter(w => w.wordbank);
  const withoutBank = enriched.filter(w => !w.wordbank);
  const sorted = [...withBank, ...withoutBank];

  container.innerHTML = sorted.map((w, i) => {
    const wb = w.wordbank;
    const impClass = w.importance || 'helper';

    if (wb) {
      // Wordbank hit — rich card
      const defText = wb.definition || '';
      const hasDetail = wb.analogy || wb.template || wb.example;

      return `<div class="word-card has-wordbank" data-word-name="${escapeAttr(w.name)}" onclick="toggleWordDetail(this)" title="点击查看详情">
        <div class="word-info">
          <span class="word-name ${impClass}">${escapeHtml(w.name)}</span>
          <span class="word-hint">${escapeHtml(defText)}</span>
        </div>
        <div class="word-detail" style="display:none">
          ${wb.analogy ? `<div class="word-detail-row"><span class="content-subtitle">就像</span>${escapeHtml(wb.analogy.replace(/^就像：/, ''))}</div>` : ''}
          ${wb.scenario ? `<div class="word-detail-row"><span class="content-subtitle">用在</span>${escapeHtml(wb.scenario.replace(/^用在：/, ''))}</div>` : ''}
          ${wb.template ? `<div class="word-detail-code"><code>${escapeHtml(wb.template)}</code></div>` : ''}
          ${wb.example ? `<div class="word-detail-code"><code>${escapeHtml(wb.example)}</code></div>` : ''}
          ${wb.related && wb.related.length ? `<div class="word-detail-related">${wb.related.map(r => `<span class="related-tag">${escapeHtml(r)}</span>`).join('')}</div>` : ''}
        </div>
        <button class="word-add" data-word-name="${escapeAttr(w.name)}" title="加入命令库" onclick="event.stopPropagation();toggleWordCommand(this, true)">
          <i data-lucide="plus"></i>
        </button>
      </div>`;
    } else {
      // No wordbank — existing simple card
      const hintText = w.hint || '';
      const hintClass = hintText ? 'word-hint' : 'word-hint loading';
      const hintDisplay = hintText || 'AI 解释中...';

      return `<div class="word-card" data-word-name="${escapeAttr(w.name)}">
        <div class="word-info">
          <span class="word-name ${impClass}">${escapeHtml(w.name)}</span>
          <span class="${hintClass}">${escapeHtml(hintDisplay)}</span>
        </div>
        <button class="word-add" data-word-name="${escapeAttr(w.name)}" title="加入命令库" onclick="event.stopPropagation();toggleWordCommand(this, false)">
          <i data-lucide="plus"></i>
        </button>
      </div>`;
    }
  }).join('');

  // Render icons
  lucide.createIcons({
    attrs: { 'stroke-width': '1.2', width: '16', height: '16', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }
  });
}

function toggleWordDetail(card) {
  const detail = card.querySelector('.word-detail');
  if (!detail) return;
  const isOpen = detail.style.display !== 'none';
  detail.style.display = isOpen ? 'none' : '';
  card.classList.toggle('expanded', !isOpen);
}

/**
 * Regex quick-scan: extract function calls, method calls, and keywords
 * from the first line of code. Used as instant placeholder before AI arrives.
 */
function quickScanWords(code, lang) {
  if (!code) return [];
  const words = [];
  const seen = new Set();

  function add(name, importance) {
    if (!name || seen.has(name)) return;
    seen.add(name);
    words.push({ name, hint: '', importance, language: lang });
  }

  if (lang === 'py') {
    // Python keywords
    // Python spec keywords (complete)
    const pyCore = ['def','class','import','from','return','yield','raise'];
    const pyHelper = ['if','elif','else','for','while','try','except','finally','with','async','await','lambda','as','assert','del'];
    const pyAux = ['pass','break','continue','in','is','not','and','or','global','nonlocal','True','False','None'];
    pyCore.forEach(kw => { if (code.match(new RegExp('\\b' + kw + '\\b'))) add(kw, 'core'); });
    pyHelper.forEach(kw => { if (code.match(new RegExp('\\b' + kw + '\\b'))) add(kw, 'helper'); });
    pyAux.forEach(kw => { if (code.match(new RegExp('\\b' + kw + '\\b'))) add(kw, 'aux'); });
    // Standard built-in function calls (whitelist only)
    const pyStdFns = [
      'print','len','range','type','int','str','list','dict','set','tuple','bool',
      'open','input','enumerate','zip','map','filter','sorted','reversed',
      'sum','min','max','abs','round','isinstance','hasattr','getattr','setattr',
      'super','iter','next','any','all','ord','chr','bin','hex','oct','pow','divmod',
      'format','id','dir','vars','help','repr','callable','issubclass',
      '.append','.extend','.insert','.remove','.pop','.clear','.index','.count','.sort','.reverse','.copy',
      '.keys','.values','.items','.get','.update','.setdefault',
      '.split','.join','.replace','.strip','.lower','.upper','.startswith','.endswith','.find',
      '.read','.write','.readlines','.writelines'
    ];
    (code.match(/\b(\w[\w.]*)\s*\(/g) || []).forEach(m => {
      const name = m.replace(/\s*\($/, '').replace(/^\./, '');
      if (pyStdFns.includes(name)) add(name + '()', 'core');
    });
  } else if (lang === 'html') {
    // Standard tag names (HTML spec)
    const stdTags = ['div','span','p','a','button','input','form','section','header','footer','nav','main','aside','article','h1','h2','h3','h4','h5','h6','ul','ol','li','table','tr','td','th','img','video','audio','canvas','svg','select','option','textarea','label','code','pre','br','hr'];
    (code.match(/<\/?(\w+)/g) || []).forEach(t => {
      const tag = t.replace(/[<\/]/g, '');
      if (stdTags.includes(tag)) add('<' + tag + '>', 'core');
    });
    // Standard attribute names (HTML spec — universal, not project-specific)
    const stdAttrs = ['class','id','type','src','href','alt','title','name','value','placeholder','disabled','checked','required','readonly','style','target','rel','method','action','for','maxlength','min','max','step','rows','cols','width','height'];
    stdAttrs.forEach(attr => {
      if (code.match(new RegExp('\\b' + attr + '\\s*='))) add(attr, 'helper');
    });
  } else if (lang === 'css') {
    (code.match(/([\w-]+)\s*:/g) || []).forEach(p => add(p.replace(/\s*:$/, ''), 'helper'));
  } else {
    // JS/TS — ECMAScript spec keywords (complete)
    const jsCore = ['function','class','return','import','export','new','yield','throw'];
    const jsHelper = ['if','else','for','while','do','switch','case','default','try','catch','finally','async','await','this','super','extends','typeof','instanceof','delete','void'];
    const jsAux = ['const','let','var','break','continue','static','get','set','true','false','null','undefined'];
    jsCore.forEach(kw => { if (code.match(new RegExp('\\b' + kw + '\\b'))) add(kw, 'core'); });
    jsHelper.forEach(kw => { if (code.match(new RegExp('\\b' + kw + '\\b'))) add(kw, 'helper'); });
    jsAux.forEach(kw => { if (code.match(new RegExp('\\b' + kw + '\\b'))) add(kw, 'aux'); });

    // Standard built-in function calls (whitelist only — no project-specific names)
    const stdFns = [
      // Web / Node API
      'fetch','querySelector','querySelectorAll','getElementById','getElementsByClassName',
      'addEventListener','removeEventListener','dispatchEvent',
      'setTimeout','setInterval','clearTimeout','clearInterval',
      'console.log','console.error','console.warn','console.table',
      'JSON.parse','JSON.stringify','JSON.parse',
      'localStorage.getItem','localStorage.setItem','localStorage.removeItem',
      'require','module.exports',
      // Array
      'map','filter','reduce','forEach','find','some','every','includes','indexOf',
      'push','pop','shift','unshift','slice','splice','sort','reverse','join','concat',
      'flat','flatMap','findIndex','findLast',
      'Array.isArray','Array.from','Array.of',
      // String
      'split','replace','replaceAll','match','matchAll','trim','toUpperCase','toLowerCase',
      'startsWith','endsWith','padStart','padEnd','substring','charAt','charCodeAt',
      'String.fromCharCode','String.fromCodePoint',
      // Object
      'Object.keys','Object.values','Object.entries','Object.assign','Object.create',
      'Object.freeze','Object.seal','Object.defineProperty','Object.getPrototypeOf',
      // Date
      'Date.now','Date.parse','Date.UTC',
      '.toISOString','.toLocaleString','.toLocaleDateString','.toLocaleTimeString',
      '.getTime','.getFullYear','.getMonth','.getDate','.getHours','.getMinutes','.getSeconds',
      // Promise
      'Promise.resolve','Promise.reject','Promise.all','Promise.race',
      // Math
      'Math.random','Math.floor','Math.ceil','Math.round','Math.max','Math.min','Math.abs',
      // Global
      'parseInt','parseFloat','isNaN','isFinite','Number','String','Boolean','Array','Object','Date',
      // RegExp
      'test','exec',
      // DOM
      'classList.add','classList.remove','classList.toggle','classList.contains',
      'dataset','getAttribute','setAttribute','removeAttribute',
      'appendChild','removeChild','insertBefore','createElement','createTextNode',
      'textContent','innerHTML','innerText'
    ];
    (code.match(/\b(\w[\w.]*)\s*\(/g) || []).forEach(m => {
      const name = m.replace(/\s*\($/, '').replace(/^\./, '');
      if (stdFns.includes(name)) add(name + '()', 'core');
    });
  }

  console.log('[Popup] quickScanWords found', words.length, ':', words.map(w => w.name).join(', '));
  return words.slice(0, 6);
}

function toggleWordCommand(btn, hasWordbank) {
  try {
    const isSaved = btn.classList.contains('saved');
    const wordName = btn.getAttribute('data-word-name');
    if (!wordName) return;
    const card = btn.closest('.word-card');

    if (isSaved) {
      btn.classList.remove('saved');
      btn.querySelector('i').setAttribute('data-lucide', 'plus');
      btn.title = '加入命令库';
      removeCommand(wordName);
    } else {
      btn.classList.add('saved');
      btn.querySelector('i').setAttribute('data-lucide', 'check');
      btn.title = '已加入命令库';

      // Get wordbank data if available
      const lang = codeData ? getLangFromPath(codeData.filePath || '', codeData.language) : 'js';
      const wb = hasWordbank ? lookupWord(wordName, lang) : null;

      addWordToCommands(wordName, lang, wb);
    }

    lucide.createIcons({
      attrs: { 'stroke-width': '1.2', width: '16', height: '16', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }
    });
  } catch (e) {
    console.log('[Popup] toggleWordCommand error:', e);
  }
}

function addWordToCommands(name, lang, wb) {
  addCommand({
    word: name,
    language: lang,
    hint: wb ? (wb.definition || '') : '',
    importance: 'helper',
    definition: wb ? (wb.definition || '') : '',
    analogy: wb ? (wb.analogy || '') : '',
    scenario: wb ? (wb.scenario || '') : '',
    template: wb ? (wb.template || '') : '',
    example: wb ? (wb.example || '') : '',
    exampleSrc: '',
    related: wb ? (wb.related || []) : [],
    addedAt: new Date().toISOString(),
    sourceFile: codeData ? codeData.filePath || '' : ''
  });
}

// ── Layer 5: Parent Structure ──────────────────────────────────────
function renderParents(ast) {
  const breadcrumb = document.getElementById('breadcrumb');
  const treeView = document.getElementById('tree-view');

  if (!ast || !ast.tree || ast.tree.length === 0) {
    breadcrumb.textContent = '(无法识别父级结构)';
    treeView.innerHTML = '<span style="font-size:12px;color:#9B9B9B">无父级上下文</span>';
    return;
  }

  breadcrumb.textContent = ast.breadcrumb || '';

  treeView.innerHTML = ast.tree.map((node, i) => {
    const isLast = i === ast.tree.length - 1;
    const isSelected = node.selected;

    let html = '<div class="tree-node">';
    html += `<span class="tree-dot ${isSelected ? 'active' : ''}"></span>`;
    html += isLast ? '<span></span>' : '<span class="tree-line"></span>';
    html += '<div class="tree-content">';
    html += `<span class="tree-name">${escapeHtml(node.name)}</span>`;

    if (node.desc) {
      html += `<span class="tree-desc">${escapeHtml(node.desc)}</span>`;
    }
    if (node.aiExplain) {
      html += `<span class="tree-explain">${escapeHtml(node.aiExplain)}</span>`;
    }

    // Highlight box for selected node
    if (isSelected && node.meta) {
      html += `<div class="tree-highlight">`;
      html += `<div class="tree-highlight-code">${escapeHtml(node.desc || node.name)}</div>`;
      html += `<div class="tree-highlight-meta">${escapeHtml(node.meta)}</div>`;
      html += `</div>`;
    }

    html += '</div></div>';
    return html;
  }).join('');
}

// ── Line Detail Renderer (Simple Markdown) ────────────────────────
function renderLineDetail(md) {
  let html = escapeHtml(md);
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  html = html
    .split(/\n\n+/)
    .map(p => p.trim())
    .filter(Boolean)
    .map(p => `<p>${p.replace(/\n/g, '<br>')}</p>`)
    .join('');
  return html;
}

// ── Favorite Persistence ───────────────────────────────────────────
function saveCurrentFavorite() {
  if (!codeData) return;
  try {
    const lang = getLangFromPath(codeData.filePath || '', codeData.language);
    const code = codeData.selectedText || codeData.code || '';
    const summary = document.getElementById('summary-text').textContent || '';
    const detailEl = document.getElementById('detail-body');
    const detail = detailEl.style.display !== 'none' ? detailEl.innerText : '';

    // Extract words from DOM
    const words = [];
    document.querySelectorAll('.word-card').forEach(card => {
      const name = card.querySelector('.word-name');
      const hint = card.querySelector('.word-hint');
      if (name) {
        words.push({
          name: name.textContent,
          hint: hint && !hint.classList.contains('loading') ? hint.textContent : '',
          importance: name.classList.contains('core') ? 'core' : name.classList.contains('aux') ? 'aux' : 'helper'
        });
      }
    });

    // Extract parents from AST
    const parents = [];
    if (codeData.ast && codeData.ast.tree) {
      codeData.ast.tree.forEach(n => {
        parents.push({
          name: n.name || '',
          desc: n.desc || '',
          active: n.selected || false,
          file: n.meta || ''
        });
      });
    }

    addFavorite({
      code: code,
      language: lang,
      title: extractTitle(codeData),
      summary: summary,
      detail: detail,
      words: words,
      parents: parents,
      file: codeData.filePath || '',
      time: new Date().toLocaleString('zh-CN'),
      addedAt: new Date().toISOString()
    });

    addHistory({
      code: code,
      language: lang,
      title: extractTitle(codeData),
      summary: summary,
      detail: detail,
      words: words,
      parents: parents,
      file: codeData.filePath || '',
      time: new Date().toLocaleString('zh-CN'),
      viewedAt: new Date().toISOString()
    });

    recordView(lang, words);
  } catch (e) {
    console.log('[Popup] Save error:', e);
  }
}

// ── Helpers ────────────────────────────────────────────────────────
function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function escapeAttr(str) {
  return (str || '').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;');
}

function getLangFromPath(filePath, langId) {
  if (langId) {
    const norm = langId.toLowerCase();
    if (norm.includes('type')) return 'ts';
    if (norm.includes('java') && !norm.includes('type')) return 'js';
    if (norm.includes('python')) return 'py';
    if (norm.includes('html')) return 'html';
    if (norm.includes('css')) return 'css';
    if (norm.includes('json')) return 'json';
    if (norm.includes('tsx') || norm.includes('typescript')) return 'ts';
    if (norm.includes('jsx') || norm.includes('javascript')) return 'js';
  }
  if (filePath) {
    const ext = filePath.split('.').pop().toLowerCase();
    const map = { js:'js', jsx:'js', ts:'ts', tsx:'ts', py:'py', html:'html', css:'css', json:'json' };
    if (map[ext]) return map[ext];
  }
  return 'js';
}

function extractTitle(data) {
  const code = data.selectedText || data.code || '';
  const firstLine = code.split('\n')[0].trim();
  const match = firstLine.match(/(?:function\s+)?(\w+)\s*\(/);
  if (match) return match[1] + '()';
  return firstLine.slice(0, 40);
}

function generateUUID() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

// ── Init Lucide + Store + Wordbank ────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  await loadWordbank();
  await initStore();
  lucide.createIcons({
    attrs: { 'stroke-width': '1.2', width: '16', height: '16', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }
  });
});

console.log('ReadCode Popup ready (v2)');
