// 起草 · 拆文章：把一篇文章拆成起草里的各个部分。拆完先预览，勾选的才放进去
// 别人的论文（资料库 PDF）：学它的结构和写法、做读书笔记；自己的草稿（当前稿件，包括 AI 写的）：反过来整理出构思、大纲、证据和问题，再一段段改
import { h, t, fill, uid, toast, clip, explainIn, stamp, ask, today } from '../../core.js';
import { S, doc, touch, bib, secName, pickInput } from '../../store.js';
import { chat, parseItems, one, pool, AiError } from '../../ai.js';
import { similar, cleanDoi, authorLine } from '../../bib.js';
import { countWords, sectionParas, stripComments, detex } from '../../latex.js';
import { editList, findQuote } from '../../edits.js';
import { head, btn, row, tag, task, seg, area, goBtn } from '../../ui.js';
import { brief, fullText, numbered, paperLang } from '../../context.js';
import { addPdf, pagesOf, verifyQuote, itemName } from '../../pdf.js';
import { search, checkRef } from '../../litapi.js';
import { addToBib } from '../refs.js';
import { KIND_OF } from '../../templates.js';
import { symbolsOf } from './norms.js';
import { shares } from './plan.js';
import { W, noPaper, ROLES, roleName, paraKey, srcLink, quoteTag, pageLink, rewritePara, freshKey, MAT_KINDS, STATUS, secWords } from './common.js';
import { ASSET_V, assignSecs, pdfAssets, eqTex, srcAssets, assetIssues, assetPanel, assetChips, assetsToMats } from './assets.js';
import { pdfBytes, savePdfBytes } from '../../pdf.js';

/** [编号, 名字, { mine: 自己的草稿放到哪, other: 别人的论文放到哪 }] */
const PARTS = () => [
  [1, t('一句话贡献', 'One-sentence contribution'), { mine: t('放进 构思', 'into Idea'), other: t('放进这篇的笔记卡', 'into its reading card') }],
  [2, t('研究问题卡', 'Problem card'), { mine: t('放进 构思', 'into Idea'), other: t('放进这篇的笔记卡', 'into its reading card') }],
  [3, t('贡献点和证据', 'Contributions and evidence'), { mine: t('放进 构思', 'into Idea'), other: t('放进这篇的笔记卡', 'into its reading card') }],
  [4, t('反向大纲', 'Reverse outline'), { mine: t('放进 大纲', 'into Outline'), other: t('放进 大纲 → 范文结构', 'into Outline → Model papers') }],
  [5, t('每段的作用', 'Role of each paragraph'), { mine: t('标在大纲的每段上', 'on each outline paragraph'), other: t('放进 范文结构', 'into Model papers') }],
  [6, t('证据地图', 'Evidence map'), { mine: t('放进 大纲 → 证据地图', 'into Outline → Evidence map'), other: t('放进 范文结构', 'into Model papers') }],
  [7, t('篇幅比例', 'Length shares'), { mine: t('放进 大纲 → 篇幅预算', 'into Outline → Length budget'), other: t('放进 范文结构', 'into Model papers') }],
  [8, t('素材卡', 'Material cards'), { mine: t('放进 素材', 'into Materials'), other: t('放进 素材', 'into Materials') }],
  [9, t('符号、缩写、术语', 'Symbols and terms'), { mine: t('放进 规范', 'into Conventions'), other: t('放进 规范 → 术语表', 'into Conventions → Glossary') }],
  [10, t('引用的文献', 'Cited references'), { mine: t('核对 .bib 里的条目是不是真的存在', 'check that the .bib entries exist'), other: t('勾选的加进 .bib', 'add the ticked ones to .bib') }],
  [11, t('进度看板', 'Progress board'), { mine: t('放进 进度 → 看板', 'into Progress → Board') }],
  [12, t('结构问题清单', 'Structural problems'), { mine: t('留在这一页，每条能让 AI 改那一段', 'stays here; the AI can fix each paragraph') }],
  [13, t('中英对照', 'Bilingual'), { mine: t('放进 中英对照', 'into Bilingual') }],
  [14, t('范文空骨架', 'Template skeleton'), { other: t('替换 大纲，只留每段怎么写', 'replaces the Outline with how-to points') }],
  [15, t('图、表、公式', 'Figures, tables, equations'), { mine: t('逐个列出来：编号、标题、有没有被正文引用', 'listed one by one: number, caption, referred to or not'), other: t('从原页截出来，表格拆成单元格，公式还原成 LaTeX；勾选的表格和公式放进 素材', 'cropped from the page; tables split into cells, equations rebuilt as LaTeX; ticked ones go to Materials') }],
];
const DEF = { mine: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15], other: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 14, 15] };
const CARD_MINE = () => [['problem', t('问题', 'Problem')], ['gap', t('缺口', 'Gap')], ['method', t('方法', 'Method')], ['evidence', t('证据', 'Evidence')], ['conclusion', t('结论', 'Conclusion')]];
const CARD_OTHER = () => [['problem', t('研究问题', 'Problem')], ['gap', t('缺口', 'Gap')], ['method', t('方法', 'Method')], ['evidence', t('数据和实验', 'Data and experiments')], ['conclusion', t('主要结论', 'Main findings')], ['limit', t('局限', 'Limitations')]];
const NOTE_OF = { problem: 'problem', gap: 'gap', method: 'method', evidence: 'data', conclusion: 'result', limit: 'limit' }; // 别人的论文 → 读文献笔记卡的格子
const ISSUE = () => ({ evidence: t('缺证据', 'No evidence'), intro: t('引言缺步骤', 'Introduction'), claim: t('说过头了', 'Overclaim'), order: t('顺序', 'Order'), repeat: t('重复', 'Repetition'), para: t('段落', 'Paragraph'), other: t('其他', 'Other') });
const CHK = () => ({ ok: [t('对得上', 'Matches'), 'good'], diff: [t('信息有出入', 'Details differ'), 'warn'], weak: [t('只找到相近的', 'Only a close match'), 'warn'], none: [t('数据库里没查到', 'Not found'), 'bad'], wrongdoi: [t('DOI 对不上', 'Wrong DOI'), 'bad'], error: [t('没查成', 'Check failed'), 'warn'] });
const sorted = (s) => [...s].sort((a, b) => a - b);
const numOf = (v) => Number(String(v ?? '').replace(/\D/g, '')) || 0;
const loose = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[^a-z0-9\u3400-\u9fff]+/g, '');
const lines = (s) => String(s || '').split('\n').map((x) => x.replace(/^[-*•\d.)\s]+/, '').trim()).filter(Boolean);
/** 同一篇：标题几乎一样，或者一个是另一个去掉副标题的样子（参考文献列表里常把副标题截掉） */
const mainTitle = (s) => String(s || '').split(/\s*[:：?？]\s+|\s+[-–—]\s+/)[0];
export function sameTitle(a, b) { const x = loose(a); const y = loose(b); if (!x || !y) return false; return similar(a, b) > 0.9 || (Math.min(x.length, y.length) >= 20 && (x === loose(mainTitle(b)) || y === loose(mainTitle(a)))); }
const inBib = (x) => bib().some((b) => (x.doi && b.doi === x.doi) || (b.title && sameTitle(b.title, x.title)));

