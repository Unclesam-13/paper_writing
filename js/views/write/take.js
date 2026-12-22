// 起草 · 论文库：把别人的一篇论文拆开。结果按论文分开存在 w.takes[论文 id]，留在它自己的页面里；要用哪一条，再从那里“用到我的稿子”
import { t, uid, clip, explainIn, stamp } from '../../core.js';
import { S, bib, touch } from '../../store.js';
import { chat, parseItems, one, pool, AiError } from '../../ai.js';
import { similar, cleanDoi } from '../../bib.js';
import { countWords } from '../../latex.js';
import { pagesOf, verifyQuote, itemName } from '../../pdf.js';
import { shares } from './plan.js';
import { ROLES, roleName, MAT_KINDS } from './common.js';
import { assignSecs, pdfAssets, eqTex } from './assets.js';

/** 拆出来的各部分：1 一句话贡献 2 问题卡 3 贡献 4–7 章节、每段作用、证据、篇幅 8 事实 9 术语 10 参考文献 15 图表公式 */
export const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15];
/** 论文页上每个标签页要拆哪几部分 */
export const SETS = { overview: [1, 2, 3, 8, 9], figs: [15], how: [4, 5, 6, 7], terms: [9], refs: [10] };
/** 结果里 → 笔记里的格子 */
export const NOTE_OF = { problem: 'problem', gap: 'gap', method: 'method', evidence: 'data', conclusion: 'result', limit: 'limit' };
const sorted = (s) => [...s].sort((a, b) => a - b);
export const numOf = (v) => Number(String(v ?? '').replace(/\D/g, '')) || 0;
export const loose = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[^a-z0-9\u3400-\u9fff]+/g, '');
const lines = (s) => String(s || '').split('\n').map((x) => x.replace(/^[-*•\d.)\s]+/, '').trim()).filter(Boolean);
/** 同一篇：标题几乎一样，或者一个是另一个去掉副标题的样子（参考文献列表里常把副标题截掉） */
const mainTitle = (s) => String(s || '').split(/\s*[:：?？]\s+|\s+[-–—]\s+/)[0];
export function sameTitle(a, b) { const x = loose(a); const y = loose(b); if (!x || !y) return false; return similar(a, b) > 0.9 || (Math.min(x.length, y.length) >= 20 && (x === loose(mainTitle(b)) || y === loose(mainTitle(a)))); }
export const inBib = (x) => bib().some((b) => (x.doi && b.doi === x.doi) || (b.title && sameTitle(b.title, x.title)));

/** 一步一步跑：某一步失败不连累别的步，全都失败才报错。返回没完成的步骤 */
export async function runSteps(steps, say, signal, step = null) {
  let n = 0; const fails = []; const errs = [];
  const go = async (s) => { try { await s.fn(); step?.(s); } catch (e) { if (e.name === 'AbortError' || signal?.aborted) throw e; if (!(e instanceof AiError) && e.constructor !== Error) console.error(e); fails.push({ id: s.id, name: s.name, msg: e.message || String(e) }); errs.push(e); } say(t(`已完成 ${++n} / ${steps.length} 步`, `${n} of ${steps.length} steps done`)); };
  await Promise.all(steps.filter((x) => x.first).map(go)); // 别的步要用它们的结果；它们之间互不相干，一起做
  await pool(steps.filter((x) => !x.first), 2, go);
  if (steps.length && fails.length === steps.length) throw errs[0];
  return fails;
}

// ---------- 别人的论文：拆 ----------
/** 参考文献从哪里开始：正文 30% 以后最后一个“References / 参考文献”标题 */
export function refsAt(s) { let at = -1; for (const m of s.matchAll(/(?:^|\n)[ \t]*(?:[IVX\d]+\.?[ \t]+)?(?:references|bibliography|参考文献|literature cited)[ \t]*(?:\n|(?=\[1\]|1\.\s))/gi)) if (m.index > s.length * 0.3) at = m.index; return at; }
export function parseAuthors(s) { return String(s || '').split(/;|\s+and\s+|，|、/).map((x) => x.trim()).filter(Boolean).slice(0, 15).map((a) => { if (a.includes(',')) { const [f, ...g] = a.split(','); return { family: f.trim(), given: g.join(' ').trim() }; } const ws = a.split(/\s+/); return { family: ws.pop(), given: ws.join(' ') }; }); }

