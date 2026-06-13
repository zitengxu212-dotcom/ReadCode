const path = require('path');
const fs = require('fs');
const wts = require('web-tree-sitter');

// Diagnostic log helper — writes to file so user can read without terminal
function astLog(msg) {
  const logPath = path.join(__dirname, '../../ast-debug.log');
  const ts = new Date().toISOString();
  try { fs.appendFileSync(logPath, `[${ts}] ${msg}\n`, 'utf-8'); } catch (e) {}
  console.log(msg); // also try terminal
}
// Handle ESM/CJS interop difference between Node 24 (system) and Electron Node 20
const getParser = () => wts.Parser || (wts.default && wts.default.Parser);
const getLanguage = () => {
  const p = getParser();
  return (p && p.Language) || (wts.Language) || (wts.default && wts.default.Language);
};

let parser = null;
const languageMap = {};

// Resolve WASM paths
const WASM_DIR = path.join(__dirname, '../../node_modules');

function getCoreWasmPath() {
  return path.join(WASM_DIR, 'web-tree-sitter', 'web-tree-sitter.wasm');
}

function getLangWasmPath(lang) {
  // Use individual npm packages (compatible with web-tree-sitter v0.26+)
  const map = {
    'javascript': path.join(WASM_DIR, 'tree-sitter-javascript', 'tree-sitter-javascript.wasm'),
    'typescript': path.join(WASM_DIR, 'tree-sitter-typescript', 'tree-sitter-typescript.wasm'),
    'tsx': path.join(WASM_DIR, 'tree-sitter-typescript', 'tree-sitter-tsx.wasm'),
    'python': path.join(WASM_DIR, 'tree-sitter-python', 'tree-sitter-python.wasm'),
    'html': path.join(WASM_DIR, 'tree-sitter-html', 'tree-sitter-html.wasm'),
    'css': path.join(WASM_DIR, 'tree-sitter-css', 'tree-sitter-css.wasm'),
    'json': path.join(WASM_DIR, 'tree-sitter-json', 'tree-sitter-json.wasm'),
    'typescriptreact': path.join(WASM_DIR, 'tree-sitter-typescript', 'tree-sitter-tsx.wasm')
  };
  return map[lang] || path.join(WASM_DIR, 'tree-sitter-wasms', 'out', `tree-sitter-${lang}.wasm`);
}

/**
 * Initialize the parser and preload common languages.
 */
async function initParser() {
  if (parser) return parser;

  const P = getParser();
  console.log('[AST] Parser resolved:', typeof P);
  if (!P) throw new Error('web-tree-sitter Parser not available');

  await P.init({
    locateFile: () => getCoreWasmPath()
  });

  parser = new P();

  // Preload JS/TS/Python/HTML/CSS
  const L = getLanguage();
  const langs = ['javascript', 'typescript', 'python', 'html', 'css', 'json'];
  for (const lang of langs) {
    try {
      const Lang = await L.load(getLangWasmPath(lang));
      languageMap[lang] = Lang;
      astLog(`Preloaded: ${lang}`);
    } catch (e) {
      astLog(`Preload FAILED for ${lang}: ${e && e.message ? e.message : String(e)}`);
    }
  }

  return parser;
}

/**
 * Map VSCode language ID to tree-sitter language name.
 */
function normalizeLanguage(vscodeLangId) {
  const id = (vscodeLangId || '').toLowerCase();
  const map = {
    'javascript': 'javascript',
    'javascriptreact': 'javascript',
    'typescript': 'typescript',
    'typescriptreact': 'typescript',
    'python': 'python',
    'html': 'html',
    'css': 'css',
    'json': 'json',
    'jsonc': 'json',
    'jsonl': 'json'
  };
  // Fallback: if language ID contains substring match
  if (map[id]) return map[id];
  for (const [key, val] of Object.entries(map)) {
    if (id.includes(key) || key.includes(id)) return val;
  }
  return id;
}

/**
 * Parse code and find the selected node's parent chain + extracted APIs.
 *
 * @param {string} filePath  - full path to the source file
 * @param {string} language  - VSCode language ID
 * @param {number} lineStart - 1-based start line of selection
 * @param {number} colStart  - 0-based start column of selection
 * @returns {{ breadcrumb: string, tree: Array, apis: Array }}
 */
