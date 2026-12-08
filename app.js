(() => {
'use strict';

/* ---------- storage ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem('lsn.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('lsn.' + k, JSON.stringify(v)); } catch {} }
};
const defaultBank = () => {
  const b = {};
  for (const g in DEFAULT_WORDS) b[g] = DEFAULT_WORDS[g].map(([w, d, o, s, p]) => ({ w, d, o, s, p: p || '' }));
  return b;
};
// Compare spellings ignoring case and accent marks, so "pinata" matches "pi\u00f1ata".
const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
let bank = store.get('bank', null) || defaultBank();
let progress = store.get('progress', {});
let settings = Object.assign({ pin: '1234', pinChanged: false, mute: false, voice: '', wordsVersion: 0 }, store.get('settings', {}));
const saveBank = () => store.set('bank', bank);
const saveProgress = () => store.set('progress', progress);
const saveSettings = () => store.set('settings', settings);
// When words.js has a newer WORDS_VERSION, add any new built-in words to a bank
// this device already saved. Existing words and parent edits stay as they are.
(function mergeBuiltIn() {
  const ver = window.WORDS_VERSION || 1;
  if (settings.wordsVersion === ver) return;
  if (store.get('bank', null)) {
    const d = defaultBank();
    for (const g in d) {
      bank[g] = bank[g] || [];
      d[g].forEach(it => { if (!bank[g].some(x => norm(x.w) === norm(it.w))) bank[g].push(it); });
    }
    saveBank();
  }
  settings.wordsVersion = ver;
  saveSettings();
})();
const pkey = (g, w) => g + '|' + w.toLowerCase();
const grades = () => Object.keys(bank).map(Number).sort((a, b) => a - b);

/* ---------- helpers ---------- */
const app = document.getElementById('app');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const mask = (text, word) => text.replace(new RegExp('\\b' + reEsc(word) + '\\w*', 'gi'), '_____');
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/* ---------- speech ---------- */
const canSpeak = 'speechSynthesis' in window;
let voices = [];
function loadVoices() { if (canSpeak) voices = speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang)); }
if (canSpeak) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
let keepUtterance = null; // iOS can drop an utterance that nothing references
function pickVoice() {
  return voices.find(x => x.voiceURI === settings.voice)
    || voices.find(x => /^en[-_]US$/i.test(x.lang) && x.localService)
    || voices.find(x => /^en[-_]US$/i.test(x.lang))
    || voices[0];
}
function speak(text, slow) {
  if (!canSpeak || !text) return;
  const synth = speechSynthesis;
  const u = new SpeechSynthesisUtterance(text);
  const v = pickVoice();
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-US';
  u.rate = slow ? 0.45 : 0.9;
  u.volume = 1;
  keepUtterance = u;
  u.onend = u.onerror = () => { if (keepUtterance === u) keepUtterance = null; };
  const busy = synth.speaking || synth.pending;
  if (busy) synth.cancel();
  // iOS ignores speak() called in the same tick as cancel().
  const go = () => { try { synth.resume(); synth.speak(u); } catch {} };
  if (busy) setTimeout(go, 80); else go();
}

/* iOS only allows audio after a touch, and the silent switch mutes Web Audio
   unless an audio element has played. Do both on the first touch. */
let unlocked = false;
function unlockAudio() {
  if (unlocked) return;
  unlocked = true;
  try {
    const a = new Audio('data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=');
    a.play().catch(() => {});
  } catch {}
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
  } catch {}
  if (canSpeak) {
    try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch {}
  }
}
['touchend', 'click'].forEach(ev => document.addEventListener(ev, unlockAudio, { capture: true, passive: true }));

/* ---------- sound effects ---------- */
let actx;
function tone(freqs, dur = 0.14) {
  if (settings.mute) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    freqs.forEach((f, i) => {
      const t = actx.currentTime + i * dur;
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.15, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(actx.destination);
      o.start(t); o.stop(t + dur);
    });
  } catch {}
}
const sndGood = () => tone([523, 659, 784]);
const sndBad = () => tone([220, 175], 0.18);

