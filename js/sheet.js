// 稿件窗格：带高亮的编辑器 + 选中文字后的 AI 操作
// Manuscript pane: highlighted editor plus AI actions on a selection

import { h, t, on, emit, fill, toast, prefs } from './core.js';
import { S, doc, file, texFiles, bibFiles, setText, changed, saveCopy, secName } from './store.js';
import { commentStart, toFile, toDoc, lineOf } from './latex.js';
import { askItems, runner } from './ai.js';
import { queue, editCard, pending } from './edits.js';
import { brief, goalHint, styleHint } from './context.js';

let path = ''; let lines = []; let ta; let pre; let box; let fileSel; let secSel; let bar; let tray; let info; let work; let root;

// ---------- 高亮 ----------
const TOK = /(\\(?:section|subsection|subsubsection|chapter|paragraph|begin|end)\*?(?:\{[^}]*\})?)|(\\[A-Za-z]*(?:cite|ref|label)[A-Za-z]*\*?(?:\[[^\]]*\])?\{[^}]*\})|(\\[A-Za-z]+\*?|\\.)|(\$(?:\\.|[^$\\])*\$)|(\[TO ADD:[^\]]*\]|【待补[^】]*】)|([{}])/g;
function paintLine(s) {
  const out = []; const k = commentStart(s); const body = k < 0 ? s : s.slice(0, k); let last = 0; let m; TOK.lastIndex = 0;
  while ((m = TOK.exec(body))) { if (m.index > last) out.push(body.slice(last, m.index)); out.push(h('span.' + (m[1] ? 'k-sec' : m[2] ? 'k-ref' : m[3] ? 'k-cmd' : m[4] ? 'k-math' : m[5] ? 'k-gap' : 'k-br'), m[0])); last = m.index + m[0].length; }
  if (last < body.length) out.push(body.slice(last)); if (k >= 0) out.push(h('span.k-com', s.slice(k)));
  return h('div.ln', out.length ? out : '\u200b');
}
function paint() {
  const next = ta.value.split('\n'); let a = 0; while (a < next.length && a < lines.length && next[a] === lines[a]) a++;
  let b = 0; while (b < next.length - a && b < lines.length - a && next[next.length - 1 - b] === lines[lines.length - 1 - b]) b++;
  const oldEnd = lines.length - b; const ref = pre.children[oldEnd] || null; for (let i = oldEnd - 1; i >= a; i--) pre.children[i].remove();
  const frag = document.createDocumentFragment(); for (let i = a; i < next.length - b; i++) frag.append(paintLine(next[i])); pre.insertBefore(frag, ref); lines = next;
}
/** 左侧记号：红 = 还没处理的批注，蓝 = 等你决定的修改 */
function marks() {
  for (const el of pre.querySelectorAll('.m-note,.m-edit')) el.classList.remove('m-note', 'm-edit'); const f = file(path); if (!f) return;
  for (const c of S.p.comments) if (c.src === 'tex' && c.file === path && c.status === 'todo') pre.children[lineOf(f.text, c.pos) - 1]?.classList.add('m-note');
  for (const e of pending()) if (e.file === path) pre.children[lineOf(f.text, e.hint) - 1]?.classList.add('m-edit');
}

function load(p, keep) {
  const f = file(p); if (!f || f.kind !== 'text') return; const y = box.scrollTop; path = p; fileSel.value = p;
  ta.value = f.text; paint(); marks(); if (!keep) box.scrollTop = 0; else box.scrollTop = y; secs(); stat();
}
function secs() { const d = doc(); fill(secSel, h('option', { value: '' }, t('跳到章节…', 'Go to section…')), d.sections.map((s) => h('option', { value: s.index }, `${'　'.repeat(Math.max(0, s.level - 1))}${secName(s)}`))); }
function stat() { const n = changed().length; fill(info, t(`${doc().words.toLocaleString()} 词`, `${doc().words.toLocaleString()} words`), n ? h('strong', t(` · ${n} 个文件有改动`, ` · ${n} file${n > 1 ? 's' : ''} changed`)) : ''); }

