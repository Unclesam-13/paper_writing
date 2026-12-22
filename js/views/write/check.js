// 起草 · 草稿体检：把当前稿件（包括 AI 写的）反过来拆开，看它缺什么、哪里要改；也能整理成构思、大纲、素材等，放进各自的栏目
import { h, t, fill, uid, toast, clip, explainIn, stamp, ask, today } from '../../core.js';
import { S, doc, touch, bib, secName } from '../../store.js';
import { chat, parseItems, one, pool } from '../../ai.js';
import { similar } from '../../bib.js';
import { countWords, sectionParas, stripComments, detex } from '../../latex.js';
import { editList, findQuote } from '../../edits.js';
import { head, btn, row, tag, task, seg, area, goBtn, subOf, setSub } from '../../ui.js';
import { brief, fullText, numbered, paperLang } from '../../context.js';
import { checkRef } from '../../litapi.js';
import { KIND_OF } from '../../templates.js';
import { symbolsOf } from './norms.js';
import { W, noPaper, ROLES, paraKey, srcLink, quoteTag, rewritePara, freshKey, MAT_KINDS, STATUS, secWords } from './common.js';
import { srcAssets, assetIssues, assetPanel, assetChips } from './assets.js';
import { runSteps, loose, numOf } from './take.js';
import { failBox } from './lib.js';

/** [编号, 名字, 放进哪一栏（空的表示留在这一页看）, 那一栏的地址] */
const PARTS = () => [
  [1, t('一句话贡献', 'One-sentence contribution'), t('构思', 'Idea'), 'write/idea'], [2, t('研究问题卡', 'Problem card'), t('构思', 'Idea'), 'write/idea'], [3, t('贡献点和证据', 'Contributions and evidence'), t('构思', 'Idea'), 'write/idea'],
  [4, t('反向大纲', 'Reverse outline'), t('大纲', 'Outline'), 'write/outline/outline'], [5, t('每段的作用', 'Role of each paragraph')], [6, t('每段的证据', 'Evidence of each paragraph')], [7, t('篇幅比例', 'Length shares'), t('大纲的篇幅预算', 'the length budget'), 'write/outline/budget'],
  [8, t('可以复用的事实', 'Reusable facts'), t('素材', 'Materials'), 'write/material'], [9, t('符号和术语', 'Symbols and terms'), t('用词和符号', 'Terms and symbols'), 'write/norms'], [10, t('引用的文献', 'Cited references')], [11, t('每节的进度', 'Progress of each section'), t('进度看板', 'the progress board'), 'write/progress'],
  [12, t('要改的地方', 'What to fix')], [13, t('中英对照', 'Bilingual'), t('中英对照', 'Bilingual'), 'write/bilingual'], [15, t('图、表、公式', 'Figures, tables, equations')],
];
const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15];
const TABS = () => [['fix', t('要改的地方', 'What to fix')], ['refs', t('图表和引用', 'Figures and citations')], ['idea', t('说清了什么', 'What it says')], ['outline', t('反向大纲', 'Reverse outline')], ['rest', t('素材、符号、进度', 'Materials, symbols, progress')]];
const CARD_MINE = () => [['problem', t('问题', 'Problem')], ['gap', t('缺口', 'Gap')], ['method', t('方法', 'Method')], ['evidence', t('证据', 'Evidence')], ['conclusion', t('结论', 'Conclusion')]];
const ISSUE = () => ({ evidence: t('缺证据', 'No evidence'), intro: t('引言缺步骤', 'Introduction'), claim: t('说过头了', 'Overclaim'), order: t('顺序', 'Order'), repeat: t('重复', 'Repetition'), para: t('段落', 'Paragraph'), other: t('其他', 'Other') });
const CHK = () => ({ ok: [t('对得上', 'Matches'), 'good'], diff: [t('信息有出入', 'Details differ'), 'warn'], weak: [t('只找到相近的', 'Only a close match'), 'warn'], none: [t('数据库里没查到', 'Not found'), 'bad'], wrongdoi: [t('DOI 对不上', 'Wrong DOI'), 'bad'], error: [t('没查成', 'Check failed'), 'warn'] });
const sorted = (s) => [...s].sort((a, b) => a - b);

// ---------- 自己的草稿：拆 ----------
/** 大纲用的章节（一、二级），每节带上它下面所有段落；参考文献一节不算 */
function outlineSecs(d) {
  const xs = d.sections.filter((s) => !s.abstract && s.level <= 2 && !/^(references|bibliography|参考文献)$/i.test(s.title.trim()));
  const cut = d.masked.search(/\\begin\{thebibliography\}/); const stop = cut >= 0 ? cut : Infinity;
  return xs.map((s, i) => { const end = Math.min(d.sections.slice(s.index + 1).find((y) => y.level <= 2)?.from ?? d.bodyTo, stop); return { s, paras: d.paras.filter((p) => p.from >= s.bodyFrom && p.to <= end) }; });
}
/** 段落里用到的图表标签和引用：本机直接读出来，比让 AI 认更准 */
function evOf(d, p, labels) {
  const cites = d.cites.filter((c) => c.from >= p.from && c.from < p.to).flatMap((c) => c.keys.map((k) => `cite:${k}`));
  const refs = [...d.refs.filter((r) => r.from >= p.from && r.from < p.to).map((r) => r.key), ...[...p.text.matchAll(/@((?:fig|tbl|tab|eq):[\w:.-]+)/g)].map((m) => m[1])].filter((k) => labels.has(k)).map((k) => `ref:${k}`);
  return [...new Set([...refs, ...cites])];
}
const SEC_SYS = () => `Task: reverse-outline part of the author's draft, paragraph by paragraph, so the author can see its structure and fix it. The draft may have been written with AI help. Use only the text.
For each section, numbered as given (S…): <sec s="section number" status="outline|draft|revise|final"><goal>what the reader should know or believe after this section, one sentence</goal><todo>what is still missing or unfinished in it (placeholders, TODO, missing evidence), or empty</todo></sec>
  status: outline = only headings or notes; draft = text with gaps or placeholders; revise = complete but rough; final = polished.
For each paragraph [P…]: <p n="paragraph number" role="${ROLES().map((r) => r[0]).join('|')}"><point>ONE sentence in ${paperLang()} stating what the paragraph says (its claim, not its topic)</point><need>evidence the paragraph relies on but does not give (data, figure, citation), or empty</need><issue>its main problem, or empty: no clear point, two points in one, does not follow from the paragraph before, repeats another paragraph, claim without support, vague wording</issue><fix>how to fix it, or empty</fix></p>
Write goal, todo, need, issue and fix in ${explainIn()}.`;

