// 起草 · 构思（一句话贡献、研究问题卡、贡献点）和 大纲（范文结构、段落提纲、证据地图、篇幅）
import { h, t, fill, uid, toast, clip, explainIn, ask, stamp, download } from '../../core.js';
import { S, doc, touch, setText, file, secName, bib, pickInput } from '../../store.js';
import { chat, askItems, parseItems, one, arr, pool } from '../../ai.js';
import { similar } from '../../bib.js';
import { sectionParas, toFile } from '../../latex.js';
import { head, btn, row, tag, task, seg, area, field, empty, goBtn, subOf, setSub } from '../../ui.js';
import { brief, paperLang } from '../../context.js';
import { addPdf, itemName } from '../../pdf.js';
import { KIND_OF, KINDS } from '../../templates.js';
import { snapshot } from '../../track.js';
import { editList } from '../../edits.js';
import { takeApart, addModel, isModel, SETS } from './take.js';
import { fromPaper } from './use.js';
import { W, noPaper, ideaText, matText, isMd, pointLines, secWords, roleName, aiTag, srcLink, rewritePara, freshKey } from './common.js';

// ---------- 构思 ----------
const CARD = () => [['problem', t('问题', 'Problem'), t('要解决什么问题？为什么值得解决？', 'What problem, and why does it matter?')], ['gap', t('缺口', 'Gap'), t('现有方法缺什么、做不到什么？', 'What can current methods not do?')], ['method', t('方法', 'Method'), t('你怎么做？关键的想法是什么？', 'What do you do? What is the key idea?')], ['evidence', t('证据', 'Evidence'), t('用什么实验、数据、证明来说服人？', 'Which experiments, data or proofs will convince readers?')], ['conclusion', t('结论', 'Conclusion'), t('读者最后应该相信什么？', 'What should readers believe at the end?')]];
const VERD = () => ({ clear: [t('清楚', 'Clear'), 'good'], vague: [t('模糊', 'Vague'), 'warn'], missing: [t('缺', 'Missing'), 'bad'], ok: [t('能证明', 'Provable'), 'good'], weak: [t('证据不够', 'Thin evidence'), 'warn'], overclaim: [t('说大了', 'Overclaimed'), 'bad'] });
export async function idea(el) {
  if (!S.p) { noPaper(el); return; } const w = W(); const I = w.idea; const tk = task('write/idea');
  const sent = area(I.one, (v) => { I.one = v; I.oneAi = false; touch(); }, { rows: 2, 'aria-label': t('一句话贡献', 'One-sentence contribution'), placeholder: t('本文用……方法，在……条件下，比……好……（具体多少）。', 'This paper uses ... to ..., under ..., beating ... by ... (how much).') });
  const asks = h('div'); const drawAsks = () => fill(asks, I.ok ? h('p.note', { style: { color: 'var(--green)' } }, I.ok) : I.asks.length ? h('ul.flags', { style: { background: 'var(--blue-bg)', color: 'var(--blue)' } }, I.asks.map((q) => h('li', q))) : null, I.hist.length > 1 ? h('details', h('summary', t(`以前的 ${I.hist.length - 1} 个版本`, `${I.hist.length - 1} earlier versions`)), h('ol', I.hist.slice(0, -1).map((x) => h('li', h('span.paper', x))))) : null);
  const sharpen = () => tk.run(t('AI 正在追问…', 'Asking questions…'), async ({ signal }) => {
    if (!I.one.trim()) throw new Error(t('先写下这一句话', 'Write the sentence first')); if (I.hist.at(-1) !== I.one) I.hist.push(I.one);
    const text = await chat({ task: t('打磨一句话贡献', 'Sharpen the contribution'), signal, system: `Task: the author states the paper's contribution in one sentence. Do NOT rewrite it and do not offer wording. Ask one to three short, pointed questions that would make it sharper: compared with what, how much better, under which conditions, for whom, what exactly is new. If it is already specific and checkable, return <ok>one sentence saying why</ok> instead. Write in ${explainIn()}.\nReturn <q>question</q> blocks, or <ok>...</ok>.`, user: `Sentence: ${I.one}\n\nOther notes by the author:\n${ideaText()}\n\nMaterials:\n${clip(matText(), 6000) || '(none)'}` });
    const ok = one(text, 'ok'); I.ok = ok?.text || ''; I.asks = ok ? [] : parseItems(text, 'q').map((x) => x.text).filter(Boolean); touch(); drawAsks();
  });
  // 研究问题卡
  const cardBox = h('div.cards'); const drawCard = () => fill(cardBox, CARD().map(([k, n, ph]) => { const v = I.check?.[k]; return h('div.field', h('span', n, ' ', I.cardAi?.[k] && tag(t('AI 草拟，请改成你自己的话', 'AI draft, rewrite it'), 'warn'), v && tag(...VERD()[v.verdict] || ['?'])), area(I.card[k], (x) => { I.card[k] = x; if (I.cardAi) delete I.cardAi[k]; touch(); }, { rows: 2, placeholder: ph }), v?.q && h('small', { style: { color: 'var(--blue)' } }, v.q)); }));
  const checkCard = () => tk.run(t('AI 正在看这张卡…', 'Checking the card…'), async ({ signal }) => {
    if (!CARD().some(([k]) => (I.card[k] || '').trim())) throw new Error(t('先写几格', 'Fill in a few fields first'));
    const xs = await askItems('f', { task: t('检查研究问题卡', 'Check the problem card'), signal, system: `Task: check a research problem card. For each field judge whether it is clear (specific and checkable), vague, or missing, and ask ONE question that would fix it. Do not fill anything in and do not suggest wording. Write questions in ${explainIn()}.\nReturn for every field: <f name="problem|gap|method|evidence|conclusion" verdict="clear|vague|missing"><q>question, or empty if clear</q></f>`, user: CARD().map(([k, n]) => `${k}: ${I.card[k] || '(empty)'}`).join('\n') });
    I.check = Object.fromEntries(xs.filter((x) => x.name).map((x) => [x.name, { verdict: x.verdict, q: x.q || '' }])); touch(); drawCard();
  });
  const prefill = () => tk.run(t('正在从素材里整理…', 'Drafting from materials…'), async ({ signal }) => {
    if (!w.mats.length) throw new Error(t('还没有素材。先到“素材”里导入笔记。', 'No materials yet. Import notes under Materials first.'));
    const text = await chat({ task: t('从素材整理问题卡', 'Draft the card from materials'), signal, system: `Task: draft a research problem card using ONLY what the author's materials say. Where the materials say nothing, write [TO ADD: what is needed]. One to three sentences per field, in ${explainIn()}.\nReturn: <card><problem>...</problem><gap>...</gap><method>...</method><evidence>...</evidence><conclusion>...</conclusion></card>`, user: matText() });
    const c = one(text, 'card') || {}; I.cardAi ||= {}; for (const [k] of CARD()) if (c[k] && !(I.card[k] || '').trim()) { I.card[k] = c[k]; I.cardAi[k] = true; } touch(); drawCard();
  });
  // 贡献点
  const cs = h('div.cards'); const drawCs = () => fill(cs, I.contribs.length ? I.contribs.map((c, i) => { const v = c.check; return h('article.card', h('header', h('strong', `${i + 1}`), v && tag(...VERD()[v.verdict] || ['?']), c.ai && aiTag(), c.src && srcLink(c.src), h('span.grow'), btn('×', () => { I.contribs.splice(i, 1); touch(); drawCs(); }, 'icon', { 'aria-label': t('删掉', 'Remove') })), area(c.text, (x) => { c.text = x; c.ai = false; touch(); }, { rows: 2, 'aria-label': t('贡献', 'Contribution') }), h('input', { type: 'text', value: c.ev || '', placeholder: t('靠什么证明：哪个实验、图、表或定理', 'Proven by: which experiment, figure, table or theorem'), oninput: (e) => { c.ev = e.target.value; touch(); } }), v?.need && h('p.why', t('还需要：', 'Still needs: ') + v.need), v?.risk && h('p.why', t('审稿人可能这样挑：', 'A reviewer might say: ') + v.risk)); }) : h('p.note', t('还没有贡献点。一般写两到四条，每条都要有实验或证明撑着。', 'No contributions yet. Most papers list two to four, each backed by a result or proof.')));
  const checkCs = () => tk.run(t('正在逐条检查…', 'Checking each contribution…'), async ({ signal }) => {
    const xs = I.contribs.filter((c) => c.text.trim()); if (!xs.length) throw new Error(t('先写贡献点', 'Write the contributions first'));
    const rs = await askItems('c', { task: t('检查贡献点', 'Check contributions'), signal, system: `Task: for each claimed contribution, judge whether the planned evidence can prove it. "ok" = the evidence would prove it; "weak" = evidence is missing or indirect; "overclaim" = the wording promises more than any planned evidence could show. Be concrete. Write in ${explainIn()}.\nReturn for each: <c n="number" verdict="ok|weak|overclaim"><need>the experiment, figure or comparison that would prove it, or empty</need><risk>how a sceptical reviewer would attack it</risk></c>`, user: `${ideaText()}\n\nContributions to check:\n${xs.map((c, i) => `${i + 1}. ${c.text} (planned evidence: ${c.ev || 'none stated'})`).join('\n')}` });
    for (const r of rs) { const c = xs[Number(r.n) - 1]; if (c) c.check = { verdict: r.verdict, need: r.need || '', risk: r.risk || '' }; } touch(); drawCs();
  });
  fill(el, head(t('构思', 'Idea'), t('动笔前先把要说的话想清楚。AI 在这里只提问和检查，不替你写。', 'Think it through before writing. Here the AI only asks and checks; it does not write for you.')), tk.el,
    h('h3', t('一句话说清贡献', 'The contribution in one sentence'), ' ', I.oneAi && aiTag()), sent, row(btn(t('让 AI 追问', 'Ask me questions'), sharpen, 'main')), asks,
    h('h3', t('研究问题卡', 'Research problem card')), cardBox, row(btn(t('检查这张卡', 'Check the card'), checkCard), btn(t('从素材预填空着的格', 'Fill empty fields from materials'), prefill)),
    h('h3', t('贡献点', 'Contributions')), cs, row(btn(t('加一条', 'Add one'), () => { I.contribs.push({ id: uid(), text: '', ev: '' }); touch(); drawCs(); }), btn(t('检查能不能被证明', 'Can each be proven?'), checkCs)));
  drawAsks(); drawCard(); drawCs();
}