/* ---------- round logic ---------- */
let S = null; // practice state

function pickRound(grade) {
  const list = bank[grade] || [];
  const rank = it => { const p = progress[pkey(grade, it.w)]; if (!p || !p.a) return 1; return p.m ? 2 : 0; };
  return list.map(it => ({ it, r: rank(it) + Math.random() * 0.99 }))
    .sort((a, b) => a.r - b.r).slice(0, 10).map(x => x.it);
}
function startRound(grade) {
  const words = pickRound(grade);
  if (!words.length) { alert('This grade has no words yet.'); return; }
  S = { grade, words, i: 0, results: [], tries: 0, typed: '', phase: 'spell', info: null, msg: '', msgCls: '' };
  viewPractice(true);
}
const cur = () => S.words[S.i];
function prog(it) { const k = pkey(S.grade, it.w); return progress[k] || (progress[k] = { a: 0, m: false, x: 0 }); }

function submit() {
  if (!S || !S.typed) return;
  const it = cur();
  const ok = norm(S.typed.trim()) === norm(it.w);
  if (S.phase === 'spell') {
    const p = prog(it);
    if (ok) {
      p.a++; p.m = true; saveProgress(); sndGood();
      S.results.push({ w: it.w, ok: true, tries: S.tries + 1 });
      S.phase = 'done'; S.msg = 'Correct! Nice spelling.'; S.msgCls = 'good';
    } else {
      p.x++; S.tries++; sndBad();
      if (S.tries >= 3) {
        p.a++; p.m = false; saveProgress();
        S.results.push({ w: it.w, ok: false, tries: 3 });
        S.phase = 'reveal'; S.msg = 'Here is the correct spelling. Type it once to keep going.'; S.msgCls = 'bad';
        setTimeout(() => speak(it.p || it.w), 300);
      } else {
        saveProgress();
        const left = 3 - S.tries;
        S.msg = `Not quite. ${left} ${left === 1 ? 'try' : 'tries'} left.`; S.msgCls = 'bad';
        setTimeout(() => speak(it.p || it.w), 300);
      }
      S.typed = ''; viewPractice(false, true); return;
    }
  } else if (S.phase === 'reveal') {
    if (ok) { sndGood(); S.phase = 'done'; S.msg = 'Good. Keep that spelling in mind.'; S.msgCls = 'good'; }
    else { sndBad(); S.typed = ''; S.msg = 'Look at the word above and try again.'; S.msgCls = 'bad'; viewPractice(false, true); return; }
  }
  viewPractice();
}
function next() {
  S.i++; S.tries = 0; S.typed = ''; S.phase = 'spell'; S.info = null; S.msg = ''; S.msgCls = '';
  if (S.i >= S.words.length) return viewSummary();
  viewPractice(true);
}

/* ---------- views ---------- */
let parentGrade = null;
let lastShake = false;

function viewHome() {
  S = null;
  const cards = grades().map(g => {
    const list = bank[g];
    const mastered = list.filter(it => (progress[pkey(g, it.w)] || {}).m).length;
    const pct = list.length ? Math.round(mastered / list.length * 100) : 0;
    return `<div class="card grade"><h2>Grade ${g}</h2>
      <p class="sub">${mastered} of ${list.length} words mastered</p>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <button class="primary" data-act="start" data-g="${g}"${list.length ? '' : ' disabled'}>Start practice</button></div>`;
  }).join('');
  app.innerHTML = `<div class="screen">
    <div><h1>Liam's Spelling Notebook</h1><p class="sub">Pick a grade. Each round has 10 words.</p></div>
    <div class="grades">${cards}</div>
    <div class="footer"><button data-act="settings">Sound and voice</button><button data-act="parent">Parent area</button></div>
  </div>`;
}

