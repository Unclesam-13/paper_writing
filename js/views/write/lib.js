// 起草 · 论文库：一篇论文一个页面。拆出来的内容都留在它自己的页面里，想用哪一条，点那一条的“用到我的稿子”
import { h, t, fill, toast, clip, ask } from '../../core.js';
import { S, touch, pickInput } from '../../store.js';
import { pool } from '../../ai.js';
import { similar, authorLine } from '../../bib.js';
import { btn, row, tag, task, seg, area, empty, goBtn, go, head } from '../../ui.js';
import { addPdf, dropItem, pagesOf, itemName, pdfBytes, savePdfBytes } from '../../pdf.js';
import { search } from '../../litapi.js';
import { addToBib } from '../refs.js';
import { W, noPaper, roleName, aiTag, pageLink, pageView, quoteTag } from './common.js';
import { ASSET_V, assetPanel, assetChips, assetMat, eqTex } from './assets.js';
import { ALL, SETS, NOTE_OF, takeApart, partsOf, blankTake, fillNote, inBib, sameTitle } from './take.js';
import { useBox } from './use.js';
import { findView, compareView } from './read.js';

const STAT = () => [['todo', t('待读', 'To read')], ['reading', t('在读', 'Reading')], ['done', t('已读', 'Read')]];
const FIELDS = () => [['one', t('一句话贡献', 'In one sentence')], ['problem', t('研究问题', 'Problem')], ['gap', t('缺口', 'Gap')], ['method', t('方法', 'Method')], ['data', t('数据和实验', 'Data and experiments')], ['result', t('主要结论', 'Main findings')], ['limit', t('局限', 'Limitations')]];
const TABS = () => [['overview', t('速览', 'Overview')], ['figs', t('图表公式', 'Figures')], ['how', t('它怎么写的', 'How it is written')], ['terms', t('术语', 'Terms')], ['refs', t('参考文献', 'References')]];
const tabsOf = (it) => TABS().filter(([k]) => (it.scanned ? ['overview', 'figs'] : it.type === 'note' ? ['overview', 'terms'] : TABS().map((x) => x[0])).includes(k));
const lastTab = new Map();

export async function library(el, rest = []) {
  if (!S.p) { noPaper(el); return; } const w = W();
  for (const R of Object.values(w.takes)) if (!R.noted && (R.one || R.card || R.contribs)) { const it = S.p.lib.find((x) => x.id === R.item); if (it) { fillNote(w, it, R); touch(); } } // 旧版本拆好、还没放进笔记的
  const id = rest[0] || ''; const it = S.p.lib.find((x) => x.id === id) || ghost(w, id); if (it) { paper(el, w, it, rest[1]); return; }
  const view = ['find', 'compare'].includes(id) ? id : 'list';
  fill(el, head(t('论文库', 'Library'), t('别人的论文都在这里。点开一篇，拆出来的内容都在它自己的页面里；你点了“用到我的稿子”的才会放进稿子的栏目。', 'Other people’s papers live here. Open one to see everything taken out of it; only what you choose to use goes into your own paper.')),
    seg([['list', t('我的论文', 'My papers')], ['find', t('找新文献', 'Find papers')], ['compare', t('放在一起比', 'Compare')]], view, (v) => go(v === 'list' ? 'write/lib' : `write/lib/${v}`), t('论文库', 'Library')),
    view === 'find' ? findView(w) : view === 'compare' ? compareView(w) : listView(w));
}
/** PDF 已经移除、但拆出来的文字还在的论文 */
function ghost(w, id) { const R = w.takes[id]; return R ? { id, type: 'pdf', name: R.name, title: R.name, key: '', gone: true } : null; }

