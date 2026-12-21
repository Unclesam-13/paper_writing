// 修改队列：所有 AI 改动都先排队，逐条接受后才写进工作稿
// Edit queue: every AI change waits here until the author accepts it

import { h, t, uid, stamp, toast, emit, clip } from './core.js';
import { S, doc, bib, file, setText, touch, jumpFile, where, log } from './store.js';
import { toFile, maskComments, commentStart } from './latex.js';
import { renderDiff } from './diff.js';

const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 在 text 里找 needle。先精确，再忽略空白差异；多处时取离 hint 最近的 */
export function locate(text, needle, hint = 0) {
  const n = needle.trim(); if (!n) return null; let hits = [];
  for (let i = text.indexOf(n); i >= 0 && hits.length < 200; i = text.indexOf(n, i + 1)) hits.push([i, i + n.length]);
  if (!hits.length && n.length < 6000) { const re = new RegExp(n.split(/\s+/).map(reEsc).join('\\s+'), 'g'); let m; while ((m = re.exec(text)) && hits.length < 200) hits.push([m.index, m.index + m[0].length]); }
  let masked = false;
  if (!hits.length && text.includes('%') && n.length < 6000) { // 原句中间夹着批注
    const re = new RegExp(n.split(/\s+/).map(reEsc).join('\\s+'), 'g'); const mt = maskComments(text); let m; while ((m = re.exec(mt)) && hits.length < 200) hits.push([m.index, m.index + m[0].length]); masked = hits.length > 0;
  }
  if (!hits.length) return null;
  hits = hits.sort((a, b) => Math.abs(a[0] - hint) - Math.abs(b[0] - hint));
  return { from: hits[0][0], to: hits[0][1], count: hits.length, ...(masked && { masked }) };
}
/** 在整篇稿件里找一句原话，返回展开后的位置 */
export function findQuote(q, hint = 0) { const d = doc(); return locate(d.raw, q, hint) || null; }

// ---------- 本地把关：不靠 AI，逐条检查改法有没有越界 ----------
export function guard(oldT, newT, extra = '') {
  const flags = []; const src = oldT + '\n' + extra;
  const nums = (s) => new Set((s.replace(/\\(?:label|ref|eqref|cite[a-z]*|includegraphics)\*?(?:\[[^\]]*\])?\{[^}]*\}/g, ' ').match(/\d+(?:\.\d+)?/g) || []));
  const had = nums(src); const fresh = [...nums(newT)].filter((x) => !had.has(x) && !(Number(x) <= 10 && /^\d$/.test(x)));
  if (fresh.length) flags.push(t(`出现了原文没有的数字：${fresh.slice(0, 5).join('、')}`, `New numbers not in the original: ${fresh.slice(0, 5).join(', ')}`));
  const keysOf = (s) => new Set([...s.matchAll(/\\[A-Za-z]*cite[A-Za-z]*\*?(?:\[[^\]]*\])*\{([^}]+)\}/g)].flatMap((m) => m[1].split(',').map((x) => x.trim())));
  const known = new Set(bib().map((b) => b.key)); const nk = keysOf(newT); const ok = keysOf(oldT);
  const bad = [...nk].filter((k) => !known.has(k) && !ok.has(k)); if (bad.length) flags.push(t(`引用了 .bib 里没有的条目：${bad.join('、')}`, `Cites keys missing from .bib: ${bad.join(', ')}`));
  const lost = [...ok].filter((k) => !nk.has(k)); if (lost.length) flags.push(t(`去掉了原有引用：${lost.join('、')}`, `Drops existing citations: ${lost.join(', ')}`));
  const refs = (s) => new Set([...s.matchAll(/\\(?:label|(?:eq|auto|c|C)?ref)\{([^}]+)\}/g)].map((m) => m[0])); const nr = refs(newT); const lr = [...refs(oldT)].filter((x) => !nr.has(x)); if (lr.length) flags.push(t(`去掉了标签或交叉引用：${lr.slice(0, 3).join(' ')}`, `Drops labels or cross-references: ${lr.slice(0, 3).join(' ')}`));
  const bal = (s) => { const x = maskComments(s); return (x.match(/(?<!\\)\{/g) || []).length - (x.match(/(?<!\\)\}/g) || []).length; }; if (bal(oldT) !== bal(newT)) flags.push(t('花括号数量对不上，可能编译不过', 'Braces do not balance; this may not compile'));
  const dollars = (s) => (s.match(/(?<!\\)\$/g) || []).length % 2; if (dollars(oldT) !== dollars(newT)) flags.push(t('行内公式的 $ 没有成对', 'Inline math $ signs are unpaired'));
  if (/\[TO ADD:|【待补/.test(newT)) flags.push(t('有“待补”内容，需要你填', 'Has a [TO ADD] placeholder for you to fill'));
  return flags;
}