function viewPractice(speakNow, shake) {
  const it = cur();
  const dots = [0, 1, 2].map(i => `<span class="dot${i < S.tries ? ' used' : ''}"></span>`).join('');
  let info;
  if (S.info) {
    const btn = S.info.kind === 'sent' ? 'Hear sentence' : 'Hear it again';
    info = `<div class="info">${esc(S.info.shown)}<div class="row"><button data-act="sayinfo">${btn}</button></div></div>`;
  } else info = `<div class="info empty">Tap Definition, Word origin, or Sentence if you need help. It does not cost a try.${S.i === 0 ? '<br><strong>No sound? Turn off silent mode and turn up the volume.</strong>' : ''}</div>`;
  const reveal = S.phase === 'reveal' ? `<div class="reveal">${esc(it.w)}</div>` : '';
  const lastWord = S.i === S.words.length - 1;
  const bottom = S.phase === 'done'
    ? `<div class="nextbar"><button class="good" data-act="next">${lastWord ? 'Finish round' : 'Next word'}</button></div>`
    : keyboard();
  app.innerHTML = `<div class="screen">
    <div class="topbar"><button class="ghost" data-act="home">Home</button>
      <strong>Grade ${S.grade}: word ${S.i + 1} of ${S.words.length}</strong><div class="dots" title="Mistakes">${dots}</div></div>
    <div class="row"><button class="primary" data-act="say">Hear word</button><button data-act="slow">Hear slowly</button>
      <span class="grow"></span>
      <button data-act="def">Definition</button><button data-act="orig">Word origin</button><button data-act="sent">Sentence</button></div>
    ${info}
    ${reveal}
    <div class="line${shake ? ' shake' : ''}" aria-label="Your spelling">${esc(S.typed)}${S.phase === 'done' ? '' : '<span class="caret"></span>'}</div>
    <div class="msg ${S.msgCls}">${esc(S.msg)}</div>
  </div>${bottom}`;
  if (speakNow) speak(it.p || it.w);
}
function keyboard() {
  const rows = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
  const k = r => [...r].map(c => `<button data-act="key" data-k="${c}">${c}</button>`).join('');
  return `<div class="kb">
    <div class="kbrow">${k(rows[0])}</div>
    <div class="kbrow">${k(rows[1])}</div>
    <div class="kbrow">${k(rows[2])}<button class="wide" data-act="back">Delete</button></div>
    <div class="kbrow"><button class="primary check" data-act="submit">Check</button></div></div>`;
}

function viewSummary() {
  const good = S.results.filter(r => r.ok).length;
  const rows = S.results.map(r => `<div class="r"><span>${esc(r.w)}</span><span class="${r.ok ? 'ok' : 'no'}">${r.ok ? 'Correct' : 'Missed'}</span></div>`).join('');
  app.innerHTML = `<div class="screen">
    <h1>Round complete</h1>
    <p class="sub">You spelled ${good} of ${S.results.length} correctly. Missed words will come back in later rounds.</p>
    <div class="card sum">${rows}</div>
    <div class="row"><button class="primary" data-act="start" data-g="${S.grade}">Another round</button><button data-act="home">Home</button></div>
  </div>`;
}

function viewSettings() {
  const opts = ['<option value="">Default voice</option>'].concat(voices.map(v =>
    `<option value="${esc(v.voiceURI)}"${v.voiceURI === settings.voice ? ' selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`)).join('');
  app.innerHTML = `<div class="screen">
    <h1>Sound and voice</h1>
    <div class="card">
      <label><input type="checkbox" id="snd"${settings.mute ? '' : ' checked'}> Sound effects</label>
      <label>Voice for reading words
        <select id="voice">${opts}</select></label>
      <div class="row" style="margin-top:12px"><button data-act="testvoice">Test voice</button><button data-act="testslow">Test slow</button></div>
      ${canSpeak ? `<p class="sub">English voices found on this device: ${voices.length}.</p>` : '<p class="no">This browser cannot read words aloud.</p>'}
      <p class="sub">No sound? Check that the iPad volume is up and the silent switch or Control Center mute is off.</p>
    </div>
    <div class="row"><button class="primary" data-act="home">Done</button></div>
  </div>`;
  document.getElementById('snd').onchange = e => { settings.mute = !e.target.checked; saveSettings(); };
  document.getElementById('voice').onchange = e => { settings.voice = e.target.value; saveSettings(); };
}