async function analyzeSelection(filePath, language, lineStart, colStart) {
  await initParser();

  const lang = normalizeLanguage(language);
  let Lang = languageMap[lang];
  if (!Lang) {
    // Try on-demand load (preload may have failed silently)
    try {
      const L = getLanguage();
      Lang = await L.load(getLangWasmPath(lang));
      languageMap[lang] = Lang;
      astLog(`On-demand loaded: ${lang}`);
    } catch (e) {
      astLog(`On-demand load FAILED for ${lang}: ${e.message}`);
      return {
        breadcrumb: filePath,
        tree: [{ title: '不支持的语言', desc: `暂不支持 ${language} (${e.message})`, indent: 0, selected: true }],
        apis: []
      };
    }
  }

  // Read and parse
  const source = fs.readFileSync(filePath, 'utf-8');
  parser.setLanguage(Lang);
  const tree = parser.parse(source);

  // Find the smallest node at the cursor
  const cursorRow = lineStart - 1; // tree-sitter uses 0-based rows
  const cursorCol = colStart;
  let node = tree.rootNode.descendantForPosition({ row: cursorRow, column: cursorCol });
  astLog(`Language: ${lang}, root: ${tree.rootNode.type}, cursor: ${node.type} "${(node.text || '').slice(0, 40)}"`);

  // Build parent chain: walk up to find function/class/module
  const chain = [];
  let current = node;
  while (current) {
    const type = current.type;
    if (isStructureNode(type)) {
      chain.unshift({
        type: type,
        name: extractName(current, source),
        desc: nodeTypeLabel(type, current),
        startRow: current.startPosition.row + 1,
        indent: 0 // will be set after
      });
    }
    current = current.parent;
  }

  // Set indent levels
  chain.forEach((item, i) => {
    item.indent = i * 16;
    item.selected = false;
  });

  // Mark the actual selected node (add as leaf if not a structure node)
  if (!isStructureNode(node.type)) {
    chain.push({
      type: 'selection',
      name: node.text.slice(0, 60).split('\n')[0],
      desc: source.slice(node.startIndex, node.endIndex).split('\n')[0].slice(0, 80),
      indent: chain.length * 16,
      selected: true,
      meta: `${path.basename(filePath)} · Line ${lineStart}`
    });
  }

  if (chain.length > 0) {
    chain[chain.length - 1].selected = true;
  }

  // Build breadcrumb
  const breadcrumb = chain
    .filter(c => c.type !== 'selection')
    .map(c => c.name)
    .join(' ▸ ');
  astLog(`Chain ${chain.length} nodes: ${breadcrumb}`);
  chain.forEach((c, i) => astLog(`  [${i}] type=${c.type} name="${c.name}" desc="${c.desc}"`));

  // Extract APIs: collect function calls within the selection node
  const apis = extractAPIs(node, source);

  // Note: Word extraction is now handled by AI (primary) + regex quick-scan in popup (placeholder).
  // See docs/03-设计规范.md §4.7 for word card specification.

  return {
    breadcrumb: breadcrumb || path.basename(filePath),
    tree: chain,
    apis: apis.slice(0, 5) // max 5 per spec
  };
}

/**
 * Node types that represent structural boundaries.
 */
function isStructureNode(type) {
  const structural = [
    // Programming languages
    'function_declaration',
    'method_definition',
    'class_declaration',
    'class_definition',
    'arrow_function',
    'function_expression',
    'program',
    'module',
    // JSON
    'document',
    'object',
    'pair',
    'array',
    // HTML/CSS
    'stylesheet',
    'rule_set',
    'element'
    // Note: start_tag/end_tag excluded — they duplicate `element`
  ];
  return structural.includes(type);
}

/**
 * Extract a human-readable name from a structure node.
 */
function extractName(node, source) {
  // Try to find the name child (works for functions, classes, HTML tags)
  const nameNode = node.childForFieldName?.('name');
  if (nameNode) {
    const tag = nameNode.text;
    // For HTML elements: enrich with class/id if present
    if (node.type === 'element') {
      const attrs = extractTagAttrs(node, source);
      if (attrs.id) return tag + '#' + attrs.id;
      if (attrs.class) return tag + '.' + attrs.class.split(' ')[0]; // first class only
    }
    return tag;
  }

  // Fallback: first line of the node text
  const text = node.text.split('\n')[0].trim();
  return text.slice(0, 40) || node.type;
}

/**
 * Extract id and class from an HTML element's start tag.
 */
function extractTagAttrs(node, source) {
  const result = { id: null, class: null };
  try {
    const text = node.text;
    const startTag = text.split('>')[0] + '>';
    const idMatch = startTag.match(/\sid\s*=\s*"([^"]+)"/);
    if (idMatch) result.id = idMatch[1];
    const classMatch = startTag.match(/\sclass\s*=\s*"([^"]+)"/);
    if (classMatch) result.class = classMatch[1];
  } catch (e) { /* ignore */ }
  return result;
}

/**
 * Human-readable label for node types.
 */
