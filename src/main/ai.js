const crypto = require('crypto');
const config = require('./config');

// ── In-memory cache (survives until process restart) ──────────────
const cache = new Map();
const MAX_CACHE_SIZE = 200;

/**
 * Generate a short cache key from code + language + template version.
 */
function cacheKey(code, language) {
  const raw = `${code}|${language}|v1`;
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

function cacheGet(key) {
  if (cache.has(key)) {
    const entry = cache.get(key);
    // Move to end (LRU)
    cache.delete(key);
    cache.set(key, entry);
    return entry;
  }
  return null;
}

function cacheSet(key, value) {
  if (cache.size >= MAX_CACHE_SIZE) {
    // Evict oldest (first inserted)
    const firstKey = cache.keys().next().value;
    cache.delete(firstKey);
  }
  cache.set(key, value);
}

// ── Fetch wrapper ─────────────────────────────────────────────────

/**
 * Make an HTTP request with timeout.
 */
async function fetchWithTimeout(url, options, timeoutMs = 30000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal
    });
    return response;
  } finally {
    clearTimeout(timer);
  }
}

// ── Provider implementations ──────────────────────────────────────

/**
 * OpenAI-compatible chat completion.
 * Works for: OpenAI, Ollama, and any OpenAI-compatible proxy.
 */
