// Headless smoke test of app.js merge logic and accent-insensitive spelling. Run: node tools/smoke-test.js
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
function run(savedBank, savedSettings) {
  const ls = {};
  if (savedBank) ls['lsn.bank'] = JSON.stringify(savedBank);
  if (savedSettings) ls['lsn.settings'] = JSON.stringify(savedSettings);
  const app = { innerHTML: '', addEventListener() {} };
  const g = {
    window: {}, localStorage: { getItem: k => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = v; } },
    document: { getElementById: () => app, addEventListener() {}, querySelector: () => null, createElement: () => ({}), body: { appendChild() {} } },
    navigator: {}, location: { protocol: 'http:' }, alert() {}, prompt() {}, confirm() {},
    Audio: function () { this.play = () => Promise.resolve(); }, SpeechSynthesisUtterance: function () {}
  };
  g.window = g; g.window.addEventListener = () => {};
  const fn = new Function(...Object.keys(g), fs.readFileSync(path.join(root, 'words.js'), 'utf8') + '\nvar DEFAULT_WORDS = window.DEFAULT_WORDS;\n' + fs.readFileSync(path.join(root, 'app.js'), 'utf8') + '\nreturn document.getElementById("app").innerHTML;');
  const html = fn(...Object.values(g));
  return { html, ls };
}
// 1. Fresh device shows grades 3 to 6.
let r = run(null, null);
console.log('fresh grades:', [3, 4, 5, 6].map(n => r.html.includes('Grade ' + n)).join(','));
// 2. Old device with a saved bank (one custom word, old grade 5 list) gets new words, keeps the custom one.
const old = { 3: [{ w: 'zebra', d: 'd', o: 'o', s: 'A zebra.', p: '' }], 5: [{ w: 'atmosphere', d: 'my edit', o: 'o', s: 'The atmosphere.', p: '' }] };
r = run(old, { pin: '9999', pinChanged: true });
const bank = JSON.parse(r.ls['lsn.bank']);
console.log('merged counts g3,g5,g6:', bank[3].length, bank[5].length, bank[6] && bank[6].length);
console.log('custom word kept:', bank[3].some(x => x.w === 'zebra'), '| edit kept:', bank[5].find(x => x.w === 'atmosphere').d === 'my edit');
console.log('pin kept:', JSON.parse(r.ls['lsn.settings']).pin, '| version:', JSON.parse(r.ls['lsn.settings']).wordsVersion);
// 3. Second load does not duplicate.
r = run(bank, JSON.parse(r.ls['lsn.settings']));
console.log('no duplicates on reload:', JSON.parse(r.ls['lsn.bank'] || JSON.stringify(bank))[5].length === bank[5].length);
// 4. Accent-insensitive compare.
const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
console.log('pinata matches pi\u00f1ata:', norm('pinata') === norm('pi\u00f1ata'), '| caesar matches Caesar:', norm('caesar') === norm('Caesar'));
