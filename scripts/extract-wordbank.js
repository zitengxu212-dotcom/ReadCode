/**
 * extract-wordbank.js
 *
 * Extract a comprehensive word bank skeleton from MDN structured data sources.
 * Outputs src/renderer/shared/wordbank-skeleton.json
 *
 * Sources:
 *   @mdn/browser-compat-data — JS builtins, statements, HTML elements
 *   mdn/data              — CSS properties, functions, selectors
 *   Python                — keyword.kwlist + builtins (hardcoded, stable)
 *
 * Output schema per entry:
 *   {
 *     "language": "js",
 *     "name": "map()",
 *     "category": "method",    // keyword | method | property | function | element | attribute
 *     "parent": "Array",       // parent object/element group (null for top-level)
 *     "description": "...",    // from MDN __compat.description, or empty string
 *     "mdn_url": "https://..."
 *   }
 *
 * Usage: node scripts/extract-wordbank.js
 */

const fs = require('fs');
const path = require('path');
const bcd = require('@mdn/browser-compat-data');
const mdnCss = require('mdn-data/css/index');

const OUTPUT = path.join(__dirname, '../src/renderer/shared/wordbank-skeleton.json');

const result = { js: [], css: [], html: [], py: [] };

// ── Helpers ──────────────────────────────────────────────────────────

function walkBCD(obj, language, category, parent, results) {
  if (!obj || typeof obj !== 'object') return;
  for (const [key, val] of Object.entries(obj)) {
    if (key === '__compat') continue;
    if (key.startsWith('_')) continue;
    if (typeof val !== 'object' || val === null) continue;

    const compat = val.__compat;
    if (compat) {
      const entry = {
        language,
        name: key,
        category,
        parent: parent || null,
        description: compat.description || '',
        mdn_url: compat.mdn_url || ''
      };
      results.push(entry);
    }

    // Recurse into sub-features (e.g. Array.prototype methods)
    if (compat) {
      walkBCD(val, language, category, key, results);
    } else {
      walkBCD(val, language, category, parent, results);
    }
  }
}

// ── 1. JavaScript — Builtins: Array, String, Object, Promise, Map, Set, Math, JSON, Number ──

const JS_BUILTINS = [
  'Array', 'String', 'Object', 'Promise', 'Map', 'Set', 'WeakMap', 'WeakSet',
  'Math', 'JSON', 'Number', 'Date', 'RegExp', 'Function', 'Symbol',
  'console', 'Intl', 'Reflect', 'Proxy', 'Error', 'BigInt', 'Boolean'
];

const bcdBuiltins = bcd.javascript.builtins;
for (const builtinName of JS_BUILTINS) {
  const obj = bcdBuiltins[builtinName];
  if (!obj) continue;

  // Add the builtin itself as a method entry (e.g. "Array" as constructor)
  result.js.push({
    language: 'js',
    name: builtinName,
    category: 'builtin',
    parent: null,
    description: (obj.__compat && obj.__compat.description) || '',
    mdn_url: (obj.__compat && obj.__compat.mdn_url) || ''
  });

  // Walk its static methods and prototype methods
  for (const [key, val] of Object.entries(obj)) {
    if (key === '__compat' || key.startsWith('_')) continue;
    if (typeof val !== 'object' || val === null) continue;
    if (!val.__compat) continue;

    // Skip browser-specific symbols
    if (key.startsWith('@@')) continue;

    // Determine if it's a method or property
    const category = /^[A-Z]/.test(key) ? 'method' : 'method';

    result.js.push({
      language: 'js',
      name: key,
      category,
      parent: builtinName,
      description: val.__compat.description || '',
      mdn_url: val.__compat.mdn_url || ''
    });
  }
}

// ── 2. JavaScript — Statements / Keywords ─────────────────────────────

const bcdStatements = bcd.javascript.statements;
for (const [name, obj] of Object.entries(bcdStatements)) {
  if (name === '__compat' || name.startsWith('_')) continue;
  if (typeof obj !== 'object' || obj === null) continue;
  if (!obj.__compat) continue;

  result.js.push({
    language: 'js',
    name,
    category: 'keyword',
    parent: null,
    description: obj.__compat.description || '',
    mdn_url: obj.__compat.mdn_url || ''
  });
}

// ── 3. JavaScript — Operators ─────────────────────────────────────────

const bcdOperators = bcd.javascript.operators;
for (const [name, obj] of Object.entries(bcdOperators)) {
  if (name === '__compat' || name.startsWith('_')) continue;
  if (typeof obj !== 'object' || obj === null) continue;
  if (!obj.__compat) continue;

  result.js.push({
    language: 'js',
    name,
    category: 'keyword',
    parent: null,
    description: obj.__compat.description || '',
    mdn_url: obj.__compat.mdn_url || ''
  });
}

