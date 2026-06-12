// Dump all JS standard built-in APIs to JSON whitelist
// Run: node scripts/dump-js-api.js
const fs = require('fs');
const path = require('path');
const apis = new Set();

// Built-in objects with their static + prototype methods
const targets = [
  'Array','String','Object','Number','Math','Date','RegExp','Promise',
  'Map','Set','WeakMap','WeakSet','Symbol','Reflect','JSON',
  'Intl','ArrayBuffer','DataView','BigInt','Boolean',
  'Function','Error','Proxy',
  'Int8Array','Uint8Array','Uint8ClampedArray','Int16Array','Uint16Array',
  'Int32Array','Uint32Array','Float32Array','Float64Array',
  'BigInt64Array','BigUint64Array'
];

targets.forEach(name => {
  const obj = globalThis[name];
  if (!obj) return;
  // Static methods
  Object.getOwnPropertyNames(obj).forEach(k => {
    try {
      if (typeof obj[k] === 'function') apis.add(name + '.' + k);
    } catch (e) { /* skip getters that throw */ }
  });
  // Prototype methods (omit constructor)
  if (obj.prototype) {
    Object.getOwnPropertyNames(obj.prototype).forEach(k => {
      if (k === 'constructor') return;
      try {
        if (typeof obj.prototype[k] === 'function') apis.add('.' + k);
      } catch (e) { /* getter that throws on wrong receiver, skip */ }
    });
  }
});

// Global functions (parseInt, isNaN, etc.)
const globals = [
  'eval','isFinite','isNaN','parseFloat','parseInt',
  'decodeURI','decodeURIComponent','encodeURI','encodeURIComponent',
  'escape','unescape'
];
globals.forEach(g => {
  if (typeof globalThis[g] === 'function') apis.add(g);
});

// Web APIs (browser-side, not in Node — add manually)
const web = [
  'fetch',
  'querySelector','querySelectorAll','getElementById','getElementsByClassName','getElementsByTagName',
  'addEventListener','removeEventListener','dispatchEvent',
  'setTimeout','setInterval','clearTimeout','clearInterval',
  'console.log','console.error','console.warn','console.table','console.info','console.debug',
  'JSON.parse','JSON.stringify',
  'localStorage.getItem','localStorage.setItem','localStorage.removeItem','localStorage.clear',
  'sessionStorage.getItem','sessionStorage.setItem',
  'classList.add','classList.remove','classList.toggle','classList.contains',
  'dataset',
  'getAttribute','setAttribute','removeAttribute','hasAttribute',
  'appendChild','removeChild','insertBefore','replaceChild',
  'createElement','createElementNS','createTextNode','createDocumentFragment',
  'textContent','innerHTML','innerText','outerHTML',
  'requestAnimationFrame','cancelAnimationFrame',
  'atob','btoa',
  'alert','confirm','prompt',
  'postMessage',
  'history.pushState','history.replaceState','history.back','history.forward',
  'location.reload','location.replace','location.assign',
  'matchMedia',
  'getComputedStyle',
  'getBoundingClientRect',
  'scrollTo','scrollBy','scrollIntoView',
  'focus','blur','click',
  'preventDefault','stopPropagation','stopImmediatePropagation',
  'closest','matches',
  'MutationObserver','IntersectionObserver','ResizeObserver',
  'Blob','File','FileReader','FormData','URLSearchParams','Headers','Request','Response',
  'atob','btoa',
  'crypto.randomUUID','crypto.getRandomValues',
  // Node.js
  'require','module.exports',
  'process.cwd','process.env','process.argv',
  'path.join','path.resolve','path.basename','path.dirname','path.extname',
  'fs.readFileSync','fs.writeFileSync','fs.existsSync','fs.mkdirSync','fs.readdirSync',
  'Buffer.from','Buffer.alloc',
  'setImmediate','clearImmediate','nextTick',
  // DOM Events
  'Event','CustomEvent','MouseEvent','KeyboardEvent','InputEvent','FocusEvent',
  // CSSOM
  'CSSStyleDeclaration',
];

web.forEach(w => {
  // Only keep method-style entries (containing . or ())
  apis.add(w);
});

// Remove entries that contain internal-only names
const filtered = [...apis].filter(name => {
  // Filter out internal/private symbols
  if (name.includes('Symbol(')) return false;
  if (name.startsWith('.')) {
    // Keep common prototype methods
    const common = ['.map','.filter','.reduce','.forEach','.find','.push','.pop','.slice',
      '.split','.join','.replace','.trim','.toUpperCase','.toLowerCase','.toString','.valueOf'];
    // Also keep all 2-char+ prototype methods (they're standard)
    return name.length > 2;
  }
  return true;
});

const sorted = filtered.sort();
fs.writeFileSync(path.join(__dirname, '../src/renderer/shared/js-std-api.json'), JSON.stringify(sorted, null, 2));
console.log(`Generated ${sorted.length} JS standard API entries → src/renderer/shared/js-std-api.json`);