async function chatOpenAI(messages, cfg) {
  const baseUrl = cfg.baseUrl || 'https://api.openai.com/v1';
  const model = cfg.model || cfg.models.openai;

  console.log(`[AI] OpenAI request → ${baseUrl} model=${model}`);

  const response = await fetchWithTimeout(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${cfg.apiKey}`
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.3,
      max_tokens: 800
    })
  });

  const data = await response.json();

  if (data.error) {
    throw new Error(data.error.message || JSON.stringify(data.error));
  }
  if (!data.choices || !data.choices[0]) {
    throw new Error('Unexpected API response format');
  }

  return data.choices[0].message.content;
}

/**
 * Anthropic Claude chat completion.
 */
async function chatClaude(messages, cfg) {
  const model = cfg.model || cfg.models.claude;

  console.log(`[AI] Claude request → model=${model}`);

  // Extract system message
  const systemMsg = messages.find(m => m.role === 'system');
  const userMsgs = messages.filter(m => m.role !== 'system');

  const response = await fetchWithTimeout('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': cfg.apiKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model,
      system: systemMsg ? systemMsg.content : '',
      messages: userMsgs.map(m => ({ role: 'user', content: m.content })),
      max_tokens: 800,
      temperature: 0.3
    })
  });

  const data = await response.json();

  if (data.error) {
    throw new Error(data.error.message || JSON.stringify(data.error));
  }
  if (!data.content || !data.content[0]) {
    throw new Error('Unexpected Claude API response format');
  }

  return data.content[0].text;
}

// ── Unified chat interface ────────────────────────────────────────

/**
 * Send messages to the configured AI provider.
 * @param {Array<{role: string, content: string}>} messages
 * @returns {Promise<string>} AI response text
 */
async function chat(messages) {
  const cfg = config.load();

  if (!config.isConfigured()) {
    throw new Error(
      'AI 未配置。请在知识库窗口中设置 API Key，或设置环境变量 OPENAI_API_KEY'
    );
  }

  const provider = cfg.provider || 'openai';

  try {
    if (provider === 'claude') {
      return await chatClaude(messages, cfg);
    }
    // OpenAI-compatible (covers OpenAI, Ollama, and any compatible API)
    return await chatOpenAI(messages, cfg);
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('AI 请求超时（30s），请检查网络或切换至本地模型');
    }
    throw err;
  }
}

// ── Word scanner (regex, no tree-sitter dependency) ──────────────

/**
 * Quick regex scan to extract function calls, method calls, and keywords
 * from source code. Used to tell the AI which words to explain.
 */
function quickScanWordNames(code, language) {
  if (!code) return [];
  const seen = new Set();
  const words = [];

  const add = (name) => {
    if (name && !seen.has(name)) { seen.add(name); words.push(name); }
  };

  if (language && (language.toLowerCase().includes('python') || language === 'py')) {
    ['def','class','import','from','return','yield','raise',
     'if','elif','else','for','while','try','except','finally','with','async','await','lambda','as','assert','del',
     'pass','break','continue','in','is','not','and','or','global','nonlocal','True','False','None'
    ].forEach(kw => {
      if (code.match(new RegExp('\\b' + kw + '\\b'))) add(kw);
    });
    // Standard built-in function calls only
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
      const n = m.replace(/\s*\($/, '').replace(/^\./, '');
      if (pyStdFns.includes(n)) add(n + '()');
    });
  } else if (language && (language.toLowerCase().includes('html'))) {
    const stdTags = ['div','span','p','a','button','input','form','section','header','footer','nav','main','aside','article','h1','h2','h3','h4','h5','h6','ul','ol','li','table','tr','td','th','img','video','audio','canvas','svg','select','option','textarea','label','code','pre','br','hr'];
    (code.match(/<\/?(\w+)/g) || []).forEach(t => {
      const tag = t.replace(/[<\/]/g, '');
      if (stdTags.includes(tag)) add('<' + tag + '>');
    });
    const stdAttrs = ['class','id','type','src','href','alt','title','name','value','placeholder','disabled','checked','required','readonly','style'];
    stdAttrs.forEach(attr => {
      if (code.match(new RegExp('\\b' + attr + '\\s*='))) add(attr);
    });
  } else if (language && (language.toLowerCase().includes('css'))) {
    (code.match(/([\w-]+)\s*:/g) || []).forEach(p => add(p.replace(/\s*:$/, '')));
  } else {
    // JS/TS/JSON — ECMAScript spec keywords (complete)
    ['function','class','return','import','export','new','yield','throw',
     'if','else','for','while','do','switch','case','default','try','catch','finally','async','await','this','super','extends','typeof','instanceof','delete','void',
     'const','let','var','break','continue','static','get','set','true','false','null','undefined'
    ].forEach(kw => {
      if (code.match(new RegExp('\\b' + kw + '\\b'))) add(kw);
    });
    // Standard built-in function/method calls only
    const stdFns = [
      'fetch','querySelector','querySelectorAll','getElementById','addEventListener','removeEventListener',
      'setTimeout','setInterval','clearTimeout','clearInterval',
      'JSON.parse','JSON.stringify','console.log','console.error','console.warn',
      'require','module.exports',
      'map','filter','reduce','forEach','find','some','every','includes','indexOf',
      'push','pop','shift','unshift','slice','splice','sort','reverse','join','concat','flat','flatMap',
      'Array.isArray','Array.from','Array.of',
      'split','replace','replaceAll','trim','toUpperCase','toLowerCase','startsWith','endsWith',
      'String.fromCharCode',
      'Object.keys','Object.values','Object.entries','Object.assign','Object.create','Object.freeze',
      'Date.now','Date.parse','Date.UTC',
      '.toISOString','.toLocaleString','.toLocaleDateString','.getTime','.getFullYear','.getMonth','.getDate',
      'Promise.resolve','Promise.all',
      'Math.random','Math.floor','Math.ceil','Math.round','Math.max','Math.min',
      'parseInt','parseFloat','isNaN','Number','Date',
      'test','exec'
    ];
    (code.match(/\b(\w[\w.]*)\s*\(/g) || []).forEach(m => {
      const n = m.replace(/\s*\($/, '').replace(/^\./, '');
      if (stdFns.includes(n)) add(n + '()');
    });
  }

  console.log('[AI:prompt] Quick-scanned words:', words.join(', ') || '(none)');
  return words.slice(0, 8);
}

// ── Prompt builder ─────────────────────────────────────────────────

/**
 * Build structured messages for code explanation.
 * Returns { messages, parentCount } where parentCount is the number
 * of parent levels (excluding the selection node).
 */
function buildPrompt(codeData) {
  const { code, selectedText, language, filePath, ast } = codeData;
  const sourceCode = (code || selectedText || '').slice(0, 600);
  const fileName = filePath ? filePath.split(/[/\\]/).pop() : '未知';

  // Extract parent chain (exclude selection node)
  const parentChain = (ast && ast.tree)
    ? ast.tree.filter(n => n.type !== 'selection')
    : [];

  // Extract word names from source code via regex (reliable, language-agnostic)
  const scanWords = quickScanWordNames(sourceCode, language);

  // Build parent chain text
  let parentText = '';
  if (parentChain.length > 0) {
    parentText = '【父级结构链（从外到内）】\n';
    parentChain.forEach((node, i) => {
      parentText += `  L${i + 1}: ${node.name}（${node.desc}）\n`;
    });
  }

  const systemPrompt = [
    '你是 ReadCode 的 AI 解释引擎，帮助编程初学者理解代码。',
    '核心原则：',
    '1. 用最通俗的中文解释，像在给完全不懂编程的朋友讲解',
    '2. 避免技术术语；如果必须使用，附带一个生活化的类比',
    '3. 每句解释简洁有力，不要啰嗦',
    '4. 不要评价代码好坏，只解释它做了什么',
    '5. 只返回纯 JSON，不要包含 markdown 代码块标记（```json 等）'
  ].join('\n');

  // Build expected parentExplains schema
  let parentExplainsSchema = '';
  if (parentChain.length > 0) {
    parentExplainsSchema = parentChain
      .map((n, i) => `    "第 ${i + 1} 层「${n.name}」的通俗解释（≤30字）"`)
      .join(',\n');
  }

  const userPrompt = [
    `解释以下代码片段：`,
    ``,
    `文件：${fileName}`,
    `语言：${language || '未知'}`,
    ``,
    parentText,
    scanWords.length > 0 ? [
      '【代码中的关键单词】',
      ...scanWords.map((w, i) => `  ${i + 1}. ${w}`),
      '',
      '请为以上每个单词提供一个简短通俗的中文解释（≤15字），并标注重要性（core=核心操作 / helper=辅助 / aux=附属）。'
    ].join('\n') : '',
    `选中的代码：`,
    '```',
    sourceCode,
    '```',
    ``,
    '请返回纯 JSON（不要包含 ```json 等 markdown 标记）：',
    '{',
    '  "summary": "一句话概括选中代码的作用（≤40字，通俗易懂）",',
    parentExplainsSchema ? `  "parentExplains": [\n${parentExplainsSchema}\n  ],` : '',
    scanWords.length > 0 ? `  "words": [\n${scanWords.map((w, i) => `    {"name": "${w}", "hint": "通俗解释（≤15字）", "importance": "core|helper|aux"}`).join(',\n')}\n  ],` : '',
    '  "lineDetail": "逐行解释这段代码，用通俗的中文，适合编程初学者理解。可以用简单的 Markdown 格式（仅限加粗和列表）"',
    '}'
  ].filter(Boolean).join('\n');

  return {
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ],
    parentCount: parentChain.length
  };
}