// Deduplicate JS entries by name+parent
const seenJs = new Set();
result.js = result.js.filter(e => {
  const key = `${e.name}|${e.parent || ''}`;
  if (seenJs.has(key)) return false;
  seenJs.add(key);
  return true;
});

// ── 4. CSS — Properties ──────────────────────────────────────────────

const cssProperties = mdnCss.properties;
for (const [name, obj] of Object.entries(cssProperties)) {
  if (name.startsWith('--')) continue; // skip custom properties
  result.css.push({
    language: 'css',
    name,
    category: 'property',
    parent: null,
    description: (obj.syntax || ''),
    mdn_url: obj.mdn_url || '',
    extra: {
      initial: obj.initial || '',
      inherited: obj.inherited || false,
      groups: obj.groups || []
    }
  });
}

// ── 5. CSS — Functions ────────────────────────────────────────────────

const cssFunctions = mdnCss.functions;
for (const [name, obj] of Object.entries(cssFunctions)) {
  result.css.push({
    language: 'css',
    name: `${name}()`,
    category: 'function',
    parent: null,
    description: '',
    mdn_url: obj.mdn_url || ''
  });
}

// ── 6. HTML — Elements ────────────────────────────────────────────────

const bcdHtmlElements = bcd.html.elements;
for (const [name, obj] of Object.entries(bcdHtmlElements)) {
  if (name === '__compat' || name.startsWith('_')) continue;
  if (typeof obj !== 'object' || obj === null) continue;

  result.html.push({
    language: 'html',
    name: `<${name}>`,
    category: 'element',
    parent: null,
    description: (obj.__compat && obj.__compat.description) || '',
    mdn_url: (obj.__compat && obj.__compat.mdn_url) || ''
  });
}

// ── 7. Python — Keywords ──────────────────────────────────────────────

const PY_KEYWORDS = [
  { name: 'False', desc: '布尔值 — 假', cat: 'keyword' },
  { name: 'None', desc: '空值 — 表示"没有"或"不存在"', cat: 'keyword' },
  { name: 'True', desc: '布尔值 — 真', cat: 'keyword' },
  { name: 'and', desc: '逻辑与 — 两边都为 True 才返回 True', cat: 'keyword' },
  { name: 'as', desc: '别名 — 给导入的模块或上下文管理器起别名', cat: 'keyword' },
  { name: 'assert', desc: '断言 — 调试时检查条件，不满足则抛出 AssertionError', cat: 'keyword' },
  { name: 'async', desc: '声明异步函数 — 允许在函数内使用 await', cat: 'keyword' },
  { name: 'await', desc: '等待异步操作完成', cat: 'keyword' },
  { name: 'break', desc: '跳出当前循环', cat: 'keyword' },
  { name: 'class', desc: '定义类 — 面向对象编程的基础', cat: 'keyword' },
  { name: 'continue', desc: '跳过本次循环剩余部分，进入下一次迭代', cat: 'keyword' },
  { name: 'def', desc: '定义函数', cat: 'keyword' },
  { name: 'del', desc: '删除变量、列表元素或字典键', cat: 'keyword' },
  { name: 'elif', desc: 'else if — 多条件分支', cat: 'keyword' },
  { name: 'else', desc: '条件不满足时执行 / 循环正常结束后的代码', cat: 'keyword' },
  { name: 'except', desc: '捕获异常', cat: 'keyword' },
  { name: 'finally', desc: '无论是否有异常都会执行的代码块', cat: 'keyword' },
  { name: 'for', desc: '遍历可迭代对象（列表、字符串、字典等）', cat: 'keyword' },
  { name: 'from', desc: '从模块中导入特定函数或类', cat: 'keyword' },
  { name: 'global', desc: '在函数内声明使用全局变量', cat: 'keyword' },
  { name: 'if', desc: '条件判断', cat: 'keyword' },
  { name: 'import', desc: '导入模块或包', cat: 'keyword' },
  { name: 'in', desc: '成员检查 — 判断元素是否在集合中', cat: 'keyword' },
  { name: 'is', desc: '身份比较 — 判断两个变量是否指向同一对象', cat: 'keyword' },
  { name: 'lambda', desc: '创建匿名函数 — 单行小函数', cat: 'keyword' },
  { name: 'nonlocal', desc: '在嵌套函数中引用外层（非全局）变量', cat: 'keyword' },
  { name: 'not', desc: '逻辑非 — 取反', cat: 'keyword' },
  { name: 'or', desc: '逻辑或 — 任一边为 True 就返回 True', cat: 'keyword' },
  { name: 'pass', desc: '占位语句 — 什么都不做', cat: 'keyword' },
  { name: 'raise', desc: '手动抛出异常', cat: 'keyword' },
  { name: 'return', desc: '从函数返回值', cat: 'keyword' },
  { name: 'try', desc: '尝试执行可能出错的代码', cat: 'keyword' },
  { name: 'while', desc: '条件循环 — 条件为 True 时反复执行', cat: 'keyword' },
  { name: 'with', desc: '上下文管理器 — 自动管理资源（如文件打开/关闭）', cat: 'keyword' },
  { name: 'yield', desc: '生成器 — 逐个产生值而非一次性返回', cat: 'keyword' },
];