function viewPinGate(err) {
  app.innerHTML = `<div class="screen">
    <h1>Parent area</h1>
    <div class="card"><label>Enter your 4-digit PIN
      <input id="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off"></label>
      ${err ? '<p class="no">That PIN is not correct.</p>' : ''}
      <div class="row" style="margin-top:12px"><button class="primary" data-act="pinok">Open</button><button data-act="home">Back</button></div></div>
  </div>`;
  const el = document.getElementById('pin'); el.focus();
  el.onkeydown = e => { if (e.key === 'Enter') actions.pinok(); };
}

function viewParent(msg) {
  if (!settings.pinChanged) {
    app.innerHTML = `<div class="screen"><h1>Set your PIN</h1>
      <div class="note">First visit. Replace the default PIN (1234) with a new 4-digit PIN.</div>
      <div class="card"><label>New PIN<input id="np" type="password" inputmode="numeric" maxlength="4" autocomplete="off"></label>
      <label>Type it again<input id="np2" type="password" inputmode="numeric" maxlength="4" autocomplete="off"></label>
      <p class="no" id="perr"></p>
      <div class="row"><button class="primary" data-act="savepin">Save PIN</button><button data-act="home">Cancel</button></div></div></div>`;
    return;
  }
  const gs = grades();
  if (parentGrade == null || !gs.includes(parentGrade)) parentGrade = gs[0];
  const tabs = gs.map(g => `<button class="${g === parentGrade ? 'on' : ''}" data-act="pgrade" data-g="${g}">Grade ${g}</button>`).join('') +
    `<button data-act="addgrade">Add grade</button>`;
  const list = (bank[parentGrade] || []).map((it, i) =>
    `<div class="item"><span class="w">${esc(it.w)}</span><span class="d">${esc(it.d)}</span>
      <button data-act="edit" data-i="${i}">Edit</button><button class="danger" data-act="del" data-i="${i}">Delete</button></div>`).join('');
  app.innerHTML = `<div class="screen">
    <div class="topbar"><h1>Parent area</h1><button class="primary" data-act="home">Done</button></div>
    ${msg ? `<div class="note">${esc(msg)}</div>` : ''}
    <div class="tabs">${tabs}</div>
    <div class="row"><button class="primary" data-act="add">Add word to grade ${parentGrade}</button>
      <span class="grow"></span><span class="sub">${(bank[parentGrade] || []).length} words</span></div>
    <div class="list">${list || '<p class="sub">No words in this grade yet.</p>'}</div>
    <div class="card"><h2>Files</h2>
      <p>Word lists use CSV: grade, word, definition, origin, sentence, respelling. Importing replaces entries with the same grade and word, and adds the rest.</p>
      <div class="row"><button data-act="expcsv">Export words (CSV)</button><button data-act="impcsv">Import words (CSV)</button></div>
      <p style="margin-top:14px">Progress backup uses a JSON file, to move progress between devices.</p>
      <div class="row"><button data-act="expprog">Export progress</button><button data-act="impprog">Import progress</button></div>
      <p style="margin-top:14px">Other</p>
      <div class="row"><button data-act="chpin">Change PIN</button><button data-act="resetprog" class="danger">Reset progress</button><button data-act="resetbank" class="danger">Restore built-in words</button></div>
    </div>
    <input id="file" type="file" hidden>
  </div>`;
}