/**
 * 把 AI 给的修改放进队列。
 * x: { old, new, why, task, p(段落号), at(展开后位置), file, srcId, cat, extra }
 */
export function queue(list) {
  const d = doc(); const added = [];
  for (const x of list) {
    const o = (x.old ?? '').trim(); const n = x.raw ? (x.new ?? '').replace(/^\s+/, '') : (x.new ?? '').trim(); if (!o || o === n) continue;
    const pa = x.p ? d.paras.find((y) => y.n === Number(String(x.p).replace(/\D/g, ''))) : null; let at = x.at ?? pa?.from ?? -1;
    if (pa) { const hit = locate(d.raw.slice(pa.from, pa.to), o); if (hit) at = pa.from + hit.from; }
    if (at < 0 || !locate(d.raw.slice(at, at + o.length * 2 + 50), o)) { const hit = locate(d.raw, o, Math.max(0, at)); if (hit) at = hit.from; else at = -1; }
    const f = at >= 0 ? toFile(d.flat, at) : null;
    if (S.p.edits.some((e) => e.state === 'todo' && e.old === o && e.new === n)) continue;
    const e = { id: uid(), file: x.file || f?.file || S.p.main, hint: f?.pos ?? 0, old: o, new: n, why: (x.why || '').trim(), task: x.task || '', cat: x.cat || '', kind: x.kind || '', srcId: x.srcId || '', state: f || x.file ? 'todo' : 'lost', flags: guard(o, n, x.extra || ''), at: stamp(), sec: at >= 0 ? where(at) : '' };
    S.p.edits.push(e); added.push(e);
  }
  if (added.length) { touch(); emit('edits'); }
  return added;
}
export const pending = () => (S.p ? S.p.edits.filter((e) => e.state === 'todo') : []);

export function accept(e) {
  const f = file(e.file); const hit = f && locate(f.text, e.old, e.hint);
  if (!hit) { e.state = 'lost'; touch(); emit('edits'); toast(t('原文已经变了，没找到这一句', 'The original sentence is no longer there'), 'bad'); return false; }
  e.done = f.text.slice(hit.from, hit.to); e.hint = hit.from; e.put = e.new;
  if (hit.masked) { // 夹在句子里的批注保留下来
    const notes = e.done.split('\n').map((l) => { const k = commentStart(l); return k < 0 ? '' : l.slice(k); }).filter(Boolean);
    if (notes.length) e.put = `${e.new}\n${notes.join('\n')}${f.text[hit.to] === '\n' ? '' : '\n'}`;
  }
  e.state = 'accepted'; e.doneAt = stamp();
  const delta = e.put.length - e.done.length;
  for (const y of S.p.edits) if (y !== e && y.file === e.file && y.hint > hit.from) y.hint += delta;
  setText(e.file, f.text.slice(0, hit.from) + e.put + f.text.slice(hit.to), { from: 'edit' });
  log({ task: e.task, kind: 'accept', sec: e.sec, editId: e.id }); emit('edits'); return true;
}
export function reject(e) { e.state = 'rejected'; touch(); emit('edits'); }
export function undo(e) {
  if (e.state === 'accepted') {
    const f = file(e.file); const put = e.put ?? e.new; let hit = f.text.startsWith(put, e.hint) ? { from: e.hint, to: e.hint + put.length } : null;
    if (!hit) { const i = f.text.indexOf(put); hit = i >= 0 && f.text.indexOf(put, i + 1) < 0 ? { from: i, to: i + put.length } : locate(f.text, put, e.hint); }
    if (!hit) { toast(t('这一处后来又改过，没法自动退回', 'This spot was edited again, so it cannot be undone automatically'), 'bad'); return; }
    setText(e.file, f.text.slice(0, hit.from) + (e.done || e.old) + f.text.slice(hit.to), { from: 'edit' });
    S.p.log = S.p.log.filter((l) => l.editId !== e.id);
  }
  e.state = 'todo'; touch(); emit('edits');
}
export function show(e) { const f = file(e.file); const s = e.state === 'accepted' ? e.new : e.old; const hit = f && locate(f.text, s, e.hint); if (hit) jumpFile(e.file, hit.from, hit.to); else toast(t('没找到这一句', 'Could not find this sentence'), 'bad'); }

