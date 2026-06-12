const wb = require('../src/renderer/shared/wordbank-skeleton.json');

console.log('=== JS remaining (not filled) ===');
const jsRemain = wb.js.filter(i => !i.definition);
console.log('Total remaining:', jsRemain.length);

const jsByParent = {};
jsRemain.forEach(i => {
  const p = i.parent || '(keyword/builtin)';
  if (!jsByParent[p]) jsByParent[p] = [];
  jsByParent[p].push(i.name);
});
for (const [p, names] of Object.entries(jsByParent)) {
  console.log('  ' + p + ': ' + names.length + ' items');
}

console.log('\n=== CSS remaining ===');
const cssRemain = wb.css.filter(i => !i.definition);
console.log('Total remaining:', cssRemain.length);
console.log('Sample:', cssRemain.slice(0, 30).map(i => i.name).join(', '));

console.log('\n=== HTML remaining ===');
const htmlRemain = wb.html.filter(i => !i.definition);
console.log('Total remaining:', htmlRemain.length);
console.log('Names:', htmlRemain.map(i => i.name).join(', '));

console.log('\n=== PY remaining ===');
const pyRemain = wb.py.filter(i => !i.definition);
console.log('Total remaining:', pyRemain.length);
console.log('Keywords:', pyRemain.filter(i => i.category === 'keyword').map(i => i.name).join(', '));
console.log('Builtins:', pyRemain.filter(i => i.category === 'builtin').map(i => i.name).join(', '));