// ---------- 大纲 ----------
let part = 'outline';
const lines = (v) => arr(v).flatMap((x) => String(x).split('\n')).map((x) => x.replace(/^[-*•\d.)\s]+/, '').trim()).filter(Boolean);
const PART_IDS = ['model', 'outline', 'evidence', 'budget'];
export async function outline(el, rest) {
  if (!S.p) { noPaper(el); return; } part = subOf(rest, PART_IDS, part); const w = W(); const tk = task('write/outline'); const box = h('div');
  const tabs = seg([['model', t('范文结构', 'Model papers')], ['outline', t('段落提纲', 'Outline')], ['evidence', t('证据地图', 'Evidence map')], ['budget', t('篇幅预算', 'Length budget')]], part, (v) => { part = v; setSub(`write/outline/${v}`); draw(); }, t('大纲', 'Outline'));
  const draw = () => fill(box, { model: modelPart, outline: outlinePart, evidence: evidencePart, budget: budgetPart }[part](w, tk, draw));
  fill(el, head(t('大纲', 'Outline'), t('先定结构：参考目标期刊的范文，排好章节和每段要说的一句话，再写进稿件当骨架。', 'Settle the structure first: follow model papers from the target venue, give each paragraph one point, then write it into the manuscript as a skeleton.')), tabs, tk.el, box); draw();
}