/** 按页把正文切成几块，每块不超过 max 个字 */
export function pageChunks(body, max = 12000) {
  const out = []; let cur = null;
  for (const pg of body.split(/(?=\[page \d+\]\n)/).filter((x) => x.trim())) { const n = numOf(pg.match(/^\[page (\d+)\]/)?.[1]); if (!cur || cur.text.length + pg.length > max) { cur = { from: n, to: n, text: '' }; out.push(cur); } cur.text += (cur.text ? '\n\n' : '') + pg.slice(0, max); cur.to = n; }
  return out;
}
/** 有哪些部分已经拆出来了。以前只做过笔记卡、没有完整拆过的，速览也算有 */
export function partsOf(w, it) { const R = w.takes[it.id] || {}; return { overview: !!(R.one || R.card || R.contribs || w.notes[it.id]?.at), figs: !!R.assets, how: !!R.struct, terms: !!R.terms, refs: !!R.refs }; }
export const blankTake = (it) => ({ mode: 'other', at: stamp(), sel: [], item: it.id, name: itemName(it) });
/** 重新拆时，和上次差不多的条目沿用原来的 id，“已用到”的标记才不会丢 */
function keepIds(old, next, txt) { const free = [...(old || [])]; for (const n of next) { const i = free.findIndex((o) => similar(txt(o), txt(n)) > 0.85); if (i >= 0) n.id = free.splice(i, 1)[0].id; } return next; }
/** 读书笔记填进这一篇的格子：空着的，或者还是上次 AI 写的才填；自己写过的不动，原话对不上的也不填（页面上另外列出来，由你决定） */
export function fillNote(w, it, R) {
  const c = (w.notes[it.id] ||= {}); c.auto ||= {}; const qs = []; const vs = [['one', R.one], ...Object.entries(R.card || {}).map(([k, x]) => [NOTE_OF[k], x])];
  for (const [f, x] of vs) { if (!x?.text?.trim() || x.ok === false) continue; const now = (c[f] || '').trim(); if (now && now !== (c.auto[f] || '').trim()) continue; c[f] = x.text; c.auto[f] = x.text; if (x.ok) qs.push({ f, text: x.quote, page: x.page }); }
  const got = new Set(qs.map((q) => q.f)); c.quotes = [...(c.quotes || []).filter((q) => !got.has(q.f)), ...qs];
  if (R.contribs) c.contribs = R.contribs.filter((x) => x.ok !== false).map((x) => ({ text: x.text, ev: x.ev, page: x.page, quote: x.quote }));
  c.at = stamp(); c.ai = true; R.noted = true;
}
/** 范文结构：大纲和篇幅预算参考它 */
export const modelPaper = (R) => ({ item: R.item, name: R.name, words: R.words || 0, split: true, moves: R.struct.moves, secs: R.struct.secs.map((s) => ({ head: s.head, generic: s.generic, level: s.level, role: s.role, paras: s.paras.length, share: s.share, found: s.found, plist: s.paras.map((p) => ({ role: p.role, point: p.point, ev: p.ev, how: p.how, page: p.page })) })) });
export const isModel = (w, R) => (w.model?.papers || []).find((p) => (p.item ? p.item === R.item : p.name === R.name)) || null;
export function addModel(w, R) { const m = (w.model ||= { ids: [], papers: [] }); m.ids ||= []; m.papers ||= []; const old = isModel(w, R); m.papers = [...m.papers.filter((p) => p !== old), modelPaper(R)]; if (!m.ids.includes(R.item)) m.ids.push(R.item); m.at = stamp(); }
/** 范文的空骨架：每段只留“怎么写” */
export const skeleton = (R) => ({ at: stamp(), from: 'skeleton', model: R.name, item: R.item, items: R.struct.secs.map((s) => ({ id: uid(), title: s.generic || s.head, level: s.level, goal: s.role, share: s.share || 0, paras: s.paras.map((p) => ({ id: uid(), point: p.how || roleName(p.role), role: p.role, ev: [], tpl: true })) })) });