/** R0、only：重试时传入上次的结果和没完成的步骤 */
export async function runMine(w, sel, { signal, say }, R0 = null, only = null) {
  const d = doc(); const has = (n) => sel.has(n); const I = w.idea; const R = R0 || { mode: 'mine', at: stamp(), sel: sorted(sel), put: {}, done: {} };
  const P = new Map(d.paras.map((p) => [p.n, p])); const at = (v) => { const p = P.get(numOf(v)); return p ? { src: paraKey(p), n: p.n } : { src: '', n: 0 }; };
  // 原话先按原文找（容许空白和注释的差别），找不到再去掉 LaTeX 命令比一次：AI 常把 Fig.~\ref{x} 抄成 Fig. 2
  const plainAll = loose(d.paras.map((p) => p.plain).join(' '));
  const found = (q) => { const s = String(q || '').trim(); if (!s) return null; if (findQuote(s)) return true; const l = loose(detex(s)); return l.length >= 12 && plainAll.includes(l); };
  const secs = outlineSecs(d); const labels = new Set(d.floats.map((f) => f.label).filter(Boolean)); const steps = [];
  if ([4, 5, 6, 11, 12].some(has) && !R.outline) R.outline = secs.map(({ s, paras }) => ({ key: s.key, idx: s.index, title: s.title, level: s.level, goal: '', status: '', todo: '', paras: paras.map((p) => ({ id: uid(), n: p.n, src: paraKey(p), point: '', orig: '', role: '', ev: evOf(d, p, labels), need: '', issue: '', fix: '', plain: clip(p.plain, 160) })) }));
  // 全文一次：一句话贡献、问题卡、贡献点、素材、符号术语、整篇的结构问题
  if ([1, 2, 3, 8, 9, 12].some(has)) steps.push({ id: 'global', name: t('构思、贡献、素材、符号术语和整篇的问题', 'Idea, contributions, materials, notation and whole-paper problems'), fn: async () => {
    const syms = has(9) ? symbolsOf(d).slice(0, 50) : []; const ft = fullText(60000); R.cut = ft.cut;
    const blocks = [
      has(1) && '<one p="paragraph number"><text>the paper\'s contribution in one sentence: what is done, under which conditions, better than what, by how much</text><quote>a supporting sentence copied verbatim</quote></one>',
      has(2) && 'for each of problem, gap, method, evidence, conclusion: <card f="problem|gap|method|evidence|conclusion" p="paragraph number"><text>one to three sentences; write [TO ADD: ...] if the draft does not say</text><quote>a supporting sentence copied verbatim, or empty</quote></card>',
      has(3) && 'for each contribution the draft claims: <c p="paragraph number"><text>the contribution</text><ev>what in the draft proves it: figure, table, theorem or experiment, with its label if it has one; empty if nothing does</ev><quote>the sentence that claims it, copied verbatim</quote></c>',
      has(8) && 'for each group of concrete facts a later section would reuse (setup, parameters, data sets, results with numbers), at most ten: <m kind="exp|data|note" p="paragraph number"><title>short title</title><text>the facts, numbers exactly as written</text><quote>a sentence copied verbatim</quote></m>',
      has(9) && syms.length && 'for each listed symbol: <s sym="the symbol exactly as listed">its meaning as the draft defines it, or empty if the draft never says</s>',
      has(9) && 'for each concept the draft names in more than one way, at most ten: <t><pref>the form used most</pref><avoid>other forms, comma separated</avoid><why>short</why></t>',
      has(12) && 'problems of the paper as a whole, not of single sentences: contributions with no evidence, introduction steps missing (background, gap, this paper, contributions, organisation), the abstract or conclusion claiming what the body does not show, sections in an odd order, content repeated across sections: <issue p="paragraph number, or empty" kind="evidence|intro|claim|order|repeat|other"><text>the problem</text><fix>what to change</fix></issue>',
    ].filter(Boolean);
    const r = await chat({ task: t('草稿体检：构思和贡献', 'Draft check: idea and contributions'), signal, system: `Task: take apart the author's own draft (it may have been written with AI help) into planning notes, so the author can check it and revise it. Use ONLY what the draft says; add nothing from elsewhere. [P…] numbers mark paragraphs; give the number each item comes from. Copy quotes exactly, character for character. Write text, ev, why and fix in ${explainIn()}; keep technical terms, method names and numbers as in the draft.\nReturn only these blocks:\n${blocks.map((b) => `- ${b}`).join('\n')}`, user: `${brief()}\n\n${syms.length ? `Symbols used: ${syms.map((x) => x.sym).join('   ')}\n\n` : ''}Draft:\n${ft.text}` });
    const o = one(r, 'one'); if (has(1) && o?.text) { R.one = { text: o.text, ...at(o.p), quote: o.quote || '', ok: found(o.quote) }; }
    if (has(2)) { R.card = {}; for (const x of parseItems(r, 'card')) if (x.f && x.text && CARD_MINE().some((c) => c[0] === x.f)) { const ok = found(x.quote); R.card[x.f] = { text: x.text, ...at(x.p), quote: x.quote || '', ok, on: !(I.card[x.f] || '').trim() && ok !== false }; } }
    if (has(3)) R.contribs = parseItems(r, 'c').filter((x) => x.text).map((x) => { const ok = found(x.quote); return { id: uid(), text: x.text, ev: x.ev || '', ...at(x.p), quote: x.quote || '', ok, on: ok !== false && !I.contribs.some((y) => similar(y.text, x.text) > 0.8) }; });
    if (has(8)) R.mats = parseItems(r, 'm').filter((x) => x.text).map((x) => { const ok = found(x.quote); return { id: uid(), kind: MAT_KINDS()[x.kind] ? x.kind : 'note', title: x.title || clip(x.text, 30), text: x.text, ...at(x.p), quote: x.quote || '', ok, on: ok !== false }; });
    if (has(9)) { const ok = new Set(syms.map((x) => x.sym)); R.symbols = parseItems(r, 's').filter((x) => x.sym && ok.has(x.sym)).map((x) => ({ sym: x.sym, meaning: x.text || '', on: !!x.text && !w.symbols[x.sym] })); R.terms = parseItems(r, 't').filter((x) => x.pref).map((x) => ({ pref: x.pref, avoid: String(x.avoid || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean), why: x.why || '', on: !w.terms.some((y) => y.pref === x.pref) })); }
    if (has(12)) R.gIssues = parseItems(r, 'issue').filter((x) => x.text).map((x) => { const p = P.get(numOf(x.p)); return { id: uid(), kind: ISSUE()[x.kind] ? x.kind : 'other', text: x.text, fix: x.fix || '', n: p?.n || 0, src: p ? paraKey(p) : '', sec: p && d.sections[p.sec] ? secName(d.sections[p.sec]) : '' }; });
  } });
  // 按章节分批：反向大纲、每段的作用、缺的证据、进度、段落的问题
  if (R.outline) {
    const batches = []; let cur = null; for (const x of secs) { const len = x.paras.reduce((a, p) => a + p.text.length, 0); if (!cur || cur.len + len > 14000) { cur = { len: 0, xs: [] }; batches.push(cur); } cur.xs.push(x); cur.len += len; }
    batches.forEach((b, k) => steps.push({ id: `sec${k}`, name: t(`反向大纲：${clip(b.xs.map((x) => x.s.title).join('、'), 40)}`, `Reverse outline: ${clip(b.xs.map((x) => x.s.title).join(', '), 40)}`), fn: async () => {
      const text = b.xs.map(({ s, paras }) => `### S${s.index} ${secName(s)}\n${numbered(paras) || '(no text yet)'}`).join('\n\n');
      const r = await chat({ task: t('草稿体检：反向大纲', 'Draft check: reverse outline'), signal, system: SEC_SYS(), user: `${brief()}\n\n${clip(text, 30000)}` });
      for (const x of parseItems(r, 'sec')) { const it = R.outline.find((y) => y.idx === numOf(x.s)); if (!it) continue; it.goal = x.goal || ''; it.todo = x.todo || ''; it.status = STATUS().some((s) => s[0] === x.status) ? x.status : ''; }
      const ps = new Map(R.outline.flatMap((y) => y.paras.map((p) => [p.n, p]))); for (const x of parseItems(r, 'p')) { const p = ps.get(numOf(x.n)); if (!p) continue; p.point = x.point || ''; p.orig = p.point; p.nopoint = false; p.role = ROLES().some((y) => y[0] === x.role) ? x.role : 'other'; p.need = x.need || ''; p.issue = x.issue || ''; p.fix = x.fix || ''; }
    } }));
  }
  // 引用：本机对照 .bib，再去数据库核对还没查过的条目
  if (has(10)) steps.push({ id: 'refs', name: t('核对引用的文献', 'Checking cited references'), fn: async () => {
    const cited = [...new Set(d.cites.flatMap((c) => c.keys))]; const bs = bib(); const todo = bs.filter((b) => cited.includes(b.key) && !S.p.refs[b.key]); let k = 0;
    await pool(todo, 2, async (b) => { let r; try { r = await checkRef(b, signal); } catch (e) { if (e.name === 'AbortError') throw e; r = { status: 'error', msg: e.message }; } S.p.refs[b.key] = { ...r, at: today() }; if (++k % 3 === 0) say(t(`正在核对文献 ${k} / ${todo.length}`, `Checking references ${k} of ${todo.length}`)); });
    R.cites = cited.map((key) => { const b = bs.find((x) => x.key === key); const c = S.p.refs[key]; return { key, inBib: !!b, title: b?.title || b?.raw || '', check: b ? c?.status || '' : '', retracted: !!c?.retracted, pdf: S.p.lib.some((x) => x.key === key && !x.scanned) }; });
  } });
  R.fails = await runSteps(only ? steps.filter((s) => only.includes(s.id)) : steps, say, signal);
  // 本机就能算的
  if (R.outline) {
    for (const x of R.outline) for (const p of x.paras) if (!p.point) { p.point = p.plain; p.orig = p.plain; p.nopoint = true; }
    const top = Math.min(...R.outline.map((x) => x.level)); let parent = null;
    if (has(11)) { R.status = []; for (const x of R.outline) { if (x.level === top) { parent = { key: x.key, title: x.title, status: x.status || 'draft', todo: x.todo, cur: w.sec[x.key]?.status || '' }; parent.on = parent.cur !== parent.status || !!parent.todo; R.status.push(parent); } else if (parent && x.todo) parent.todo = [parent.todo, `${x.title}: ${x.todo}`].filter(Boolean).join('；'); } }
  }
  if (has(15) && !R.assets) R.assets = srcAssets(d); // 稿件里的图、表、公式：本机从源码列出来
  if (has(12)) { const keep = new Map((R.issues || []).map((x) => [x.text, x])); R.issues = [...(R.gIssues || []), ...(has(15) ? assetIssues(R.assets || []) : []), ...(R.outline || []).flatMap((x) => x.paras.filter((p) => p.issue).map((p) => ({ id: uid(), kind: 'para', text: p.issue, fix: p.fix, n: p.n, src: p.src, sec: x.title })))].map((x) => keep.get(x.text) || x); }
  if (has(7)) { const tops = secs.filter((x) => x.s.level === Math.min(...secs.map((y) => y.s.level))); const ws = tops.map((x) => secWords(x.s)); const sum = ws.reduce((a, b) => a + b, 0) || 1; const typ = typical(w); R.shares = tops.map((x, i) => ({ key: x.s.key, title: x.s.title, words: ws[i], share: Math.round((ws[i] / sum) * 100), model: typ.get(KIND_OF(x.s.title)) ?? null })); }
  if (has(13)) R.bi = d.sections.filter((s) => !s.abstract && s.level <= 2).map((s) => { const n2 = sectionParas(d, s, false).length; const had = !!w.bi[s.key]?.length; return { key: s.key, title: secName(s), n: n2, has: had, on: !had && n2 > 0 }; }).filter((x) => x.n);
  return R;
}
/** 范文结构里各部分的平均占比 */
function typical(w) { const g = new Map(); for (const p of w.model?.papers || []) for (const s of p.secs.filter((y) => y.level === 1 && y.share !== null && y.share !== undefined)) { const k = KIND_OF(s.head); g.set(k, [...(g.get(k) || []), s.share]); } return new Map([...g].map(([k, v]) => [k, Math.round(v.reduce((a, b) => a + b, 0) / v.length)])); }