// ---------- 列表 ----------
function stateTag(w, it) {
  if (it.scanned) return tag(t('扫描版，读不出文字', 'Scanned, no text'), 'warn'); const has = partsOf(w, it); const ks = tabsOf(it).map((x) => x[0]); const n = ks.filter((k) => has[k]).length;
  return !n ? tag(t('还没拆', 'Not taken apart'), 'warn') : n === ks.length ? tag(t('已拆好', 'Taken apart'), 'good') : tag(t(`拆了一部分：${TABS().filter(([k]) => ks.includes(k) && has[k]).map((x) => x[1]).join('、')}`, `Partly: ${TABS().filter(([k]) => ks.includes(k) && has[k]).map((x) => x[1]).join(', ')}`), 'info');
}
function listView(w) {
  const tk = task('write/lib/list'); const list = h('div.cards'); const bar = h('div.row');
  const load = (fs) => tk.run(t('正在读取 PDF…', 'Reading PDFs…'), async ({ say, signal }) => {
    let got = null; let i = 0; for (const f of fs) { if (signal.aborted) break; i++; try { got = await addPdf(f, (a, b) => say(t(`第 ${i} / ${fs.length} 份：${clip(f.name, 40)}，第 ${a} / ${b} 页`, `File ${i} of ${fs.length}: ${clip(f.name, 40)}, page ${a} of ${b}`))); } catch (e) { toast(`${f.name}: ${e.message}`, 'bad'); } draw(); }
    if (fs.length === 1 && got && list.isConnected) go(`write/lib/${got.id}`); // 只导入一篇时直接打开它
  });
  const unread = () => S.p.lib.filter((x) => !x.scanned && !partsOf(w, x).overview);
  const all = async () => { const xs = unread(); if (!(await ask(t(`给 ${xs.length} 篇做速览？`, `Make overviews for ${xs.length} papers?`), t('每篇的文字会发给你选的 AI 服务，一篇调用一次。图表和写法不拆，之后可以逐篇再拆。', 'The text of each paper goes to your AI service, one call per paper. Figures and structure are left for later.'), t('开始', 'Start')))) return;
    tk.run(t('正在做速览…', 'Making overviews…'), async (ctx) => { let n = 0; const bad = []; await pool(xs, 2, async (it) => { try { await takeApart(w, it, SETS.overview, { signal: ctx.signal, say: () => {} }); } catch (e) { if (e.name === 'AbortError' || ctx.signal.aborted) throw e; bad.push(`${clip(itemName(it), 30)}：${e.message}`); } ctx.say(t(`已完成 ${++n} / ${xs.length} 篇`, `${n} of ${xs.length} done`)); draw(); }); if (bad.length) throw new Error(t(`有 ${bad.length} 篇没做成：`, `${bad.length} failed: `) + bad.join('；')); }); };
  const remove = async (it) => {
    const R = w.takes[it.id]; const note = w.notes[it.id]; const kept = R || note;
    if (it.gone ? !(await ask(t('删掉这篇的内容？', 'Delete this paper’s content?'), t('它拆出来的内容和笔记都会删掉，不能恢复。已经用到稿子里的不受影响。', 'Everything taken out of it, and your notes, will be deleted for good. What you already use in your paper stays.'), t('删掉', 'Delete'))) : !(await ask(t('从论文库移除？', 'Remove from the library?'), t(`PDF 和图表截图会从这个浏览器里删掉（你电脑上的原文件不动）。${kept ? '拆出来的文字和笔记会留着，列在最下面。' : ''}`, `The PDF and the cropped pictures are deleted from this browser (the file on your computer stays).${kept ? ' The text taken out and your notes are kept at the bottom of the list.' : ''}`), t('移除', 'Remove')))) return;
    if (it.gone) { delete w.takes[it.id]; delete w.notes[it.id]; } else { if (!R && note) w.takes[it.id] = { ...blankTake(it), noted: true }; await dropItem(it); } touch(); draw();
  };
  const card = (it) => { const c = w.notes[it.id] || {}; const name = itemName(it); const open = `#/write/lib/${it.id}`;
    return h('article.card.paper-card', { onclick: (e) => { if (!e.target.closest('a, button, select')) location.hash = open; } }, h('div.row', h('h3', h('a', { href: open }, clip(it.title || name, 120))), h('span.grow'), it.gone ? tag(t('PDF 已移除', 'PDF removed'), 'warn') : stateTag(w, it)),
      c.one?.trim() ? h('p', clip(c.one, 160)) : null, row(h('small', [it.key, it.type === 'note' ? t('文献笔记', 'Literature note') : it.pages ? t(`${it.pages} 页`, `${it.pages} pages`) : '', STAT().find((x) => x[0] === (c.status || 'todo'))[1]].filter(Boolean).join(' · ')), h('span.grow'), btn(it.gone ? t('删掉', 'Delete') : t('移除', 'Remove'), () => remove(it), 'quiet'))); };
  const draw = () => {
    const xs = S.p.lib; const gone = Object.keys(w.takes).filter((id) => !xs.some((x) => x.id === id)).map((id) => ghost(w, id)); const n = unread().length;
    fill(bar, btn(t('导入 PDF', 'Import PDFs'), () => pickInput({ accept: '.pdf', onFiles: load }), 'main'), goBtn(t('从科研工作台导入', 'Import from Obsidian'), 'home/vault'), n > 1 ? btn(t(`给没拆的 ${n} 篇做速览`, `Overviews for ${n} papers`), all) : null);
    fill(list, xs.length || gone.length ? [...xs, ...gone].map(card) : empty(t('还没有论文。导入一篇 PDF，它会有自己的页面：速览、图表公式、它怎么写的、术语、参考文献。', 'No papers yet. Import a PDF and it gets its own page: overview, figures, how it is written, terms and references.')));
  };
  draw(); return [bar, tk.el, list];
}

