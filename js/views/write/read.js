// 起草 · 读文献：批量检索、导入 Zotero、阅读笔记卡、对比表、相关工作分组、研究空白
import { h, t, fill, uid, toast, clip, explainIn, stamp, download, extName, copyText } from '../../core.js';
import { S, bib, bibFiles, touch, setText, pickInput, file, addTextFile } from '../../store.js';
import { chat, askItems, parseItems, one, pool } from '../../ai.js';
import { search, oaSearch } from '../../litapi.js';
import { parseBib, makeKey, toBibtex, similar, authorLine } from '../../bib.js';
import { parseRis, parseCsl, csvTable } from '../../readers.js';
import { pagesOf, retrieve, verifyQuote, itemName } from '../../pdf.js';
import { addToBib } from '../refs.js';
import { head, btn, row, tag, task, seg, area, empty, goBtn } from '../../ui.js';
import { brief } from '../../context.js';
import { KIND_OF } from '../../templates.js';
import { W, noPaper, ideaText, aiTag, pageLink } from './common.js';

let part = 'search';
export async function reading(el) {
  if (!S.p) { noPaper(el); return; } const w = W(); const tk = task('write/reading'); const box = h('div');
  const tabs = seg([['search', t('检索', 'Search')], ['import', t('导入 Zotero', 'Import from Zotero')], ['cards', t('笔记卡', 'Reading cards')], ['table', t('对比表', 'Comparison')], ['groups', t('相关工作分组', 'Related work')], ['gaps', t('研究空白', 'Gaps')]], part, (v) => { part = v; draw(); }, t('读文献', 'Reading'));
  const draw = () => fill(box, { search: searchPart, import: importPart, cards: cardsPart, table: tablePart, groups: groupsPart, gaps: gapsPart }[part](w, tk, draw));
  fill(el, head(t('读文献', 'Reading'), t('找文献、做笔记、横向比较，最后整理成相关工作和研究空白。每条摘出来的原话都会回到 PDF 里核对页码。', 'Find papers, take notes, compare them, then shape the related work and the gaps. Every quote is checked against the PDF for its page.')), tabs, tk.el, box); draw();
}
const doiLink = (doi) => doi && h('a', { href: 'https://doi.org/' + doi, target: '_blank', rel: 'noopener noreferrer' }, doi);
const inBib = (x) => bib().some((b) => (x.doi && b.doi === x.doi) || (b.title && similar(b.title, x.title) > 0.95));