// 范文结构
const loose = (s) => s.normalize('NFKC').toLowerCase().replace(/[^a-z0-9\u3400-\u9fff]+/g, '');
export function shares(pages, heads) {
  const all = loose(pages.join('\n')); let at = 0; const pos = heads.map((x) => { const k = loose(x).slice(0, 40); if (k.length < 3) return -1; const i = all.indexOf(k, at); if (i >= 0) at = i + k.length; return i; });
  const refs = all.search(/references|bibliography|参考文献/g); const end = refs > at ? refs : all.length; const first = pos.find((x) => x >= 0) ?? 0;
  return pos.map((p, i) => { if (p < 0) return null; const nx = pos.slice(i + 1).find((x) => x > p) ?? end; return Math.max(0, Math.round(((nx - p) / Math.max(1, end - first)) * 100)); });
}
function modelPart(w, tk, redraw) {
  // 章节结构存在每篇论文自己的页面里；勾上就当范文，没拆过结构的先拆一次
  const pdfs = S.p.lib.filter((x) => x.type === 'pdf' && !x.scanned); const M = (w.model ||= { ids: [], papers: [] }); M.ids ||= []; M.papers ||= []; const on = new Set(M.ids); const waiting = pdfs.filter((x) => on.has(x.id) && !isModel(w, { item: x.id, name: itemName(x) }));
  const pick = (x, yes) => {
    if (yes) { on.add(x.id); M.ids = [...on]; const R = w.takes[x.id]; const off = M.off?.[x.id]; if (R?.struct) addModel(w, R); else if (off) M.papers.push(off); }
    else { on.delete(x.id); M.ids = [...on]; const p = isModel(w, { item: x.id, name: itemName(x) }); if (p) { M.papers = M.papers.filter((y) => y !== p); if (!p.item) (M.off ||= {})[x.id] = p; } } // 旧版本单独拆的范文，取消勾选时留一份，重新勾上还在
    touch(); redraw();
  };
  const run = () => tk.run(t('正在拆范文的结构…', 'Reading the model papers…'), async ({ signal, say }) => {
    let n = 0; const bad = []; await pool(waiting, 2, async (it) => { try { const R = await takeApart(w, it, SETS.how, { signal, say: () => {} }); if (!R.struct) throw new Error(R.fails?.[0]?.msg || t('没认出章节', 'No sections found')); addModel(w, R); } catch (e) { if (e.name === 'AbortError' || signal.aborted) throw e; bad.push(`${clip(itemName(it), 30)}：${e.message}`); } say(t(`已看完 ${++n} / ${waiting.length} 篇`, `${n} of ${waiting.length} done`)); });
    touch(); redraw(); if (bad.length) throw new Error(t('没拆成：', 'Failed: ') + bad.join('；'));
  });
  const typical = () => { const g = new Map(); for (const p of w.model.papers) for (const s of p.secs.filter((x) => x.level === 1 && x.share !== null)) { const k = KIND_OF(s.head); if (!g.has(k)) g.set(k, []); g.get(k).push(s.share); } return [...g].map(([k, v]) => [k, Math.round(v.reduce((a, b) => a + b, 0) / v.length), v.length]); };
  const NAMES = { intro: t('引言', 'Introduction'), related: t('相关工作 / 背景', 'Related work'), method: t('方法', 'Method'), experiment: t('实验设置', 'Experiments'), results: t('结果', 'Results'), discussion: t('讨论', 'Discussion'), conclusion: t('结论', 'Conclusion'), abstract: t('摘要', 'Abstract'), other: t('其他', 'Other') };
  return [h('p.note', t('勾两三篇目标期刊近两年的论文当范文，排大纲、分篇幅时会参考它们。每篇的详细拆解在“论文库”里它自己的页面上。', 'Tick two or three recent papers from the target venue as models; outlining and length budgets follow them. The full breakdown of each is on its own page in the Library.')),
    pdfs.length ? h('div.checks', pdfs.map((x) => h('label.check', h('input', { type: 'checkbox', checked: on.has(x.id), onchange: (e) => pick(x, e.target.checked) }), h('span', clip(itemName(x), 50))))) : h('p.note', t('论文库里还没有 PDF。', 'No PDFs in the library yet.')),
    row(btn(t('导入范文 PDF', 'Import model PDFs'), () => pickInput({ accept: '.pdf', onFiles: (fs) => tk.run(t('正在读取 PDF…', 'Reading PDFs…'), async ({ say }) => { for (const f of fs) { const it = await addPdf(f, (a, b) => say(`${clip(f.name, 30)} ${a}/${b}`)); if (!it.scanned) on.add(it.id); M.ids = [...on]; if (w.takes[it.id]?.struct) addModel(w, w.takes[it.id]); } touch(); redraw(); }) })), waiting.length ? btn(t(`拆这 ${waiting.length} 篇的结构`, `Analyse ${waiting.length} paper(s)`), run, 'main') : null),
    w.model?.papers?.length ? [h('h3', t('典型篇幅', 'Typical proportions')), h('div.scroll', h('table', h('thead', h('tr', h('th', t('部分', 'Part')), h('th', t('平均占比', 'Mean share')), h('th', t('几篇里有', 'In papers')))), h('tbody', typical().sort((a, b) => b[1] - a[1]).map(([k, v, n]) => h('tr', h('td', NAMES[k]), h('td.num', `${v}%`), h('td.num', n)))))),
      w.model.papers.map((p) => h('details', h('summary', `${p.name} · ${t(`约 ${p.words} 词`, `about ${p.words} words`)}`), fromPaper({ item: p.item, name: p.name, from: p.name, tab: 'how' }), h('ul.list', p.secs.map((s) => h('li', { style: { 'padding-left': s.level > 1 ? '18px' : '0' } }, h('div.fill', h('strong', s.head), s.generic ? h('small', `（${s.generic}）`) : null, ' ', s.found ? h('small', s.share !== null && s.share !== undefined ? `${s.share}%` : '') : tag(t('PDF 里没找到这个标题', 'Heading not found in the PDF'), 'warn'), h('div', h('small', s.role)),
        s.plist?.length ? h('ol.plist', s.plist.map((q) => h('li', q.role ? tag(roleName(q.role), 'info') : null, ' ', h('small', q.point), q.ev ? h('small', ` · ${q.ev}`) : null, q.how ? h('div', h('small.why', t('怎么写：', 'How: ') + q.how)) : null))) : null)))), p.moves.length ? [h('h4', t('引言的写法', 'How the introduction is built')), h('ol', p.moves.map((m) => h('li', m)))] : null))] : null];
}

