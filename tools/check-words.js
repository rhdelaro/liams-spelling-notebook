// Checks words.js: duplicates, sentence contains the word, definition does not leak it.
// Run: node tools/check-words.js
global.window = {};
eval(require('fs').readFileSync(require('path').join(__dirname, '..', 'words.js'), 'utf8'));
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
let problems = 0;
for (const g in window.DEFAULT_WORDS) {
  const a = window.DEFAULT_WORDS[g];
  const seen = new Set();
  console.log('grade', g, a.length, 'words');
  a.forEach(([w, d, o, s]) => {
    const k = norm(w);
    if (seen.has(k)) { console.log('DUPLICATE', g, w); problems++; }
    seen.add(k);
    if (!new RegExp('\\b' + w + '\\w*', 'i').test(s)) { console.log('SENTENCE MISSING WORD', g, w); problems++; }
    const stem = w.length > 6 ? w.slice(0, w.length - 2) : w;
    if (new RegExp(stem, 'i').test(d)) { console.log('DEFINITION LEAKS WORD', g, w, '|', d); problems++; }
    if (!d || !o || !s) { console.log('EMPTY FIELD', g, w); problems++; }
  });
}
console.log('WORDS_VERSION', window.WORDS_VERSION, 'problems', problems);
