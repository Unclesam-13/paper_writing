// 起草 · 写作（向导、要点扩成段落、引言五步、讨论清单、卡住了、推荐引用）和 图表公式（方法、结果、图注、公式）
import { h, t, fill, uid, toast, clip, explainIn, copyText } from '../../core.js';
import { S, doc, touch, bib, secName, file } from '../../store.js';
import { chat, askItems, parseItems, one, pool } from '../../ai.js';
import { similar } from '../../bib.js';
import { sectionParas, detex, isMostlyCJK, stripComments, sentences } from '../../latex.js';
import { queue, editList, findQuote } from '../../edits.js';
import { head, btn, row, tag, task, seg, area, field, empty, check, subOf, setSub } from '../../ui.js';
import { fromPaper } from './use.js';
import { brief, numbered, bibList, paperLang, styleHint, goalHint } from '../../context.js';
import { retrieve, pagesOf, verifyQuote, itemName } from '../../pdf.js';
import { citeInto } from '../refs.js';
import { insertAtCursor } from '../../sheet.js';
import { parseCsv, csvTable, tableNumbers, strayNumbers } from '../../readers.js';
import { KIND_OF, ORDER, CHECKS } from '../../templates.js';
import { W, noPaper, isMd, secSelect, secKey, secOfKind, bodySecs, insertInto, pointLines, outlineItem, ideaText, matText, matPicker, secWords, STATUS, MAT_KINDS } from './common.js';

const fmt = () => (isMd() ? 'Write Markdown. Cite as [@key]. Inline math as $...$.' : 'Write LaTeX ready to paste. Cite as \\cite{key}.');
const keysHint = () => `Available cite keys (key | title | year):\n${bibList(150) || '(none)'}`;
const shown = (el, es, note) => fill(el, es.length ? editList(es) : h('p.note', t('原文里没找到插入的位置，请先在稿件里加上这一节的标题', 'No place to insert. Add this section heading to the manuscript first.')), note && h('p.why', note));

let part = 'guide'; let secK = '';
export async function draft(el, rest) {
  if (!S.p) { noPaper(el); return; } part = subOf(rest, ['guide', 'para', 'intro', 'discuss', 'stuck', 'cite'], part); if (S.citeSel) { part = 'cite'; setSub('write/draft/cite'); } const w = W(); const tk = task('write/draft'); const box = h('div');
  const tabs = seg([['guide', t('写作向导', 'Guide')], ['para', t('要点扩成段落', 'Points to paragraphs')], ['intro', t('引言五步', 'Introduction')], ['discuss', t('讨论清单', 'Discussion')], ['stuck', t('卡住了', 'Stuck')], ['cite', t('推荐引用', 'Suggest citations')]], part, (v) => { part = v; setSub(`write/draft/${v}`); draw(); }, t('写作', 'Writing'));
  const draw = () => fill(box, { guide: guidePart, para: paraPart, intro: introPart, discuss: discussPart, stuck: stuckPart, cite: citePart }[part](w, tk, draw));
  fill(el, head(t('写作', 'Writing'), t('一节一节写。AI 写出的每一段都先进“修改”队列，你点“接受”才会写进稿件；缺的数据和出处会标成 [TO ADD]。', 'Write one section at a time. Every AI paragraph waits in the edit queue until you accept it; missing data and sources are marked [TO ADD].')), tabs, tk.el, box); draw();
}

// ---------- 23 写作向导 ----------
function guidePart(w, tk, redraw) {
  const d = doc(); const top = bodySecs().filter((s) => s.level === Math.min(...bodySecs().map((x) => x.level))); const rank = (s) => { const i = ORDER.indexOf(KIND_OF(s.title)); return i < 0 ? 90 + s.index : i; };
  const list = [...top].sort((a, b) => rank(a) - rank(b)); const abs = d.sections.find((s) => s.abstract || KIND_OF(s.title) === 'abstract'); if (abs) list.push(abs);
  if (!list.length) return [empty(t('稿件里还没有章节。先在“大纲”里排好，再写进稿件。', 'The manuscript has no sections yet. Make an outline and write it in first.'))];
  return [h('p.note', t('推荐顺序：先写最确定的方法和结果，再写讨论和相关工作，然后引言，最后结论和摘要。', 'Suggested order: method and results first (what you know best), then discussion and related work, then the introduction, and the conclusion and abstract last.')),
    h('div.cards', list.map((s, i) => { const k = KIND_OF(s.title); const st = (w.sec[s.key] ||= {}); st.checks ||= {}; const cs = CHECKS()[k] || CHECKS().other;
      return h('article.card', h('header', h('strong', `${i + 1}. ${secName(s)}`), tag(STATUS().find((x) => x[0] === (st.status || 'outline'))[1], st.status === 'final' ? 'good' : st.status ? 'info' : ''), h('small', t(`${secWords(s)} 词`, `${secWords(s)} words`)), h('span.grow'), btn(t('去写这一节', 'Write this section'), () => { secK = s.key; part = 'para'; redraw(); }, 'quiet')),
        h('div.checks', { style: { 'flex-direction': 'column', gap: '4px' } }, cs.map((c, j) => check(c, !!st.checks[j], (v) => { st.checks[j] = v; touch(); })))); }))];
}