export async function split(el) {
  if (!S.p) { noPaper(el); return; }
  const w = W(); const SP = (w.split ||= { mode: 'mine', item: '' }); SP.on ||= {}; SP.on.mine ||= DEF.mine.slice(); SP.on.other ||= DEF.other.slice(); SP.res ||= {};
  if (!SP.v15) { for (const m of ['mine', 'other']) if (!SP.on[m].includes(15)) SP.on[m].push(15); SP.v15 = true; } // 后来加的“图、表、公式”，以前用过的也默认勾上
  const tk = task('write/split'); const box = h('div');
  const importPdf = () => pickInput({ accept: '.pdf', multiple: false, onFiles: ([f]) => tk.run(t('正在读取 PDF…', 'Reading the PDF…'), async ({ say }) => { const it = await addPdf(f, (a, b) => say(`${clip(f.name, 30)} ${a}/${b}`)); if (it.scanned) toast(t('这是扫描版，读不出文字，没法拆', 'This is a scanned PDF with no text; it cannot be taken apart'), 'bad'); else SP.item = it.id; touch(); draw(); }) });
  const start = async (mode, sel, it) => {
    if (!sel.size) { toast(t('先勾选要拆出哪些部分', 'Tick what to take out first'), 'bad'); return; }
    if (mode === 'mine' && !doc().paras.length) { toast(t('稿件里还没有正文，没东西可拆', 'The manuscript has no text yet'), 'bad'); return; }
    if (mode === 'other' && !it) { toast(t('先选或导入一篇 PDF', 'Choose or import a PDF first'), 'bad'); return; }
    const old = SP.res[mode]; if (old && !Object.keys(old.done || {}).length && !(await ask(t('重新拆？', 'Take it apart again?'), t('上次拆出来、还没放进去的结果会被替换。', 'The previous result, not added yet, will be replaced.'), t('重新拆', 'Again')))) return;
    tk.run(t('正在拆文章…', 'Taking the paper apart…'), async (ctx) => { const R = mode === 'mine' ? await runMine(w, sel, ctx) : await runOther(w, it, sel, ctx, null, null, (r) => { SP.res[mode] = r; touch(); draw(); }); SP.res[mode] = R; touch(); draw(); });
  };
  // 只要图、表、公式：本机完成，不用 AI。已经拆过这一篇的，补进原来的结果里
  const assetsOnly = async (mode, it) => {
    if (mode === 'mine' && !doc().paras.length) { toast(t('稿件里还没有正文，没东西可拆', 'The manuscript has no text yet'), 'bad'); return; }
    if (mode === 'other' && !it) { toast(t('先选或导入一篇 PDF', 'Choose or import a PDF first'), 'bad'); return; }
    const old = SP.res[mode]; const same = old && (mode === 'mine' || old.item === it.id); const name = clip(old?.name || '', 40);
    if (old && !same && !Object.keys(old.done || {}).length && !(await ask(t('换成这一篇？', 'Switch to this paper?'), t(`上次拆的是“${name}”，还没放进去的结果会被替换。`, `The last result is for “${name}”. Parts not added yet will be replaced.`), t('继续', 'Continue')))) return;
    tk.run(t('正在拆图、表、公式…', 'Taking out figures, tables and equations…'), async (ctx) => {
      const R = same ? old : { mode, at: stamp(), sel: [15], put: {}, done: {}, fails: [], ...(mode === 'other' ? { item: it.id, name: itemName(it) } : {}) };
      if (mode === 'mine') R.assets = srcAssets(doc()); else await pdfAssets(R, it, ctx);
      if (!R.sel.includes(15)) R.sel = sorted([...R.sel, 15]); R.fails = (R.fails || []).filter((f) => f.id !== 'assets'); SP.res[mode] = R; touch(); draw();
    });
  };
  const retry = (R) => tk.run(t('正在重试没完成的几步…', 'Retrying the failed steps…'), async (ctx) => {
    const only = (R.fails || []).map((f) => f.id); const sel = new Set(R.sel);
    if (R.mode === 'mine') await runMine(w, sel, ctx, R, only); else { const it = S.p.lib.find((x) => x.id === R.item); if (!it) throw new Error(t('这篇 PDF 已经从资料库移除了', 'This PDF was removed from the library')); await runOther(w, it, sel, ctx, R, only); }
    touch(); draw(); if (!R.fails.length) toast(t('都补上了', 'All steps are done now'), 'good');
  });
  const draw = () => {
    const mode = SP.mode; const sel = new Set(SP.on[mode]); const pdfs = S.p.lib.filter((x) => x.type === 'pdf' && !x.scanned); const d = doc();
    if (mode === 'other' && !pdfs.some((x) => x.id === SP.item)) SP.item = pdfs[0]?.id || '';
    const it = pdfs.find((x) => x.id === SP.item);
    const src = mode === 'mine'
      ? h('p.note', d.paras.length ? t(`当前稿件“${S.p.name}”：${d.sections.filter((s) => !s.abstract).length} 节，${d.paras.length} 段，约 ${d.words} 词。你自己写的、或者让 AI 写出来的草稿都可以拆。`, `This manuscript, “${S.p.name}”: ${d.sections.filter((s) => !s.abstract).length} sections, ${d.paras.length} paragraphs, about ${d.words} words. Your own draft or one written with AI help.`) : t('当前稿件还没有正文。先写一些，或者打开已有的稿件。', 'This manuscript has no text yet. Write some or open an existing one.'))
      : [row(pdfs.length ? h('label.check', t('拆哪一篇', 'Paper'), h('select', { value: SP.item, 'aria-label': t('拆哪一篇', 'Paper'), onchange: (e) => { SP.item = e.target.value; touch(); draw(); } }, pdfs.map((x) => h('option', { value: x.id }, clip(itemName(x), 70))))) : h('span', t('资料库里还没有能读的 PDF。', 'No readable PDFs in the library yet.')), btn(t('导入 PDF', 'Import a PDF'), importPdf)), it ? bytesNote(it, draw) : null];
    const parts = h('div.split-parts', PARTS().filter((p) => p[2][mode]).map(([n, name, to]) => h('label.check', h('input', { type: 'checkbox', checked: sel.has(n), onchange: (e) => {
      if (e.target.checked) sel.add(n); else sel.delete(n); const more = mode === 'mine' && e.target.checked && (n === 5 || n === 6) && !sel.has(4); if (more) sel.add(4); SP.on[mode] = sorted(sel); touch(); if (more) draw(); } }), h('span', h('span', `${n} ${name}`), h('small', to[mode])))));
    const note = mode === 'mine' ? t('AI 只用稿件里的文字。每条都标出来自哪一段，点“原文”能跳回去；摘的原话在稿件里找不到的会标红、默认不勾。勾了 10 会把 .bib 条目的标题发给 Crossref 和 OpenAlex 核对。', 'The AI uses only the manuscript. Each item shows the paragraph it came from; click “Source” to jump there. Quotes not found in the manuscript are marked red and left unticked. Part 10 sends .bib titles to Crossref and OpenAlex.')
      : t('AI 只用这篇 PDF 的文字。每条都带页码，点页码能看原页；摘的原话在 PDF 里找不到的会标红、默认不勾。拆出来的东西只放进笔记卡、范文结构、素材和术语表，不会当成你自己的构思。', 'The AI uses only this PDF. Each item has a page; click it to see the page. Quotes not found in the PDF are marked red and left unticked. Results go to the reading card, model papers, materials and glossary, never into your own idea.');
    const R = SP.res[mode] && (mode === 'mine' || SP.res[mode].item === SP.item) ? SP.res[mode] : null;
    fill(box, src, h('h3', t('拆出哪些部分', 'What to take out')), parts,
      row(btn(t('开始拆', 'Take it apart'), () => start(mode, sel, it), 'main'), btn(t('只拆图、表、公式（不用 AI）', 'Only figures, tables, equations (no AI)'), () => assetsOnly(mode, it)), btn(t('全选', 'All'), () => { SP.on[mode] = PARTS().filter((p) => p[2][mode]).map((p) => p[0]); touch(); draw(); }, 'quiet'), btn(t('全不选', 'None'), () => { SP.on[mode] = []; touch(); draw(); }, 'quiet')),
      h('small', note), tk.el, R ? [failBox(R, () => retry(R)), oldNote(R, () => assetsOnly(mode, it)), mode === 'mine' ? mineView(w, R, tk, draw) : otherView(w, R, tk, draw)] : null);
  };
  fill(el, head(t('拆文章', 'Take apart'), t('把一篇文章拆成起草里的各个部分。别人的论文：学它的结构和写法、做读书笔记；你自己的草稿（包括 AI 写的）：反过来整理出构思、大纲和问题，再一段段改。拆完先预览，勾选的才放进去。', 'Take a paper apart into the drafting parts. Someone else’s paper: learn its structure and take reading notes. Your own draft (AI-written included): recover the idea, outline and problems, then revise paragraph by paragraph. You preview first; only what you tick is added.')),
    seg([['mine', t('自己的草稿（当前稿件）', 'My draft (this manuscript)')], ['other', t('别人的论文（资料库 PDF）', 'Someone else’s paper (library PDF)')]], SP.mode, (v) => { SP.mode = v; touch(); draw(); }, t('拆哪种文章', 'What to take apart')), box);
  draw();
}