function point(pos) { // 字符位置对应的像素位置
  let n = 0; let i = 0; while (i < lines.length - 1 && n + lines[i].length < pos) { n += lines[i].length + 1; i++; }
  const el = pre.children[i]; if (!el) return 0; let left = pos - n; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let nd;
  while ((nd = w.nextNode())) { if (left <= nd.length) { const r = document.createRange(); r.setStart(nd, Math.min(left, nd.length)); r.collapse(true); const b = r.getClientRects()[0]; return (b ? b.top : el.getBoundingClientRect().top) - pre.getBoundingClientRect().top; } left -= nd.length; }
  return el.offsetTop;
}
function jump({ file: p, from, to }) {
  emit('show-sheet'); if (p !== path) load(p);
  requestAnimationFrame(() => { ta.focus({ preventScroll: true }); ta.setSelectionRange(from, Math.max(from, to)); box.scrollTop = Math.max(0, point(from) - box.clientHeight * 0.3); pick(); });
}
export function insertAtCursor(text) {
  if (!S.p) return; const f = file(path); if (!f) return; const at = ta.selectionEnd ?? f.text.length; const pad = at && f.text[at - 1] !== '\n' && text.includes('\n') ? '\n\n' : '';
  setText(path, f.text.slice(0, at) + pad + text + f.text.slice(at), { from: 'insert' }); jump({ file: path, from: at + pad.length, to: at + pad.length + text.length });
}
export const selection = () => (ta && ta.selectionEnd > ta.selectionStart ? { text: ta.value.slice(ta.selectionStart, ta.selectionEnd), file: path, from: ta.selectionStart } : null);

// ---------- 选中后的操作 ----------
const ACTS = [
  ['polish', () => t('润色', 'Polish'), 'Improve clarity, grammar and flow. Keep the meaning, claims and strength exactly as they are.'],
  ['short', () => t('更短', 'Shorten'), 'Make it shorter without losing any information. Cut filler and repetition.'],
  ['formal', () => t('更正式', 'More formal'), 'Use a more formal academic register. Keep the meaning.'],
  ['split', () => t('拆长句', 'Split sentences'), 'Split long sentences into shorter ones. Keep the logic between them explicit.'],
  ['soften', () => t('说得更稳', 'Tone down claims'), 'Weaken overstated claims to what the text itself supports. Do not add evidence.'],
  ['logic', () => t('理顺逻辑', 'Fix the logic'), 'Reorder and connect the sentences so that each one follows from the previous one. Do not add new content.'],
];
function pick() {
  const s = selection(); const many = s && s.text.trim().length > 3; bar.hidden = !many; if (!many) return;
  fill(bar, h('span', t(`选中 ${s.text.length} 字符`, `${s.text.length} characters selected`)), ACTS.map(([id, name, how]) => h('button', { type: 'button', onclick: () => rewrite(name(), how) }, name())),
    h('button', { type: 'button', onclick: () => custom() }, t('自己提要求…', 'Your instruction…')), h('button', { type: 'button', onclick: () => emit('ask-selection', s) }, t('问 AI', 'Ask AI')));
}
function custom() {
  const inp = h('input', { type: 'text', placeholder: t('比如：把被动语态改成主动', 'For example: change passive voice to active'), 'aria-label': t('修改要求', 'Instruction') }); const go = () => { if (inp.value.trim()) rewrite(t('自定义修改', 'Custom edit'), inp.value.trim()); };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) go(); }); fill(bar, inp, h('button.main', { type: 'button', onclick: go }, t('修改', 'Rewrite')), h('button', { type: 'button', onclick: pick }, t('返回', 'Back'))); inp.focus();
}
async function rewrite(name, how) {
  const s = selection(); if (!s) return; if (s.text.length > 6000) { toast(t('一次最多选 6000 个字符', 'Select at most 6,000 characters at a time'), 'bad'); return; }
  const d = doc(); const at = toDoc(d.flat, s.file, s.from); const near = d.paras.filter((p) => p.to >= at - 900 && p.from <= at + s.text.length + 900);
  tray.hidden = false; const out = h('div.cards'); fill(tray, h('header', h('strong', name), h('button.icon', { type: 'button', 'aria-label': t('收起', 'Close'), onclick: () => { work.stop(); tray.hidden = true; } }, '×')), out); const st = h('div'); out.append(st); work = runner(st);
  const items = await work.run(t('AI 正在改这一段…', 'The AI is rewriting this passage…'), ({ signal }) => askItems('r', {
    task: name, signal, system: `Task: rewrite the selected passage. ${how}${goalHint(near)}${styleHint()}\nReturn exactly one block:\n<r><new>the rewritten passage, ready to paste into the paper</new><why>what changed, in one or two short sentences</why></r>`,
    user: `${brief()}\n\nNearby text for context only:\n${near.map((p) => p.text).join('\n\n').slice(0, 4000)}\n\nSelected passage:\n${s.text}`,
  }));
  if (!items?.[0]?.new) { if (items) out.append(h('p.note', t('没有需要改的地方', 'Nothing needs changing'))); return; }
  const es = queue([{ old: s.text, new: items[0].new, why: items[0].why, task: name, at }]); fill(out, es.length ? es.map((e) => editCard(e)) : h('p.note', t('没有需要改的地方', 'Nothing needs changing')));
}