// ---------- 22 要点扩成段落 ----------
async function expand(w, s, pt, notes, mats, signal) {
  const d = doc(); const own = sectionParas(d, s, false); const item = outlineItem(s);
  const r = await chat({ task: t('要点扩成段落', 'Point to paragraph'), signal, system: `Task: write ONE paragraph of the paper from the author's point. Language: ${paperLang()}. Use only facts from the point, the author's notes, the materials and the manuscript; wherever a fact, number or source is missing, write [TO ADD: what is needed] instead of guessing. Use only cite keys from the list. Keep the paper's terms and notation. No heading and no list. ${fmt()}${goalHint(own)}${styleHint()}\nReturn: <para>the paragraph</para><notes>in ${explainIn()}: what you assumed or left open, or empty</notes>`,
    user: `${brief()}\n\nSection: ${secName(s)}${item?.goal ? `\nSection goal: ${item.goal}` : ''}\nPoint of this paragraph: ${pt}\nAuthor's notes: ${notes || '(none)'}\n\n${keysHint()}\n\nText already in this section:\n${numbered(own).slice(0, 6000) || '(empty)'}\n\nMaterials:\n${mats.size ? matText([...mats]) : '(none)'}` });
  return { text: one(r, 'para')?.text || r, notes: one(r, 'notes')?.text || '' };
}
function paraPart(w, tk, redraw) {
  const sel = secSelect(secK, (v) => { secK = v; redraw(); }); const s = secKey(secK); const mats = new Set(w.draftMats || []);
  if (!s) return [row(h('label.check', t('写哪一节', 'Section'), sel)), empty(t('选一节开始。要点来自“大纲”里的段落提纲，或稿件里写成“% · 要点”的注释行。', 'Choose a section. Points come from the paragraph outline, or comment lines written as “% · point”.'))];
  const lines = pointLines(s); const item = outlineItem(s); w.pnotes ||= {};
  const pts = [...lines.map((l) => ({ text: l.text, line: l.line })), ...(item?.paras || []).filter((p) => !p.done && !lines.some((l) => similar(l.text, p.point) > 0.85)).map((p) => ({ text: p.point, para: p }))];
  const extra = () => `${matText([...mats])}\n${Object.values(w.pnotes).join('\n')}`;
  const rowOf = (pt, i) => { const key = `${s.key}/${i}`; const res = h('div'); const st = task('write/para/' + key);
    return h('article.card', h('header', h('strong', `${i + 1}`), pt.line ? tag(t('稿件里有这一行', 'In the manuscript'), 'info') : tag(t('来自大纲', 'From the outline'))), area(pt.text, (v) => { pt.text = v; if (pt.para) { pt.para.point = v; touch(); } }, { rows: 2, 'aria-label': t('要点', 'Point') }), area(w.pnotes[key] || '', (v) => { w.pnotes[key] = v; touch(); }, { rows: 2, placeholder: t('补充：具体数字、出处、你的想法（中文英文都行）', 'Notes: numbers, sources, your thoughts (any language)') }),
      row(btn(t('扩成段落', 'Write the paragraph'), () => st.run(t('AI 正在写这一段…', 'Writing this paragraph…'), async ({ signal }) => { const r = await expand(w, s, pt.text, w.pnotes[key], mats, signal); shown(res, insertInto(s, r.text, { after: pt.line, why: r.notes, task: t('要点扩成段落', 'Point to paragraph'), extra: `${pt.text}\n${w.pnotes[key] || ''}\n${extra()}` }), r.notes); }), 'main')), st.el, res); };
  const all = () => tk.run(t('正在按要点起草整节…', 'Drafting the whole section…'), async ({ signal, say }) => { if (!pts.length) throw new Error(t('这一节还没有要点', 'This section has no points yet')); const res = []; let n = 0; await pool(pts.map((p, i) => [p, i]), 2, async ([p, i]) => { res[i] = await expand(w, s, p.text, w.pnotes[`${s.key}/${i}`], mats, signal); say(t(`已写 ${++n} / ${pts.length} 段`, `${n} of ${pts.length} written`)); });
    const tail = pts.map((p, i) => [p, res[i]]).filter(([p]) => !p.line); let k = 0; for (const [p, r] of pts.map((p2, i) => [p2, res[i]]).filter(([p2]) => p2.line)) k += insertInto(s, r.text, { after: p.line, why: r.notes, task: t('要点扩成段落', 'Point to paragraph'), extra: extra() }).length;
    if (tail.length) k += insertInto(s, tail.map(([, r]) => r.text).join('\n\n'), { why: tail.map(([, r]) => r.notes).filter(Boolean).join(' '), task: t('要点扩成段落', 'Point to paragraph'), extra: extra() }).length;
    toast(t(`写好 ${k} 处，去“修改”里逐条接受`, `${k} drafts ready; accept them under Edits`), 'good'); });
  return [row(h('label.check', t('写哪一节', 'Section'), sel), btn(t('整节按要点起草', 'Draft the whole section'), all, 'main'), h('a.btn', { href: '#/revise/edits' }, t('去“修改”看全部', 'See all edits'))), h('div', { onchange: () => { w.draftMats = [...mats]; touch(); } }, matPicker(mats)),
    pts.length ? h('div.cards', pts.map(rowOf)) : empty(t('这一节还没有要点。在“大纲”里给它加段落，或者在稿件里这一节下面写“% · 这段要说什么”。', 'No points yet. Add paragraphs to this section in the outline, or write “% · what this paragraph says” under the heading.'), btn(t('加一个要点', 'Add a point'), () => { const o = W().outline; if (item) item.paras.push({ id: uid(), point: '', ev: [] }); else if (o) o.items.push({ id: uid(), title: s.title, level: s.level, goal: '', share: 0, paras: [{ id: uid(), point: '', ev: [] }] }); else W().outline = { at: '', items: [{ id: uid(), title: s.title, level: s.level, goal: '', share: 0, paras: [{ id: uid(), point: '', ev: [] }] }] }; touch(); redraw(); }))];
}