/** 以前导入的 PDF 只存了文字：拆图表公式要原文件，提示补上（会核对是不是同一篇） */
function bytesNote(it, redraw) {
  const el = h('div');
  pdfBytes(it).then((b) => { if (b) return; fill(el, h('p.note', t('这篇导入时只存了文字，拆图、表、公式需要原 PDF 文件。', 'Only the text of this paper was kept at import; figures, tables and equations need the original PDF.'), ' ', btn(t('补上原 PDF 文件', 'Add the original PDF'), () => pickInput({ accept: '.pdf', multiple: false, onFiles: async ([f]) => {
    const buf = await f.arrayBuffer(); const { readPdf } = await import('../../pdf.js'); const { pages } = await readPdf(buf.slice(0)); const old = await pagesOf(it);
    const same = pages.length === old.length && similar(pages.slice(0, 2).join(' ').slice(0, 1500), old.slice(0, 2).join(' ').slice(0, 1500)) > 0.8;
    if (!same) { toast(t('这份 PDF 和资料库里的那篇对不上（页数或开头的文字不同），没有用它。', 'This PDF does not match the one in the library (pages or opening text differ); it was not used.'), 'bad'); return; }
    await savePdfBytes(it, buf); toast(t('已补上，可以拆图、表、公式了', 'Added. Figures, tables and equations can be taken out now.'), 'good'); redraw();
  } }), 'quiet'))); });
  return el;
}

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

/** 一步一步跑：某一步失败不连累别的步，全都失败才报错。返回没完成的步骤 */
async function runSteps(steps, say, signal) {
  let n = 0; const fails = []; const errs = [];
  const go = async (s) => { try { await s.fn(); } catch (e) { if (e.name === 'AbortError' || signal?.aborted) throw e; if (!(e instanceof AiError) && e.constructor !== Error) console.error(e); fails.push({ id: s.id, name: s.name, msg: e.message || String(e) }); errs.push(e); } say(t(`已完成 ${++n} / ${steps.length} 步`, `${n} of ${steps.length} steps done`)); };
  await Promise.all(steps.filter((x) => x.first).map(go)); // 别的步要用它们的结果；它们之间互不相干，一起做
  await pool(steps.filter((x) => !x.first), 2, go);
  if (steps.length && fails.length === steps.length) throw errs[0];
  return fails;
}