const badCites = (R) => (R.cites || []).filter((x) => !x.inBib || x.retracted || (x.check && x.check !== 'ok'));
// ---------- 页面 ----------
let cur = 'fix';
export async function draftCheck(el, rest) {
  if (!S.p) { noPaper(el); return; }
  const w = W(); const SP = (w.split ||= {}); SP.res ||= {}; const tk = task('write/check'); const top = h('div.cards'); const bar = h('div.tabs.sub', { role: 'tablist' }); const body = h('div.cards'); cur = subOf(rest, TABS().map((x) => x[0]), cur); const pick = new Set(ALL);
  const ready = () => { if (doc().paras.length) return true; toast(t('稿件里还没有正文，没东西可查', 'The manuscript has no text yet'), 'bad'); return false; };
  const start = async (sel) => {
    if (!ready()) return; if (!sel.size) { toast(t('先勾选要查哪几项', 'Tick what to check first'), 'bad'); return; }
    if (SP.res.mine && !(await ask(t('重新体检？', 'Check again?'), t('会用新的结果替换这一页上次的结果。已经放进各栏目的不动。', 'New results replace the ones on this page. What you already added elsewhere stays.'), t('重新体检', 'Check again')))) return;
    tk.run(t('正在体检草稿…', 'Checking the draft…'), async (ctx) => { SP.res.mine = await runMine(w, sel, ctx); touch(); draw(); });
  };
  const local = () => { if (!ready()) return; const R = (SP.res.mine ||= { mode: 'mine', at: stamp(), sel: [], put: {}, done: {}, fails: [] }); R.assets = srcAssets(doc()); if (!R.sel.includes(15)) R.sel = sorted([...R.sel, 15]); touch(); cur = 'refs'; setSub('write/check/refs'); draw(); };
  const retry = (R) => tk.run(t('正在重试没完成的几步…', 'Retrying the failed steps…'), async (ctx) => { await runMine(w, new Set(R.sel), ctx, R, (R.fails || []).map((f) => f.id)); touch(); draw(); if (!R.fails.length) toast(t('都补上了', 'All steps are done now'), 'good'); });
  const draw = () => {
    const d = doc(); const R = SP.res.mine || null;
    const note = h('small', t('AI 只用稿件里的文字，每条都能点“原文”跳回那一段；它摘的原话在稿件里找不到的会标红。查引用时会把 .bib 里的标题发给 Crossref 和 OpenAlex。', 'The AI uses only the manuscript; click “Source” to jump to the paragraph. Quotes not found in the manuscript are marked red. Checking citations sends .bib titles to Crossref and OpenAlex.'));
    const some = h('details', h('summary', t('只查其中几项', 'Check only some of it')), h('div.split-parts', PARTS().map(([n, name]) => h('label.check', h('input', { type: 'checkbox', checked: pick.has(n), onchange: (e) => { if (e.target.checked) pick.add(n); else pick.delete(n); } }), h('span', name)))), row(btn(t('只查勾选的', 'Check the ticked ones'), () => { if (pick.has(5) || pick.has(6)) pick.add(4); start(new Set(pick)); })));
    fill(top, h('p.note', d.paras.length ? t(`当前稿件“${S.p.name}”：${d.sections.filter((s) => !s.abstract).length} 节，${d.paras.length} 段，约 ${d.words} 词。`, `“${S.p.name}”: ${d.sections.filter((s) => !s.abstract).length} sections, ${d.paras.length} paragraphs, about ${d.words} words.`) + (R ? t(` 上次体检：${R.at}。`, ` Last checked: ${R.at}.`) : '') : t('当前稿件还没有正文。先写一些，或者打开已有的稿件。', 'This manuscript has no text yet. Write some or open an existing one.')),
      row(btn(R ? t('重新体检', 'Check again') : t('体检这份草稿', 'Check this draft'), () => start(new Set(ALL)), R ? '' : 'main'), btn(t('只查图、表、公式（不用 AI）', 'Only figures, tables, equations (no AI)'), local, 'quiet')), some, note, R ? failBox(R, () => retry(R)) : null);
    bar.hidden = !R; if (!R) { fill(body); return; }
    const n = { fix: (R.issues || []).filter((x) => !x.done).length, refs: badCites(R).length };
    fill(bar, TABS().map(([k, name]) => h('a', { href: `#/write/check/${k}`, role: 'tab', 'aria-selected': String(k === cur) }, name, n[k] ? h('small', n[k]) : null)));
    fill(body, mineView(w, R, tk, draw)[cur]);
  };
  fill(el, head(t('草稿体检', 'Draft check'), t('给你自己的草稿（包括 AI 写的）做一次检查：哪里缺证据、哪段有问题、图表和引用对不对。也能反过来整理成构思、大纲和素材，每一块下面有按钮，点了才会放过去。', 'Checks your own draft (AI-written included): missing evidence, weak paragraphs, figures and citations. It can also be turned back into an idea, an outline and materials; each block has its own button, and nothing moves until you click it.')), top, tk.el, bar, body);
  draw();
}