function viewEdit(i) {
  const it = i == null ? { w: '', d: '', o: '', s: '', p: '' } : bank[parentGrade][i];
  app.innerHTML = `<div class="screen">
    <h1>${i == null ? 'Add word' : 'Edit word'} (grade ${parentGrade})</h1>
    <div class="card">
      <label>Word<input type="text" id="f-w" value="${esc(it.w)}" autocapitalize="none" autocomplete="off" spellcheck="false"></label>
      <label>Definition<textarea id="f-d">${esc(it.d)}</textarea></label>
      <label>Word origin<textarea id="f-o">${esc(it.o)}</textarea></label>
      <label>Sentence (must contain the word)<textarea id="f-s">${esc(it.s)}</textarea></label>
      <label>Respelling for the voice (optional, for words it mispronounces)<input type="text" id="f-p" value="${esc(it.p || '')}" autocomplete="off" spellcheck="false"></label>
      <p class="no" id="ferr"></p>
      <div class="row"><button class="primary" data-act="saveword" data-i="${i == null ? '' : i}">Save</button><button data-act="parentback">Cancel</button></div>
    </div></div>`;
}

/* ---------- CSV ---------- */
function parseCSV(t) {
  const rows = []; let r = [], f = '', q = false;
  t = t.replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { r.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; r.push(f); f = ''; if (r.some(x => x.trim())) rows.push(r); r = []; }
    else f += c;
  }
  r.push(f); if (r.some(x => x.trim())) rows.push(r);
  return rows;
}
const q = s => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"';
function toCSV() {
  const lines = ['grade,word,definition,origin,sentence,respelling'];
  grades().forEach(g => bank[g].forEach(it => lines.push([g, q(it.w), q(it.d), q(it.o), q(it.s), q(it.p)].join(','))));
  return lines.join('\r\n');
}
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
}
function pickFile(accept, handler) {
  const f = document.getElementById('file'); f.accept = accept; f.value = '';
  f.onchange = () => { const file = f.files[0]; if (!file) return; const rd = new FileReader(); rd.onload = () => handler(String(rd.result)); rd.readAsText(file); };
  f.click();
}
function importCSV(text) {
  let rows = parseCSV(text);
  if (rows.length && /^grade$/i.test(rows[0][0].trim())) rows.shift();
  let added = 0, replaced = 0, skipped = 0;
  rows.forEach(r => {
    const g = parseInt(r[0], 10), w = (r[1] || '').trim();
    if (!g || g < 1 || g > 12 || !/^\p{L}+$/u.test(w)) { skipped++; return; }
    const item = { w, d: (r[2] || '').trim(), o: (r[3] || '').trim(), s: (r[4] || '').trim(), p: (r[5] || '').trim() };
    bank[g] = bank[g] || [];
    const idx = bank[g].findIndex(x => norm(x.w) === norm(w));
    if (idx >= 0) { bank[g][idx] = item; replaced++; } else { bank[g].push(item); added++; }
  });
  saveBank();
  viewParent(`Imported: ${added} added, ${replaced} replaced, ${skipped} skipped.`);
}