/** R0、only：重试时传入上次的结果和没完成的步骤 */
async function runMine(w, sel, { signal, say }, R0 = null, only = null) {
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
    const r = await chat({ task: t('拆文章：构思和贡献', 'Take apart: idea and contributions'), signal, system: `Task: take apart the author's own draft (it may have been written with AI help) into planning notes, so the author can check it and revise it. Use ONLY what the draft says; add nothing from elsewhere. [P…] numbers mark paragraphs; give the number each item comes from. Copy quotes exactly, character for character. Write text, ev, why and fix in ${explainIn()}; keep technical terms, method names and numbers as in the draft.\nReturn only these blocks:\n${blocks.map((b) => `- ${b}`).join('\n')}`, user: `${brief()}\n\n${syms.length ? `Symbols used: ${syms.map((x) => x.sym).join('   ')}\n\n` : ''}Draft:\n${ft.text}` });
    const o = one(r, 'one'); if (has(1) && o?.text) { R.one = { text: o.text, ...at(o.p), quote: o.quote || '', ok: found(o.quote) }; R.put[1] = !I.one?.trim() && R.one.ok !== false; }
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
      const r = await chat({ task: t('拆文章：反向大纲', 'Take apart: reverse outline'), signal, system: SEC_SYS(), user: `${brief()}\n\n${clip(text, 30000)}` });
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
/** early(R)：图表公式截好了就先显示，不等 AI */
async function runOther(w, it, sel, { signal, say }, R0 = null, only = null, early = null) {
  const pages = await pagesOf(it); if (!pages.length) throw new Error(t('这份 PDF 没有读出文字', 'No text could be read from this PDF'));
  const has = (n) => sel.has(n); const R = R0 || { mode: 'other', at: stamp(), sel: sorted(sel), item: it.id, name: itemName(it), put: {}, done: {}, words: countWords(pages.join(' ')) };
  const all = pages.map((p, i) => `[page ${i + 1}]\n${p}`).join('\n\n'); const cut = refsAt(all); const body = cut > 0 ? all.slice(0, cut) : all; R.cut = body.length > 120000;
  const check = (q, pg) => { const v = q ? verifyQuote(q, pages, numOf(pg)) : null; return { page: v || numOf(pg), ok: q ? !!v : null, quote: q || '' }; };
  const steps = []; const chunks = pageChunks(body.slice(0, 120000));
  if ([4, 5, 6, 7, 14].some(has)) {
    // 先拿章节目录：每段只给开头，输入短、输出也短
    const heads = body.split(/\n\n+/).map((x) => clip(x.trim(), 200)).filter(Boolean).join('\n\n').slice(0, 40000);
    steps.push({ id: 'outline', first: true, name: t('章节结构', 'Sections'), fn: async () => {
      const r = await chat({ task: t('拆文章：章节结构', 'Take apart: sections'), signal, system: `Task: list the sections and subsections of this published paper in order, so another author can learn from its structure. Each block of the text is the opening of one paragraph; headings usually start a block. Copy each heading exactly as printed, give a generic name another paper could use (for example "Problem formulation", "Proposed method") and say in one sentence what the section does for the argument. Write generic and role in ${explainIn()}.\nReturn for each section: <s n="1, 2, …" level="1|2" page="n"><head>heading, verbatim</head><generic>generic name</generic><role>what it does</role></s>\nthen <moves>the steps of the introduction, one per line</moves>`, user: `Paper: ${it.title}\n\n${heads}` });
      const ss = parseItems(r, 's').filter((x) => x.head); if (!ss.length) throw new Error(t('没认出章节标题', 'No section headings were recognised')); const sh = shares(pages, ss.map((x) => x.head));
      R.struct = { moves: lines(one(r, 'moves')?.text), secs: ss.map((x, i) => ({ n: numOf(x.n) || i + 1, head: x.head, generic: x.generic || '', level: numOf(x.level) === 2 ? 2 : 1, role: x.role || '', share: sh[i], found: sh[i] !== null, page: numOf(x.page), paras: [] })) };
      R.put[14] ??= !w.outline?.items?.length;
    } });
    // 再按页分块逐段拆
    chunks.forEach((c, k) => steps.push({ id: `paras${k}`, name: t(`逐段拆：第 ${c.from}–${c.to} 页`, `Paragraphs: pages ${c.from}–${c.to}`), fn: async () => {
      if (!R.struct?.secs.length) throw new Error(t('要先拆出章节结构，这一步才能做', 'The sections must be found first'));
      const r = await chat({ task: t('拆文章：逐段拆', 'Take apart: paragraphs'), signal, system: `Task: go through the main body paragraphs in this part of a published paper, so another author can learn how it is written. Skip captions, footnotes, lone equations, page headers and the references; at most 25 paragraphs. The paper's sections are listed; say which one each paragraph belongs to. For each paragraph give its role, what it says in one sentence, the evidence it uses, and a content-free instruction for writing such a paragraph in another paper. Write point and how in ${explainIn()}.\nReturn for each paragraph: <p s="section number from the list" role="${ROLES().map((x) => x[0]).join('|')}" page="n"><point>what it says</point><ev>figures, tables, equations or citations it relies on, or empty</ev><how>instruction, for example: point out what current methods cannot do, naming two or three families with citations</how><quote>its first sentence, verbatim</quote></p>\nIf this part has no body paragraphs, return NONE.`, user: `Paper: ${it.title}\nSections:\n${R.struct.secs.map((s) => `${s.n}. ${s.head}`).join('\n')}\n\nThis part (pages ${c.from}–${c.to}):\n${c.text}` });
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
    const r = await chat({ task: t('拆文章：读书笔记', 'Take apart: reading notes'), signal, system: `Task: make reading notes on this paper using only its text. Write text, ev, title, meaning in ${explainIn()}; keep method names and numbers as in the paper. For every item copy one supporting sentence verbatim with its page.\nReturn only these blocks:\n${blocks.map((b) => `- ${b}`).join('\n')}`, user: `Paper: ${it.title}\n\n${body.slice(0, 50000)}` });
    const c = w.notes[it.id] || {};
    const o = one(r, 'one'); if (has(1) && o?.text) { R.one = { text: o.text, ...check(o.quote, o.page) }; R.put[1] = !c.one && R.one.ok !== false; }
    if (has(2)) { R.card = {}; for (const x of parseItems(r, 'card')) if (x.f && x.text && NOTE_OF[x.f]) { const v = check(x.quote, x.page); R.card[x.f] = { text: x.text, ...v, on: !(c[NOTE_OF[x.f]] || '').trim() && v.ok !== false }; } }
    if (has(3)) R.contribs = parseItems(r, 'c').filter((x) => x.text).map((x) => { const v = check(x.quote, x.page); return { id: uid(), text: x.text, ev: x.ev || '', ...v, on: v.ok !== false }; });
    if (has(8)) R.mats = parseItems(r, 'm').filter((x) => x.text).map((x) => { const v = check(x.quote, x.page); return { id: uid(), kind: MAT_KINDS()[x.kind] ? x.kind : 'note', title: x.title || clip(x.text, 30), text: x.text, ...v, on: v.ok !== false }; });
    if (has(9)) R.terms = parseItems(r, 't').filter((x) => x.term).map((x) => { const v = check(x.quote, x.page); return { id: uid(), term: x.term, zh: x.zh || '', meaning: x.meaning || '', ...v, on: v.ok !== false && !(w.glossary || []).some((g) => loose(g.term) === loose(x.term)) }; });
  } });
  if (has(10)) steps.push({ id: 'refs', name: t('参考文献列表', 'Reference list'), fn: async () => {
    const refs = cut > 0 ? all.slice(cut, cut + 30000) : all.slice(Math.floor(all.length * 0.7)).slice(-30000); const L = loose(refs);
    const r = await chat({ task: t('拆文章：参考文献', 'Take apart: references'), signal, system: `Task: list the entries of this paper's reference list, in order.${cut > 0 ? '' : ' The text is the end of the paper; find the reference list in it.'} Copy each title exactly as printed. At most 80 entries.\nReturn for each entry: <r n="its number as printed, or empty"><title>title</title><authors>Family, Given; Family, Given</authors><year>yyyy</year><venue>journal, conference or publisher</venue><doi>DOI if printed, or empty</doi></r>\nIf there is no reference list, return NONE.`, user: refs });
    R.refs = parseItems(r, 'r').filter((x) => x.title).map((x) => ({ id: uid(), n: x.n || '', title: x.title, authors: parseAuthors(x.authors), year: (String(x.year || '').match(/\d{4}/) || [''])[0], venue: x.venue || '', doi: cleanDoi(x.doi), ok: L.includes(loose(x.title).slice(0, 50)), on: false }));
  } });
  // 图、表、公式：在本机从原页截出来（和拆章节同时做，不等 AI），再让 AI 把公式还原成 LaTeX
  if (has(15)) {
    steps.push({ id: 'assets', first: true, name: t('截出图、表、公式（本机）', 'Cropping figures, tables and equations (local)'), fn: async () => { await pdfAssets(R, it, { signal, say }); early?.(R); } });
    steps.push({ id: 'eqtex', name: t('公式还原成 LaTeX', 'Equations to LaTeX'), fn: async () => { if (!R.assets) throw new Error(t('要先截出公式，这一步才能做', 'The equations must be cropped first')); await eqTex(R, { signal, say }); } });
  }
  // 章节结构要重做的话，逐段的结果也得跟着重做；图表公式重截了，公式也要重新还原
  if (only?.includes('outline')) only = [...only, ...steps.filter((s) => s.id.startsWith('paras')).map((s) => s.id)];
  if (only?.includes('assets')) only = [...only, 'eqtex'];
  R.fails = await runSteps(only ? steps.filter((s) => only.includes(s.id)) : steps, say, signal);
  assignSecs(R);
  if (R.struct) for (const s of R.struct.secs) s.paras.sort((a, b) => a.chunk - b.chunk || a.i - b.i);
  return R;
}

// ---------- 预览 ----------
/** 有几步没完成：说清楚是哪几步、为什么，可以只重试这几步 */
const failBox = (R, retry) => (R.fails?.length ? h('div.split-fail', { role: 'alert' }, h('strong', t(`有 ${R.fails.length} 步没完成，下面缺了对应的部分：`, `${R.fails.length} step(s) did not finish, so those parts are missing below:`)), h('ul', R.fails.map((f) => h('li', h('span', f.name), t('：', ': '), h('small', f.msg)))), row(btn(t('只重试这几步', 'Retry just these steps'), retry, 'main'))) : null);
/** 以前拆的结果：没有图表公式，或者是旧方法截的 */
const oldNote = (R, go) => { if (R.mode !== 'other' || R.fails?.some((f) => f.id === 'assets') || (R.assets && R.av === ASSET_V)) return null; return h('p.note', R.assets ? t('这篇的图表公式是用旧方法截的，表格可能配错编号。', 'These crops were made with the old method; some tables may carry the wrong number.') : t('这次结果里没有图、表、公式。', 'This result has no figures, tables or equations.'), ' ', btn(R.assets ? t('重新截一遍', 'Crop them again') : t('现在补拆', 'Take them out now'), go, 'quiet')); };
const onBox = (x, k = 'on', label = t('要这一条', 'Keep this')) => h('input', { type: 'checkbox', checked: !!x[k], 'aria-label': label, onchange: (e) => { x[k] = e.target.checked; touch(); } });
function partCard(R, n, kids, { note = '', toggle = true } = {}) {
  const p = PARTS().find((x) => x[0] === n); if (R.put[n] === undefined) R.put[n] = true;
  return h('article.card.split-part', h('header', toggle ? h('label.check', onBox(R.put, n, t('放进去', 'Add')), h('strong', `${n} ${p[1]}`)) : h('strong', `${n} ${p[1]}`), h('small', p[2][R.mode]), R.done?.[n] && tag(t(`已放入 ${R.done[n]}`, `Added ${R.done[n]}`), 'good')), note ? h('p.note', note) : null, kids);
}
const itemLi = (x, kids) => h('li', { class: x.ok === false ? 'split-bad' : '' }, onBox(x), h('div.fill', kids));
const evName = (v) => v.replace(/^(cite|ref|mat):/, '');

function mineView(w, R, tk, redraw) {
  const I = w.idea; const meta = (x) => h('div.row.split-meta', srcLink(x.src, x.n ? `P${x.n}` : t('原文', 'Source')), quoteTag(x.ok));
  const out = [h('h3', t(`拆好了 · ${R.at}`, `Taken apart · ${R.at}`)), h('p.note', t('先看一遍：每项能改、能不勾。点“原文”跳回稿件那一段。最下面点“把勾选的放进去”。', 'Look it over: edit anything, untick what you do not want, click “Source” to see the paragraph. Then add the ticked parts at the bottom.')), R.cut ? h('p.note', t('稿件很长，构思、贡献、素材只看了前面约 6 万字。', 'The manuscript is long; the idea, contributions and materials come from the first 60,000 characters.')) : null];
  if (R.one) out.push(partCard(R, 1, [I.one?.trim() ? h('small', t('现在写的：', 'Now: ') + I.one) : null, area(R.one.text, (v) => { R.one.text = v; touch(); }, { rows: 2, 'aria-label': t('一句话贡献', 'One-sentence contribution') }), meta(R.one)], { note: I.one?.trim() ? t('放进去会替换现在这句，原来的留在“以前的版本”里。', 'This replaces the current sentence; the old one stays in the history.') : '' }));
  if (R.card) out.push(partCard(R, 2, h('div.cards', CARD_MINE().filter(([k]) => R.card[k]).map(([k, n]) => { const x = R.card[k]; return h('div.field', h('label.check', onBox(x), h('span', n)), I.card[k]?.trim() ? h('small', t('现在：', 'Now: ') + clip(I.card[k], 120)) : null, area(x.text, (v) => { x.text = v; touch(); }, { rows: 2, 'aria-label': n }), meta(x)); })), { note: t('勾上的格子会替换现在的内容；已经写过的默认不勾。', 'Ticked fields replace what is there; fields you already wrote are unticked.') }));
  if (R.contribs) out.push(partCard(R, 3, R.contribs.length ? h('ul.list', R.contribs.map((x) => itemLi(x, [area(x.text, (v) => { x.text = v; touch(); }, { rows: 2, 'aria-label': t('贡献', 'Contribution') }), h('input', { type: 'text', value: x.ev, placeholder: t('靠什么证明：哪个图、表、定理或实验', 'Proven by: which figure, table, theorem or experiment'), oninput: (e) => { x.ev = e.target.value; touch(); } }), !x.ev && tag(t('稿件里没有证据撑着', 'Nothing in the draft proves it'), 'warn'), meta(x)]))) : h('p.note', t('稿件里没有明确写出贡献点。', 'The draft states no contributions.')), { note: I.contribs.length ? t(`会加在现有 ${I.contribs.length} 条后面；和已有的差不多的不会重复加。`, `Added after the ${I.contribs.length} you have; near-duplicates are skipped.`) : '' }));
  if (R.outline) {
    const roles = R.sel.includes(5); const evs = R.sel.includes(6); R.put[5] ??= true; R.put[6] ??= true;
    const para = (p) => { freshKey(p); const res = h('div'); const st = task('write/split/rw/' + p.id); const e = p.edit && S.p.edits.find((x) => x.id === p.edit); if (e?.state === 'todo') fill(res, editList([e]));
      return h('li', h('div.row.split-meta', roles ? h('select', { value: p.role, 'aria-label': t('这一段的作用', 'Role of this paragraph'), onchange: (ev) => { p.role = ev.target.value; touch(); } }, ROLES().map(([k, n]) => h('option', { value: k }, n))) : null, srcLink(p.src, `P${p.n}`), evs ? p.ev.map((v) => tag(evName(v), 'info')) : null, evs && p.need ? h('span.tag.bad', { title: p.need }, t('缺：', 'Needs: ') + clip(p.need, 36)) : null, p.issue ? h('span.tag.warn', { title: `${p.issue}${p.fix ? '\n' + p.fix : ''}` }, clip(p.issue, 36)) : null, p.nopoint ? tag(t('AI 没给要点，先放了开头', 'No point from the AI; the opening is shown')) : null),
        area(p.point, (v) => { p.point = v; touch(); }, { rows: 2, 'aria-label': t(`第 ${p.n} 段的要点`, `Point of paragraph ${p.n}`) }),
        row(btn(t('按改后的要点改写这段', 'Rewrite to the new point'), () => rewriteTo(p, st, res), 'link'), h('small', t('改了要点再点，AI 改写的那段会进“修改”队列', 'Edit the point first; the rewrite goes to the edit queue'))), st.el, res); };
    out.push(partCard(R, 4, [row(roles && h('label.check', onBox(R.put, 5, t('带上每段的作用', 'Include roles')), h('span', t('带上每段的作用（5）', 'Include roles (5)'))), evs && h('label.check', onBox(R.put, 6, t('带上证据', 'Include evidence')), h('span', t('带上每段的证据（6）', 'Include evidence (6)')))),
      R.outline.map((x) => h('div.split-sec', { style: { 'margin-left': x.level > 1 ? '18px' : '0' } }, h('div.row', h('strong', x.title), x.status && tag(STATUS().find((s) => s[0] === x.status)?.[1] || x.status, 'info'), h('small', t(`${x.paras.length} 段`, `${x.paras.length} paragraphs`))), h('input', { type: 'text', value: x.goal, placeholder: t('这一节的目标', 'Goal of this section'), 'aria-label': t('这一节的目标', 'Goal of this section'), oninput: (e) => { x.goal = e.target.value; touch(); } }), x.paras.length ? h('ol.split-ps', x.paras.map(para)) : h('small', t('这一节还没有正文', 'No text in this section yet')), assetChips(R, (R.assets || []).filter((a) => a.secKey === x.key), { mine: true, redraw })))],
    { note: w.outline?.items?.length ? t('放进去会替换现在的大纲；原来的留一份，在“大纲”页能退回。', 'This replaces the current outline; the old one is kept and can be restored on the Outline page.') : t('每段的要点用稿件的语言写。改了要点，可以让 AI 按新要点改写那一段。', 'Points are in the language of the paper. Change a point and the AI can rewrite that paragraph to match.') }));
  }
  if (R.issues) out.push(partCard(R, 12, R.issues.length ? h('ul.list', R.issues.map((x) => issueLi(x, redraw))) : h('p.note', t('没有发现结构上的问题。', 'No structural problems found.')), { toggle: false, note: t('点“让 AI 改这段”，改法会先进“修改”队列，你接受了才写进稿件。', '“Let the AI fix it” queues a rewrite; nothing changes until you accept it.') }));
  if (R.status) out.push(partCard(R, 11, h('div.scroll', h('table', h('thead', h('tr', ['', t('章节', 'Section'), t('现在', 'Now'), t('建议', 'Suggested'), t('还缺什么', 'Still missing')].map((x) => h('th', x)))), h('tbody', R.status.map((x) => h('tr', h('td', onBox(x)), h('td', x.title), h('td', STATUS().find((s) => s[0] === x.cur)?.[1] || '–'), h('td', h('select', { value: x.status, 'aria-label': t('状态', 'Status'), onchange: (e) => { x.status = e.target.value; touch(); } }, STATUS().map(([k, n]) => h('option', { value: k }, n)))), h('td', h('input', { type: 'text', value: x.todo, 'aria-label': t('还缺什么', 'Still missing'), style: { 'min-width': '200px' }, oninput: (e) => { x.todo = e.target.value; touch(); } })))))))));
  if (R.shares) out.push(partCard(R, 7, h('div.scroll', h('table', h('thead', h('tr', [t('章节', 'Section'), t('词数', 'Words'), t('占比', 'Share'), t('范文平均', 'Model papers')].map((x) => h('th', x)))), h('tbody', R.shares.map((x) => h('tr', h('td', x.title), h('td.num', x.words), h('td.num', `${x.share}%`), h('td.num', x.model === null ? '–' : `${x.model}%`)))))), { note: t('放进去会把各节现在的占比填进“篇幅预算”，和范文比一比哪节太长或太短。目标字数要你自己定。', 'Fills the current shares into the length budget so you can compare them with model papers. Set the target length yourself.') }));
  if (R.mats) out.push(partCard(R, 8, R.mats.length ? h('ul.list', R.mats.map((x) => itemLi(x, [h('div.row', h('input', { type: 'text', value: x.title, 'aria-label': t('标题', 'Title'), style: { flex: '1' }, oninput: (e) => { x.title = e.target.value; touch(); } }), h('select', { value: x.kind, 'aria-label': t('类型', 'Kind'), onchange: (e) => { x.kind = e.target.value; touch(); } }, Object.entries(MAT_KINDS()).map(([k, n]) => h('option', { value: k }, n)))), area(x.text, (v) => { x.text = v; touch(); }, { rows: 3, 'aria-label': t('内容', 'Content') }), meta(x)]))) : h('p.note', t('没有摘到可以复用的事实。', 'No reusable facts found.'))));
  if (R.symbols || R.terms) out.push(partCard(R, 9, [R.symbols?.length ? h('div.scroll', h('table', h('thead', h('tr', ['', t('符号', 'Symbol'), t('含义', 'Meaning'), t('现在填的', 'Now')].map((x) => h('th', x)))), h('tbody', R.symbols.map((x) => h('tr', h('td', onBox(x)), h('td.mono', x.sym), h('td', h('input', { type: 'text', value: x.meaning, 'aria-label': t('含义', 'Meaning'), oninput: (e) => { x.meaning = e.target.value; touch(); } }), !x.meaning && tag(t('稿件里没定义', 'Not defined in the draft'), 'warn')), h('td', h('small', w.symbols[x.sym] || '–'))))))) : null,
    R.terms?.length ? h('ul.list', R.terms.map((x) => itemLi(x, [h('span', h('strong', x.pref), t(' 统一用这个，不用 ', ' instead of '), x.avoid.join(t('、', ', '))), x.why ? h('small', ` · ${x.why}`) : null]))) : null, !R.symbols?.length && !R.terms?.length ? h('p.note', t('没有要补的符号含义和要统一的术语。', 'No symbol meanings or terms to add.')) : null],
  { note: t('符号含义只填现在空着的；缩写在“规范 → 术语和缩写”里本机就能查。', 'Only empty meanings are filled; abbreviations are checked locally under Conventions.') }));
  if (R.cites) { const bad = R.cites.filter((x) => !x.inBib || x.retracted || (x.check && x.check !== 'ok')); out.push(partCard(R, 10, [h('p', t(`正文引用了 ${R.cites.length} 条：${R.cites.filter((x) => x.check === 'ok').length} 条在数据库里对得上，${R.cites.filter((x) => x.pdf).length} 条资料库里有全文。`, `${R.cites.length} cited: ${R.cites.filter((x) => x.check === 'ok').length} match a database record, ${R.cites.filter((x) => x.pdf).length} have full text in the library.`)),
    bad.length ? h('ul.list', bad.map((x) => h('li', h('span.mono', x.key), h('div.fill', h('small', clip(x.title, 110))), !x.inBib ? tag(t('.bib 里没有这条', 'Not in .bib'), 'bad') : x.retracted ? tag(t('已撤稿', 'Retracted'), 'bad') : tag(...(CHK()[x.check] || [x.check, 'warn']))))) : h('p.note', t('引用的条目都对得上。', 'Every cited entry matches.')), goBtn(t('去“文献 → 核对”看详情、改条目', 'Details and fixes under References → Check'), 'refs/check')],
  { toggle: false, note: t('AI 写的草稿常有编出来的文献，请重点看红色的。“没查到”不一定是假的：会议论文、书、中文文献常常没收录，自己再搜一下标题。', 'AI-written drafts often cite papers that do not exist; look at the red ones. “Not found” is not proof: conference papers, books and Chinese works are often missing. Search the title yourself.') })); }
  if (R.bi) out.push(partCard(R, 13, h('ul.list', R.bi.map((x) => itemLi(x, [h('span', x.title), h('small', t(` · ${x.n} 段`, ` · ${x.n} paragraphs`)), x.has ? tag(t('已经有对照了，默认不覆盖', 'Already has pairs; kept unless ticked')) : null]))), { note: t('每节的段落一段一行放进“中英对照”，要翻译的话到那里点“空着的…都翻出来”。', 'Each section’s paragraphs go into Bilingual, one row each; translate there.') }));
  if (R.assets) out.push(partCard(R, 15, assetPanel(R, { mine: true, redraw }), { toggle: false, note: t('按稿件源码列出来，编号按出现的先后算。点开能放大看、复制 LaTeX、下载表格；没被正文引用、没有标题的会标出来（也会列进结构问题清单）。', 'Listed from the manuscript source, numbered in order of appearance. Open one to enlarge it, copy LaTeX or download a table. Items never referred to or without a caption are flagged (and listed under structural problems).') }));
  out.push(row(btn(t('把勾选的放进去', 'Add the ticked parts'), () => applyMine(w, R, redraw), 'main'), h('a.btn', { href: '#/revise/edits' }, t('去“修改”看改写', 'See rewrites under Edits'))));
  return out;
}
const rewriteTo = (p, st, res) => {
  if (!p.point.trim() || p.point.trim() === (p.orig || '').trim()) { toast(t('先把要点改成你想要的说法，再点改写。', 'Change the point to what you want first, then rewrite.'), 'bad'); return; }
  st.run(t('AI 正在按新要点改写这一段…', 'Rewriting this paragraph…'), async ({ signal }) => { const es = await rewritePara(p.src, `Make the paragraph say exactly this point: ${p.point}\nWhat it says now: ${p.orig || '(unknown)'}\nKeep what still fits; drop what no longer serves the point.`, { signal }); if (es[0]) p.edit = es[0].id; touch(); fill(res, es.length ? editList(es) : h('p.note', t('和原文一样，没有变化', 'No change'))); });
};
function issueLi(x, redraw) {
  if (x.edit && S.p.edits.find((e) => e.id === x.edit)?.state === 'accepted') x.done = true; freshKey(x);
  const res = h('div'); const st = task('write/split/fix/' + x.id); const e = x.edit && S.p.edits.find((y) => y.id === x.edit); if (e?.state === 'todo') fill(res, editList([e]));
  const fix = () => st.run(t('AI 正在改这一段…', 'Fixing this paragraph…'), async ({ signal }) => { const es = await rewritePara(x.src, `Fix this problem: ${x.text}${x.fix ? `\nSuggested fix: ${x.fix}` : ''}`, { signal, task: t('按结构问题改写', 'Fix a structural problem') }); if (es[0]) x.edit = es[0].id; touch(); fill(res, es.length ? editList(es) : h('p.note', t('没有改出不同的', 'No change'))); });
  return h('li', { class: x.done ? 'off' : '' }, h('div.fill', h('div.row.split-meta', tag(ISSUE()[x.kind] || x.kind, 'warn'), x.sec ? h('small', x.sec) : null, x.src ? srcLink(x.src, x.n ? `P${x.n}` : t('原文', 'Source')) : null, x.done ? tag(t('处理好了', 'Done'), 'good') : null), h('p', x.text), x.fix ? h('p.why', t('建议：', 'Suggestion: ') + x.fix) : null,
    row(x.src && !x.done && !x.float ? btn(t('让 AI 改这段', 'Let the AI fix this paragraph'), fix, 'quiet') : null, btn(x.done ? t('重新打开', 'Reopen') : t('处理好了', 'Mark done'), () => { x.done = !x.done; touch(); redraw(); }, 'quiet')), st.el, res));
}

function otherView(w, R, tk, redraw) {
  const it = S.p.lib.find((x) => x.id === R.item); const c = w.notes[R.item] || {}; const meta = (x) => h('div.row.split-meta', pageLink(it, x.page, x.quote), quoteTag(x.ok));
  const out = [h('h3', t(`拆好了 · ${R.name} · ${R.at}`, `Taken apart · ${R.name} · ${R.at}`)), h('p.note', t('先看一遍：每项能改、能不勾。点页码看 PDF 原页。最下面点“把勾选的放进去”。', 'Look it over: edit anything, untick what you do not want, click a page number to see the page. Then add the ticked parts at the bottom.')), R.cut ? h('p.note', t('这篇很长，只看了前面约 6 万字。', 'The paper is long; only the first 60,000 characters were read.')) : null, it ? null : h('p.flags', t('这篇 PDF 已经从资料库移除，页码看不了，笔记卡也放不进去。', 'This PDF was removed from the library; pages cannot be shown and the reading card cannot be filled.'))];
  if (R.one) out.push(partCard(R, 1, [c.one ? h('small', t('笔记卡里现在是：', 'The card now says: ') + c.one) : null, area(R.one.text, (v) => { R.one.text = v; touch(); }, { rows: 2, 'aria-label': t('一句话贡献', 'One-sentence contribution') }), meta(R.one)]));
  if (R.card) out.push(partCard(R, 2, h('div.cards', CARD_OTHER().filter(([k]) => R.card[k]).map(([k, n]) => { const x = R.card[k]; return h('div.field', h('label.check', onBox(x), h('span', n)), c[NOTE_OF[k]]?.trim() ? h('small', t('笔记卡里现在是：', 'Now: ') + clip(c[NOTE_OF[k]], 100)) : null, area(x.text, (v) => { x.text = v; touch(); }, { rows: 2, 'aria-label': n }), meta(x)); })), { note: t('放进“读文献 → 笔记卡”里这一篇的格子；已经写过的格子默认不勾。', 'Goes into this paper’s reading card; fields you already wrote are unticked.') }));
  if (R.contribs) out.push(partCard(R, 3, R.contribs.length ? h('ul.list', R.contribs.map((x) => itemLi(x, [area(x.text, (v) => { x.text = v; touch(); }, { rows: 2, 'aria-label': t('贡献', 'Contribution') }), h('input', { type: 'text', value: x.ev, placeholder: t('靠什么证明', 'Proven by'), oninput: (e) => { x.ev = e.target.value; touch(); } }), meta(x)]))) : h('p.note', t('没有找到明确写出的贡献点。', 'No contributions stated.'))));
  if (R.struct) {
    R.put[5] ??= true; R.put[6] ??= true; R.put[7] ??= true;
    const sub = [R.sel.includes(5) && h('label.check', onBox(R.put, 5), h('span', t('带上每段的作用（5）', 'Include roles (5)'))), R.sel.includes(6) && h('label.check', onBox(R.put, 6), h('span', t('带上证据（6）', 'Include evidence (6)'))), R.sel.includes(7) && h('label.check', onBox(R.put, 7), h('span', t('带上篇幅比例（7）', 'Include shares (7)')))];
    out.push(partCard(R, 4, [row(sub), R.struct.secs.map((s) => h('div.split-sec', { style: { 'margin-left': s.level > 1 ? '18px' : '0' } }, h('div.row', h('strong', s.head), s.generic ? h('small', `（${s.generic}）`) : null, s.found ? (s.share !== null ? tag(`${s.share}%`) : null) : tag(t('PDF 里没找到这个标题', 'Heading not found in the PDF'), 'warn'), pageLink(it, s.page, s.head)), h('small', s.role),
      s.paras.length ? h('ol.split-ps', s.paras.map((p) => h('li', h('div.row.split-meta', tag(roleName(p.role), 'info'), p.ev ? h('small', p.ev) : null, pageLink(it, p.page, p.quote), quoteTag(p.ok)), h('p', p.point), p.how ? h('p.why', t('这种段怎么写：', 'How to write one: ') + p.how) : null))) : null, assetChips(R, (R.assets || []).filter((a) => a.sec === s.n), { it, redraw }))),
    R.struct.moves.length ? h('details', h('summary', t('引言是怎么一步步写的', 'How the introduction is built')), h('ol', R.struct.moves.map((m) => h('li', m)))) : null], { note: t('放进“大纲 → 范文结构”，和别的范文一起算典型篇幅。', 'Goes to Outline → Model papers, where shares are averaged across papers.') }));
  }
  if (R.struct && R.sel.includes(14)) out.push(partCard(R, 14, h('ol', R.struct.secs.map((s) => h('li', h('strong', s.generic || s.head), s.role ? h('small', ` — ${s.role}`) : null, s.paras.length ? h('ul', s.paras.map((p) => h('li', h('small', `【${roleName(p.role)}】`), p.how || ''))) : null))), { note: w.outline?.items?.length ? t('会替换现在的大纲（原来的留一份，在“大纲”页能退回），默认不勾。每段只留“怎么写”，内容要换成你自己的。', 'Replaces your current outline (the old one is kept and can be restored); unticked by default. Each paragraph keeps only how to write it; fill in your own content.') : t('放进“大纲”当骨架。每段只留“怎么写”，内容要换成你自己的。', 'Becomes your outline. Each paragraph keeps only how to write it; fill in your own content.') }));
  if (R.mats) out.push(partCard(R, 8, R.mats.length ? h('ul.list', R.mats.map((x) => itemLi(x, [h('input', { type: 'text', value: x.title, 'aria-label': t('标题', 'Title'), oninput: (e) => { x.title = e.target.value; touch(); } }), area(x.text, (v) => { x.text = v; touch(); }, { rows: 3, 'aria-label': t('内容', 'Content') }), meta(x)]))) : h('p.note', t('没有摘到可以复用的事实。', 'No reusable facts found.')), { note: t('会标明来自这篇和页码，写讨论、做对比时引用要记得加 \\cite。', 'Each is labelled with this paper and page; remember to cite it when you use it.') }));
  if (R.terms) out.push(partCard(R, 9, R.terms.length ? h('ul.list', R.terms.map((x) => itemLi(x, [h('div.row', h('strong', x.term), h('input', { type: 'text', value: x.zh, placeholder: t('中文译名', 'Chinese'), 'aria-label': t('中文译名', 'Chinese'), oninput: (e) => { x.zh = e.target.value; touch(); } })), area(x.meaning, (v) => { x.meaning = v; touch(); }, { rows: 2, 'aria-label': t('含义', 'Meaning') }), meta(x)]))) : h('p.note', t('没有摘到术语。', 'No terms found.'))));
  if (R.sel.includes(10)) out.push(partCard(R, 10, R.refs?.length ? [row(btn(t('勾上 PDF 里对得上、还不在 .bib 的', 'Tick those that match the PDF and are not in .bib'), () => { for (const x of R.refs) x.on = x.ok && !inBib(x); touch(); redraw(); }, 'quiet'), btn(t('全不勾', 'Untick all'), () => { for (const x of R.refs) x.on = false; touch(); redraw(); }, 'quiet'), h('small', t(`共 ${R.refs.length} 条`, `${R.refs.length} entries`))),
    h('ul.list', R.refs.map((x) => itemLi(x, [h('span', x.n ? `[${x.n}] ` : '', x.title), h('div', h('small', [authorLine(x.authors), x.venue, x.year].filter(Boolean).join(' · '))), inBib(x) ? tag(t('已在 .bib', 'In .bib'), 'good') : null, x.ok === false ? tag(t('PDF 里没对上这个标题', 'Title not matched in the PDF'), 'bad') : null, x.added ? tag(t('已加入', 'Added'), 'good') : null])))] : h('p.note', t('没有找到参考文献列表。', 'No reference list found.')), { note: t('加入时先用标题去 Crossref 查正式信息（标题会发给 Crossref）；查不到的按 PDF 里的写法加入，记得到“文献 → 核对”里再看一眼。', 'Each is looked up on Crossref by title first (the title is sent to Crossref); entries not found are added as printed, so check them under References → Check.') }));
  if (R.assets) out.push(partCard(R, 15, assetPanel(R, { it, redraw, runEq: () => tk.run(t('AI 正在把公式还原成 LaTeX…', 'Rebuilding equations as LaTeX…'), async (ctx) => { await eqTex(R, ctx); touch(); redraw(); }) }), { note: t('按图注、表题和公式编号从原页截出来，编号和标题是原文的。表格拆成了单元格，可以改、复制到 Excel；公式的 LaTeX 是 AI 照着截图里的文字还原的，请对着截图核对。勾选的表格和公式会放进“素材”。漏了的可以从原页框选补上。', 'Cropped from the page by caption and equation number; numbers and captions are as printed. Tables are split into cells you can edit or copy to Excel. Equation LaTeX is rebuilt by the AI from the text in the crop; check it against the picture. Ticked tables and equations go to Materials. Crop anything missed from the page.') }));
  out.push(row(btn(t('把勾选的放进去', 'Add the ticked parts'), () => applyOther(w, R, tk, redraw), 'main')));
  return out;
}

// ---------- 放进去 ----------
async function applyMine(w, R, redraw) {
  const P = (n) => R.put[n] && R.sel.includes(n); const now = stamp(); const done = {}; const I = w.idea;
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
  if (P(8) && R.mats) { let k = 0; for (const x of R.mats.filter((y) => y.on && y.text.trim() && !w.mats.some((m) => m.text === y.text))) { w.mats.push({ id: uid(), kind: x.kind, title: x.title, text: x.text, date: today(), from: t('拆文章 · 稿件', 'Take apart · manuscript'), ai: true, src: x.src }); k++; } if (k) done[8] = now; }
  if (P(9)) { let k = 0; for (const x of R.symbols || []) if (x.on && x.meaning.trim()) { w.symbols[x.sym] = x.meaning; k++; } for (const x of R.terms || []) if (x.on && !w.terms.some((y) => y.pref === x.pref)) { w.terms.push({ id: uid(), pref: x.pref, avoid: x.avoid, why: x.why, ai: true }); k++; } if (k) done[9] = now; }
  if (P(11) && R.status) { let k = 0; for (const x of R.status.filter((y) => y.on)) { const st = (w.sec[x.key] ||= {}); st.status = x.status; st.todo = x.todo; k++; } if (k) done[11] = now; }
  if (P(13) && R.bi) { const d = doc(); const zh = paperLang() === 'Chinese'; let k = 0; for (const x of R.bi.filter((y) => y.on)) { const s = d.sections.find((y) => y.key === x.key); if (!s) continue; w.bi[x.key] = sectionParas(d, s, false).map((p) => { const v = stripComments(p.text).trim(); return { id: uid(), zh: zh ? v : '', en: zh ? '' : v, orig: p.text }; }); k++; } if (k) done[13] = now; }
  R.done = { ...(R.done || {}), ...done }; for (const n of Object.keys(done)) R.put[n] = false; touch(); redraw(); // 放过的部分不再勾着，再点一次不会重复放
  const where = { 1: ['构思', 'Idea', 'write/idea'], 4: ['大纲', 'Outline', 'write/outline'], 8: ['素材', 'Materials', 'write/material'], 9: ['规范', 'Conventions', 'write/norms'], 11: ['进度', 'Progress', 'write/progress'], 13: ['中英对照', 'Bilingual', 'write/bilingual'] };
  const go = [...new Set(Object.keys(done).map((n) => ({ 2: 1, 3: 1, 5: 4, 6: 4, 7: 4 }[n] || Number(n))))].filter((n) => where[n]);
  if (!go.length) { toast(t('没有勾选要放进去的内容', 'Nothing ticked to add'), 'bad'); return; }
  toast(h('span', t('已放进：', 'Added to: '), go.map((n, i) => [i ? t('、', ', ') : '', h('a', { href: '#/' + where[n][2] }, t(where[n][0], where[n][1]))])), 'good', 10000);
}
function applyOther(w, R, tk, redraw) {
  const P = (n) => R.put[n] && R.sel.includes(n); const it = S.p.lib.find((x) => x.id === R.item);
  const go = async () => {
    if (P(14) && R.struct && w.outline?.items?.length && !(await ask(t('替换现在的大纲？', 'Replace the current outline?'), t('范文空骨架会替换现在的大纲。原来的留一份，在“大纲”页可以点“退回原来的大纲”。', 'The skeleton replaces your current outline. The old one is kept; restore it on the Outline page.'), t('替换', 'Replace')))) return;
    tk.run(t('正在放进去…', 'Adding…'), async ({ signal, say }) => {
      const now = stamp(); const done = {};
      if (it && ((P(1) && R.one) || (P(2) && R.card) || (P(3) && R.contribs))) {
        const c = (w.notes[it.id] ||= {}); const qs = [];
        if (P(1) && R.one?.text.trim()) { c.one = R.one.text; if (R.one.ok) qs.push({ f: 'one', text: R.one.quote, page: R.one.page }); done[1] = now; }
        if (P(2) && R.card) { for (const [k, x] of Object.entries(R.card)) if (x.on && x.text.trim()) { c[NOTE_OF[k]] = x.text; if (x.ok) qs.push({ f: NOTE_OF[k], text: x.quote, page: x.page }); } done[2] = now; }
        if (P(3) && R.contribs) { c.contribs = R.contribs.filter((x) => x.on && x.text.trim()).map((x) => ({ text: x.text, ev: x.ev, page: x.page, quote: x.ok ? x.quote : '' })); done[3] = now; }
        c.quotes = [...(c.quotes || []), ...qs.filter((q) => q.text && !(c.quotes || []).some((y) => y.text === q.text))]; c.at ||= now; c.status ||= 'done'; c.ai = true;
      }
      if (P(4) && R.struct) {
        const m = (w.model ||= { at: now, ids: [], papers: [] }); m.ids ||= []; m.papers ||= []; const roles = P(5); const evs = P(6); const sh = P(7);
        const paper = { name: R.name, words: R.words, split: true, moves: R.struct.moves, secs: R.struct.secs.map((s) => ({ head: s.head, generic: s.generic, level: s.level, role: s.role, paras: s.paras.length, share: sh ? s.share : null, found: s.found, plist: s.paras.map((p) => ({ role: roles ? p.role : '', point: p.point, ev: evs ? p.ev : '', how: p.how, page: p.page })) })) };
        m.papers = [...m.papers.filter((p) => p.name !== R.name), paper]; if (it && !m.ids.includes(it.id)) m.ids.push(it.id); m.at = now; done[4] = now; if (roles) done[5] = now; if (evs) done[6] = now; if (sh) done[7] = now;
      }
      if (P(14) && R.struct) { if (w.outline?.items?.length) w.outlineOld = { at: now, outline: w.outline }; w.outline = { at: now, from: 'skeleton', model: R.name, items: R.struct.secs.map((s) => ({ id: uid(), title: s.generic || s.head, level: s.level, goal: s.role, share: s.share || 0, paras: s.paras.map((p) => ({ id: uid(), point: p.how || roleName(p.role), role: p.role, ev: [], tpl: true })) })) }; done[14] = now; }
      if (P(8) && R.mats) { let k = 0; for (const x of R.mats.filter((y) => y.on && y.text.trim() && !w.mats.some((m) => m.text.startsWith(y.text)))) { w.mats.push({ id: uid(), kind: x.kind, title: `${clip(R.name, 30)}：${x.title}`, text: `${x.text}\n\n（${R.name}${x.page ? t(`，第 ${x.page} 页`, `, p. ${x.page}`) : ''}）`, date: today(), from: `${t('拆文章', 'Take apart')} · ${R.name}`, ai: true }); k++; } if (k) done[8] = now; }
      if (P(9) && R.terms) { const G = (w.glossary ||= []); let k = 0; for (const x of R.terms.filter((y) => y.on)) { if (G.some((g) => loose(g.term) === loose(x.term))) continue; G.push({ id: uid(), term: x.term, zh: x.zh, meaning: x.meaning, from: R.name, page: x.page, item: R.item }); k++; } if (k) done[9] = now; }
      if (P(15) && R.assets) { const k = assetsToMats(w, R); if (k) done[15] = now; }
      if (P(10) && R.refs) {
        const xs = R.refs.filter((x) => x.on && !inBib(x)); let k = 0; let db = 0; let added = 0;
        await pool(xs, 2, async (x) => { let hit = null; try { hit = (await search(`${x.title} ${x.authors[0]?.family || ''}`, 3, signal)).find((y) => sameTitle(y.title, x.title) && (!x.year || !y.year || Math.abs(Number(y.year) - Number(x.year)) <= 1)) || null; } catch (e) { if (e.name === 'AbortError') throw e; } if (!inBib(hit || x)) { addToBib(hit || { ...x, type: 'journal-article' }); added++; if (hit) db++; } x.on = false; x.added = true; say(t(`已加入 ${++k} / ${xs.length} 条文献`, `${k} of ${xs.length} references added`)); });
        if (xs.length) { done[10] = now; toast(t(`加进 .bib ${added} 条（${db} 条用了 Crossref 的正式信息${xs.length > added ? `，${xs.length - added} 条 .bib 里已经有了` : ''}）`, `${added} entries added to .bib (${db} from Crossref records${xs.length > added ? `; ${xs.length - added} were already there` : ''})`), 'good', 8000); }
      }
      R.done = { ...(R.done || {}), ...done }; for (const n of Object.keys(done)) R.put[n] = false; touch(); redraw();
      const where = { 1: ['读文献 → 笔记卡', 'Reading → Cards', 'write/reading'], 4: ['大纲 → 范文结构', 'Outline → Model papers', 'write/outline'], 14: ['大纲', 'Outline', 'write/outline'], 8: ['素材', 'Materials', 'write/material'], 9: ['规范 → 术语表', 'Conventions → Glossary', 'write/norms'], 15: ['素材', 'Materials', 'write/material'] };
      const ns = [...new Set(Object.keys(done).map((n) => ({ 2: 1, 3: 1, 5: 4, 6: 4, 7: 4 }[n] || Number(n))))].filter((n) => where[n]);
      if (!Object.keys(done).length) toast(t('没有勾选要放进去的内容', 'Nothing ticked to add'), 'bad');
      else if (ns.length) toast(h('span', t('已放进：', 'Added to: '), ns.map((n, i) => [i ? t('、', ', ') : '', h('a', { href: '#/' + where[n][2] }, t(where[n][0], where[n][1]))])), 'good', 10000);
    });
  };
  go();
}