const STATE = { accepted: () => t('已接受', 'Accepted'), rejected: () => t('不用', 'Skipped'), lost: () => t('原文里没找到', 'Not found in the text') };
export function editCard(e, { onChange } = {}) {
  const done = () => { onChange?.(e); card.replaceWith(editCard(e, { onChange })); };
  const body = h('p.paper', renderDiff(e.old, e.new));
  const edit = () => {
    const ta = h('textarea', { rows: 5, value: e.new, 'aria-label': t('改后的文字', 'New text') });
    body.replaceWith(h('div', ta, h('div.row', h('button', { type: 'button', onclick: () => { e.new = ta.value.trim(); e.flags = guard(e.old, e.new); e.mine = true; touch(); done(); } }, t('用这个版本', 'Use this version')))));
    ta.focus();
  };
  const card = h(`article.card.edit.${e.state}`, { 'data-id': e.id },
    h('header', h('button.link', { type: 'button', onclick: () => show(e) }, e.sec || e.file), e.cat && h('span.tag', e.cat), e.state !== 'todo' && h('span.state', STATE[e.state]())),
    body, e.why && h('p.why', e.why),
    e.flags?.length && e.state === 'todo' ? h('ul.flags', e.flags.map((x) => h('li', x))) : null,
    h('footer', e.state === 'todo' ? [h('button.main', { type: 'button', onclick: () => { accept(e); done(); } }, t('接受', 'Accept')), h('button', { type: 'button', onclick: () => { reject(e); done(); } }, t('不用', 'Skip')), h('button.quiet', { type: 'button', onclick: edit }, t('改一下', 'Adjust'))]
      : h('button.quiet', { type: 'button', onclick: () => { undo(e); done(); } }, e.state === 'accepted' ? t('退回', 'Undo') : t('重新考虑', 'Reconsider'))));
  return card;
}
export function editList(list, empty) {
  if (!list.length) return h('p.empty', empty || t('没有待处理的修改', 'No edits waiting'));
  return h('div.cards', list.map((e) => editCard(e)));
}
/** 引用原文的小块，点一下跳过去；找不到时明确标出来 */
export function quote(text, hint = 0) {
  if (!text) return null; const hit = findQuote(text, hint);
  if (!hit) return h('p.paper.unverified', { title: t('AI 给的引文在稿子里找不到，不能当依据', 'The AI quoted text that is not in the manuscript. Do not rely on it.') }, clip(text, 400), h('span.tag.warn', t('稿子里没有这句', 'Not in the manuscript')));
  return h('button.paper.jump', { type: 'button', onclick: () => { const a = toFile(doc().flat, hit.from); jumpFile(a.file, a.pos, a.pos + hit.to - hit.from); } }, clip(text, 400));
}