function nodeTypeLabel(type, node) {
  // For HTML elements: derive label from tag name
  if (type === 'element' && node) {
    const nameNode = node.childForFieldName?.('name');
    if (nameNode) {
      const tag = nameNode.text.toLowerCase();
      const tagLabels = {
        'body': '页面根',
        'head': '页面头',
        'header': '页头区',
        'footer': '页脚区',
        'nav': '导航栏',
        'main': '主内容',
        'section': '区段',
        'article': '文章',
        'aside': '侧栏',
        'div': '容器',
        'span': '内联文本',
        'p': '段落',
        'h1': '大标题', 'h2': '标题', 'h3': '小标题',
        'h4': '小标题', 'h5': '小标题', 'h6': '小标题',
        'button': '按钮',
        'a': '链接',
        'form': '表单',
        'input': '输入框',
        'label': '标签文本',
        'img': '图片',
        'ul': '列表', 'ol': '有序列表', 'li': '列表项',
        'table': '表格', 'tr': '表格行', 'td': '单元格',
        'script': '脚本',
        'style': '样式',
        'link': '资源链接',
        'meta': '元信息',
        'title': '页面标题'
      };
      if (tagLabels[tag]) return tagLabels[tag];
      return '元素 <' + tag + '>';
    }
  }

  const labels = {
    // Programming
    'program': '文件',
    'module': '模块',
    'class_declaration': '类',
    'class_definition': '类',
    'function_declaration': '函数',
    'method_definition': '方法',
    'arrow_function': '箭头函数',
    'function_expression': '函数表达式',
    // JSON
    'document': '文档',
    'object': '对象',
    'pair': '键值对',
    'array': '数组',
    // HTML/CSS
    'stylesheet': '样式表',
    'rule_set': 'CSS 规则'
  };
  return labels[type] || type;
}

/**
 * Extract function/method calls within a node.
 */
function extractAPIs(node, source) {
  const calls = [];
  const seen = new Set();

  function walk(n) {
    if (n.type === 'call_expression') {
      const funcNode = n.childForFieldName?.('function');
      if (funcNode) {
        const name = funcNode.text;
        if (!seen.has(name)) {
          seen.add(name);
          // Try to get a one-line description from the node context
          const args = n.childForFieldName?.('arguments');
          const argCount = args ? args.children.filter(c => c.type !== '(' && c.type !== ')' && c.type !== ',').length : 0;
          calls.push({
            name: name,
            desc: `${argCount} 个参数`
          });
        }
      }
    }
    if (n.children) {
      for (const child of n.children) {
        walk(child);
      }
    }
  }

  walk(node);

  return calls.slice(0, 5);
}

/**
 * Parse a code string (no file) for the translate panel.
 *
 * @param {string} source   - code text
 * @param {string} language - VSCode language ID
 * @returns {{ breadcrumb: string, tree: Array, apis: Array }}
 */
async function analyzeCodeString(source, language) {
  await initParser();

  const lang = normalizeLanguage(language);
  let Lang = languageMap[lang];
  if (!Lang) {
    // Try on-demand load
    try {
      const L = getLanguage();
      Lang = await L.load(getLangWasmPath(lang));
      languageMap[lang] = Lang;
      astLog(`On-demand loaded: ${lang}`);
    } catch (e) {
      astLog(`On-demand load FAILED for ${lang}: ${e.message}`);
      return {
        breadcrumb: '(粘贴代码)',
        tree: [{ type: 'selection', name: '代码片段', desc: `语言: ${language}`, indent: 0, selected: true }],
        apis: []
      };
    }
  }

  parser.setLanguage(Lang);
  const tree = parser.parse(source);
  const root = tree.rootNode;

  // Find top-level structure nodes
  const chain = [];
  function collectTopLevel(n) {
    for (const child of n.children) {
      if (isStructureNode(child.type)) {
        chain.push({
          type: child.type,
          name: extractName(child, source),
          desc: nodeTypeLabel(child.type, child),
          startRow: child.startPosition.row + 1,
          indent: chain.length * 16,
          selected: false
        });
      }
    }
  }
  collectTopLevel(root);

  // Add selection leaf
  chain.push({
    type: 'selection',
    name: source.slice(0, 60).split('\n')[0],
    desc: '(粘贴模式，无文件上下文)',
    indent: chain.length * 16,
    selected: true
  });

  // Extract APIs from the whole tree
  const apis = extractAPIs(root, source);

  return {
    breadcrumb: '(粘贴模式)',
    tree: chain,
    apis: apis.slice(0, 5)
  };
}

module.exports = { initParser, analyzeSelection, analyzeCodeString };