// 段落提纲
function outlinePart(w, tk, redraw) {
  const o = w.outline; const d = doc(); const lang = paperLang();
  const gen = () => tk.run(t('正在排大纲…', 'Drafting the outline…'), async ({ signal }) => {
    if (o && !(await ask(t('重新生成大纲？', 'Regenerate the outline?'), t('现在的大纲会被替换。已经写进稿件的部分不受影响。', 'The current outline will be replaced. Nothing already in the manuscript changes.'), t('重新生成', 'Regenerate')))) return;
    const model = w.model?.papers?.length ? `Model papers from the target venue:\n${w.model.papers.map((p) => `- ${p.name}: ${p.secs.filter((s) => s.level === 1).map((s) => `${s.head}${s.share !== null ? ` (${s.share}%)` : ''}`).join(' | ')}`).join('\n')}` : '';
    const xs = await askItems('sec', { task: t('生成大纲', 'Draft the outline'), signal, system: `Task: propose the outline of this paper: sections in order, each with its goal and its paragraphs. Target venue: ${S.p.target || 'not decided'}. Paper type: ${KINDS().find((k) => k[0] === w.kind)?.[1] || 'research article'}.${model ? ' Follow the structure of the model papers where it fits this paper.' : ''} Base all content on the author's idea and materials only; when something is not known, write [TO ADD: ...] inside the point. Each paragraph point is ONE sentence stating what that paragraph says, not what it is about. Titles and points in ${lang}. Do not include the abstract.\nReturn for each section: <sec level="1 or 2"><title>section title</title><goal>what the reader should know or believe after it</goal><share>percent of the total length, a number</share><p>point of paragraph 1</p><p>point of paragraph 2</p></sec>`, user: `${brief()}\n\n${ideaText()}\n\n${model}\n\nMaterials:\n${clip(matText(), 12000) || '(none)'}` });
    if (!xs.length) throw new Error(t('没有生成出来，请重试', 'Nothing came back. Try again.'));
    if (o?.items?.length) w.outlineOld = { at: stamp(), outline: o };
    w.outline = { at: stamp(), items: xs.filter((x) => x.title).map((x) => ({ id: uid(), title: x.title, level: Number(x.level) === 2 ? 2 : 1, goal: x.goal || '', share: Number(String(x.share).match(/\d+/)?.[0]) || 0, paras: lines(x.p).map((p) => ({ id: uid(), point: p, ev: [] })) })) }; touch(); redraw();
  });
  const fromDoc = () => { w.outline = { at: stamp(), items: d.sections.filter((s) => !s.abstract && s.level <= 2).map((s) => ({ id: uid(), title: s.title, level: s.level, goal: S.p.goals[s.key]?.goal || '', share: 0, paras: [...pointLines(s).map((p) => ({ id: uid(), point: p.text, ev: [] })), ...sectionParas(d, s, false).map((p) => ({ id: uid(), point: clip(p.plain, 160), ev: [], done: true }))] })) }; touch(); redraw(); };
  const refine = (x) => tk.run(t(`正在细化“${clip(x.title, 20)}”…`, `Detailing “${clip(x.title, 20)}”…`), async ({ signal }) => {
    const ps = await askItems('p', { task: t('细化段落提纲', 'Paragraph outline'), signal, system: `Task: break one section into paragraphs. Each paragraph makes exactly one point; together they reach the section goal. Use only the author's idea and materials; write [TO ADD: ...] for what is unknown. Points in ${lang}.\nReturn for each paragraph: <p><point>one sentence: what the paragraph says</point><ev>the evidence it needs (figure, table, citation, data or experiment), or empty</ev></p>`, user: `${brief()}\n\n${ideaText()}\n\nSection: ${x.title}\nGoal: ${x.goal || '(none)'}\nCurrent points:\n${x.paras.map((p) => '- ' + p.point).join('\n') || '(none)'}\n\nMaterials:\n${clip(matText(), 8000) || '(none)'}` });
    if (ps.length) { x.paras = ps.filter((p) => p.point).map((p) => ({ id: uid(), point: p.point, ev: p.ev ? [`need:${p.ev}`] : [] })); touch(); redraw(); }
  });
  const back = w.outlineOld && btn(t(`退回原来的大纲（${w.outlineOld.at}）`, `Restore the previous outline (${w.outlineOld.at})`), async () => { if (!(await ask(t('退回原来的大纲？', 'Restore the previous outline?'), t('现在的大纲和原来的对调：之后还能再点一次换回来。', 'The current and previous outlines swap places; click again to swap back.'), t('退回', 'Restore')))) return; const cur = w.outline; w.outline = w.outlineOld.outline; w.outlineOld = cur?.items?.length ? { at: stamp(), outline: cur } : null; touch(); redraw(); }, 'quiet');
  if (!o) return [empty(t('还没有大纲。AI 会按目标期刊、构思和素材排出章节，每节再细到段落。也可以从稿件现有的章节开始，或者在“草稿体检”里把写好的草稿整理成反向大纲。', 'No outline yet. The AI can draft sections from the target venue, your idea and materials, down to paragraphs. Or start from the sections in the manuscript, or recover a reverse outline from your draft under Draft check.'), btn(t('生成大纲', 'Draft an outline'), gen, 'main'), btn(t('用稿件现有的章节', 'Use the current sections'), fromDoc), goBtn(t('从已有的草稿整理（草稿体检）', 'Recover it from the draft (Draft check)'), 'write/check'), back)];
  let drag = null; const move = (list, a, b) => { if (b < 0 || b >= list.length || a === b) return; list.splice(b, 0, list.splice(a, 1)[0]); touch(); redraw(); };
  const dnd = (list, i, kind) => ({ draggable: 'true', ondragstart: (e) => { if (/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(e.target.tagName)) { e.preventDefault(); return; } drag = { list, i, kind }; e.dataTransfer.effectAllowed = 'move'; e.stopPropagation(); }, ondragover: (e) => { if (drag?.kind === kind) { e.preventDefault(); e.stopPropagation(); } }, ondrop: (e) => { if (drag?.kind !== kind) return; e.preventDefault(); e.stopPropagation(); if (drag.list === list) move(list, drag.i, i); else { list.splice(i, 0, drag.list.splice(drag.i, 1)[0]); touch(); redraw(); } drag = null; } });
  // 一段：要点；从稿件拆出来的段还能跳回原文，改了要点可以让 AI 按新要点改写
  const paraLi = (x, p, k) => {
    freshKey(p); const res = h('div'); const st = p.src ? task('write/rw/' + p.id) : null; const e = p.edit && S.p.edits.find((y) => y.id === p.edit); if (e?.state === 'todo') fill(res, editList([e]));
    const rewrite = () => { if (!p.point.trim() || p.point.trim() === (p.orig || '').trim()) { toast(t('先把要点改成你想要的说法，再点改写。', 'Change the point to what you want first, then rewrite.'), 'bad'); return; } st.run(t('AI 正在按新要点改写这一段…', 'Rewriting this paragraph…'), async ({ signal }) => { const es = await rewritePara(p.src, `Make the paragraph say exactly this point: ${p.point}\nWhat it says now: ${p.orig || '(unknown)'}\nKeep what still fits; drop what no longer serves the point.`, { signal }); if (es[0]) p.edit = es[0].id; touch(); fill(res, es.length ? editList(es) : h('p.note', t('和原文一样，没有变化', 'No change'))); }); };
    const meta = [p.role ? tag(roleName(p.role), 'info') : null, p.tpl ? tag(t('范文的写法，换成你的内容', 'From a model paper; use your own content')) : null, p.ai ? aiTag() : null, p.issue ? h('span.tag.warn', { title: p.issue }, clip(p.issue, 36)) : null, p.src ? srcLink(p.src) : null, p.src ? btn(t('按要点改写这段', 'Rewrite to this point'), rewrite, 'link') : null].filter(Boolean);
    return h('li', dnd(x.paras, k, 'para'), h('div.ol-p', h('textarea', { rows: 1, value: p.point, 'aria-label': t(`第 ${k + 1} 段要点`, `Point of paragraph ${k + 1}`), class: p.done ? 'done' : '', oninput: (ev) => { p.point = ev.target.value; p.ai = false; touch(); } }), meta.length ? h('div.row.ol-meta', meta) : null, st?.el, res),
      p.ev.some((v) => v.startsWith('need:')) && tag(t('缺证据', 'Needs evidence'), 'warn'), btn('↑', () => move(x.paras, k, k - 1), 'icon', { 'aria-label': t('上移', 'Move up') }), btn('×', () => { x.paras.splice(k, 1); touch(); redraw(); }, 'icon', { 'aria-label': t('删掉', 'Remove') }));
  };
  const card = (x, i) => h('article.card.ol-sec', { ...dnd(o.items, i, 'sec'), style: { 'margin-left': x.level > 1 ? '22px' : '0' } },
    h('header', h('span.grip-dot', { 'aria-hidden': 'true' }, '⠿'), h('input', { type: 'text', value: x.title, 'aria-label': t('章节标题', 'Section title'), style: { flex: '1', 'min-width': '160px', 'font-weight': '600' }, oninput: (e) => { x.title = e.target.value; touch(); } }), h('select', { value: String(x.level), 'aria-label': t('层级', 'Level'), onchange: (e) => { x.level = Number(e.target.value); touch(); redraw(); } }, h('option', { value: '1' }, t('一级', 'Level 1')), h('option', { value: '2' }, t('二级', 'Level 2'))), btn('↑', () => move(o.items, i, i - 1), 'icon', { 'aria-label': t('上移', 'Move up') }), btn('↓', () => move(o.items, i, i + 1), 'icon', { 'aria-label': t('下移', 'Move down') }), btn('×', () => { o.items.splice(i, 1); touch(); redraw(); }, 'icon', { 'aria-label': t('删掉这一节', 'Remove section') })),
    h('input', { type: 'text', value: x.goal, placeholder: t('这一节的目标：读者看完应该相信什么', 'Goal: what should readers believe after this section'), oninput: (e) => { x.goal = e.target.value; touch(); } }),
    h('ol.ol-paras', x.paras.map((p, k) => paraLi(x, p, k))),
    row(btn(t('加一段', 'Add a paragraph'), () => { x.paras.push({ id: uid(), point: '', ev: [] }); touch(); redraw(); }, 'quiet'), btn(t('让 AI 细化成段落', 'Detail into paragraphs'), () => refine(x), 'quiet')));
  return [row(btn(t('写进稿件当骨架', 'Write into the manuscript'), () => writeOutline(w), 'main'), btn(t('加一节', 'Add a section'), () => { o.items.push({ id: uid(), title: t('新章节', 'New section'), level: 1, goal: '', share: 0, paras: [] }); touch(); redraw(); }), btn(t('重新生成', 'Regenerate'), gen), btn(t('导出提纲', 'Export'), () => download(`outline_${S.p.name}.md`, o.items.map((x) => `${x.level > 1 ? '###' : '##'} ${x.title}\n\n${x.goal ? `> ${x.goal}\n\n` : ''}${x.paras.map((p, k) => `${k + 1}. ${p.point}`).join('\n')}`).join('\n\n'))), back, h('small', t('拖动或用 ↑↓ 调顺序', 'Drag or use ↑↓ to reorder'))),
    o.from === 'split' ? h('p.note', t('这份大纲是从稿件拆出来的：每段都能点“原文”跳回去；把要点改成你想要的说法，再点“按要点改写这段”，AI 改的那段会先进“修改”队列。', 'This outline was taken from the draft: click “Source” to see each paragraph; change a point and click “Rewrite to this point”, and the rewrite waits in the edit queue.')) : o.from === 'skeleton' ? h('p.note', t(`这份大纲是“${o.model || ''}”的空骨架：每段写的是这种段怎么写，内容要换成你自己的。`, `This outline is the skeleton of “${o.model || ''}”: each point says how to write such a paragraph; replace it with your own content.`), ' ', fromPaper({ item: o.item, name: o.model, from: o.model, tab: 'how' })) : null,
    h('div.cards', o.items.map(card))];
}
/** 把大纲写进稿件：缺的章节插到合适的位置，空章节下面写上段落要点（注释，不会出现在 PDF 里） */
async function writeOutline(w) {
  const d = doc(); const items = w.outline.items; const match = (x) => d.sections.find((s) => !s.abstract && similar(s.title, x.title) >= 0.8);
  const missing = items.filter((x) => !match(x)); const empties = items.map((x) => [x, match(x)]).filter(([x, s]) => s && x.paras.length && !sectionParas(d, s, false).length && !pointLines(s).length);
  if (!missing.length && !empties.length) { toast(t('大纲里的章节稿件里都有了，也都写了内容', 'Every outline section is already in the manuscript with text')); return; }
  if (!(await ask(t('写进稿件？', 'Write into the manuscript?'), t(`会新加 ${missing.length} 个章节，并在 ${empties.length} 个空章节下写上段落要点（用注释写，不会出现在 PDF 里）。写之前会自动存一个快照，可以在“进度 → 快照”退回。`, `${missing.length} new sections will be added, and paragraph points go under ${empties.length} empty sections (as comments, invisible in the PDF). A snapshot is taken first; go back under Progress → Snapshots.`), t('写进去', 'Write')))) return;
  await snapshot(t('写入大纲之前', 'Before writing the outline')); const md = isMd(); const book = w.tpl === 'cn-thesis';
  const pt = (p) => (md ? `<!-- · ${p.point.replace(/-->/g, '')} -->` : `% · ${p.point.replace(/\n/g, ' ')}`);
  const headOf = (x) => (md ? `${'#'.repeat(x.level + 1)} ${x.title}` : `\\${(book ? ['chapter', 'section'] : ['section', 'subsection'])[x.level - 1]}{${x.title.replace(/([&%$#_])/g, '\\$1')}}`);
  const ins = []; // [docPos, text]
  const endPos = (() => { const m = d.masked.slice(d.bodyFrom, d.bodyTo).search(/\\(?:bibliographystyle|bibliography|printbibliography|begin\{thebibliography\}|appendix)\b/); return m >= 0 ? d.bodyFrom + m : d.bodyTo; })();
  // 缺的章节放在大纲里前一个已有章节的后面；前面没有就放在后一个的前面；都没有就放在参考文献之前
  for (const x of missing) { const i = items.indexOf(x); const prev = items.slice(0, i).map(match).filter(Boolean).at(-1); const next = items.slice(i + 1).map(match).find(Boolean); const pos = prev ? Math.min(prev.deepTo, endPos) : next ? next.from : endPos; ins.push([pos, `${headOf(x)}\n${x.paras.map(pt).join('\n')}${x.paras.length ? '\n' : ''}\n`]); }
  for (const [x, s] of empties) { let pos = d.raw.indexOf('\n', s.bodyFrom); if (pos < 0) pos = s.bodyFrom; const lab = d.raw.slice(pos + 1).match(/^\s*\\label\{[^}]*\}[^\n]*/); if (lab) pos += 1 + lab[0].length; ins.push([pos, `\n${x.paras.map(pt).join('\n')}`]); }
  const byFile = new Map(); for (const [pos, text] of ins) { const a = toFile(d.flat, pos); if (!a) continue; if (!byFile.has(a.file)) byFile.set(a.file, []); byFile.get(a.file).push([a.pos, text]); }
  // 同一位置插好几段时，倒着插才能保持大纲里的先后
  for (const [path, xs] of byFile) { let s = file(path).text; for (const [p, text] of xs.map((x, k) => [...x, k]).sort((a, b) => b[0] - a[0] || b[2] - a[2])) s = s.slice(0, p) + text + s.slice(p); setText(path, s, { from: 'outline' }); }
  for (const x of items) { const s = doc().sections.find((y) => similar(y.title, x.title) >= 0.8); if (s && x.goal && !S.p.goals[s.key]?.goal) S.p.goals[s.key] = { goal: x.goal }; } touch();
  toast(t('已写进稿件。右边稿件里能看到新的章节和要点。', 'Written. The new sections and points are in the manuscript pane.'), 'good');
}