/* ---------- actions ---------- */
const actions = {
  home: viewHome,
  start: b => startRound(Number(b.dataset.g)),
  settings: viewSettings,
  parent: () => viewPinGate(false),
  pinok() { const v = document.getElementById('pin').value; if (v === settings.pin) viewParent(); else viewPinGate(true); },
  savepin() {
    const a = document.getElementById('np').value, b = document.getElementById('np2').value, e = document.getElementById('perr');
    if (!/^\d{4}$/.test(a)) { e.textContent = 'Use exactly 4 digits.'; return; }
    if (a !== b) { e.textContent = 'The two PINs do not match.'; return; }
    settings.pin = a; settings.pinChanged = true; saveSettings(); viewParent('PIN saved.');
  },
  chpin() { settings.pinChanged = false; viewParent(); },
  testvoice: () => speak('The quick brown fox jumps over the lazy dog.'),
  testslow: () => speak('The quick brown fox jumps over the lazy dog.', true),
  say: () => speak(cur().p || cur().w),
  slow: () => speak(cur().p || cur().w, true),
  def: () => { const it = cur(); S.info = { kind: 'def', shown: mask(it.d, it.w), raw: it.d }; viewPractice(); speak(it.d); },
  orig: () => { const it = cur(); S.info = { kind: 'orig', shown: mask(it.o, it.w), raw: it.o }; viewPractice(); speak(it.o); },
  sent: () => { const it = cur(); S.info = { kind: 'sent', shown: mask(it.s, it.w), raw: it.s }; viewPractice(); speak(it.s); },
  sayinfo: () => S.info && speak(S.info.raw),
  key(b) { if (S.typed.length < 30) { S.typed += b.dataset.k; refreshLine(); } },
  back() { S.typed = S.typed.slice(0, -1); refreshLine(); },
  submit,
  next,
  pgrade(b) { parentGrade = Number(b.dataset.g); viewParent(); },
  addgrade() {
    const v = prompt('New grade number (1 to 12):');
    const g = parseInt(v, 10);
    if (!g || g < 1 || g > 12) return;
    bank[g] = bank[g] || []; saveBank(); parentGrade = g; viewParent();
  },
  add: () => viewEdit(null),
  edit: b => viewEdit(Number(b.dataset.i)),
  del(b) {
    const i = Number(b.dataset.i), it = bank[parentGrade][i];
    if (confirm(`Delete "${it.w}"?`)) { bank[parentGrade].splice(i, 1); saveBank(); viewParent(); }
  },
  parentback: () => viewParent(),
  saveword(b) {
    const v = id => document.getElementById(id).value.trim();
    const e = document.getElementById('ferr');
    const item = { w: v('f-w'), d: v('f-d'), o: v('f-o'), s: v('f-s'), p: v('f-p') };
    if (!/^\p{L}+$/u.test(item.w)) { e.textContent = 'The word must use letters only.'; return; }
    if (!item.d || !item.o || !item.s) { e.textContent = 'Fill in the definition, origin, and sentence.'; return; }
    if (!new RegExp(reEsc(item.w), 'i').test(item.s)) { e.textContent = 'The sentence must contain the word.'; return; }
    const list = bank[parentGrade];
    const i = b.dataset.i === '' ? -1 : Number(b.dataset.i);
    const dup = list.findIndex((x, n) => n !== i && norm(x.w) === norm(item.w));
    if (dup >= 0) { e.textContent = 'That word is already in this grade.'; return; }
    if (i >= 0) list[i] = item; else list.push(item);
    saveBank(); viewParent('Word saved.');
  },
  expcsv: () => download('liams-spelling-words.csv', toCSV(), 'text/csv'),
  impcsv: () => pickFile('.csv,text/csv', importCSV),
  expprog: () => download('liams-spelling-progress.json', JSON.stringify({ progress, exported: new Date().toISOString() }, null, 2), 'application/json'),
  impprog: () => pickFile('.json,application/json', t => {
    try { const d = JSON.parse(t); if (!d.progress || typeof d.progress !== 'object') throw 0; progress = d.progress; saveProgress(); viewParent('Progress imported.'); }
    catch { viewParent('That file is not a progress backup.'); }
  }),
  resetprog() { if (confirm('Erase all progress on this device?')) { progress = {}; saveProgress(); viewParent('Progress reset.'); } },
  resetbank() { if (confirm('Replace all words with the built-in list? Your edits will be lost.')) { bank = defaultBank(); saveBank(); viewParent('Built-in words restored.'); } }
};

function refreshLine() {
  const el = document.querySelector('.line');
  if (el) el.innerHTML = esc(S.typed) + '<span class="caret"></span>';
}

app.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const fn = actions[b.dataset.act];
  if (fn) fn(b);
});

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

viewHome();
})();