for (const kw of PY_KEYWORDS) {
  result.py.push({
    language: 'py',
    name: kw.name,
    category: kw.cat,
    parent: null,
    description: kw.desc,
    mdn_url: `https://docs.python.org/zh-cn/3/reference/lexical_analysis.html#keywords`
  });
}

// ── 8. Python — Built-in Functions ────────────────────────────────────

const PY_BUILTINS = [
  { name: 'abs()', desc: '返回数字的绝对值', cat: 'builtin' },
  { name: 'all()', desc: '可迭代对象中所有元素为 True 则返回 True', cat: 'builtin' },
  { name: 'any()', desc: '可迭代对象中任一元素为 True 则返回 True', cat: 'builtin' },
  { name: 'bin()', desc: '将整数转换为二进制字符串', cat: 'builtin' },
  { name: 'bool()', desc: '将值转换为布尔类型', cat: 'builtin' },
  { name: 'breakpoint()', desc: '在调用处进入调试器', cat: 'builtin' },
  { name: 'bytearray()', desc: '创建可变的字节数组', cat: 'builtin' },
  { name: 'bytes()', desc: '创建不可变的字节串', cat: 'builtin' },
  { name: 'callable()', desc: '检查对象是否可调用（函数/类等）', cat: 'builtin' },
  { name: 'chr()', desc: '返回 Unicode 码位对应的字符', cat: 'builtin' },
  { name: 'classmethod()', desc: '将方法转换为类方法', cat: 'builtin' },
  { name: 'compile()', desc: '将字符串编译为可执行代码对象', cat: 'builtin' },
  { name: 'complex()', desc: '创建复数', cat: 'builtin' },
  { name: 'delattr()', desc: '删除对象的属性', cat: 'builtin' },
  { name: 'dict()', desc: '创建字典（键值对集合）', cat: 'builtin' },
  { name: 'dir()', desc: '返回对象的所有属性和方法名列表', cat: 'builtin' },
  { name: 'divmod()', desc: '同时返回商和余数 (a//b, a%b)', cat: 'builtin' },
  { name: 'enumerate()', desc: '同时获取索引和值 — 遍历时带序号', cat: 'builtin' },
  { name: 'eval()', desc: '执行字符串中的 Python 表达式', cat: 'builtin' },
  { name: 'exec()', desc: '执行字符串中的 Python 代码', cat: 'builtin' },
  { name: 'filter()', desc: '筛选可迭代对象中满足条件的元素', cat: 'builtin' },
  { name: 'float()', desc: '将值转换为浮点数', cat: 'builtin' },
  { name: 'format()', desc: '格式化值为字符串', cat: 'builtin' },
  { name: 'frozenset()', desc: '创建不可变集合', cat: 'builtin' },
  { name: 'getattr()', desc: '获取对象的属性值', cat: 'builtin' },
  { name: 'globals()', desc: '返回全局符号表字典', cat: 'builtin' },
  { name: 'hasattr()', desc: '检查对象是否有某个属性', cat: 'builtin' },
  { name: 'hash()', desc: '返回对象的哈希值', cat: 'builtin' },
  { name: 'help()', desc: '调用内置帮助系统', cat: 'builtin' },
  { name: 'hex()', desc: '将整数转换为十六进制字符串', cat: 'builtin' },
  { name: 'id()', desc: '返回对象的唯一标识符（内存地址）', cat: 'builtin' },
  { name: 'input()', desc: '从标准输入读取一行字符串', cat: 'builtin' },
  { name: 'int()', desc: '将值转换为整数', cat: 'builtin' },
  { name: 'isinstance()', desc: '检查对象是否为指定类型', cat: 'builtin' },
  { name: 'issubclass()', desc: '检查一个类是否为另一个类的子类', cat: 'builtin' },
  { name: 'iter()', desc: '从可迭代对象创建迭代器', cat: 'builtin' },
  { name: 'len()', desc: '返回对象的长度（元素个数）', cat: 'builtin' },
  { name: 'list()', desc: '创建列表 — 有序可变集合', cat: 'builtin' },
  { name: 'locals()', desc: '返回局部符号表字典', cat: 'builtin' },
  { name: 'map()', desc: '对可迭代对象每个元素应用函数', cat: 'builtin' },
  { name: 'max()', desc: '返回最大值', cat: 'builtin' },
  { name: 'memoryview()', desc: '创建内存视图对象', cat: 'builtin' },
  { name: 'min()', desc: '返回最小值', cat: 'builtin' },
  { name: 'next()', desc: '从迭代器获取下一个元素', cat: 'builtin' },
  { name: 'object()', desc: '创建基类对象 — 所有类的根', cat: 'builtin' },
  { name: 'oct()', desc: '将整数转换为八进制字符串', cat: 'builtin' },
  { name: 'open()', desc: '打开文件 — 返回文件对象', cat: 'builtin' },
  { name: 'ord()', desc: '返回字符的 Unicode 码位', cat: 'builtin' },
  { name: 'pow()', desc: '返回幂运算结果 (x**y)', cat: 'builtin' },
  { name: 'print()', desc: '打印输出到控制台', cat: 'builtin' },
  { name: 'property()', desc: '创建托管属性（getter/setter）', cat: 'builtin' },
  { name: 'range()', desc: '生成整数序列 — 常用于循环', cat: 'builtin' },
  { name: 'repr()', desc: '返回对象的"官方"字符串表示', cat: 'builtin' },
  { name: 'reversed()', desc: '返回反向迭代器', cat: 'builtin' },
  { name: 'round()', desc: '四舍五入到指定小数位', cat: 'builtin' },
  { name: 'set()', desc: '创建集合 — 无序不重复元素', cat: 'builtin' },
  { name: 'setattr()', desc: '设置对象的属性值', cat: 'builtin' },
  { name: 'slice()', desc: '创建切片对象 — 用于高级索引', cat: 'builtin' },
  { name: 'sorted()', desc: '返回排序后的新列表', cat: 'builtin' },
  { name: 'staticmethod()', desc: '将方法转换为静态方法', cat: 'builtin' },
  { name: 'str()', desc: '将值转换为字符串', cat: 'builtin' },
  { name: 'sum()', desc: '返回可迭代对象元素之和', cat: 'builtin' },
  { name: 'super()', desc: '调用父类方法', cat: 'builtin' },
  { name: 'tuple()', desc: '创建元组 — 有序不可变集合', cat: 'builtin' },
  { name: 'type()', desc: '返回对象的类型 / 动态创建类', cat: 'builtin' },
  { name: 'vars()', desc: '返回对象的 __dict__ 属性', cat: 'builtin' },
  { name: 'zip()', desc: '将多个可迭代对象配对压缩', cat: 'builtin' },
];