function find(q, back) {
  if (!q) return; const s = ta.value.toLowerCase(); const x = q.toLowerCase(); let i = back ? s.lastIndexOf(x, Math.max(0, ta.selectionStart - 1)) : s.indexOf(x, ta.selectionEnd); if (i < 0) i = back ? s.lastIndexOf(x) : s.indexOf(x);
  if (i < 0) { toast(t('没找到', 'Not found')); return; } ta.setSelectionRange(i, i + q.length); box.scrollTop = Math.max(0, point(i) - box.clientHeight * 0.3);
}

export function mountSheet(el) {
  root = el;
  const draw = () => {
    if (!S.p) { el.replaceChildren(); path = ''; return; }
    lines = []; fileSel = h('select', { 'aria-label': t('文件', 'File'), onchange: () => load(fileSel.value) }, [...texFiles(), ...bibFiles()].map((f) => h('option', { value: f.path }, f.path)));
    secSel = h('select', { 'aria-label': t('章节', 'Section'), onchange: () => { const s = doc().sections[Number(secSel.value)]; secSel.value = ''; if (s) { const a = toFile(doc().flat, s.from); jump({ file: a.file, from: a.pos, to: a.pos }); } } });
    const q = h('input.find', { type: 'search', placeholder: t('查找', 'Find'), 'aria-label': t('在稿件里查找', 'Find in manuscript'), onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); find(q.value, e.shiftKey); } } });
    info = h('span.stat'); ta = h('textarea', { spellcheck: 'false', 'aria-label': t('稿件源码', 'Manuscript source'), autocapitalize: 'off', autocomplete: 'off' }); pre = h('div.hl', { 'aria-hidden': 'true' });
    const size = prefs.get('edSize', 14); box = h('div.ed', { style: { '--ed-size': size + 'px' } }, h('div.ed-in', pre, ta)); bar = h('div.selbar', { hidden: true }); tray = h('div.tray', { hidden: true });
    const zoom = (n) => { const v = Math.min(22, Math.max(11, prefs.get('edSize', 14) + n)); prefs.set('edSize', v); box.style.setProperty('--ed-size', v + 'px'); };
    ta.addEventListener('input', () => { paint(); setText(path, ta.value, { from: 'editor' }); later(); });
    ta.addEventListener('compositionstart', () => box.classList.add('composing')); ta.addEventListener('compositionend', () => box.classList.remove('composing'));
    ta.addEventListener('mouseup', () => setTimeout(pick)); ta.addEventListener('keyup', pick);
    ta.addEventListener('keydown', (e) => { if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey && ta.selectionStart !== ta.selectionEnd) return; if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveCopy(); } if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); q.focus(); q.select(); } });
    fill(el, h('div.sheet-bar', fileSel, secSel, q, h('span.grow'), info, h('button.icon', { type: 'button', 'aria-label': t('字小一点', 'Smaller text'), onclick: () => zoom(-1) }, 'A−'), h('button.icon', { type: 'button', 'aria-label': t('字大一点', 'Larger text'), onclick: () => zoom(1) }, 'A+')), box, bar, tray);
    load(file(path) && (texFiles().includes(file(path))) ? path : S.p.main);
  };
  let timer; const later = () => { clearTimeout(timer); timer = setTimeout(() => { if (S.p) { secs(); marks(); stat(); } }, 400); };
  on('project', draw); on('lang', draw); on('jump', jump); on('edits', () => S.p && marks()); on('comments', () => S.p && marks());
  on('text', ({ path: p, from }) => { if (from !== 'editor' && p === path) load(p, true); else if (from !== 'editor') stat(); });
  draw();
}
export const sheetHidden = () => !root || root.offsetParent === null;