// 证据地图
function evidencePart(w, tk, redraw) {
  const o = w.outline; if (!o?.items.length) return [empty(t('先排好段落提纲，再看每段靠什么证据。', 'Make the paragraph outline first, then map the evidence for each paragraph.'), btn(t('去排提纲', 'Open the outline'), () => { part = 'outline'; redraw(); }, 'main'))];
  const d = doc(); const opts = [...d.floats.filter((f) => f.label).map((f) => [`ref:${f.label}`, `${f.type === 'table' ? t('表', 'Table') : t('图', 'Figure')} ${f.label}`]), ...bib().map((b) => [`cite:${b.key}`, `${t('文献', 'Ref')} ${b.key}`]), ...w.mats.map((m, i) => [`mat:${m.id}`, `M${i + 1} ${clip(m.title, 30)}`])];
  const label = (v) => (v.startsWith('need:') ? v.slice(5) : (opts.find((o2) => o2[0] === v) || [0, v.replace(/^\w+:/, '')])[1]);
  const all = o.items.flatMap((x) => x.paras.map((p) => [x, p])); const ok = (p) => p.ev.some((v) => !v.startsWith('need:')); const n = all.filter(([, p]) => !ok(p)).length;
  const suggest = () => tk.run(t('正在找每段的证据…', 'Mapping evidence…'), async ({ signal }) => {
    const xs = await askItems('e', { task: t('证据地图', 'Evidence map'), signal, system: `Task: for each paragraph point, name the evidence that supports it, choosing ONLY from the lists given (figure/table labels, cite keys, material numbers like M2). If nothing listed supports it, leave "use" empty and say in "need" what evidence is still missing (an experiment, data, figure or citation). Write "need" in ${explainIn()}.\nReturn for each point: <e n="number"><use>comma separated labels, keys or M numbers, or empty</use><need>what is missing, or empty</need></e>`, user: `Figures and tables: ${d.floats.filter((f) => f.label).map((f) => `${f.label} (${clip(f.caption, 80)})`).join('; ') || 'none'}\nReferences: ${bib().map((b) => `${b.key} (${clip(b.title, 60)})`).join('; ') || 'none'}\nMaterials: ${w.mats.map((m, i) => `M${i + 1} ${m.title}`).join('; ') || 'none'}\n\nPoints:\n${all.map(([x, p], i) => `${i + 1}. [${x.title}] ${p.point}`).join('\n')}` });
    for (const r of xs) { const pair = all[Number(r.n) - 1]; if (!pair) continue; const p = pair[1]; for (const k of String(r.use || '').split(/[,，;\s]+/).filter(Boolean)) { const v = /^M\d+$/i.test(k) ? (w.mats[Number(k.slice(1)) - 1] ? `mat:${w.mats[Number(k.slice(1)) - 1].id}` : null) : opts.find((o2) => o2[0] === `ref:${k}` || o2[0] === `cite:${k}`)?.[0]; if (v && !p.ev.includes(v)) p.ev.push(v); } if (r.need && !ok(p)) { p.ev = p.ev.filter((v) => !v.startsWith('need:')); p.ev.push(`need:${r.need}`); } } touch(); redraw();
  });
  return [h('p.note', n ? t(`${all.length} 段里有 ${n} 段还没有证据（红色）。`, `${n} of ${all.length} paragraphs have no evidence yet (red).`) : t('每段都有证据了。', 'Every paragraph has evidence.')), row(btn(t('让 AI 对一遍', 'Let the AI map it'), suggest, 'main')),
    o.items.map((x) => [h('h3', x.title), h('ul.list', x.paras.map((p) => h('li', { class: ok(p) ? '' : 'ev-miss' }, h('div.fill', h('p', p.point || t('（空）', '(empty)')), h('div.row', p.ev.map((v) => h('span.tag', { class: v.startsWith('need:') ? 'bad' : 'info' }, label(v), ' ', btn('×', () => { p.ev = p.ev.filter((y) => y !== v); touch(); redraw(); }, 'icon', { 'aria-label': t('去掉', 'Remove'), style: { padding: '0 2px', 'line-height': '1' } }))),
      h('select', { 'aria-label': t('加证据', 'Add evidence'), value: '', onchange: (e) => { if (e.target.value) { p.ev = [...new Set([...p.ev.filter((y) => !y.startsWith('need:')), e.target.value])]; touch(); redraw(); } } }, h('option', { value: '' }, t('加证据…', 'Add evidence…')), opts.map(([v, nm]) => h('option', { value: v }, nm))),
      h('input', { type: 'text', placeholder: t('还缺什么（回车）', 'Still missing (Enter)'), style: { 'min-width': '160px' }, onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing && e.target.value.trim()) { p.ev.push(`need:${e.target.value.trim()}`); touch(); redraw(); } } }))))))])];
}