// ---------- 24 引言五步 ----------
const STEPS = () => [['bg', t('背景：这个问题为什么重要', 'Background: why the problem matters')], ['gap', t('缺口：现有方法缺什么', 'Gap: what current methods lack')], ['ours', t('本文：做了什么，关键想法是什么', 'This paper: what you did, the key idea')], ['contrib', t('贡献：两到四条', 'Contributions: two to four')], ['org', t('结构：后面各节讲什么', 'Organisation: what the later sections cover')]];
function introPart(w, tk, redraw) {
  const I = (w.intro ||= {}); const c = w.idea.card; const res = h('div'); const sec = secOfKind('intro');
  const pre = () => { I.bg ||= c.problem || ''; I.gap ||= c.gap || ''; I.ours ||= c.method || w.idea.one || ''; I.contrib ||= w.idea.contribs.map((x, i) => `${i + 1}. ${x.text}`).join('\n'); I.org ||= bodySecs().filter((s) => s.level === 1 && KIND_OF(s.title) !== 'intro').map((s) => secName(s)).join('；'); touch(); };
  const run = () => tk.run(t('正在组织引言…', 'Writing the introduction…'), async ({ signal }) => {
    if (!sec) throw new Error(t('稿件里没有“引言”这一节，先加上标题', 'The manuscript has no Introduction section; add the heading first')); if (!STEPS().some(([k]) => (I[k] || '').trim())) throw new Error(t('先写几步', 'Fill in some steps first'));
    const r = await chat({ task: t('引言五步', 'Introduction in five steps'), signal, system: `Task: write the Introduction from the author's five notes as a funnel: background, gap, what this paper does, contributions, organisation. Three to five paragraphs; put the contributions in a list if there are several. Use only the author's notes and the manuscript. Where a citation is needed and no listed key fits, write [TO ADD: citation for ...]. Use only cite keys from the list. Language: ${paperLang()}. ${fmt()}${styleHint()}\nReturn: <intro>the text</intro><notes>in ${explainIn()}: what is still weak or missing</notes>`, user: `${brief()}\n\n${STEPS().map(([k, n]) => `${n}\n${I[k] || '(empty)'}`).join('\n\n')}\n\n${keysHint()}` });
    const text = one(r, 'intro')?.text || r; const note = one(r, 'notes')?.text || ''; shown(res, insertInto(sec, text, { why: note, task: t('引言五步', 'Introduction'), extra: Object.values(I).join('\n') + ideaText() }), note);
  });
  return [h('p.note', sec ? t(`写好的引言会插到“${secName(sec)}”的末尾，先进修改队列。`, `The text goes to the end of “${secName(sec)}”, through the edit queue.`) : t('稿件里还没有引言这一节。', 'The manuscript has no Introduction yet.')), row(btn(t('从“构思”带入空着的步骤', 'Fill empty steps from Idea'), () => { pre(); redraw(); }, 'quiet')), h('div.cards', STEPS().map(([k, n]) => h('label.field', h('span', n), area(I[k] || '', (v) => { I[k] = v; touch(); }, { rows: k === 'contrib' ? 4 : 2 }), k === 'gap' ? (I.from || []).filter((x) => (I.gap || '').includes(x.text)).map((x) => fromPaper(x)) : null))), row(btn(t('组织成引言', 'Write the introduction'), run, 'main')), res];
}

