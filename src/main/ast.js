const path = require('path');
const fs = require('fs');
const wts = require('web-tree-sitter');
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
  const map = {
    'javascript': 'tree-sitter-javascript.wasm',
    'typescript': 'tree-sitter-typescript.wasm',
    'tsx': 'tree-sitter-tsx.wasm',
    'python': 'tree-sitter-python.wasm',
    'html': 'tree-sitter-html.wasm',
    'css': 'tree-sitter-css.wasm',
    'json': path.join(WASM_DIR, 'tree-sitter-json', 'tree-sitter-json.wasm'),
    'typescriptreact': 'tree-sitter-tsx.wasm'
  };
  const file = map[lang] || map[map[lang]] || `tree-sitter-${lang}.wasm`;
  // If already an absolute path (e.g. dedicated npm package), return directly
  if (path.isAbsolute(file)) return file;
  return path.join(WASM_DIR, 'tree-sitter-wasms', 'out', file);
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
      console.log(`[AST] Loaded: ${lang}`);
    } catch (e) {
      console.log(`[AST] Failed to load ${lang}:`, e.message);
    }
  }

  return parser;
}

/**
 * Map VSCode language ID to tree-sitter language name.
 */
function normalizeLanguage(vscodeLangId) {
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
  if (map[vscodeLangId]) return map[vscodeLangId];
  for (const [key, val] of Object.entries(map)) {
    if (vscodeLangId.includes(key) || key.includes(vscodeLangId)) return val;
  }
  return vscodeLangId;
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
  const Lang = languageMap[lang];
  if (!Lang) {
    return {
      breadcrumb: filePath,
      tree: [{ title: '不支持的语言', desc: `暂不支持 ${language}`, indent: 0, selected: true }],
      apis: []
    };
  }

  // Read and parse
  const source = fs.readFileSync(filePath, 'utf-8');
  parser.setLanguage(Lang);
  const tree = parser.parse(source);

  // Find the smallest node at the cursor
  const cursorRow = lineStart - 1; // tree-sitter uses 0-based rows
  const cursorCol = colStart;
  let node = tree.rootNode.descendantForPosition({ row: cursorRow, column: cursorCol });

  // Build parent chain: walk up to find function/class/module
  const chain = [];
  let current = node;
  while (current) {
    const type = current.type;
    if (isStructureNode(type)) {
      chain.unshift({
        type: type,
        name: extractName(current, source),
        desc: nodeTypeLabel(type),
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

  // Extract APIs: collect function calls within the selection node
  const apis = extractAPIs(node, source);

  // Extract words: find a meaningful expression node (walk up from leaf)
  let wordNode = node;
  const exprTypes = new Set([
    'call_expression', 'new_expression', 'await_expression',
    'variable_declaration', 'expression_statement',
    'assignment_expression', 'binary_expression',
    'return_statement', 'if_statement', 'for_statement',
    'member_expression', 'arrow_function',
    'import_statement', 'import_from_statement',
    'with_statement', 'raise_statement',
    'declaration', 'rule_set', 'element', 'start_tag'
  ]);
  while (wordNode && wordNode.parent && !exprTypes.has(wordNode.type)) {
    wordNode = wordNode.parent;
  }
  // If the expression sits inside await, expand to capture the await keyword
  if (wordNode && wordNode.parent && wordNode.parent.type === 'await_expression') {
    wordNode = wordNode.parent;
  }
  const words = extractWords(wordNode, source, lang);

  return {
    breadcrumb: breadcrumb || path.basename(filePath),
    tree: chain,
    apis: apis.slice(0, 5), // max 5 per spec
    words: words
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
    'element',
    'start_tag',
    'end_tag'
  ];
  return structural.includes(type);
}

/**
 * Extract a human-readable name from a structure node.
 */
function extractName(node, source) {
  // Try to find the name child
  const nameNode = node.childForFieldName?.('name');
  if (nameNode) return nameNode.text;

  // Fallback: first line of the node text
  const text = node.text.split('\n')[0].trim();
  return text.slice(0, 40) || node.type;
}

/**
 * Human-readable label for node types.
 */
function nodeTypeLabel(type) {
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
    'rule_set': 'CSS 规则',
    'element': '元素',
    'start_tag': '标签',
    'end_tag': '标签'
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
 * Extract code words (identifiers, keywords, method calls) from a selection node.
 * Used to power the "word cards" layer in the popup.
 *
 * @param {object} node   - tree-sitter node (the selection/leaf node)
 * @param {string} source - full source text
 * @param {string} language - normalized language name (js/ts/py/html/css/json)
 * @returns {Array<{name: string, hint: string, importance: 'core'|'helper'|'aux', language: string}>}
 */
function extractWords(node, source, language) {
  const words = [];
  const seen = new Set();

  console.log('[AST:words] Extracting from node type:', node.type, 'lang:', language,
    'children:', node.children ? node.children.length : 0,
    'namedChildren:', node.namedChildren ? node.namedChildren.length : 0);

  // Importance classification heuristics
  const coreKeywords = new Set([
    'fetch', 'require', 'import', 'export', 'useState', 'useEffect',
    'open', 'read', 'write', 'map', 'filter', 'reduce',
    'def', 'class', 'return', 'yield', 'async', 'await',
    'display', 'position', 'justify-content', 'align-items',
    'querySelector', 'getElementById', 'addEventListener'
  ]);

  const helperKeywords = new Set([
    '.then', '.catch', '.json', '.text', '.map', '.filter',
    'try', 'catch', 'finally', 'throw',
    'from', 'as', 'with', 'print',
    'flex-direction', 'grid-template'
  ]);

  function addWord(name, importance) {
    if (!name || seen.has(name)) return;
    seen.add(name);
    words.push({
      name: name,
      hint: '',
      importance: importance,
      language: language
    });
  }

  function walk(n) {
    // --- Call expressions ---
    if (n.type === 'call_expression') {
      const funcNode = n.childForFieldName?.('function');
      if (funcNode) {
        const name = funcNode.text;
        // Determine importance
        let imp = 'helper';
        if (coreKeywords.has(name)) imp = 'core';
        else if (helperKeywords.has(name)) imp = 'helper';
        else if (name.startsWith('.')) imp = 'aux';
        else imp = 'core'; // unknown function calls default to core
        addWord(name, imp);
      }
    }

    // --- New expressions ---
    if (n.type === 'new_expression') {
      const ctorNode = n.childForFieldName?.('constructor');
      if (ctorNode) {
        addWord('new ' + ctorNode.text, 'core');
      }
    }

    // --- Member expressions (method chains like .then(), .json()) ---
    if (n.type === 'member_expression') {
      const propNode = n.childForFieldName?.('property');
      if (propNode) {
        const name = '.' + propNode.text + '()';
        let imp = 'aux';
        if (helperKeywords.has(name)) imp = 'helper';
        addWord(name, imp);
      }
    }

    // --- Await expression ---
    if (n.type === 'await_expression') {
      addWord('await', 'helper');
    }

    // --- Keywords (leaf nodes) ---
    const kwMap = {
      'return': 'core',
      'import': 'core',
      'export': 'core',
      'async': 'helper',
      'const': 'aux',
      'let': 'aux',
      'var': 'aux',
      'try': 'helper',
      'catch': 'helper',
      'throw': 'helper',
      'if': 'helper',
      'else': 'aux',
      'for': 'helper',
      'while': 'helper',
      'break': 'aux',
      'continue': 'aux'
    };
    // For JS/TS: detect keyword tokens
    if (n.type === 'return_statement') addWord('return', 'core');
    if (n.type === 'import_statement') addWord('import', 'core');
    if (n.type === 'export_statement') addWord('export', 'core');
    if (n.type === 'try_statement') addWord('try', 'helper');
    if (n.type === 'throw_statement') addWord('throw', 'helper');
    if (n.type === 'if_statement') addWord('if', 'helper');
    if (n.type === 'for_statement' || n.type === 'for_in_statement') addWord('for', 'helper');
    if (n.type === 'while_statement') addWord('while', 'helper');

    // --- Python keywords ---
    if (n.type === 'import_statement' || n.type === 'import_from_statement') {
      addWord('import', 'core');
    }
    if (n.type === 'with_statement') addWord('with', 'helper');
    if (n.type === 'raise_statement') addWord('raise', 'helper');
    if (n.type === 'pass_statement') addWord('pass', 'aux');

    // --- CSS: property names ---
    if (n.type === 'declaration') {
      const propNode = n.childForFieldName?.('property');
      if (propNode) {
        const name = propNode.text;
        let imp = 'helper';
        if (coreKeywords.has(name)) imp = 'core';
        addWord(name, imp);
      }
    }

    // --- HTML: tag names ---
    if (n.type === 'start_tag' || n.type === 'element') {
      const nameNode = n.childForFieldName?.('name');
      if (nameNode) {
        addWord('<' + nameNode.text + '>', 'core');
      }
    }

    // Recurse
    if (n.children) {
      for (const child of n.children) {
        walk(child);
      }
    }
  }

  walk(node);

  console.log('[AST:words] Tree-sitter found', words.length, 'words:', words.map(w => w.name));

  // Fallback: if tree-sitter found nothing, use regex on source
  if (words.length === 0 && source) {
    console.log('[AST:words] Falling back to regex extraction');
    const fallback = extractWordsRegex(source, language);
    fallback.forEach(w => addWord(w.name, w.importance));
  }

  // Sort: core first, then helper, then aux
  const order = { core: 0, helper: 1, aux: 2 };
  words.sort((a, b) => order[a.importance] - order[b.importance]);

  const result = words.slice(0, 8);
  console.log('[AST:words] Final count:', result.length);
  return result;
}

/**
 * Regex-based fallback word extractor.
 * Used when tree-sitter AST walk yields no results.
 */
function extractWordsRegex(source, language) {
  const words = [];
  const seen = new Set();

  function add(name, imp) {
    if (!name || seen.has(name)) return;
    seen.add(name);
    words.push({ name, hint: '', importance: imp, language });
  }

  const firstLine = source.split('\n')[0];

  if (language === 'python') {
    const kwMap = { def: 'core', class: 'core', import: 'core', from: 'helper',
      return: 'core', yield: 'core', with: 'helper', raise: 'helper', pass: 'aux' };
    for (const [kw, imp] of Object.entries(kwMap)) {
      if (firstLine.match(new RegExp('\\b' + kw + '\\b'))) add(kw, imp);
    }
    const calls = firstLine.match(/\b(\w+)\s*\(/g);
    if (calls) calls.forEach(c => { const n = c.replace(/\s*\($/, '') + '()'; if (!['def','class','if','for','while','with','return','import','from'].includes(c.replace(/\s*\($/, ''))) add(n, 'core'); });
  } else if (['html'].includes(language)) {
    const tags = firstLine.match(/<\/?(\w+)/g);
    if (tags) tags.forEach(t => add('<' + t.replace(/[<\/]/g, '') + '>', 'core'));
  } else if (['css'].includes(language)) {
    const props = firstLine.match(/([\w-]+)\s*:/g);
    if (props) props.forEach(p => add(p.replace(/\s*:$/, ''), 'helper'));
  } else {
    // JS/TS/JSON
    const jsKw = { await: 'helper', async: 'helper', const: 'aux', let: 'aux', var: 'aux',
      return: 'core', import: 'core', export: 'core', try: 'helper', catch: 'helper',
      throw: 'helper', if: 'helper', for: 'helper', while: 'helper' };
    for (const [kw, imp] of Object.entries(jsKw)) {
      if (firstLine.match(new RegExp('\\b' + kw + '\\b'))) add(kw, imp);
    }
    // Function calls: identifier(
    const calls = firstLine.match(/\b(\w+)\s*\(/g);
    if (calls) calls.forEach(c => {
      const n = c.replace(/\s*\($/, '') + '()';
      if (!['if','for','while','switch','catch','function'].includes(c.replace(/\s*\($/, ''))) add(n, 'core');
    });
    // Method calls: .method()
    const methods = firstLine.match(/\.(\w+)\s*\(/g);
    if (methods) methods.forEach(m => { const n = m.replace(/\s*\($/, '()'); add(n, 'aux'); });
    // new keyword
    if (firstLine.match(/\bnew\s+(\w+)/)) {
      const m = firstLine.match(/\bnew\s+(\w+)/);
      if (m) add('new ' + m[1] + '()', 'core');
    }
  }

  console.log('[AST:words] Regex fallback found', words.length, 'words');
  return words;
}

/**
 * Parse a code string (no file) for the translate panel.
 *
 * @param {string} source   - code text
 * @param {string} language - VSCode language ID
 * @returns {{ breadcrumb: string, tree: Array, apis: Array, words: Array }}
 */
async function analyzeCodeString(source, language) {
  await initParser();

  const lang = normalizeLanguage(language);
  const Lang = languageMap[lang];
  if (!Lang) {
    return {
      breadcrumb: '(粘贴代码)',
      tree: [{ type: 'selection', name: '代码片段', desc: `语言: ${language}`, indent: 0, selected: true }],
      apis: [],
      words: []
    };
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
          desc: nodeTypeLabel(child.type),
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

  // Extract APIs and words from the whole tree
  const apis = extractAPIs(root, source);
  const words = extractWords(root, source, lang);

  return {
    breadcrumb: '(粘贴模式)',
    tree: chain,
    apis: apis.slice(0, 5),
    words: words
  };
}

module.exports = { initParser, analyzeSelection, analyzeCodeString, extractWords };