for (const bi of PY_BUILTINS) {
  result.py.push({
    language: 'py',
    name: bi.name,
    category: bi.cat,
    parent: null,
    description: bi.desc,
    mdn_url: `https://docs.python.org/zh-cn/3/library/functions.html#${bi.name.replace('()', '')}`
  });
}

// ── 9. Stats ──────────────────────────────────────────────────────────

const stats = {
  js: result.js.length,
  css: result.css.length,
  html: result.html.length,
  py: result.py.length,
  total: result.js.length + result.css.length + result.html.length + result.py.length,
  generatedAt: new Date().toISOString(),
  sources: ['@mdn/browser-compat-data', 'mdn-data', 'Python keyword.kwlist + builtins']
};

// ── 10. Write ─────────────────────────────────────────────────────────

const output = { stats, ...result };
fs.writeFileSync(OUTPUT, JSON.stringify(output, null, 2), 'utf-8');
console.log(`\n[Done] wordbank-skeleton.json written to ${OUTPUT}`);
console.log(`  JS:    ${stats.js} entries`);
console.log(`  CSS:   ${stats.css} entries`);
console.log(`  HTML:  ${stats.html} entries`);
console.log(`  PY:    ${stats.py} entries`);
console.log(`  Total: ${stats.total} entries\n`);

// ── 11. Category breakdown ────────────────────────────────────────────
for (const lang of ['js', 'css', 'html', 'py']) {
  const cats = {};
  for (const e of result[lang]) {
    cats[e.category] = (cats[e.category] || 0) + 1;
  }
  console.log(`  ${lang} categories:`, JSON.stringify(cats));
}