// ---------- 30 讨论清单 ----------
const DK = () => ({ why: t('为什么会这样', 'Why'), compare: t('和别人比', 'Comparison'), limit: t('局限', 'Limitation'), use: t('意义和应用', 'Implications'), future: t('下一步', 'Future work') });
function discussPart(w, tk, redraw) {
  const D = (w.discuss ||= { items: [] }); const res = h('div'); const target = secOfKind('discussion') || secOfKind('results') || secOfKind('conclusion');
  const gen = () => tk.run(t('正在列讨论清单…', 'Listing discussion points…'), async ({ signal }) => {
    const rs = secOfKind('results') || secOfKind('experiment'); const cards = S.p.lib.filter((x) => w.notes[x.id]?.at).map((x) => `[${itemName(x)}] ${w.notes[x.id].result || ''}`).join('\n');
    const xs = await askItems('i', { task: t('讨论清单', 'Discussion checklist'), signal, system: `Task: list what the Discussion should cover, judged from the results and the related papers: why the results came out this way, how they compare with specific related papers (agreement or conflict), limitations, implications, future work. Each item one sentence, specific to this paper. Name related papers by the keys in square brackets. Write in ${explainIn()}.\nReturn: <i kind="why|compare|limit|use|future"><text>...</text><keys>key, key or empty</keys></i>`, user: `${brief()}\n\nResults section:\n${rs ? numbered(sectionParas(doc(), rs)).slice(0, 12000) : '(not written yet)'}\n\nRelated papers:\n${cards || bibList(80) || '(none)'}` });
    D.items = xs.filter((x) => x.text).map((x) => ({ id: uid(), kind: x.kind, text: x.text, keys: x.keys || '', on: true })); touch(); redraw();
  });
  const write = () => tk.run(t('正在按清单起草…', 'Drafting from the checklist…'), async ({ signal }) => {
    const xs = D.items.filter((x) => x.on); if (!xs.length) throw new Error(t('先勾选要写的点', 'Tick the points to write first')); if (!target) throw new Error(t('稿件里没有讨论、结果或结论这一节', 'No Discussion, Results or Conclusion section found'));
    const r = await chat({ task: t('讨论清单起草', 'Draft the discussion'), signal, system: `Task: write the discussion paragraphs covering the checked points, in a sensible order, one paragraph per theme. Use only what the manuscript and the points say; write [TO ADD: ...] where evidence or numbers are missing. Use only cite keys from the list. Language: ${paperLang()}. ${fmt()}${styleHint()}\nReturn: <text>...</text><notes>in ${explainIn()}: what is still missing</notes>`, user: `${brief()}\n\nPoints:\n${xs.map((x) => `- (${x.kind}) ${x.text}${x.keys ? ` [${x.keys}]` : ''}`).join('\n')}\n\n${keysHint()}` });
    const note = one(r, 'notes')?.text || ''; shown(res, insertInto(target, one(r, 'text')?.text || r, { why: note, task: t('讨论清单', 'Discussion'), extra: xs.map((x) => x.text).join('\n') }), note);
  });
  return [row(btn(D.items.length ? t('重新列清单', 'List again') : t('列讨论清单', 'Make the checklist'), gen, 'main'), D.items.length ? btn(t('按勾选的起草', 'Draft the ticked points'), write) : null, target && h('small', t(`写到“${secName(target)}”`, `Goes to “${secName(target)}”`))),
    D.items.length ? h('ul.list', D.items.map((x) => h('li', h('input', { type: 'checkbox', checked: x.on, 'aria-label': t('写这一点', 'Include'), onchange: (e) => { x.on = e.target.checked; touch(); } }), h('div.fill', h('p', x.text), h('small', [DK()[x.kind] || x.kind, x.keys].filter(Boolean).join(' · '))), btn('×', () => { D.items = D.items.filter((y) => y !== x); touch(); redraw(); }, 'icon', { 'aria-label': t('删掉', 'Remove') })))) : empty(t('AI 会对照结果和读过的文献，列出讨论该写的点：为什么、和谁一致或矛盾、局限、意义。你勾选后再起草。', 'The AI compares your results with the papers you read and lists what the discussion should cover. Tick the points, then draft.')), res];
}

// ---------- 31 卡住了 ----------
function stuckPart(w, tk, redraw) {
  const K = (w.stuck ||= { sec: '', what: '' }); const out = h('div');
  const run = () => tk.run(t('AI 正在想问题…', 'Thinking of questions…'), async ({ signal }) => {
    const s = secKey(K.sec); if (!K.what.trim() && !s) throw new Error(t('选一节，或者写一下卡在哪', 'Choose a section or say where you are stuck'));
    const r = await chat({ task: t('卡住时提问', 'Unstick questions'), signal, system: `Task: the author is stuck while writing. Do NOT write any sentence of the paper and do not suggest wording. Ask exactly three short questions that would help them see what to write next (about the reader, the point, the evidence or the order), and give one tip about structure. Write in ${explainIn()}.\nReturn: <q>question</q><q>question</q><q>question</q><tip>one structural tip</tip>`, user: `${brief()}\n\n${s ? `Section: ${secName(s)}\nWhat is there now:\n${numbered(sectionParas(doc(), s)).slice(0, 5000) || '(empty)'}\nPoints planned: ${pointLines(s).map((p) => p.text).join(' | ') || '(none)'}` : ''}\n\nWhere the author is stuck: ${K.what || '(not said)'}` });
    K.last = { qs: parseItems(r, 'q').map((x) => x.text).filter(Boolean), tip: one(r, 'tip')?.text || '' }; touch(); redraw();
  });
  return [h('p.note', t('AI 只问问题、给一条结构上的建议，不替你写句子。', 'The AI only asks questions and gives one tip on structure. It writes no sentences for you.')), row(h('label.check', t('哪一节', 'Section'), secSelect(K.sec, (v) => { K.sec = v; touch(); }))), area(K.what, (v) => { K.what = v; touch(); }, { rows: 3, placeholder: t('卡在哪里？比如：不知道怎么从背景过渡到我们的方法', 'Where are you stuck? For example: how to get from the background to our method') }), row(btn(t('问我几个问题', 'Ask me questions'), run, 'main')),
    K.last ? h('div.card', h('ol', K.last.qs.map((q) => h('li', q))), K.last.tip && h('p.why', t('建议：', 'Tip: ') + K.last.tip)) : null, out];
}