const onBox = (x, k = 'on', label = t('要这一条', 'Keep this')) => h('input', { type: 'checkbox', checked: !!x[k], 'aria-label': label, onchange: (e) => { x[k] = e.target.checked; touch(); } });
/** 一块结果。put 是点“放进某一栏”时做的事；没有就只在这一页看 */
function partCard(R, n, kids, { note = '', put = null } = {}) {
  const [, name, to, route] = PARTS().find((x) => x[0] === n); const when = R.done?.[n];
  return h('article.card.split-part', h('header', h('strong', name)), note ? h('p.note', note) : null, kids, put ? h('div.row.use', when ? [tag(t(`已放进：${to} · ${when}`, `Added to ${to} · ${when}`), 'good'), goBtn(t('去看', 'Open'), route, 'link')] : null, btn(when ? t('再放一次', 'Add again') : t(`放进：${to}`, `Add to ${to}`), put, when ? 'link' : '')) : null);
}
const itemLi = (x, kids) => h('li', { class: x.ok === false ? 'split-bad' : '' }, onBox(x), h('div.fill', kids));
const evName = (v) => v.replace(/^(cite|ref|mat):/, '');

function mineView(w, R, tk, redraw) {
  const V = { fix: [], refs: [], idea: [], outline: [], rest: [] }; const put = (...ns) => ({ put: () => applyMine(w, R, ns, redraw) });
  const I = w.idea; const meta = (x) => h('div.row.split-meta', srcLink(x.src, x.n ? `P${x.n}` : t('原文', 'Source')), quoteTag(x.ok));
  if (R.cut) V.idea.push(h('p.note', t('稿件很长，构思、贡献、素材只看了前面约 6 万字。', 'The manuscript is long; the idea, contributions and materials come from the first 60,000 characters.')));
  if (R.one) V.idea.push(partCard(R, 1, [I.one?.trim() ? h('small', t('现在写的：', 'Now: ') + I.one) : null, area(R.one.text, (v) => { R.one.text = v; touch(); }, { rows: 2, 'aria-label': t('一句话贡献', 'One-sentence contribution') }), meta(R.one)], { ...put(1), note: I.one?.trim() ? t('放进去会替换现在这句，原来的留在“以前的版本”里。', 'This replaces the current sentence; the old one stays in the history.') : '' }));
  if (R.card) V.idea.push(partCard(R, 2, h('div.cards', CARD_MINE().filter(([k]) => R.card[k]).map(([k, n]) => { const x = R.card[k]; return h('div.field', h('label.check', onBox(x), h('span', n)), I.card[k]?.trim() ? h('small', t('现在：', 'Now: ') + clip(I.card[k], 120)) : null, area(x.text, (v) => { x.text = v; touch(); }, { rows: 2, 'aria-label': n }), meta(x)); })), { ...put(2), note: t('勾上的格子会替换现在的内容；已经写过的默认不勾。', 'Ticked fields replace what is there; fields you already wrote are unticked.') }));
  if (R.contribs) V.idea.push(partCard(R, 3, R.contribs.length ? h('ul.list', R.contribs.map((x) => itemLi(x, [area(x.text, (v) => { x.text = v; touch(); }, { rows: 2, 'aria-label': t('贡献', 'Contribution') }), h('input', { type: 'text', value: x.ev, placeholder: t('靠什么证明：哪个图、表、定理或实验', 'Proven by: which figure, table, theorem or experiment'), oninput: (e) => { x.ev = e.target.value; touch(); } }), !x.ev && tag(t('稿件里没有证据撑着', 'Nothing in the draft proves it'), 'warn'), meta(x)]))) : h('p.note', t('稿件里没有明确写出贡献点。', 'The draft states no contributions.')), { ...put(3), note: I.contribs.length ? t(`会加在现有 ${I.contribs.length} 条后面；和已有的差不多的不会重复加。`, `Added after the ${I.contribs.length} you have; near-duplicates are skipped.`) : '' }));
  if (R.outline) {
    const roles = R.sel.includes(5); const evs = R.sel.includes(6); R.put[5] ??= true; R.put[6] ??= true;
    const para = (p) => { freshKey(p); const res = h('div'); const st = task('write/check/rw/' + p.id); const e = p.edit && S.p.edits.find((x) => x.id === p.edit); if (e?.state === 'todo') fill(res, editList([e]));
      return h('li', h('div.row.split-meta', roles ? h('select', { value: p.role, 'aria-label': t('这一段的作用', 'Role of this paragraph'), onchange: (ev) => { p.role = ev.target.value; touch(); } }, ROLES().map(([k, n]) => h('option', { value: k }, n))) : null, srcLink(p.src, `P${p.n}`), evs ? p.ev.map((v) => tag(evName(v), 'info')) : null, evs && p.need ? h('span.tag.bad', { title: p.need }, t('缺：', 'Needs: ') + clip(p.need, 36)) : null, p.issue ? h('span.tag.warn', { title: `${p.issue}${p.fix ? '\n' + p.fix : ''}` }, clip(p.issue, 36)) : null, p.nopoint ? tag(t('AI 没给要点，先放了开头', 'No point from the AI; the opening is shown')) : null),
        area(p.point, (v) => { p.point = v; touch(); }, { rows: 2, 'aria-label': t(`第 ${p.n} 段的要点`, `Point of paragraph ${p.n}`) }),
        row(btn(t('按改后的要点改写这段', 'Rewrite to the new point'), () => rewriteTo(p, st, res), 'link'), h('small', t('改了要点再点，AI 改写的那段会进“修改”队列', 'Edit the point first; the rewrite goes to the edit queue'))), st.el, res); };
    V.outline.push(partCard(R, 4, [row(roles && h('label.check', onBox(R.put, 5, t('带上每段的作用', 'Include roles')), h('span', t('带上每段的作用', 'Include roles'))), evs && h('label.check', onBox(R.put, 6, t('带上证据', 'Include evidence')), h('span', t('带上每段的证据', 'Include evidence')))),
      R.outline.map((x) => h('div.split-sec', { style: { 'margin-left': x.level > 1 ? '18px' : '0' } }, h('div.row', h('strong', x.title), x.status && tag(STATUS().find((s) => s[0] === x.status)?.[1] || x.status, 'info'), h('small', t(`${x.paras.length} 段`, `${x.paras.length} paragraphs`))), h('input', { type: 'text', value: x.goal, placeholder: t('这一节的目标', 'Goal of this section'), 'aria-label': t('这一节的目标', 'Goal of this section'), oninput: (e) => { x.goal = e.target.value; touch(); } }), x.paras.length ? h('ol.split-ps', x.paras.map(para)) : h('small', t('这一节还没有正文', 'No text in this section yet')), assetChips(R, (R.assets || []).filter((a) => a.secKey === x.key), { mine: true, redraw })))],
    { ...put(4, 5, 6), note: w.outline?.items?.length ? t('放进去会替换现在的大纲；原来的留一份，在“大纲”页能退回。', 'This replaces the current outline; the old one is kept and can be restored on the Outline page.') : t('每段的要点用稿件的语言写。改了要点，可以让 AI 按新要点改写那一段。', 'Points are in the language of the paper. Change a point and the AI can rewrite that paragraph to match.') }));
  }
  if (R.issues) V.fix.push(partCard(R, 12, R.issues.length ? h('ul.list', R.issues.map((x) => issueLi(x, redraw))) : h('p.note', t('没有发现结构上的问题。', 'No structural problems found.')), { note: t('点“让 AI 改这段”，改法会先进“修改”队列，你接受了才写进稿件。', '“Let the AI fix it” queues a rewrite; nothing changes until you accept it.') }));
  if (R.status) V.rest.push(partCard(R, 11, h('div.scroll', h('table', h('thead', h('tr', ['', t('章节', 'Section'), t('现在', 'Now'), t('建议', 'Suggested'), t('还缺什么', 'Still missing')].map((x) => h('th', x)))), h('tbody', R.status.map((x) => h('tr', h('td', onBox(x)), h('td', x.title), h('td', STATUS().find((s) => s[0] === x.cur)?.[1] || '–'), h('td', h('select', { value: x.status, 'aria-label': t('状态', 'Status'), onchange: (e) => { x.status = e.target.value; touch(); } }, STATUS().map(([k, n]) => h('option', { value: k }, n)))), h('td', h('input', { type: 'text', value: x.todo, 'aria-label': t('还缺什么', 'Still missing'), style: { 'min-width': '200px' }, oninput: (e) => { x.todo = e.target.value; touch(); } }))))))), put(11)));
  if (R.shares) V.outline.push(partCard(R, 7, h('div.scroll', h('table', h('thead', h('tr', [t('章节', 'Section'), t('词数', 'Words'), t('占比', 'Share'), t('范文平均', 'Model papers')].map((x) => h('th', x)))), h('tbody', R.shares.map((x) => h('tr', h('td', x.title), h('td.num', x.words), h('td.num', `${x.share}%`), h('td.num', x.model === null ? '–' : `${x.model}%`)))))), { ...put(7), note: t('放进去会把各节现在的占比填进“篇幅预算”，和范文比一比哪节太长或太短。目标字数要你自己定。', 'Fills the current shares into the length budget so you can compare them with model papers. Set the target length yourself.') }));
  if (R.mats) V.rest.push(partCard(R, 8, R.mats.length ? h('ul.list', R.mats.map((x) => itemLi(x, [h('div.row', h('input', { type: 'text', value: x.title, 'aria-label': t('标题', 'Title'), style: { flex: '1' }, oninput: (e) => { x.title = e.target.value; touch(); } }), h('select', { value: x.kind, 'aria-label': t('类型', 'Kind'), onchange: (e) => { x.kind = e.target.value; touch(); } }, Object.entries(MAT_KINDS()).map(([k, n]) => h('option', { value: k }, n)))), area(x.text, (v) => { x.text = v; touch(); }, { rows: 3, 'aria-label': t('内容', 'Content') }), meta(x)]))) : h('p.note', t('没有摘到可以复用的事实。', 'No reusable facts found.')), R.mats.length ? put(8) : {}));
  if (R.symbols || R.terms) V.rest.push(partCard(R, 9, [R.symbols?.length ? h('div.scroll', h('table', h('thead', h('tr', ['', t('符号', 'Symbol'), t('含义', 'Meaning'), t('现在填的', 'Now')].map((x) => h('th', x)))), h('tbody', R.symbols.map((x) => h('tr', h('td', onBox(x)), h('td.mono', x.sym), h('td', h('input', { type: 'text', value: x.meaning, 'aria-label': t('含义', 'Meaning'), oninput: (e) => { x.meaning = e.target.value; touch(); } }), !x.meaning && tag(t('稿件里没定义', 'Not defined in the draft'), 'warn')), h('td', h('small', w.symbols[x.sym] || '–'))))))) : null,
    R.terms?.length ? h('ul.list', R.terms.map((x) => itemLi(x, [h('span', h('strong', x.pref), t(' 统一用这个，不用 ', ' instead of '), x.avoid.join(t('、', ', '))), x.why ? h('small', ` · ${x.why}`) : null]))) : null, !R.symbols?.length && !R.terms?.length ? h('p.note', t('没有要补的符号含义和要统一的术语。', 'No symbol meanings or terms to add.')) : null],
  { ...put(9), note: t('勾上的才会放；缩写在“用词和符号 → 术语和缩写”里本机就能查。', 'Only ticked ones are added; abbreviations are checked locally under Terms and symbols.') }));
  if (R.cites) { const bad = badCites(R); V.refs.push(partCard(R, 10, [h('p', t(`正文引用了 ${R.cites.length} 条：${R.cites.filter((x) => x.check === 'ok').length} 条在数据库里对得上，${R.cites.filter((x) => x.pdf).length} 条资料库里有全文。`, `${R.cites.length} cited: ${R.cites.filter((x) => x.check === 'ok').length} match a database record, ${R.cites.filter((x) => x.pdf).length} have full text in the library.`)),
    bad.length ? h('ul.list', bad.map((x) => h('li', h('span.mono', x.key), h('div.fill', h('small', clip(x.title, 110))), !x.inBib ? tag(t('.bib 里没有这条', 'Not in .bib'), 'bad') : x.retracted ? tag(t('已撤稿', 'Retracted'), 'bad') : tag(...(CHK()[x.check] || [x.check, 'warn']))))) : h('p.note', t('引用的条目都对得上。', 'Every cited entry matches.')), goBtn(t('去“文献 → 核对”看详情、改条目', 'Details and fixes under References → Check'), 'refs/check')],
  { note: t('AI 写的草稿常有编出来的文献，请重点看红色的。“没查到”不一定是假的：会议论文、书、中文文献常常没收录，自己再搜一下标题。', 'AI-written drafts often cite papers that do not exist; look at the red ones. “Not found” is not proof: conference papers, books and Chinese works are often missing. Search the title yourself.') })); }
  if (R.bi) V.rest.push(partCard(R, 13, h('ul.list', R.bi.map((x) => itemLi(x, [h('span', x.title), h('small', t(` · ${x.n} 段`, ` · ${x.n} paragraphs`)), x.has ? tag(t('已经有对照了，默认不覆盖', 'Already has pairs; kept unless ticked')) : null]))), { ...put(13), note: t('每节的段落一段一行放进“中英对照”，要翻译的话到那里点“空着的…都翻出来”。', 'Each section’s paragraphs go into Bilingual, one row each; translate there.') }));
  if (R.assets) V.refs.unshift(partCard(R, 15, assetPanel(R, { mine: true, redraw }), { note: t('按稿件源码列出来，编号按出现的先后算。点开能放大看、复制 LaTeX、下载表格；没被正文引用、没有标题的会标出来（体检时也会列进“要改的地方”）。', 'Listed from the manuscript source, numbered in order of appearance. Open one to enlarge it, copy LaTeX or download a table. Items never referred to or without a caption are flagged (and listed under What to fix after a full check).') }));
  if (R.issues?.length || R.outline) V[R.issues?.length ? 'fix' : 'outline'].push(row(h('a.btn', { href: '#/revise/edits' }, t('去“修改”看改写', 'See rewrites under Edits'))));
  for (const k of Object.keys(V)) if (!V[k].length) V[k].push(h('p.note', t('这次体检没有查这一项。点上面的“重新体检”会全部查一遍。', 'This was not part of the last check. “Check again” covers everything.')));
  return V;
}
const rewriteTo = (p, st, res) => {
  if (!p.point.trim() || p.point.trim() === (p.orig || '').trim()) { toast(t('先把要点改成你想要的说法，再点改写。', 'Change the point to what you want first, then rewrite.'), 'bad'); return; }
  st.run(t('AI 正在按新要点改写这一段…', 'Rewriting this paragraph…'), async ({ signal }) => { const es = await rewritePara(p.src, `Make the paragraph say exactly this point: ${p.point}\nWhat it says now: ${p.orig || '(unknown)'}\nKeep what still fits; drop what no longer serves the point.`, { signal }); if (es[0]) p.edit = es[0].id; touch(); fill(res, es.length ? editList(es) : h('p.note', t('和原文一样，没有变化', 'No change'))); });
};
function issueLi(x, redraw) {
  if (x.edit && S.p.edits.find((e) => e.id === x.edit)?.state === 'accepted') x.done = true; freshKey(x);
  const res = h('div'); const st = task('write/check/fix/' + x.id); const e = x.edit && S.p.edits.find((y) => y.id === x.edit); if (e?.state === 'todo') fill(res, editList([e]));
  const fix = () => st.run(t('AI 正在改这一段…', 'Fixing this paragraph…'), async ({ signal }) => { const es = await rewritePara(x.src, `Fix this problem: ${x.text}${x.fix ? `\nSuggested fix: ${x.fix}` : ''}`, { signal, task: t('按体检结果改写', 'Fix a problem from the draft check') }); if (es[0]) x.edit = es[0].id; touch(); fill(res, es.length ? editList(es) : h('p.note', t('没有改出不同的', 'No change'))); });
  return h('li', { class: x.done ? 'off' : '' }, h('div.fill', h('div.row.split-meta', tag(ISSUE()[x.kind] || x.kind, 'warn'), x.sec ? h('small', x.sec) : null, x.src ? srcLink(x.src, x.n ? `P${x.n}` : t('原文', 'Source')) : null, x.done ? tag(t('处理好了', 'Done'), 'good') : null), h('p', x.text), x.fix ? h('p.why', t('建议：', 'Suggestion: ') + x.fix) : null,
    row(x.src && !x.done && !x.float ? btn(t('让 AI 改这段', 'Let the AI fix this paragraph'), fix, 'quiet') : null, btn(x.done ? t('重新打开', 'Reopen') : t('处理好了', 'Mark done'), () => { x.done = !x.done; touch(); redraw(); }, 'quiet')), st.el, res));
}