// ---------- 一篇论文的页面 ----------
function paper(el, w, it, want) {
  const tabs = tabsOf(it); const cur = tabs.some((x) => x[0] === want) ? want : lastTab.get(it.id) || 'overview'; lastTab.set(it.id, cur);
  const tk = task(`write/lib/${it.id}`); const bar = h('div.tabs.sub', { role: 'tablist' }); const top = h('div'); const body = h('div.cards');
  const take = () => w.takes[it.id] || null; const real = it.gone ? null : it;
  // 边拆边显示；正在打字时不重画，免得光标跑掉
  const live = () => { const a = document.activeElement; if (!(a && body.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) draw(); };
  const run = (parts, opt = {}) => tk.run(opt.local ? t('正在拆图、表、公式…', 'Taking out figures, tables and equations…') : t(`正在拆“${clip(itemName(it), 24)}”…`, `Taking apart “${clip(itemName(it), 24)}”…`), async (ctx) => { try { await takeApart(w, it, parts, ctx, { ...opt, step: live }); } finally { draw(); } });
  const again = async () => { if (await ask(t('整篇重新拆？', 'Take it all apart again?'), t('会用新的结果替换上次的。你自己写过、改过的笔记不动；已经用到稿子里的也不动。', 'New results replace the previous ones. Notes you wrote or edited stay, and so does everything already used in your paper.'), t('重新拆', 'Again'))) run(ALL); };
  const u = (key, tab, page, more) => ({ key: `${it.id}/${key}`, item: it.id, name: take()?.name || itemName(it), tab, page, ...more });
  const cite = (page) => `（${take()?.name || itemName(it)}${page ? t(`，第 ${page} 页`, `, p. ${page}`) : ''}）`;
  const need = (k, extra) => empty(it.gone ? t('PDF 移除之前，这一部分没有拆过。', 'This part was not taken out before the PDF was removed.') : t('这一部分还没拆。', 'This part has not been taken out yet.'), it.gone ? null : btn(k === 'figs' ? t('拆图、表、公式（不用 AI）', 'Take them out (no AI)') : t('拆这一部分', 'Take this part out'), () => run(SETS[k], { local: k === 'figs' }), 'main'), extra);
  const C = { w, it, real, take, u, cite, run, need, paperName: () => take()?.name || itemName(it), draw: () => draw() };
  const VIEW = { overview: overviewTab, figs: figsTab, how: howTab, terms: termsTab, refs: refsTab };
  const count = (k) => { const R = take(); return { figs: R?.assets?.length, terms: R?.terms?.length, refs: R?.refs?.length }[k]; };
  const draw = () => {
    const R = take(); const has = partsOf(w, it); const none = !Object.values(has).some(Boolean); const c = w.notes[it.id] || {};
    fill(bar, tabs.map(([k, n]) => h('a', { href: `#/write/lib/${it.id}/${k}`, role: 'tab', 'aria-selected': String(k === cur) }, n, count(k) ? h('small', count(k)) : null)));
    fill(top, it.gone ? h('p.note', t('这篇的 PDF 已经从论文库移除，页码和截图看不了，拆出来的文字还在。', 'The PDF was removed from the library. Pages and pictures are gone; the text taken out is still here.')) : it.scanned ? h('p.note', t('这是扫描版，读不出文字，AI 没法拆。可以自己写笔记，也可以在“图表公式”里从原页框选。', 'This is a scanned PDF with no text, so the AI cannot take it apart. You can write notes yourself and crop figures from the page.'))
      : none ? h('div.card', h('p', it.type === 'note' ? t('还没拆。AI 会读这条笔记，整理出速览和术语。', 'Not taken apart yet. The AI reads this note and prepares an overview and terms.') : t('还没拆。拆完以后，速览、图表公式、它怎么写的、术语、参考文献都在这一页，不用先选要哪些。', 'Not taken apart yet. Afterwards the overview, figures, structure, terms and references are all on this page; nothing to choose first.')), row(btn(t('拆开这篇', 'Take it apart'), () => run(it.type === 'note' ? SETS.overview : ALL), 'main'), it.type === 'note' ? null : btn(t('只拆图、表、公式（不用 AI）', 'Only figures, tables, equations (no AI)'), () => run(SETS.figs, { local: true }))), h('small', t('这篇的文字会发给你选的 AI 服务；图表在本机截。摘的原话都会回 PDF 核对，对不上的会标红。', 'The text goes to your AI service; figures are cropped on this computer. Every quote is checked against the PDF and marked red if it is not there.')))
        : null, R?.fails?.length ? failBox(R, () => run(R.sel.length ? R.sel : ALL, { only: R.fails.map((f) => f.id) })) : null);
    fill(tools, h('label.check', t('读到哪了', 'Status'), h('select', { value: c.status || 'todo', onchange: (e) => { (w.notes[it.id] ||= {}).status = e.target.value; touch(); } }, STAT().map(([v, n]) => h('option', { value: v }, n)))), real && it.type === 'pdf' ? btn(t('看 PDF', 'Open the PDF'), () => openPdfFile(it)) : null, real && !it.scanned ? btn(t('问这篇', 'Ask about it'), () => { S.p.chatDocs = [it.id]; touch(); location.hash = '#/chat'; }) : null, real && !it.scanned && !none ? btn(Object.keys(SETS).every((k) => has[k] || !tabs.some((x) => x[0] === k)) ? t('重新拆', 'Take apart again') : t('拆整篇', 'Take it all apart'), () => (Object.keys(SETS).every((k) => has[k] || !tabs.some((x) => x[0] === k)) ? again() : run(missing(has))), 'quiet') : null);
    fill(body, VIEW[cur](C));
  };
  const missing = (has) => [...new Set(tabs.filter(([k]) => !has[k]).flatMap(([k]) => SETS[k]))];
  const tools = h('div.row');
  fill(el, h('a.crumb', { href: '#/write/lib' }, t('‹ 论文库', '‹ Library')), h('div', h('h2', clip(it.title || itemName(it), 160)), h('small', [it.key, it.pages ? t(`${it.pages} 页`, `${it.pages} pages`) : '', take()?.at ? t(`拆于 ${take().at}`, `Taken apart ${take().at}`) : ''].filter(Boolean).join(' · '))), tools, tk.el, top, bar, body);
  draw();
}
async function openPdfFile(it) {
  const buf = await pdfBytes(it); if (!buf) { toast(t('这篇导入时只存了文字，先看第 1 页的文字。原文件可以在“图表公式”里补上。', 'Only the text was kept at import; showing the text of page 1. You can add the original file under Figures.')); pageView(it, 1); return; }
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/pdf' })); if (!window.open(url, '_blank')) toast(t('浏览器拦住了新窗口，请允许弹出窗口后再点一次', 'The browser blocked the new window; allow pop-ups and try again'), 'bad'); setTimeout(() => URL.revokeObjectURL(url), 600000);
}
/** 有几步没完成：说清楚是哪几步、为什么，可以只重试这几步 */
export const failBox = (R, retry) => (R.fails?.length ? h('div.split-fail', { role: 'alert' }, h('strong', t(`有 ${R.fails.length} 步没完成，对应的部分可能缺着：`, `${R.fails.length} step(s) did not finish, so those parts may be missing:`)), h('ul', R.fails.map((f) => h('li', h('span', f.name), t('：', ': '), h('small', f.msg)))), row(btn(t('只重试这几步', 'Retry just these steps'), retry, 'main'))) : null);
const bad = (x) => (x.ok === false ? 'split-bad' : '');

// 速览：每格能直接改，改的就是这篇的笔记
function overviewTab({ w, it, real, take, u, cite, need, draw, paperName }) {
  const R = take() || {}; const c = w.notes[it.id] || {}; const own = () => { const n = (w.notes[it.id] ||= {}); n.mine = true; n.status ||= 'reading'; touch(); draw(); };
  if (!partsOf(w, it).overview && !c.mine && !c.relation?.trim()) return it.scanned || it.gone ? empty(t('还没有笔记。', 'No notes yet.'), btn(t('自己写笔记', 'Write notes myself'), own, 'main')) : need('overview', btn(t('自己写笔记', 'Write notes myself'), own));
  const src = { one: R.one, ...Object.fromEntries(Object.entries(R.card || {}).map(([k, x]) => [NOTE_OF[k], x])) }; const set = (f, v) => { (w.notes[it.id] ||= {})[f] = v; touch(); };
  const cell = ([f, name]) => { const v = src[f]; const q = (c.quotes || []).find((x) => x.f === f); const use = useOf(f, name, q);
    const offer = v?.text && v.text.trim() !== (c[f] || '').trim() && !(c.auto?.[f] === v.text) ? h('div.hint', h('small', v.ok === false ? t('AI 写的，但它给的原话在 PDF 里找不到，没有自动填：', 'The AI wrote this, but its quote is not in the PDF, so it was not filled in:') : t('你写过这一格，没有替换。AI 写的是：', 'You wrote this field, so it was kept. The AI wrote:')), h('p', v.text), row(pageLink(real, v.page, v.quote), quoteTag(v.ok), btn(t('用 AI 这条', 'Use the AI’s version'), async () => { if ((w.notes[it.id]?.[f] || '').trim() && !(await ask(t('换成 AI 写的？', 'Use the AI’s version?'), t('你在这一格写的内容会被替换。', 'What you wrote in this field will be replaced.'), t('换', 'Replace')))) return; const n = (w.notes[it.id] ||= {}); n[f] = v.text; (n.auto ||= {})[f] = v.text; touch(); draw(); }, 'link'))) : null;
    if (!offer && !v && !(c[f] || '').trim() && ['one', 'gap'].includes(f) && !c.mine) return null; // 以前的笔记卡没有这两格
    return h('article.card', h('header', h('strong', name), h('span.grow'), pageLink(real, q?.page, q?.text)), area(c[f], (x) => { set(f, x); use.refresh(); }, { rows: 2, 'aria-label': name }), offer, use); };
  const useOf = (f, name, q) => useBox(w, u(`n/${f}`, 'overview', q?.page, { mat: () => { const x = (w.notes[it.id]?.[f] || '').trim(); return x ? { kind: 'note', title: `${clip(paperName(), 30)}：${name}`, text: `${x}\n\n${cite(q?.page)}`, ai: w.notes[it.id].auto?.[f] === x } : null; } }), ['gap', 'limit'].includes(f) ? ['mat', 'intro'] : ['mat']);
  const cs = R.contribs || (c.contribs || []).map((x, i) => ({ ...x, id: `c${i}`, ok: x.quote ? true : null }));
  return [c.ai ? h('p.note', aiTag(), ' ', t('每一格都能直接改，改的就是这篇的笔记。', 'Edit any field; these are your notes on this paper.')) : null, FIELDS().map(cell),
    h('label.field', h('span', t('和我的论文有什么关系（自己写）', 'How it relates to my paper (your own words)')), area(c.relation?.trim() ? c.relation : '', (x) => set('relation', x), { rows: 2 })),
    cs.length ? [h('h3', t('它说的贡献', 'Contributions it claims')), h('div.cards', cs.map((x) => h('article.card', { class: bad(x) }, h('p', x.text), x.ev ? h('small', t('靠什么证明：', 'Proven by: ') + x.ev) : null, row(pageLink(real, x.page, x.quote), quoteTag(x.ok)), useBox(w, u(`c/${x.id}`, 'overview', x.page, { mat: () => ({ kind: 'note', title: `${clip(paperName(), 30)}：${t('贡献', 'Contribution')}`, text: `${x.text}\n\n${cite(x.page)}`, ai: true }) }), ['mat']))))] : null,
    R.mats?.length ? [h('h3', t('写对比、讨论时用得上的事实', 'Facts useful for comparison and discussion')), h('div.cards', R.mats.map((x) => h('article.card', { class: bad(x) }, h('header', h('strong', x.title), h('span.grow'), pageLink(real, x.page, x.quote)), h('p', x.text), quoteTag(x.ok), useBox(w, u(`m/${x.id}`, 'overview', x.page, { was: (m) => !m.use && m.text.startsWith(x.text), mat: () => ({ kind: x.kind, title: `${clip(paperName(), 30)}：${x.title}`, text: `${x.text}\n\n${cite(x.page)}`, ai: true }) }), ['mat']))))] : null];
}

function figsTab({ w, it, real, take, u, run, need, draw }) {
  const R = take(); if (it.gone && R?.assets) return [assetPanel(R, { it: null, redraw: draw, use: useOf })];
  if (it.scanned) { const X = R || blankTake(it); return [assetPanel(X, { it, redraw: () => { w.takes[it.id] = X; touch(); draw(); }, use: useOf })]; }
  function useOf(a) { if (a.k === 'fig') return null; const X = take() || {}; const m = assetMat(X, a); if (!m) return h('small.use', a.k === 'eq' ? t('还原成 LaTeX 以后才能用到素材', 'Needs LaTeX before it can go to Materials') : t('没有文字层，用不到素材里', 'No text layer, so it cannot go to Materials')); return useBox(w, u(`a/${a.id}`, 'figs', a.page, { was: (y) => !y.use && y.title === m.title, mat: () => assetMat(X, a) }), ['mat']); }
  if (!R?.assets) return [need('figs'), bytesNote(it, draw)];
  const st = task(`write/lib/${it.id}/eq`); const old = R.av !== ASSET_V && !it.gone;
  return [old ? h('p.note', t('这篇的图表公式是用旧方法截的，表格可能配错编号。', 'These crops were made with the old method; some tables may carry the wrong number.'), ' ', btn(t('重新截一遍', 'Crop them again'), () => run(SETS.figs, { local: true }), 'quiet')) : null, bytesNote(it, draw), st.el,
    assetPanel(R, { it: real, redraw: draw, use: useOf, runEq: () => st.run(t('AI 正在把公式还原成 LaTeX…', 'Rebuilding equations as LaTeX…'), async (ctx) => { await eqTex(R, ctx); touch(); draw(); }) }),
    h('small', t('按图注、表题和公式编号从原页截的，点开能放大、改、下载。别人的图只供参考；表格和公式可以用到“素材”。公式的 LaTeX 是 AI 照着截图里的文字还原的，请对着截图核对。', 'Cropped from the page by caption and number; open one to enlarge, edit or download it. Figures are for reference only; tables and equations can go to Materials. Equation LaTeX is rebuilt by the AI, so check it against the picture.'))];
}

function howTab({ w, it, real, take, u, need, draw }) {
  const R = take(); if (!R?.struct) return need('how');
  return [h('p.note', t('学它的结构和写法。想照着排自己的大纲，点下面的按钮。', 'Learn its structure and writing. To shape your own outline after it, use the button below.')), useBox(w, u('how', 'how', 0, { take: R }), ['model', 'skel']), R.cut ? h('small', t('这篇很长，只看了前面约 12 万字符。', 'The paper is long; only the first 120,000 characters were read.')) : null,
    R.struct.moves.length ? h('article.card', h('strong', t('引言是怎么一步步写的', 'How the introduction is built')), h('ol', R.struct.moves.map((m) => h('li', m)))) : null,
    R.struct.secs.map((s) => h('article.card', { style: { 'margin-left': s.level > 1 ? '18px' : '0' } }, h('header', h('strong', s.head), s.generic ? h('small', `（${s.generic}）`) : null, h('span.grow'), s.found ? (s.share !== null ? tag(t(`占 ${s.share}%`, `${s.share}%`)) : null) : tag(t('PDF 里没找到这个标题', 'Heading not found in the PDF'), 'warn'), pageLink(real, s.page, s.head)), s.role ? h('p', s.role) : null,
      s.paras.length ? h('details', h('summary', t(`${s.paras.length} 段，每段怎么写`, `${s.paras.length} paragraphs and how to write them`)), h('ol.split-ps', s.paras.map((p) => h('li', h('div.row.split-meta', tag(roleName(p.role), 'info'), p.ev ? h('small', p.ev) : null, pageLink(real, p.page, p.quote), quoteTag(p.ok)), h('p', p.point), p.how ? h('p.why', t('这种段怎么写：', 'How to write one: ') + p.how) : null)))) : null, assetChips(R, (R.assets || []).filter((a) => a.sec === s.n), { it: real, redraw: draw })))];
}

function termsTab({ w, real, take, u, need, draw }) {
  const R = take(); if (!R?.terms) return need('terms'); if (!R.terms.length) return empty(t('没有摘到术语。', 'No terms found.'));
  return R.terms.map((x) => h('article.card', { class: bad(x) }, h('header', h('strong', x.term), h('span.grow'), pageLink(real, x.page, x.quote)), h('div.row', h('input', { type: 'text', value: x.zh, placeholder: t('中文译名', 'Chinese'), 'aria-label': t('中文译名', 'Chinese'), oninput: (e) => { x.zh = e.target.value; touch(); } })), area(x.meaning, (v) => { x.meaning = v; touch(); }, { rows: 2, 'aria-label': t('含义', 'Meaning') }), quoteTag(x.ok), useBox(w, u(`t/${x.id}`, 'terms', x.page, { term: x }), ['term'])));
}

let onlyNew = true;
function refsTab({ it, take, need, draw }) {
  const R = take(); if (!R?.refs) return need('refs'); if (!R.refs.length) return empty(t('没有找到参考文献列表。', 'No reference list found.'));
  const tk = task(`write/lib/${it.id}/refs`); const got = new Map(R.refs.map((x) => [x, inBib(x)])); const fresh = R.refs.filter((x) => !got.get(x)); const sure = fresh.filter((x) => x.ok); const xs = onlyNew ? fresh : R.refs;
  const addAll = async (list) => tk.run(t('正在加进 .bib…', 'Adding to .bib…'), async ({ signal, say }) => {
    let k = 0; let added = 0; let db = 0; await pool(list, 2, async (x) => { let hit = null; try { hit = (await search(`${x.title} ${x.authors[0]?.family || ''}`, 3, signal)).find((y) => sameTitle(y.title, x.title) && (!x.year || !y.year || Math.abs(Number(y.year) - Number(x.year)) <= 1)) || null; } catch (e) { if (e.name === 'AbortError') throw e; } if (!inBib(hit || x)) { addToBib(hit || { ...x, type: 'journal-article' }); added++; if (hit) db++; } say(t(`已加入 ${++k} / ${list.length} 条文献`, `${k} of ${list.length} references added`)); });
    touch(); toast(t(`加进 .bib ${added} 条，其中 ${db} 条用了 Crossref 的正式信息${added > db ? '，其余按 PDF 里的写法，请到“文献 → 核对”看一眼' : ''}`, `${added} added to .bib, ${db} from Crossref records${added > db ? '; the rest are as printed, so check them under References → Check' : ''}`), 'good', 8000); draw();
  });
  const bulk = async () => { if (await ask(t(`把 ${sure.length} 条都加进 .bib？`, `Add all ${sure.length} to .bib?`), t('标题会逐条发给 Crossref 查正式信息。一般只加你真的会引用的更清爽。', 'Each title is sent to Crossref to find the official record. Adding only what you will cite keeps the file tidy.'), t('都加进去', 'Add all'))) addAll(sure); };
  return [row(seg([['new', t(`还没有的 ${fresh.length}`, `Not in .bib ${fresh.length}`)], ['all', t(`全部 ${R.refs.length}`, `All ${R.refs.length}`)]], onlyNew ? 'new' : 'all', (v) => { onlyNew = v === 'new'; draw(); }, t('显示哪些', 'Show')), sure.length > 1 ? btn(t(`把 ${sure.length} 条都加进 .bib`, `Add all ${sure.length}`), bulk, 'quiet') : null), tk.el,
    xs.length ? h('ul.list', xs.map((x) => h('li', { class: bad(x) }, h('div.fill', h('span', x.n ? `[${x.n}] ` : '', x.title), h('div', h('small', [authorLine(x.authors), x.venue, x.year].filter(Boolean).join(' · '))), x.ok === false ? tag(t('PDF 里没对上这个标题', 'Title not matched in the PDF'), 'bad') : null), got.get(x) ? tag(t('已在 .bib', 'In .bib'), 'good') : btn(t('加进 .bib', 'Add to .bib'), () => addAll([x]))))) : h('p.note', t('这些文献你的 .bib 里都有了。', 'Your .bib already has all of these.')),
    h('small', t('加入时会把标题发给 Crossref 查正式信息；查不到的按 PDF 里的写法加入。', 'The title is sent to Crossref to find the official record; entries not found are added as printed.'))];
}

/** 以前导入的 PDF 只存了文字：拆图表公式要原文件，提示补上（会核对是不是同一篇） */
function bytesNote(it, redraw) {
  const el = h('div'); if (it.gone) return el;
  pdfBytes(it).then((b) => { if (b) return; fill(el, h('p.note', t('这篇导入时只存了文字，拆图、表、公式需要原 PDF 文件。', 'Only the text of this paper was kept at import; figures, tables and equations need the original PDF.'), ' ', btn(t('补上原 PDF 文件', 'Add the original PDF'), () => pickInput({ accept: '.pdf', multiple: false, onFiles: async ([f]) => {
    const buf = await f.arrayBuffer(); const { readPdf } = await import('../../pdf.js'); const { pages } = await readPdf(buf.slice(0)); const old = await pagesOf(it);
    const same = pages.length === old.length && similar(pages.slice(0, 2).join(' ').slice(0, 1500), old.slice(0, 2).join(' ').slice(0, 1500)) > 0.8;
    if (!same) { toast(t('这份 PDF 和论文库里的那篇对不上（页数或开头的文字不同），没有用它。', 'This PDF does not match the one in the library (pages or opening text differ); it was not used.'), 'bad'); return; }
    await savePdfBytes(it, buf); toast(t('已补上，可以拆图、表、公式了', 'Added. Figures, tables and equations can be taken out now.'), 'good'); redraw();
  } }), 'quiet'))); });
  return el;
}