// ---------- 21 推荐引用 ----------
function citePart(w, tk, redraw) {
  const C = (w.cite ||= { text: '', res: [] }); if (S.citeSel) { C.text = S.citeSel.text; C.res = []; S.citeSel = null; touch(); }
  const items = S.p.lib.filter((x) => !x.scanned && x.key && bib().some((b) => b.key === x.key));
  const run = () => tk.run(t('正在资料库里找…', 'Searching your library…'), async ({ signal, say }) => {
    const s = C.text.trim(); if (!s) throw new Error(t('先写或选一句话', 'Enter or choose a sentence first')); if (!items.length) throw new Error(t('资料库里还没有对应到 .bib 的全文。先在“论文库”导入 PDF，再到“稿件 → 文献 → 资料库”匹配条目。', 'No full texts linked to .bib entries. Import PDFs under References → Library and match them.'));
    let q = detex(s); if (isMostlyCJK(q)) q += ' ' + (await chat({ task: t('生成检索词', 'Search terms'), signal, record: false, system: 'Task: give 8 to 15 English keywords and synonyms for finding this statement in papers. Output the words only, separated by spaces.', user: q }));
    const cs = await retrieve(items, q, 12, 3); if (!cs.length) throw new Error(t('资料库里没找到相关的段落', 'No related passages in the library')); say(t('正在挑出能支持这句话的…', 'Choosing the ones that support it…'));
    const xs = await askItems('c', { task: t('推荐引用', 'Suggest citations'), signal, system: 'Task: which of these passages actually support the author\'s statement? Pick at most three different papers. Only papers whose passage states the same thing; partial support must say so in "why". If none fits, return NONE.\nReturn: <c key="the paper key"><quote>the supporting sentence, verbatim from the passage</quote><page>n</page><why>one sentence</why></c>', user: `Statement: ${s}\n\nPassages:\n${cs.map((c) => `[${itemName(c.it)}, page ${c.page}] ${c.text}`).join('\n\n')}` });
    const out = []; for (const x of xs) { const it = items.find((y) => y.key === x.key); if (!it) continue; const pg = verifyQuote(x.quote, await pagesOf(it), Number(x.page)); if (pg) out.push({ key: x.key, quote: x.quote, page: pg, why: x.why || '' }); }
    C.res = out; touch(); redraw(); if (!out.length) toast(t('没有找到能直接支持这句话的原文', 'No passage directly supports this statement'));
  });
  const use = (r, el2) => { const hit = findQuote(C.text); if (!hit) { copyText(isMd() ? `[@${r.key}]` : `\\cite{${r.key}}`); return; } const d = doc(); const sentence = d.raw.slice(hit.from, hit.to); const es = queue([{ old: sentence, new: citeInto(sentence, r.key), why: `${r.why} (p. ${r.page})`, task: t('推荐引用', 'Suggest citations'), cat: r.key, at: hit.from }]); fill(el2, es.length ? editList(es) : h('p.note', t('这一处已经处理过了', 'Already handled'))); };
  const paraPick = h('select', { 'aria-label': t('从稿件里选一段', 'Pick from the manuscript'), onchange: (e) => { const p = doc().paras.find((x) => x.n === Number(e.target.value)); if (p) { C.text = sentences(stripComments(p.text))[0]?.text || clip(p.text, 400); C.res = []; touch(); redraw(); } } }, h('option', { value: '' }, t('从稿件里选一段的第一句…', 'Pick the first sentence of a paragraph…')), doc().paras.slice(0, 300).map((p) => h('option', { value: p.n }, clip(p.plain, 70))));
  return [h('p.note', t('只从你资料库里有全文、且对应到 .bib 的文献里找；推荐的每一篇都附原文和页码。也可以在右边稿件里选中一句，点“推荐引用”。', 'Searches only full texts in your library that are linked to .bib entries. Every suggestion comes with the passage and page. You can also select a sentence in the manuscript and click “Suggest citations”.')),
    area(C.text, (v) => { C.text = v; touch(); }, { rows: 3, placeholder: t('要找出处的那句话', 'The statement that needs a source') }), row(paraPick, btn(t('找可以引的文献', 'Find citable papers'), run, 'main')),
    C.res.length ? h('div.cards', C.res.map((r) => { const more = h('div'); const b = bib().find((x) => x.key === r.key); return h('article.card', h('header', h('strong.mono', r.key), h('span', t(`第 ${r.page} 页`, `p. ${r.page}`)), h('span.grow'), btn(findQuote(C.text) ? t('引用这篇', 'Cite this') : t('复制引用命令', 'Copy the cite command'), () => use(r, more), 'main')), b && h('small', clip(b.title, 120)), h('p.paper', r.quote), r.why && h('p.why', r.why), more); })) : null];
}