// ---------- 放进去 ----------
export async function applyMine(w, R, ns, redraw) {
  const P = (n) => ns.includes(n) && R.sel.includes(n); const now = stamp(); const done = {}; const I = w.idea;
  if (P(4) && R.outline && w.outline?.items?.length && !(await ask(t('替换现在的大纲？', 'Replace the current outline?'), t('拆出来的反向大纲会替换现在的大纲。原来的留一份，在“大纲”页可以点“退回原来的大纲”。', 'The reverse outline replaces your current one. The old one is kept; restore it on the Outline page.'), t('替换', 'Replace')))) return;
  if (P(1) && R.one?.text.trim()) { if (I.one?.trim() && I.hist.at(-1) !== I.one) I.hist.push(I.one); if (I.hist.length) I.hist.push(R.one.text); I.one = R.one.text; I.oneAi = true; I.ok = ''; I.asks = []; done[1] = now; }
  if (P(2) && R.card) { let k = 0; for (const [f, x] of Object.entries(R.card)) if (x.on && x.text.trim()) { I.card[f] = x.text; (I.cardAi ||= {})[f] = true; k++; } if (k) done[2] = now; }
  if (P(3) && R.contribs) { let k = 0; for (const x of R.contribs.filter((y) => y.on && y.text.trim())) { if (I.contribs.some((y) => similar(y.text, x.text) > 0.8)) continue; I.contribs.push({ id: uid(), text: x.text, ev: x.ev, ai: true, src: x.src }); k++; } if (k) done[3] = now; }
  if (P(4) && R.outline) {
    if (w.outline?.items?.length) w.outlineOld = { at: now, outline: w.outline };
    w.outline = { at: now, from: 'split', items: R.outline.map((x) => ({ id: uid(), title: x.title, level: x.level, goal: x.goal, share: 0, key: x.key, paras: x.paras.map((p) => ({ id: uid(), point: p.point, orig: p.point, src: p.src, done: true, ai: true, role: R.put[5] !== false && R.sel.includes(5) ? p.role : '', issue: R.sel.includes(12) ? p.issue : '', ev: R.put[6] !== false && R.sel.includes(6) ? [...p.ev, ...(p.need ? [`need:${p.need}`] : [])] : [] })) })) };
    for (const x of R.outline) if (x.goal && !S.p.goals[x.key]?.goal) S.p.goals[x.key] = { goal: x.goal };
    done[4] = now; if (R.sel.includes(5) && R.put[5] !== false) done[5] = now; if (R.sel.includes(6) && R.put[6] !== false) done[6] = now;
  }
  if (P(7) && R.shares) { const B = w.budget; B.share ||= {}; const targets = w.outline?.items?.length ? w.outline.items.filter((x) => x.level === Math.min(...w.outline.items.map((y) => y.level))).map((x) => [x.id, x.title]) : R.shares.map((x) => [x.key, x.title]); for (const x of R.shares) { const m = targets.find(([, ti]) => similar(ti, x.title) >= 0.8); if (m) B.share[m[0]] = x.share; } done[7] = now; }
  if (P(8) && R.mats) { let k = 0; for (const x of R.mats.filter((y) => y.on && y.text.trim() && !w.mats.some((m) => m.text === y.text))) { w.mats.push({ id: uid(), kind: x.kind, title: x.title, text: x.text, date: today(), from: t('草稿体检', 'Draft check'), ai: true, src: x.src }); k++; } if (k) done[8] = now; }
  if (P(9)) { let k = 0; for (const x of R.symbols || []) if (x.on && x.meaning.trim()) { w.symbols[x.sym] = x.meaning; k++; } for (const x of R.terms || []) if (x.on && !w.terms.some((y) => y.pref === x.pref)) { w.terms.push({ id: uid(), pref: x.pref, avoid: x.avoid, why: x.why, ai: true }); k++; } if (k) done[9] = now; }
  if (P(11) && R.status) { let k = 0; for (const x of R.status.filter((y) => y.on)) { const st = (w.sec[x.key] ||= {}); st.status = x.status; st.todo = x.todo; k++; } if (k) done[11] = now; }
  if (P(13) && R.bi) { const d = doc(); const zh = paperLang() === 'Chinese'; let k = 0; for (const x of R.bi.filter((y) => y.on)) { const s = d.sections.find((y) => y.key === x.key); if (!s) continue; w.bi[x.key] = sectionParas(d, s, false).map((p) => { const v = stripComments(p.text).trim(); return { id: uid(), zh: zh ? v : '', en: zh ? '' : v, orig: p.text }; }); k++; } if (k) done[13] = now; }
  if (!Object.keys(done).length) { toast(t('没有新的可放：要么没勾选，要么那边已经有了', 'Nothing new to add: either nothing is ticked, or it is already there'), 'bad'); return; }
  R.done = { ...(R.done || {}), ...done }; touch(); redraw();
}