// 篇幅预算
function budgetPart(w, tk, redraw) {
  const o = w.outline; const d = doc(); const items = o?.items.filter((x) => x.level === 1) || d.sections.filter((s) => s.level <= 1 && !s.abstract).map((s) => ({ id: s.key, title: s.title, share: 0 }));
  if (!items.length) return [empty(t('还没有章节', 'No sections yet'))];
  const B = w.budget; B.share ||= {}; const total = Number(B.total) || 0; const shareOf = (x) => Number(B.share[x.id] ?? x.share ?? 0) || 0; const sum = items.reduce((a, x) => a + shareOf(x), 0);
  const even = () => { for (const x of items) B.share[x.id] = Math.round(100 / items.length); touch(); redraw(); };
  const fromModel = () => { const g = new Map(); for (const p of w.model?.papers || []) for (const s of p.secs.filter((y) => y.level === 1 && y.share !== null)) { const k = KIND_OF(s.head); g.set(k, [...(g.get(k) || []), s.share]); } if (!g.size) { toast(t('先在“范文结构”里勾几篇范文', 'Tick some model papers first'), 'bad'); return; } for (const x of items) { const v = g.get(KIND_OF(x.title)); B.share[x.id] = v ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : 5; } touch(); redraw(); };
  const actual = (x) => { const s = d.sections.find((y) => !y.abstract && y.level <= 1 && similar(y.title, x.title) >= 0.8); return s ? secWords(s) : 0; };
  return [h('div.two', h('label.field', h('span', t('全文目标字数（正文，不含参考文献）', 'Target length (body words)')), h('input', { type: 'number', min: 0, step: 500, value: B.total || '', placeholder: t('比如 8000', 'for example 8000'), onchange: (e) => { B.total = Number(e.target.value) || 0; touch(); redraw(); } }), h('small', t('看期刊的作者指南；没写的话，拆几篇范文看看大概多长。', 'Check the author guidelines, or see how long the model papers are.')))),
    row(btn(t('按范文比例分', 'Split like the model papers'), fromModel), btn(t('平均分', 'Split evenly'), even), sum && sum !== 100 ? h('small', { style: { color: 'var(--amber)' } }, t(`各节比例加起来是 ${sum}%`, `Shares add up to ${sum}%`)) : null),
    h('div.scroll', h('table', h('thead', h('tr', [t('章节', 'Section'), t('比例', 'Share'), t('预算', 'Budget'), t('已写', 'Written'), ''].map((x) => h('th', x)))), h('tbody', items.map((x) => { const b = Math.round((total * shareOf(x)) / 100); const a = actual(x); const r = b ? a / b : 0; return h('tr', h('td', x.title), h('td.num', h('input', { type: 'number', min: 0, max: 100, value: shareOf(x) || '', style: { width: '64px' }, 'aria-label': t('比例', 'Share'), onchange: (e) => { B.share[x.id] = Number(e.target.value) || 0; touch(); redraw(); } }), '%'), h('td.num', total ? b : '–'), h('td.num', a), h('td', { style: { width: '30%' } }, total ? h('div.bar', h('i', { style: { width: `${Math.min(100, r * 100)}%`, background: r > 1.15 ? 'var(--red)' : r > 0.85 ? 'var(--green)' : 'var(--blue)' } })) : null)); })))),
    h('p.note', t('绿色是差不多到预算，红色是超出 15% 以上。', 'Green is near budget; red is more than 15% over.'))];
}