// ---------- 15 批量检索 ----------
function searchPart(w, tk, redraw) {
  const s = (w.search ||= { q: '', since: '', src: 'crossref', list: [] });
  const words = () => tk.run(t('AI 正在出检索词…', 'Suggesting search terms…'), async ({ signal }) => { const r = await chat({ task: t('检索关键词', 'Search terms'), signal, system: 'Task: give three different search queries, each 3 to 6 English keywords, that would find the most relevant prior work for this paper. One query per line. No numbering, no quotes, nothing else.', user: `${brief()}\n\n${ideaText()}` }); s.suggest = r.split('\n').map((x) => x.replace(/^[-*\d.)\s]+/, '').replace(/["“”]/g, '').trim()).filter(Boolean).slice(0, 5); touch(); redraw(); });
  const run = () => tk.run(t('正在检索…', 'Searching…'), async ({ signal }) => { if (!s.q.trim()) throw new Error(t('先填检索词', 'Enter search terms first')); const xs = s.src === 'openalex' ? await oaSearch(s.q, 25, signal) : await search(s.q, 25, signal); s.list = xs.filter((x) => !s.since || Number(x.year) >= Number(s.since)).map((x) => ({ ...x, id: uid(), on: false })); s.at = stamp(); touch(); redraw(); });
  const add = () => { const xs = s.list.filter((x) => x.on && !inBib(x)); if (!xs.length) { toast(t('先勾选还不在 .bib 里的文献', 'Tick papers that are not in the .bib yet'), 'bad'); return; } const ks = xs.map(addToBib); toast(t(`已加进 .bib：${ks.join('、')}`, `Added to .bib: ${ks.join(', ')}`), 'good'); for (const x of xs) x.on = false; touch(); redraw(); };
  return [h('div.composer', row(h('input', { type: 'search', value: s.q, placeholder: t('英文关键词，比如 deep learning direction of arrival', 'Keywords, for example deep learning direction of arrival'), 'aria-label': t('检索词', 'Search terms'), oninput: (e) => { s.q = e.target.value; touch(); }, onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) run(); } }), btn(t('检索', 'Search'), run, 'main')),
    row(h('label.check', t('来源', 'Source'), h('select', { value: s.src, onchange: (e) => { s.src = e.target.value; touch(); } }, h('option', { value: 'crossref' }, 'Crossref'), h('option', { value: 'openalex' }, t('OpenAlex（含预印本）', 'OpenAlex (with preprints)')))), h('label.check', t('只要哪年以后', 'Since year'), h('input', { type: 'number', min: 1950, max: 2100, value: s.since, style: { width: '90px' }, onchange: (e) => { s.since = e.target.value; touch(); } })), btn(t('让 AI 出检索词', 'Suggest terms'), words, 'quiet')),
    s.suggest?.length ? h('div.row', s.suggest.map((x) => btn(x, () => { s.q = x; touch(); redraw(); }, 'quiet', { style: { 'text-align': 'left' } }))) : null),
    s.list.length ? [row(h('small', t(`${s.list.length} 条结果（${s.at}）。检索结果只说明论文存在，引用前请自己读过。`, `${s.list.length} results (${s.at}). Results only show that a paper exists; read it before citing.`)), h('span.grow'), btn(t('把勾选的加进 .bib', 'Add the ticked ones to .bib'), add, 'main')),
      h('ul.list', s.list.map((x) => h('li', h('input', { type: 'checkbox', checked: x.on, disabled: inBib(x), 'aria-label': t('选中', 'Select'), onchange: (e) => { x.on = e.target.checked; touch(); } }), h('div.fill', h('strong', x.title), h('div', h('small', [authorLine(x.authors), x.venue, x.year, x.cited !== undefined && t(`被引 ${x.cited}`, `cited ${x.cited}`)].filter(Boolean).join(' · '))), h('div.row', doiLink(x.doi), inBib(x) && tag(t('已在 .bib', 'In .bib'), 'good'), x.retracted && tag(t('已撤稿', 'Retracted'), 'bad'), x.preprint && tag(t('预印本', 'Preprint')))))))] : empty(t('输入英文关键词检索 Crossref 或 OpenAlex。检索词会发给这两个数据库。', 'Search Crossref or OpenAlex with English keywords. The terms are sent to these databases.'))];
}

// ---------- 16 导入 Zotero ----------
export function parseRefs(name, text) {
  const e = extName(name); const s = text.replace(/^\ufeff/, '');
  if (e === 'bib' || /^\s*@\w+\s*[{(]/m.test(s)) return parseBib(s).map((b) => ({ key: b.key, title: b.title, doi: b.doi, raw: s.slice(b.from, b.to), x: { title: b.title, authors: b.authors, year: b.year } }));
  const xs = e === 'json' || /^\s*[[{]/.test(s) ? parseCsl(s) : parseRis(s); return xs.map((x) => ({ key: x.key || '', title: x.title, doi: x.doi, x }));
}
/** 去重、定 key，返回要写进 .bib 的条目 */
export function planRefs(items, have = bib()) {
  const taken = new Set(have.map((b) => b.key)); const out = []; let dup = 0;
  for (const it of items) {
    const same = (o) => (it.doi && o.doi === it.doi) || (o.title && it.title && similar(o.title, it.title) > 0.95); if (have.some(same) || out.some(same)) { dup++; continue; }
    const key = it.key && !taken.has(it.key) ? it.key : makeKey(it.x, taken); taken.add(key);
    out.push({ key, title: it.title, doi: it.doi, text: it.raw ? it.raw.replace(/^(@\w+\s*[{(]\s*)[^,\s]+/, `$1${key}`) : toBibtex(it.x, key) });
  }
  return { out, dup };
}
function importPart(w, tk, redraw) {
  let plan = null; const info = h('div'); let paste = '';
  const show = () => fill(info, plan ? [h('p.note', t(`能加入 ${plan.out.length} 条，跳过 ${plan.dup} 条重复的。`, `${plan.out.length} new entries; ${plan.dup} duplicates skipped.`)), plan.out.length ? h('ul.list', plan.out.slice(0, 50).map((x) => h('li', h('span.mono', x.key), h('span.fill', clip(x.title, 120))))) : null, plan.out.length ? row(btn(t(`写进 .bib（${plan.out.length} 条）`, `Write ${plan.out.length} entries to .bib`), commit, 'main')) : null] : null);
  const take = (name, text) => { const items = parseRefs(name, text); if (!items.length) { toast(t('没认出文献条目。支持 .bib、.ris 和 CSL JSON。', 'No entries recognised. Use .bib, .ris or CSL JSON.'), 'bad'); return; } plan = planRefs(items); show(); };
  const commit = () => { let f = bibFiles()[0]; if (!f) { addTextFile('references.bib', ''); f = file('references.bib'); } setText(f.path, `${f.text.trimEnd()}${f.text.trim() ? '\n\n' : ''}${plan.out.map((x) => x.text).join('\n\n')}\n`, { from: 'bib' }); toast(t(`已写进 ${f.path}：${plan.out.length} 条`, `${plan.out.length} entries written to ${f.path}`), 'good'); plan = null; show(); };
  return [h('p.note', t('在 Zotero 里选中文献 → 右键“导出条目”，格式选 BibTeX、RIS 或 CSL JSON，再在这里导入。装了 Better BibTeX 的话，引用 key 会原样保留。', 'In Zotero, select items → right click → Export Items, choose BibTeX, RIS or CSL JSON, then import here. With Better BibTeX, citation keys are kept as they are.')),
    row(btn(t('选导出的文件', 'Choose the exported file'), () => pickInput({ accept: '.bib,.ris,.json,.txt', multiple: false, onFiles: async ([f]) => take(f.name, await f.text()) }), 'main')),
    h('details', h('summary', t('或者粘贴内容', 'Or paste the content')), area('', (v) => { paste = v; }, { rows: 6, 'aria-label': t('BibTeX、RIS 或 CSL JSON', 'BibTeX, RIS or CSL JSON') }), row(btn(t('读取', 'Read'), () => take('paste.txt', paste)))), info,
    h('p.note', t('PDF 全文请在“文献 → 资料库”导入，笔记卡和对比表要用到。', 'Import full-text PDFs under References → Library; reading cards and the comparison table use them.')), goBtn(t('去资料库', 'Open the library'), 'refs/library')];
}

// ---------- 17 阅读笔记卡 ----------
const FIELDS = () => [['problem', t('研究问题', 'Problem')], ['method', t('方法', 'Method')], ['data', t('数据和实验', 'Data and experiments')], ['result', t('主要结论', 'Main findings')], ['limit', t('局限', 'Limitations')]];
const STAT = () => [['todo', t('待读', 'To read')], ['reading', t('在读', 'Reading')], ['done', t('已读', 'Read')]];
async function makeCard(w, it, signal) {
  const pages = await pagesOf(it); const text = pages.map((p, i) => `[page ${i + 1}]\n${p}`).join('\n\n').slice(0, 50000);
  const r = await chat({ task: t('阅读笔记卡', 'Reading card'), signal, system: `Task: make a reading card for this paper using only its text. Fields: problem (the question it addresses), method, data (datasets, experiments or setup), result (main findings, with numbers), limit (limitations it admits or that are evident from the text). One to three sentences each, in ${explainIn()}; keep method names and numbers as in the paper. Then, for each field, copy one supporting sentence verbatim from the paper with its page.\nReturn: <card><problem>...</problem><method>...</method><data>...</data><result>...</result><limit>...</limit></card> then for each field <quote f="problem|method|data|result|limit" page="n">verbatim sentence</quote>`, user: `Paper: ${it.title}\n\n${text}` });
  const c = one(r, 'card') || {}; let lost = 0; const quotes = []; for (const q of parseItems(r, 'quote')) { const pg = verifyQuote(q.text, pages, Number(q.page)); if (pg) quotes.push({ f: q.f, text: q.text, page: pg }); else lost++; }
  const old = w.notes[it.id] || {}; w.notes[it.id] = { ...old, ...Object.fromEntries(FIELDS().map(([k]) => [k, c[k] || old[k] || ''])), quotes, lost, at: stamp(), status: old.status || 'done' }; touch();
}
function cardsPart(w, tk, redraw) {
  const items = S.p.lib.filter((x) => !x.scanned); if (!items.length) return [empty(t('资料库里还没有能读的文献。导入 PDF 后，AI 能帮你预填笔记卡，每格都带原文和页码。', 'No readable papers yet. After importing PDFs, the AI can pre-fill reading cards with quotes and page numbers.'), goBtn(t('去导入 PDF', 'Import PDFs'), 'refs/library', 'main'))];
  const all = () => tk.run(t('正在预填笔记卡…', 'Filling reading cards…'), async ({ signal, say }) => { const xs = items.filter((it) => !w.notes[it.id]?.at); if (!xs.length) throw new Error(t('每篇都有笔记卡了', 'Every paper already has a card')); let n = 0; await pool(xs, 2, async (it) => { await makeCard(w, it, signal); say(t(`已完成 ${++n} / ${xs.length} 篇`, `${n} of ${xs.length} done`)); }); redraw(); });
  const card = (it) => { const c = w.notes[it.id] || {}; const st = task('write/card/' + it.id); return h('article.card', h('header', h('strong', clip(itemName(it), 60)), h('small', clip(it.title, 80)), c.ai && aiTag(), h('span.grow'), h('select', { value: c.status || 'todo', 'aria-label': t('状态', 'Status'), onchange: (e) => { w.notes[it.id] = { ...(w.notes[it.id] || {}), status: e.target.value }; touch(); } }, STAT().map(([v, n]) => h('option', { value: v }, n))), btn(c.at ? t('重新预填', 'Fill again') : t('AI 预填', 'AI fill'), () => st.run(t('正在读这篇…', 'Reading this paper…'), async ({ signal }) => { await makeCard(w, it, signal); redraw(); }), 'quiet')),
    st.el, c.at || c.relation ? [c.one !== undefined ? h('label.field', h('span', t('一句话贡献', 'In one sentence')), area(c.one, (v) => { w.notes[it.id].one = v; touch(); }, { rows: 2 })) : null,
      h('div.two', [...FIELDS().slice(0, 1), ...(c.gap !== undefined ? [['gap', t('缺口', 'Gap')]] : []), ...FIELDS().slice(1)].map(([k, n]) => h('label.field', h('span', n), area(c[k] || '', (v) => { w.notes[it.id][k] = v; touch(); }, { rows: 2 })))),
      c.contribs?.length ? h('details', h('summary', t(`${c.contribs.length} 条贡献`, `${c.contribs.length} contributions`)), h('ol', c.contribs.map((x) => h('li', x.text, x.ev ? h('small', ` — ${x.ev}`) : null, ' ', pageLink(it, x.page, x.quote))))) : null, h('label.field', h('span', t('和我的论文有什么关系（自己写）', 'How it relates to my paper (your own words)')), area(c.relation || '', (v) => { w.notes[it.id] = { ...(w.notes[it.id] || {}), relation: v }; touch(); }, { rows: 2 })),
      c.quotes?.length ? h('details', h('summary', t(`${c.quotes.length} 句原文`, `${c.quotes.length} quotes`)), h('ul.list', c.quotes.map((q) => h('li', h('div.fill', h('small', `${[...FIELDS(), ['gap', t('缺口', 'Gap')], ['one', t('一句话贡献', 'In one sentence')]].find((f) => f[0] === q.f)?.[1] || q.f} · `, pageLink(it, q.page, q.text)), h('p.paper', q.text)))))) : null, c.lost ? h('small', { style: { color: 'var(--amber)' } }, t(`有 ${c.lost} 句 AI 给的原文在 PDF 里找不到，已经丢掉。`, `${c.lost} quotes from the AI were not found in the PDF and were dropped.`)) : null]
      : row(btn(t('自己写', 'Write it myself'), () => { w.notes[it.id] = { status: 'reading', relation: ' ' }; touch(); redraw(); }, 'quiet'))); };
  return [row(btn(t('给还没有卡的预填', 'Fill all missing cards'), all, 'main'), h('small', t(`${items.length} 篇，${items.filter((x) => w.notes[x.id]?.at).length} 篇有卡`, `${items.length} papers, ${items.filter((x) => w.notes[x.id]?.at).length} with cards`))), h('div.cards', items.map(card))];
}

// ---------- 18 对比表 ----------
function tablePart(w, tk, redraw) {
  const items = S.p.lib.filter((x) => !x.scanned); if (items.length < 2) return [empty(t('至少要两篇有全文的文献才好比较。', 'At least two full-text papers are needed.'), goBtn(t('去导入 PDF', 'Import PDFs'), 'refs/library', 'main'))];
  const T = (w.table ||= { cols: [t('方法', 'Method'), t('数据', 'Data'), t('指标', 'Metric'), t('主要结果', 'Main result'), t('局限', 'Limitation')], rows: {} }); const show = h('div');
  const run = () => tk.run(t('正在填对比表…', 'Filling the table…'), async ({ signal, say }) => {
    let n = 0; await pool(items, 2, async (it) => {
      const pages = await pagesOf(it); const cs = await retrieve([it], `${T.cols.join(' ')} method dataset metric result limitation accuracy error`, 10); const passages = cs.length ? cs.map((c) => `[page ${c.page}] ${c.text}`).join('\n\n') : pages.slice(0, 3).map((p, i) => `[page ${i + 1}] ${p}`).join('\n\n').slice(0, 12000); const card = w.notes[it.id];
      const xs = await askItems('cell', { task: t('文献对比表', 'Comparison table'), signal, system: `Task: fill one row of a comparison table for this paper. Columns: ${T.cols.join(' | ')}. Each cell: a few words to one short sentence, from the passages only; write — if the paper does not say. Write cells in ${explainIn()}, keeping method names and numbers as in the paper. For each cell copy the supporting sentence verbatim with its page.\nReturn for each column: <cell col="column name exactly as given"><text>...</text><quote>verbatim sentence, or empty</quote><page>n</page></cell>`, user: `Paper: ${it.title}\n${card?.at ? `Reading card: ${FIELDS().map(([k]) => card[k]).filter(Boolean).join(' / ')}\n` : ''}\nPassages:\n${passages}` });
      const row1 = {}; for (const x of xs) { const col = T.cols.find((c) => c === x.col) || T.cols.find((c) => similar(c, x.col || '') > 0.7); if (!col) continue; const pg = x.quote ? verifyQuote(x.quote, pages, Number(x.page)) : null; row1[col] = { text: x.text || '—', quote: x.quote || '', page: pg || 0, bad: !!x.quote && !pg }; } T.rows[it.id] = row1; touch(); say(t(`已填 ${++n} / ${items.length} 行`, `${n} of ${items.length} rows`));
    }); redraw();
  });
  const grid = () => [[t('文献', 'Paper'), ...T.cols], ...items.map((it) => [itemName(it), ...T.cols.map((c) => T.rows[it.id]?.[c]?.text || '')])];
  const exp = () => { const g = grid(); download(`comparison_${S.p.name}.md`, `| ${g[0].join(' | ')} |\n|${g[0].map(() => '---').join('|')}|\n${g.slice(1).map((r) => `| ${r.map((x) => String(x).replace(/\|/g, '/')).join(' | ')} |`).join('\n')}\n`); };
  return [row(h('input', { type: 'text', value: T.cols.join(t('，', ', ')), 'aria-label': t('列名，用逗号分开', 'Columns, comma separated'), onchange: (e) => { T.cols = e.target.value.split(/[,，]/).map((x) => x.trim()).filter(Boolean); touch(); redraw(); } }), btn(t('AI 填表', 'Fill with AI'), run, 'main')), h('small', t('列名可以改，用逗号分开。每格都带原文和页码，点格子能看到。', 'Edit the column names, comma separated. Each cell has a quote and page; click it to see.')),
    h('div.scroll', h('table.cmp', h('thead', h('tr', h('th', t('文献', 'Paper')), T.cols.map((c) => h('th', c)))), h('tbody', items.map((it) => h('tr', h('td', h('strong', clip(itemName(it), 30))), T.cols.map((c) => { const x = T.rows[it.id]?.[c]; return h('td', { class: x?.bad ? 'unverified' : '' }, x ? h('button.link', { type: 'button', title: x.bad ? t('原文在 PDF 里没找到', 'Quote not found in the PDF') : '', onclick: () => fill(show, h('div.card', h('header', h('strong', `${itemName(it)} · ${c}`), x.page ? h('span', t(`第 ${x.page} 页`, `p. ${x.page}`)) : tag(t('原文对不上', 'Quote not verified'), 'warn')), h('p.paper', x.quote || t('（没有原文）', '(no quote)')))) }, x.text) : ''); })))))), show,
    row(btn(t('导出 Markdown', 'Export Markdown'), exp), btn(t('复制 LaTeX 表格', 'Copy LaTeX table'), () => copyText(csvTable(grid(), { caption: t('相关方法对比', 'Comparison of related methods'), label: 'tab:related' }))))];
}

// ---------- 19 相关工作分组 ----------
function cardsText(w) {
  const items = S.p.lib.filter((x) => !x.scanned); const seen = new Set(); const out = [];
  for (const it of items) { const c = w.notes[it.id]; const k = itemName(it); seen.add(k); out.push(`[${k}] ${it.title}${c ? ` — ${FIELDS().map(([f]) => c[f]).filter(Boolean).join(' / ')}${c.relation?.trim() ? ` — relation to my paper: ${c.relation}` : ''}` : ''}`); }
  for (const b of bib()) if (!seen.has(b.key)) out.push(`[${b.key}] ${b.title} (${b.year})`);
  return out.join('\n');
}
function groupsPart(w, tk, redraw) {
  const keys = () => new Set([...bib().map((b) => b.key), ...S.p.lib.map(itemName)]);
  const run = () => tk.run(t('正在分组…', 'Grouping…'), async ({ signal }) => {
    const src = cardsText(w); if (!src.trim()) throw new Error(t('还没有文献。先检索或导入一些。', 'No papers yet. Search or import some first.'));
    const xs = await askItems('g', { task: t('相关工作分组', 'Group related work'), signal, system: `Task: group these papers for the Related Work section by approach or idea, not by year: three to six groups. For each group give a short name, the member keys (only keys shown in square brackets), what they have in common, what they lack, and how the author's own work differs, judged only from the author's idea; write [TO ADD: ...] if that is unclear. Write in ${explainIn()}.\nReturn: <g><name>...</name><keys>key, key</keys><common>...</common><weak>...</weak><ours>...</ours></g>`, user: `${ideaText()}\n\nPapers:\n${src}` });
    const ok = keys(); w.groups = { at: stamp(), list: xs.filter((x) => x.name).map((x) => ({ name: x.name, keys: String(x.keys || '').split(/[,，;\s]+/).filter((k) => ok.has(k)), common: x.common || '', weak: x.weak || '', ours: x.ours || '' })) }; touch(); redraw();
  });
  const toOutline = () => {
    const o = w.outline; if (!o) { toast(t('先在“大纲”里排好提纲', 'Make an outline first'), 'bad'); return; } let x = o.items.find((y) => KIND_OF(y.title) === 'related');
    if (!x) { x = { id: uid(), title: t('相关工作', 'Related Work'), level: 1, goal: '', share: 0, paras: [] }; const i = o.items.findIndex((y) => KIND_OF(y.title) === 'intro'); o.items.splice(i + 1, 0, x); }
    const bk = new Set(bib().map((b) => b.key)); x.paras = w.groups.list.map((g) => ({ id: uid(), point: `${g.name}${t('：', ': ')}${g.common}${g.weak ? `${t('；不足：', '; gap: ')}${g.weak}` : ''}`, ev: g.keys.filter((k) => bk.has(k)).map((k) => `cite:${k}`) })); if (!x.goal) x.goal = t('读者明白已有方法分几类、各差在哪里，以及本文的位置', 'Readers see the families of prior work, what each lacks, and where this paper fits'); touch(); toast(t('已放进大纲的“相关工作”，每组一段', 'Added to the outline: one paragraph per group'), 'good');
  };
  const G = w.groups;
  return [row(btn(G ? t('重新分组', 'Group again') : t('分组', 'Group'), run, 'main'), G && btn(t('放进大纲的“相关工作”', 'Put into the outline'), toOutline)), h('p.note', t('有笔记卡的文献分得更准；没有卡的只看标题。', 'Papers with reading cards are grouped better; others are judged by title.')),
    G ? h('div.cards', G.list.map((g) => h('article.card', h('header', h('strong', g.name), h('span.grow'), h('small', g.keys.join(', '))), g.common && h('p', h('strong', t('共同点：', 'Common: ')), g.common), g.weak && h('p', h('strong', t('不足：', 'Lacks: ')), g.weak), g.ours && h('p.why', t('本文的不同：', 'This paper differs: ') + g.ours)))) : null];
}

// ---------- 20 研究空白 ----------
function gapsPart(w, tk, redraw) {
  const run = () => tk.run(t('正在找研究空白…', 'Looking for gaps…'), async ({ signal }) => {
    const src = cardsText(w); if (!Object.values(w.notes).some((c) => c.at)) throw new Error(t('先做几张笔记卡，空白要从读过的内容里找', 'Make some reading cards first; gaps come from what you have read'));
    const xs = await askItems('gap', { task: t('研究空白', 'Research gaps'), signal, system: `Task: from these reading cards, list research gaps: things none of these papers does, or questions they leave open. Only gaps that the cards themselves support; name the papers each is based on (keys in square brackets). At most six, most important first. Write in ${explainIn()}.\nReturn: <gap><text>the gap in one sentence</text><keys>key, key</keys><why>which statements in the cards show it</why></gap>`, user: src });
    w.gaps = xs.filter((x) => x.text).map((x) => ({ id: uid(), text: x.text, keys: x.keys || '', why: x.why || '', ok: false })); touch(); redraw();
  });
  const push = () => { const xs = w.gaps.filter((g) => g.ok); if (!xs.length) { toast(t('先勾选你认可的空白', 'Tick the gaps you agree with first'), 'bad'); return; } const c = w.idea.card; c.gap = [c.gap, ...xs.map((g) => g.text)].filter(Boolean).join('\n'); touch(); toast(t('已写进“构思 → 研究问题卡”的缺口', 'Added to the Gap field of the problem card'), 'good'); };
  return [row(btn(w.gaps.length ? t('重新找', 'Look again') : t('找研究空白', 'Find gaps'), run, 'main'), w.gaps.length ? btn(t('把勾选的写进研究问题卡', 'Put the ticked ones in the problem card'), push) : null), h('p.note', t('AI 只能从你读过的文献里看出空白，不代表领域里真的没人做过。请自己再搜一下。', 'The AI can only see gaps in the papers you have read; it does not prove nobody has done it. Search again yourself.')),
    w.gaps.length ? h('ul.list', w.gaps.map((g) => h('li', h('input', { type: 'checkbox', checked: g.ok, 'aria-label': t('认可', 'Agree'), onchange: (e) => { g.ok = e.target.checked; touch(); } }), h('div.fill', h('p', g.text), h('small', g.keys), g.why && h('p.why', g.why))))) : null];
}