// ── Response parser ────────────────────────────────────────────────

/**
 * Parse AI response text into structured data.
 * Handles AI wrapping JSON in markdown code blocks.
 */
function parseResponse(text, parentCount) {
  // Strip markdown code block if present
  let json = text.trim();

  // Remove ```json ... ``` wrapper
  const codeBlockMatch = json.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
  if (codeBlockMatch) {
    json = codeBlockMatch[1].trim();
  }

  // Remove leading/trailing backticks
  json = json.replace(/^`+|`+$/g, '').trim();

  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch (e) {
    // Try to extract JSON object from text
    const objectMatch = json.match(/\{[\s\S]*\}/);
    if (objectMatch) {
      try {
        parsed = JSON.parse(objectMatch[0]);
      } catch (e2) {
        throw new Error('AI 返回格式无法解析，请重试');
      }
    } else {
      throw new Error('AI 返回格式无法解析，请重试');
    }
  }

  // Validate and normalize
  const result = {
    summary: parsed.summary || '',
    parentExplains: [],
    lineDetail: parsed.lineDetail || '',
    words: []
  };

  // Ensure parentExplains matches parentCount
  if (Array.isArray(parsed.parentExplains)) {
    result.parentExplains = parsed.parentExplains.slice(0, parentCount);
  }
  // Pad with empty strings if AI returned fewer
  while (result.parentExplains.length < parentCount) {
    result.parentExplains.push('');
  }

  // Validate and normalize words
  if (Array.isArray(parsed.words)) {
    result.words = parsed.words
      .filter(w => w && typeof w.name === 'string' && w.name.length > 0)
      .map(w => ({
        name: w.name,
        hint: typeof w.hint === 'string' ? w.hint : '',
        importance: ['core', 'helper', 'aux'].includes(w.importance) ? w.importance : 'helper'
      }))
      .slice(0, 8);
  }

  return result;
}

// ── Public API ─────────────────────────────────────────────────────

/**
 * Explain selected code using AI.
 * Returns structured result or null if no AI configured.
 *
 * @param {object} codeData - { code, selectedText, language, filePath, ast }
 * @returns {Promise<object|null>} - { summary, parentExplains, lineDetail } or null
 */
async function explainCode(codeData) {
  // Check if AI is configured
  if (!config.isConfigured()) {
    console.log('[AI] Not configured — skipping AI explanation');
    return null;
  }

  const sourceCode = codeData.code || codeData.selectedText || '';
  const language = codeData.language || 'unknown';
  const key = cacheKey(sourceCode, language);

  // Check cache
  const cached = cacheGet(key);
  if (cached) {
    console.log('[AI] Cache hit:', key);
    return cached;
  }

  // Build prompt
  const { messages, parentCount } = buildPrompt(codeData);

  console.log(`[AI] Explaining code (${language}, ${sourceCode.length} chars, ${parentCount} parents)`);

  // Call AI
  const startTime = Date.now();
  const responseText = await chat(messages);
  const elapsed = Date.now() - startTime;
  console.log(`[AI] Response received in ${elapsed}ms (${responseText.length} chars)`);

  // Parse response
  const result = parseResponse(responseText, parentCount);

  // Cache
  cacheSet(key, result);

  return result;
}

/**
 * Clear the AI response cache.
 */
function clearCache() {
  cache.clear();
  console.log('[AI] Cache cleared');
}

module.exports = { explainCode, clearCache, isConfigured: () => config.isConfigured() };