// ---------- 图表公式 ----------
let dpart = 'method';
export async function data(el) {
  if (!S.p) { noPaper(el); return; } const w = W(); const tk = task('write/data'); const box = h('div');
  const tabs = seg([['method', t('方法从实验记录起草', 'Method from records')], ['results', t('结果从数据起草', 'Results from data')], ['figure', t('图注', 'Captions')], ['formula', t('公式', 'Equations')]], dpart, (v) => { dpart = v; draw(); }, t('我的图表', 'My figures'));
  const draw = () => fill(box, { method: methodPart, results: resultsPart, figure: figurePart, formula: formulaPart }[dpart](w, tk, draw));
  fill(el, head(t('我的图表', 'My figures, tables and equations'), t('把实验记录、数据表、图和公式变成论文里的文字。数字只用你给的，对不上的会标出来。', 'Turn records, data, figures and equations into text. Only your numbers are used; anything that does not match is flagged.')), tabs, tk.el, box); draw();
}
function methodPart(w, tk) {
  const M = (w.method ||= { sec: secOfKind('method')?.key || '', params: '', mats: [] }); const mats = new Set(M.mats); const res = h('div');
  const run = () => tk.run(t('正在起草方法…', 'Drafting the method…'), async ({ signal }) => {
    M.mats = [...mats]; touch(); const s = secKey(M.sec); if (!s) throw new Error(t('先选写到哪一节', 'Choose the section first')); if (!mats.size && !M.params.trim()) throw new Error(t('先勾选实验记录，或者贴上参数表', 'Tick some records or paste a parameter table first'));
    const r = await chat({ task: t('方法从实验记录起草', 'Method from records'), signal, system: `Task: write the method / experimental setup text from the author's records so that a reader could reproduce it: what was done, with which data, equipment, parameters and procedure. Use ONLY facts and numbers from the records and the parameter table; for anything a reader would need but the records do not give, write [TO ADD: ...]. Do not describe results. Language: ${paperLang()}. ${fmt()}${styleHint()}\nReturn: <text>the paragraphs</text><notes>in ${explainIn()}: what a reviewer would still ask for</notes>`, user: `${brief()}\n\nSection: ${secName(s)}\n\nParameter table:\n${M.params || '(none)'}\n\nRecords:\n${matText([...mats]) || '(none)'}` });
    const note = one(r, 'notes')?.text || ''; shown(res, insertInto(s, one(r, 'text')?.text || r, { why: note, task: t('方法从实验记录起草', 'Method from records'), extra: `${M.params}\n${matText([...mats])}` }), note);
  });
  return [row(h('label.check', t('写到', 'Into'), secSelect(M.sec, (v) => { M.sec = v; touch(); }))), matPicker(mats, ['exp', 'data', 'note', 'meeting', 'doc', 'idea', 'project', 'draft']), h('label.field', h('span', t('参数表（可选，直接贴）', 'Parameter table (optional, paste it)')), area(M.params, (v) => { M.params = v; touch(); }, { rows: 5, placeholder: t('采样率 48 kHz\n阵元数 8\n快拍数 200', 'Sampling rate 48 kHz\nElements 8\nSnapshots 200') })), row(btn(t('起草方法', 'Draft the method'), run, 'main')), res];
}
function resultsPart(w, tk, redraw) {
  const R = (w.results ||= { csv: '', caption: '', label: 'tab:results', digits: -1, best: '', sec: secOfKind('results')?.key || '' }); const res = h('div'); const code = h('div');
  const rows = () => (R.csv.trim() ? parseCsv(R.csv) : []); const rs = rows();
  const make = () => { const xs = rows(); if (xs.length < 2) { toast(t('至少要有表头和一行数据', 'Need a header row and at least one data row'), 'bad'); return null; } return isMd() ? [`| ${xs[0].join(' | ')} |`, `|${xs[0].map(() => '---').join('|')}|`, ...xs.slice(1).map((r) => `| ${r.join(' | ')} |`), '', `Table: ${R.caption}${R.label ? ` {#${R.label}}` : ''}`].join('\n') : csvTable(xs, R); };
  const showCode = () => { const c = make(); if (!c) return; const ta = h('textarea.mono', { rows: Math.min(18, c.split('\n').length + 1), value: c, 'aria-label': t('表格代码', 'Table code') }); fill(code, ta, row(btn(t('插到稿件光标处', 'Insert at cursor'), () => insertAtCursor(ta.value), 'main'), btn(t('复制', 'Copy'), () => copyText(ta.value)), btn(t('作为修改加到结果一节末尾', 'Queue at the end of the results section'), () => { const s = secKey(R.sec); if (!s) { toast(t('先选结果写到哪一节', 'Choose the results section first'), 'bad'); return; } shown(res, insertInto(s, ta.value, { task: t('数据表', 'Data table'), extra: R.csv })); }))); };
  const describe = () => tk.run(t('正在写结果描述…', 'Describing the results…'), async ({ signal }) => {
    const xs = rows(); if (xs.length < 2) throw new Error(t('先贴上数据', 'Paste the data first')); const s = secKey(R.sec); if (!s) throw new Error(t('先选结果写到哪一节', 'Choose the results section first'));
    const r = await chat({ task: t('结果从数据起草', 'Results from data'), signal, system: `Task: describe these results in one or two paragraphs for the Results section. State each finding first, then the numbers. Use ONLY numbers that appear in the table, or simple differences and ratios computed from them (say what was compared). Refer to the table as ${isMd() ? `@${R.label}` : `Table~\\ref{${R.label}}`}. Do not explain causes the data cannot show; mark such places [TO ADD: explanation]. Language: ${paperLang()}. ${fmt()}${styleHint()}\nReturn: <text>...</text>`, user: `${brief()}\n\nTable caption: ${R.caption || '(none)'}\nData (CSV):\n${xs.slice(0, 80).map((x) => x.join(', ')).join('\n')}` });
    const text = one(r, 'text')?.text || r; const known = tableNumbers(xs); const bad = strayNumbers(text, known); const es = insertInto(s, text, { why: bad.length ? t(`这些数字在数据里找不到：${bad.join('、')}`, `These numbers are not in the data: ${bad.join(', ')}`) : t('所有数字都能在数据里找到', 'Every number is in the data'), task: t('结果从数据起草', 'Results from data'), extra: `${R.csv}\n${[...known].join(' ')}` }); shown(res, es);
  });
  return [h('label.field', h('span', t('数据（CSV，或从 Excel 复制过来）', 'Data (CSV, or copied from Excel)')), area(R.csv, (v) => { R.csv = v; touch(); }, { rows: 6, placeholder: 'Method, RMSE, Time\nOurs, 0.82, 1.3\nMUSIC, 1.91, 4.0' })),
    row(h('select', { 'aria-label': t('从素材里选', 'Pick from materials'), value: '', onchange: (e) => { const m = w.mats.find((x) => x.id === e.target.value); if (m) { R.csv = m.text; touch(); redraw(); } } }, h('option', { value: '' }, t('从素材里选数据…', 'Use a data material…')), w.mats.filter((m) => m.kind === 'data').map((m) => h('option', { value: m.id }, m.title)))),
    rs.length > 1 ? h('div.scroll', h('table', h('thead', h('tr', rs[0].map((x) => h('th', x)))), h('tbody', rs.slice(1, 9).map((r) => h('tr', r.map((x) => h('td', x))))))) : null, rs.length > 9 ? h('small', t(`共 ${rs.length - 1} 行，只显示前 8 行`, `${rs.length - 1} rows; first 8 shown`)) : null,
    h('div.two', field(t('表题', 'Caption'), h('input', { type: 'text', value: R.caption, oninput: (e) => { R.caption = e.target.value; touch(); } })), field(t('标签', 'Label'), h('input', { type: 'text', value: R.label, oninput: (e) => { R.label = e.target.value; touch(); } })),
      field(t('小数位', 'Decimals'), h('select', { value: String(R.digits), onchange: (e) => { R.digits = Number(e.target.value); touch(); } }, h('option', { value: '-1' }, t('保持原样', 'Keep as is')), [0, 1, 2, 3, 4].map((n) => h('option', { value: String(n) }, n)))), field(t('每列加粗最好的值', 'Bold the best value in each column'), h('select', { value: R.best, onchange: (e) => { R.best = e.target.value; touch(); } }, h('option', { value: '' }, t('不加粗', 'None')), h('option', { value: 'max' }, t('越大越好', 'Higher is better')), h('option', { value: 'min' }, t('越小越好', 'Lower is better'))))),
    row(h('label.check', t('结果写到', 'Results go to'), secSelect(R.sec, (v) => { R.sec = v; touch(); })), btn(t('生成表格代码', 'Make the table code'), showCode, 'main'), btn(t('写结果描述', 'Describe the results'), describe)), code, res];
}
function figurePart(w, tk, redraw) {
  const F = (w.figure ||= { img: '', label: 'fig:', what: '', point: '', subs: [] }); const out = h('div');
  const imgs = S.p.files.filter((f) => f.kind === 'bin' && /\.(png|jpe?g|pdf|eps|svg)$/i.test(f.path)).map((f) => f.path);
  const hasSub = () => /\\usepackage(?:\[[^\]]*\])?\{[^}]*\bsubcaption\b/.test(file(S.p.main)?.text || '');
  const run = () => tk.run(t('正在写图注…', 'Writing the caption…'), async ({ signal }) => {
    if (!F.what.trim()) throw new Error(t('先写这张图展示了什么', 'Say what the figure shows first'));
    const r = await chat({ task: t('图注', 'Figure caption'), signal, system: `Task: write a figure caption: a short title phrase, then one or two sentences saying what is shown and what the reader should notice. It must make sense without reading the text. Use only what the author wrote; no numbers the author did not give. ${F.subs.length ? 'Also give a short caption for each subfigure.' : ''} Language: ${paperLang()}. ${fmt()}\nReturn: <cap>main caption</cap>${F.subs.length ? ' and <sub n="1">...</sub> for each subfigure' : ''}`, user: `What the figure shows: ${F.what}\nWhat the reader should notice: ${F.point || '(not said)'}\n${F.subs.map((s, i) => `Subfigure ${i + 1}: ${s.what}`).join('\n')}` });
    const cap = one(r, 'cap')?.text || r; const subs = parseItems(r, 'sub'); const lab = F.label && F.label !== 'fig:' ? F.label : `fig:${uid().slice(0, 4)}`; let c;
    if (isMd()) c = `![${cap}](${F.img || 'figures/figure.png'}){#${lab}}`;
    else if (!F.subs.length) c = ['\\begin{figure}[t]', '\\centering', `\\includegraphics[width=\\linewidth]{${F.img || 'figures/figure.pdf'}}`, `\\caption{${cap}}`, `\\label{${lab}}`, '\\end{figure}'].join('\n');
    else { const wd = (0.96 / F.subs.length).toFixed(2); c = ['\\begin{figure}[t]', '\\centering', ...F.subs.flatMap((s, i) => [`\\begin{subfigure}{${wd}\\linewidth}`, '\\centering', `\\includegraphics[width=\\linewidth]{${s.img || F.img || 'figures/figure.pdf'}}`, `\\caption{${subs.find((x) => Number(x.n) === i + 1)?.text || ''}}`, `\\label{${lab}-${String.fromCharCode(97 + i)}}`, `\\end{subfigure}${i < F.subs.length - 1 ? '\\hfill' : ''}`]), `\\caption{${cap}}`, `\\label{${lab}}`, '\\end{figure}'].join('\n'); }
    const ta = h('textarea.mono', { rows: Math.min(20, c.split('\n').length + 1), value: c, 'aria-label': t('图的代码', 'Figure code') });
    fill(out, ta, F.subs.length && !isMd() && !hasSub() ? h('p.flags', t('子图要用 subcaption 宏包：在导言区加 \\usepackage{subcaption}', 'Subfigures need the subcaption package: add \\usepackage{subcaption} to the preamble')) : null, row(btn(t('插到稿件光标处', 'Insert at cursor'), () => insertAtCursor(ta.value), 'main'), btn(t('复制', 'Copy'), () => copyText(ta.value))));
  });
  const imgSel = (v, on) => h('select', { value: v, 'aria-label': t('图片文件', 'Image file'), onchange: (e) => on(e.target.value) }, h('option', { value: '' }, imgs.length ? t('选图片文件…', 'Choose an image file…') : t('稿件文件夹里没有图片', 'No images in the folder')), imgs.map((p) => h('option', { value: p }, p)));
  return [h('div.two', field(t('图片', 'Image'), imgSel(F.img, (v) => { F.img = v; touch(); })), field(t('标签', 'Label'), h('input', { type: 'text', value: F.label, oninput: (e) => { F.label = e.target.value; touch(); } }))),
    h('label.field', h('span', t('这张图展示了什么（坐标、曲线、对比对象）', 'What the figure shows (axes, curves, what is compared)')), area(F.what, (v) => { F.what = v; touch(); }, { rows: 2 })), h('label.field', h('span', t('读者应该看出什么', 'What readers should notice')), area(F.point, (v) => { F.point = v; touch(); }, { rows: 2 })),
    F.subs.map((s, i) => h('div.two', field(t(`子图 (${String.fromCharCode(97 + i)})`, `Subfigure (${String.fromCharCode(97 + i)})`), h('input', { type: 'text', value: s.what, placeholder: t('它展示什么', 'What it shows'), oninput: (e) => { s.what = e.target.value; touch(); } })), field(t('图片', 'Image'), imgSel(s.img || '', (v) => { s.img = v; touch(); })))),
    row(btn(t('加一个子图', 'Add a subfigure'), () => { F.subs.push({ what: '', img: '' }); touch(); redraw(); }, 'quiet'), F.subs.length ? btn(t('去掉子图', 'Remove subfigures'), () => { F.subs = []; touch(); redraw(); }, 'quiet') : null, btn(t('写图注', 'Write the caption'), run, 'main')), out];
}
function formulaPart(w, tk, redraw) {
  const E = (w.formula ||= { what: '', label: 'eq:' }); const out = h('div');
  const sym = Object.entries(w.symbols).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n');
  const run = () => tk.run(t('正在写公式…', 'Writing the equation…'), async ({ signal }) => {
    if (!E.what.trim()) throw new Error(t('先用话描述这个公式', 'Describe the equation in words first'));
    const r = await chat({ task: t('口述转公式', 'Words to equation'), signal, system: `Task: turn the author's description into one LaTeX equation. Reuse the notation in the symbol table; introduce new symbols only when needed. Then read the equation back in plain words so the author can check it says what they meant. Write the reading in ${explainIn()}.\nReturn: <tex>the equation only, no environment and no dollar signs</tex><read>the equation read back in words</read><new>new symbols it introduces, one per line as "symbol: meaning", or empty</new>`, user: `Description: ${E.what}\n\nSymbol table:\n${sym || '(empty)'}` });
    const tex = one(r, 'tex')?.text || ''; const read = one(r, 'read')?.text || ''; const nw = (one(r, 'new')?.text || '').split('\n').map((x) => x.split(/[:：]/)).filter((x) => x.length > 1 && x[0].trim());
    const ta = h('textarea.mono', { rows: 3, value: tex, 'aria-label': 'LaTeX' }); const wrap = () => (isMd() ? `$$\n${ta.value}\n$$${E.label && E.label !== 'eq:' ? ` {#${E.label}}` : ''}` : `\\begin{equation}\n${ta.value}${E.label && E.label !== 'eq:' ? `\n\\label{${E.label}}` : ''}\n\\end{equation}`);
    fill(out, ta, h('p.why', t('读回来是：', 'It reads: ') + read), nw.length ? h('div', h('small', t('新引入的符号：', 'New symbols: ')), h('ul', nw.map(([k, v]) => h('li', h('span.mono', k.trim()), ' — ', v.trim()))), btn(t('加进符号表', 'Add to the symbol table'), () => { for (const [k, v] of nw) w.symbols[k.trim()] ||= v.trim(); touch(); toast(t('已加进“用词和符号 → 符号表”', 'Added under Terms and symbols → Symbols'), 'good'); }, 'quiet')) : null, row(btn(t('插到稿件光标处', 'Insert at cursor'), () => insertAtCursor(wrap()), 'main'), btn(t('复制', 'Copy'), () => copyText(wrap()))));
  });
  return [h('label.field', h('span', t('用话描述公式', 'Describe the equation in words')), area(E.what, (v) => { E.what = v; touch(); }, { rows: 3, placeholder: t('比如：估计误差是 K 次试验里角度估计值和真实值之差的平方的平均，再开根号', 'For example: the error is the root of the mean squared difference between the estimated and true angles over K trials') })),
    row(h('label.check', t('标签', 'Label'), h('input', { type: 'text', value: E.label, style: { width: '140px' }, oninput: (e) => { E.label = e.target.value; touch(); } })), btn(t('写成公式', 'Write the equation'), run, 'main')), h('small', t('会用“用词和符号 → 符号表”里已有的记号。AI 会把公式再读一遍给你核对。', 'Uses the notation in Conventions → Symbols, and reads the equation back so you can check it.')), out];
}