const busy = new Set();
/** 拆一篇。want 是要拆的部分；已经拆过的部分留着，这次拆到的才更新。only：只重试这几步。local：只做本机能完成的（截图表公式），不用 AI。step：每完成一步就回报，页面可以先显示 */
export async function takeApart(w, it, want, ctx, opt = {}) {
  const lock = `${S.p.id}/${it.id}`; if (busy.has(lock)) throw new Error(t('这一篇正在拆，等它拆完再点', 'This paper is already being taken apart; wait for it to finish'));
  busy.add(lock); try { return await runTake(w, it, new Set(want), ctx, opt); } finally { busy.delete(lock); }
}
async function runTake(w, it, sel, { signal, say }, { only = null, step = null, local = false }) {
  const pages = await pagesOf(it); if (!pages.length) throw new Error(t('这份 PDF 没有读出文字', 'No text could be read from this PDF'));
  const has = (n) => sel.has(n); const R = w.takes[it.id] || blankTake(it); R.name = itemName(it); R.words = countWords(pages.join(' '));
  const all = pages.map((p, i) => `[page ${i + 1}]\n${p}`).join('\n\n'); const cut = refsAt(all); const body = cut > 0 ? all.slice(0, cut) : all; R.cut = body.length > 120000;
  const check = (q, pg) => { const v = q ? verifyQuote(q, pages, numOf(pg)) : null; return { page: v || numOf(pg), ok: q ? !!v : null, quote: q || '' }; };
  const steps = []; const chunks = pageChunks(body.slice(0, 120000));
  if ([4, 5, 6, 7, 14].some(has)) {
    // 先拿章节目录：每段只给开头，输入短、输出也短
    const heads = body.split(/\n\n+/).map((x) => clip(x.trim(), 200)).filter(Boolean).join('\n\n').slice(0, 40000);
    steps.push({ id: 'outline', first: true, name: t('章节结构', 'Sections'), fn: async () => {
      const r = await chat({ task: t('拆论文：章节结构', 'Take apart: sections'), signal, system: `Task: list the sections and subsections of this published paper in order, so another author can learn from its structure. Each block of the text is the opening of one paragraph; headings usually start a block. Copy each heading exactly as printed, give a generic name another paper could use (for example "Problem formulation", "Proposed method") and say in one sentence what the section does for the argument. Write generic and role in ${explainIn()}.\nReturn for each section: <s n="1, 2, …" level="1|2" page="n"><head>heading, verbatim</head><generic>generic name</generic><role>what it does</role></s>\nthen <moves>the steps of the introduction, one per line</moves>`, user: `Paper: ${it.title}\n\n${heads}` });
      const ss = parseItems(r, 's').filter((x) => x.head); if (!ss.length) throw new Error(t('没认出章节标题', 'No section headings were recognised')); const sh = shares(pages, ss.map((x) => x.head));
      R.struct = { moves: lines(one(r, 'moves')?.text), secs: ss.map((x, i) => ({ n: numOf(x.n) || i + 1, head: x.head, generic: x.generic || '', level: numOf(x.level) === 2 ? 2 : 1, role: x.role || '', share: sh[i], found: sh[i] !== null, page: numOf(x.page), paras: [] })) };
    } });
    // 再按页分块逐段拆
    chunks.forEach((c, k) => steps.push({ id: `paras${k}`, name: t(`逐段拆：第 ${c.from}–${c.to} 页`, `Paragraphs: pages ${c.from}–${c.to}`), fn: async () => {
      if (!R.struct?.secs.length) throw new Error(t('要先拆出章节结构，这一步才能做', 'The sections must be found first'));
      const r = await chat({ task: t('拆论文：逐段拆', 'Take apart: paragraphs'), signal, system: `Task: go through the main body paragraphs in this part of a published paper, so another author can learn how it is written. Skip captions, footnotes, lone equations, page headers and the references; at most 25 paragraphs. The paper's sections are listed; say which one each paragraph belongs to. For each paragraph give its role, what it says in one sentence, the evidence it uses, and a content-free instruction for writing such a paragraph in another paper. Write point and how in ${explainIn()}.\nReturn for each paragraph: <p s="section number from the list" role="${ROLES().map((x) => x[0]).join('|')}" page="n"><point>what it says</point><ev>figures, tables, equations or citations it relies on, or empty</ev><how>instruction, for example: point out what current methods cannot do, naming two or three families with citations</how><quote>its first sentence, verbatim</quote></p>\nIf this part has no body paragraphs, return NONE.`, user: `Paper: ${it.title}\nSections:\n${R.struct.secs.map((s) => `${s.n}. ${s.head}`).join('\n')}\n\nThis part (pages ${c.from}–${c.to}):\n${c.text}` });
      for (const s of R.struct.secs) s.paras = s.paras.filter((p) => p.chunk !== k); // 重试时先去掉这一块上次的结果
      parseItems(r, 'p').forEach((x, i) => { const s = R.struct.secs.find((y) => y.n === numOf(x.s)); if (!s || !x.point) return; s.paras.push({ chunk: k, i, role: ROLES().some((y) => y[0] === x.role) ? x.role : 'other', point: x.point, ev: x.ev || '', how: x.how || '', ...check(x.quote, x.page) }); });
    } }));
  }
  if ([1, 2, 3, 8, 9].some(has)) steps.push({ id: 'read', name: t('读书笔记', 'Reading notes'), fn: async () => {
    const blocks = [
      has(1) && '<one page="n"><text>the paper\'s contribution in one sentence: what it does, under which conditions, better than what, by how much</text><quote>a supporting sentence, verbatim</quote></one>',
      has(2) && 'for each of problem, gap, method, evidence (data and experiments), conclusion (main findings, with numbers), limit (limitations it admits or that are evident): <card f="problem|gap|method|evidence|conclusion|limit" page="n"><text>one to three sentences</text><quote>a supporting sentence, verbatim</quote></card>',
      has(3) && 'for each contribution the paper claims: <c page="n"><text>the contribution</text><ev>the figure, table, theorem or experiment that supports it</ev><quote>the sentence that claims it, verbatim</quote></c>',
      has(8) && 'facts worth reusing (data sets, setup, parameters, results with numbers), at most eight: <m kind="data|exp|note" page="n"><title>short title</title><text>the facts, numbers exactly as printed</text><quote>a sentence, verbatim</quote></m>',
      has(9) && 'technical terms a newcomer should learn, at most twelve: <t page="n"><term>the term as printed</term><zh>its usual Chinese translation</zh><meaning>what it means in this paper</meaning><quote>a sentence using it, verbatim</quote></t>',
    ].filter(Boolean);
    const r = await chat({ task: t('拆论文：读书笔记', 'Take apart: reading notes'), signal, system: `Task: make reading notes on this paper using only its text. Write text, ev, title, meaning in ${explainIn()}; keep method names and numbers as in the paper. For every item copy one supporting sentence verbatim with its page.\nReturn only these blocks:\n${blocks.map((b) => `- ${b}`).join('\n')}`, user: `Paper: ${it.title}\n\n${body.slice(0, 50000)}` });
    const o = one(r, 'one'); if (has(1) && o?.text) { R.one = { text: o.text, ...check(o.quote, o.page) }; }
    if (has(2)) { R.card = {}; for (const x of parseItems(r, 'card')) if (x.f && x.text && NOTE_OF[x.f]) { R.card[x.f] = { text: x.text, ...check(x.quote, x.page) }; } }
    if (has(3)) R.contribs = keepIds(R.contribs, parseItems(r, 'c').filter((x) => x.text).map((x) => ({ id: uid(), text: x.text, ev: x.ev || '', ...check(x.quote, x.page) })), (x) => x.text);
    if (has(8)) R.mats = keepIds(R.mats, parseItems(r, 'm').filter((x) => x.text).map((x) => ({ id: uid(), kind: MAT_KINDS()[x.kind] ? x.kind : 'note', title: x.title || clip(x.text, 30), text: x.text, ...check(x.quote, x.page) })), (x) => x.text);
    if (has(9)) R.terms = keepIds(R.terms, parseItems(r, 't').filter((x) => x.term).map((x) => ({ id: uid(), term: x.term, zh: x.zh || '', meaning: x.meaning || '', ...check(x.quote, x.page) })), (x) => x.term);
    if (has(1) || has(2) || has(3)) fillNote(w, it, R);
  } });
  if (has(10)) steps.push({ id: 'refs', name: t('参考文献列表', 'Reference list'), fn: async () => {
    const refs = cut > 0 ? all.slice(cut, cut + 30000) : all.slice(Math.floor(all.length * 0.7)).slice(-30000); const L = loose(refs);
    const r = await chat({ task: t('拆论文：参考文献', 'Take apart: references'), signal, system: `Task: list the entries of this paper's reference list, in order.${cut > 0 ? '' : ' The text is the end of the paper; find the reference list in it.'} Copy each title exactly as printed. At most 80 entries.\nReturn for each entry: <r n="its number as printed, or empty"><title>title</title><authors>Family, Given; Family, Given</authors><year>yyyy</year><venue>journal, conference or publisher</venue><doi>DOI if printed, or empty</doi></r>\nIf there is no reference list, return NONE.`, user: refs });
    R.refs = parseItems(r, 'r').filter((x) => x.title).map((x) => ({ id: uid(), n: x.n || '', title: x.title, authors: parseAuthors(x.authors), year: (String(x.year || '').match(/\d{4}/) || [''])[0], venue: x.venue || '', doi: cleanDoi(x.doi), ok: L.includes(loose(x.title).slice(0, 50)) }));
  } });
  // 图、表、公式：在本机从原页截出来（和拆章节同时做，不等 AI），再让 AI 把公式还原成 LaTeX
  if (has(15)) {
    steps.push({ id: 'assets', first: true, name: t('截出图、表、公式（本机）', 'Cropping figures, tables and equations (local)'), fn: async () => { await pdfAssets(R, it, { signal, say }); } });
    steps.push({ id: 'eqtex', name: t('公式还原成 LaTeX', 'Equations to LaTeX'), fn: async () => { if (!R.assets) throw new Error(t('要先截出公式，这一步才能做', 'The equations must be cropped first')); await eqTex(R, { signal, say }); } });
  }
  // 章节结构要重做的话，逐段的结果也得跟着重做；图表公式重截了，公式也要重新还原
  if (only?.includes('outline')) only = [...only, ...steps.filter((s) => s.id.startsWith('paras')).map((s) => s.id)];
  if (only?.includes('assets')) only = [...only, 'eqtex'];
  const todo = local ? steps.filter((s) => s.id === 'assets') : only ? steps.filter((s) => only.includes(s.id)) : steps; const ran = new Set(todo.map((s) => s.id));
  const fails = await runSteps(todo, say, signal, () => { // 每完成一步就存下来：后面的步骤停了或失败了，已经拆到的也在
    assignSecs(R); if (R.struct) for (const s of R.struct.secs) s.paras.sort((a, b) => a.chunk - b.chunk || a.i - b.i);
    R.sel = sorted(new Set([...(R.sel || []), ...sel])); R.at = stamp(); w.takes[it.id] = R; touch(); step?.(R);
  });
  R.fails = [...(R.fails || []).filter((f) => !ran.has(f.id)), ...fails]; if (isModel(w, R) && R.struct && sel.has(4)) addModel(w, R); touch();
  return R;
}
