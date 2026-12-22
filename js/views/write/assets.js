// 起草 · 拆文章 · 图、表、公式
// 别人的论文：从 PDF 原页截出来（js/figx.js），表格拆成单元格，公式由 AI 还原成 LaTeX、和截图放在一起核对；
// 自己的草稿：从稿件源码里逐个列出来，标出没被正文引用、没有标题的。都能放大看、改、下载、打包。
import { h, t, fill, uid, toast, clip, stamp, download, copyText, modal, today, debounce } from '../../core.js';
import { S, doc, touch } from '../../store.js';
import * as db from '../../db.js';
import { chat, parseItems, pool } from '../../ai.js';
import { btn, row, tag, task, seg } from '../../ui.js';
import { pdfBytes, openPdf, renderPage } from '../../pdf.js';
import { extractPdf, cropArea } from '../../figx.js';
import { mathml, extraSymbols } from '../../math.js';
import { csvTable } from '../../readers.js';
import { makeZip } from '../../zip.js';
import { detex, readBraces, stripComments } from '../../latex.js';
import { floatImage } from '../submit.js';
import { srcLink } from './common.js';

const KN = () => ({ fig: t('图', 'Figures'), tab: t('表', 'Tables'), eq: t('公式', 'Equations') });
const akey = (itemId, id) => `${S.p.id}/asset/${itemId}/${id}`;
const urls = new Map(); // 截图的临时网址，同一张只建一次
async function picUrl(k) { if (urls.has(k)) return urls.get(k); const b = await db.get('blobs', k); if (!b) return null; const u = URL.createObjectURL(b); urls.set(k, u); return u; }
const safe = (s) => String(s).replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60);
const csv = (rows) => '\ufeff' + rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
const rowsOk = (a) => Array.isArray(a.rows) && a.rows.length > 0;

// ---------- 别人的论文：截图 ----------
/** 识别方法的版本：旧版本截的结果会提示重截 */
export const ASSET_V = 2;
const sameNo = (a, b) => a.k === b.k && String(a.no).toUpperCase() === String(b.no).toUpperCase();
/** 文章里有这个编号，但还没截到的 */
export const missingOf = (R) => (R.missing || []).filter((m) => !(R.assets || []).some((a) => sameNo(a, m)));
/** 按页码把图表公式归到各节（章节目录可能比截图晚拆出来） */
export function assignSecs(R) { const secs = (R.struct?.secs || []).filter((s) => s.page); if (secs.length) for (const a of R.assets || []) a.sec = secs.filter((s) => s.page <= a.page).at(-1)?.n || 0; }
const pageText = (a) => { const z = Math.max(a.page, ...(a.parts || []).map((x) => x.page)); return z > a.page ? t(`第 ${a.page}–${z} 页`, `pp. ${a.page}–${z}`) : t(`第 ${a.page} 页`, `p. ${a.page}`); };
/** 本机：读版面 → 找图注、表题、公式编号 → 截图存进浏览器。重截时，手动框选的和已经有的公式 LaTeX 会留下 */
export async function pdfAssets(R, it, { signal, say }) {
  const buf = await pdfBytes(it); if (!buf) throw new Error(t('这篇导入时只存了文字，没有原 PDF。先点上面的“补上原 PDF 文件”，再重试这一步。', 'Only the text of this paper was kept at import. Click “Add the original PDF” above, then retry this step.'));
  const { assets, missing } = await extractPdf(buf, { signal, say: (a, b, ph) => say(ph === 'read' ? t(`正在看版面：第 ${a} / ${b} 页`, `Reading the layout: page ${a} of ${b}`) : t(`正在截图：${a} / ${b} 页`, `Cropping: ${a} of ${b} pages`)) });
  const old = R.assets || []; const hand = old.filter((a) => a.manual && !assets.some((x) => sameNo(x, a))); const stay = new Set(hand.map((a) => akey(it.id, a.id)));
  for (const k of (await db.keys('blobs')).filter((x) => String(x).startsWith(`${S.p.id}/asset/${it.id}/`) && !stay.has(x))) { await db.del('blobs', k); if (urls.has(k)) { URL.revokeObjectURL(urls.get(k)); urls.delete(k); } }
  const next = [];
  for (const a of assets) {
    const id = uid(); if (a.blob) await db.put('blobs', akey(it.id, id), a.blob); const { blob, mask, lim, ...rest } = a; const was = a.k === 'eq' ? old.find((x) => sameNo(x, a) && x.tex) : null;
    next.push({ ...rest, id, img: !!blob, on: a.k === 'tab' && !a.guess && (a.rows?.length || 0) >= 2, sec: 0, ...(was ? { tex: was.tex, texAi: was.texAi, on: was.on, extra: extraSymbols(was.tex, a.hint || '') } : null) });
  }
  R.assets = [...next, ...hand]; R.missing = missing; R.av = ASSET_V; assignSecs(R);
  R.assetsAt = stamp();
}
const EQ_SYS = `Task: rebuild display equations taken from a PDF as LaTeX. The text comes from the PDF's text layer, so it is jumbled: ^{...} marks raised smaller text (superscripts), _{...} marks lowered smaller text (subscripts), and the lines of one equation are listed from top to bottom, so a fraction shows its numerator line and then its denominator line. Large brackets, roots and sums may appear as stray characters or be missing. Rebuild each equation as the paper most likely prints it, with standard notation. Use only the symbols that appear; do not add terms. Use \\mathbf only where the text makes boldness clear. Where a part cannot be recovered, write \\text{?} there.
Return for each equation: <e n="the id in square brackets"><tex>LaTeX only: no dollar signs, no equation environment, no \\label</tex></e>`;
/** AI：把截出来的公式文字还原成 LaTeX；之后本机核对有没有原文里没有的符号 */
export async function eqTex(R, { signal, say }, ids = null) {
  const xs = (R.assets || []).filter((a) => a.k === 'eq' && a.hint && (ids ? ids.includes(a.id) : !a.tex)); if (!xs.length) return;
  const groups = []; for (let i = 0; i < xs.length; i += 15) groups.push(xs.slice(i, i + 15)); let n = 0;
  await pool(groups, 2, async (g) => {
    const r = await chat({ task: t('拆文章：公式还原成 LaTeX', 'Take apart: equations to LaTeX'), signal, system: EQ_SYS, user: g.map((a) => `[${a.id}] ${a.label}\nSentence before it: ${clip(a.ctx || '', 220) || '(none)'}\nText from the PDF:\n${a.hint}`).join('\n\n') });
    for (const x of parseItems(r, 'e')) { const a = g.find((y) => y.id === String(x.n || '').replace(/[[\]\s]/g, '')); if (a && x.tex?.trim()) { a.tex = x.tex.trim(); a.texAi = true; a.extra = extraSymbols(a.tex, a.hint); } }
    n += g.length; say(t(`公式还原了 ${Math.min(n, xs.length)} / ${xs.length} 个`, `${Math.min(n, xs.length)} of ${xs.length} equations done`));
  });
}

// ---------- 自己的草稿：从源码列出来 ----------
/** LaTeX 表格（tabular 等）→ 单元格 */
export function tabularRows(raw) {
  const m = raw.match(/\\begin\{(tabular\*?|tabularx|longtable|array)\}/); if (!m) return [];
  let s = raw.slice(m.index + m[0].length); for (let k = /\*|x$/.test(m[1]) ? 2 : 1; k > 0; k--) { const i = s.search(/\S/); if (s[i] !== '{') break; s = s.slice(readBraces(s, i)[1]); }
  const end = s.search(/\\end\{(?:tabular\*?|tabularx|longtable|array)\}/); if (end >= 0) s = s.slice(0, end);
  s = stripComments(s).replace(/\\(?:toprule|midrule|bottomrule|hline|endhead|endfirsthead|endfoot|endlastfoot)\b|\\(?:cline|cmidrule)\s*(?:\([^)]*\))?\s*\{[^}]*\}|\\addlinespace(?:\[[^\]]*\])?|\\rowcolor\s*\{[^}]*\}/g, '');
  const cell = (c) => { const mc = c.match(/\\multicolumn\s*\{(\d+)\}\s*\{[^}]*\}\s*\{/); if (mc) { const [inner] = readBraces(c, mc.index + mc[0].length - 1); return [detex(inner).trim(), ...Array(Number(mc[1]) - 1).fill('')]; } const mr = c.match(/\\multirow\s*\{[^}]*\}\s*\{[^}]*\}\s*\{/); if (mr) return [detex(readBraces(c, mr.index + mr[0].length - 1)[0]).trim()]; return [detex(c).trim()]; };
  return s.split(/\\\\(?:\s*\[[^\]]*\])?/).map((r) => r.split(/(?<!\\)&/).flatMap(cell)).filter((r) => r.some((x) => x));
}
/** 稿件里的图、表、编号公式（按出现顺序编号） */
export function srcAssets(d) {
  const out = []; let nf = 0; let nt = 0; let ne = 0; const md = !d.masked.includes('\\begin{document}') && /\.md$/i.test(S.p?.main || '');
  const refd = (lab) => !!lab && (d.refs.some((r) => r.key === lab) || d.masked.includes(`@${lab}`));
  const secOf = (at) => d.sections.filter((s) => !s.abstract && s.level <= 2 && s.from <= at).at(-1)?.key || '';
  for (const f of d.floats) { if (f.type !== 'figure' && f.type !== 'table') continue; const fig = f.type === 'figure'; const no = String(fig ? ++nf : ++nt); out.push({ id: uid(), k: fig ? 'fig' : 'tab', no, label: fig ? t(`图 ${no}`, `Fig. ${no}`) : t(`表 ${no}`, `Table ${no}`), title: f.caption || '', key: f.label || '', refd: refd(f.label), src: d.raw.slice(f.from, f.from + 90), secKey: secOf(f.from), f: { images: f.images, from: f.from }, rows: fig ? null : tabularRows(d.raw.slice(f.from, f.to)) }); }
  const re = /\\begin\{(equation|align|gather|multline|eqnarray|flalign)(\*?)\}([\s\S]*?)\\end\{\1\*?\}|\\\[([\s\S]*?)\\\]|\$\$([\s\S]*?)\$\$/g;
  for (const m of d.masked.slice(d.bodyFrom, d.bodyTo).matchAll(re)) {
    const at = d.bodyFrom + m.index; const raw = d.raw.slice(at, at + m[0].length); const env = m[1] || ''; const after = d.raw.slice(at + m[0].length, at + m[0].length + 40);
    let body = stripComments(raw.replace(/^\\begin\{[^}]*\}|\\end\{[^}]*\}$|^\\\[|\\\]$|^\$\$|\$\$$/g, '')); const lab = (raw.match(/\\label\{([^}]+)\}/) || [])[1] || (md ? (after.match(/^\s*\{#(eq:[^}\s]+)\}/) || [])[1] || '' : '');
    const numbered = env ? m[2] !== '*' : md && !!lab; const lines = /align|eqnarray|gather|flalign/.test(env) ? body.split(/\\\\/).filter((x) => x.trim()) : [body]; const k = numbered ? lines.filter((x) => !/\\(?:nonumber|notag)\b/.test(x)).length || 1 : 0;
    body = body.replace(/\\label\{[^}]*\}|\\nonumber\b|\\notag\b/g, '').trim(); const tex = /align|eqnarray|flalign/.test(env) ? `\\begin{aligned}${body.replace(/&\s*=\s*&/g, '&=')}\\end{aligned}` : env === 'gather' ? `\\begin{gathered}${body}\\end{gathered}` : env === 'multline' ? body.replace(/\\\\/g, ' ') : body;
    const no = k ? (k > 1 ? `${ne + 1}–${ne + k}` : String(ne + 1)) : ''; ne += k;
    out.push({ id: uid(), k: 'eq', no, label: no ? `(${no})` : t('（不编号）', '(unnumbered)'), title: '', key: lab, refd: refd(lab), src: raw.slice(0, 90), secKey: secOf(at), tex });
  }
  return out;
}
/** 图表本身的毛病（给“结构问题清单”用） */
export function assetIssues(A) {
  const out = [];
  for (const a of A.filter((x) => x.k !== 'eq')) {
    if (!a.title.trim()) out.push({ id: uid(), kind: 'other', text: t(`${a.label} 没有标题（\\caption）`, `${a.label} has no caption`), fix: t('读者只看图表时要能看懂：写一句“展示了什么、该看出什么”。', 'Readers skim figures and tables first; say what is shown and what to notice.'), src: a.src, sec: '', float: true });
    if (!a.key) out.push({ id: uid(), kind: 'other', text: t(`${a.label} 没有 \\label，正文没法引用它`, `${a.label} has no \\label, so the text cannot refer to it`), fix: t('加上 \\label{…}，并在正文里用 \\ref 提到它。', 'Add \\label{…} and refer to it with \\ref.'), src: a.src, sec: '', float: true });
    else if (!a.refd) out.push({ id: uid(), kind: 'other', text: t(`${a.label} 正文里没有提到`, `${a.label} is never referred to in the text`), fix: t('每张图表都应在正文里先提到、说清它说明了什么。', 'Refer to every figure and table in the text and say what it shows.'), src: a.src, sec: '', float: true });
  }
  return out;
}

// ---------- 显示 ----------
async function fillPic(el, a, o, big = false) {
  if (o.mine && a.k === 'fig') { const im = await floatImage(a.f).catch(() => null); if (im) { const u = URL.createObjectURL(new Blob([im.data], { type: `image/${im.ext}` })); fill(el, h('img', { src: u, alt: a.title, class: big ? 'big' : '' })); } else fill(el, h('small', a.f?.images?.[0] || t('没找到图片文件', 'Image file not found'))); return; }
  if (!o.mine && a.img && o.it) { const u = await picUrl(akey(o.it.id, a.id)); if (u) { fill(el, h('img', { src: u, alt: `${a.label} ${a.title || ''}`, class: big ? 'big' : '' })); return; } }
  if (a.k === 'tab' && rowsOk(a)) { fill(el, h('table.mini', a.rows.slice(0, big ? 200 : 5).map((r, i) => h('tr', r.slice(0, big ? 50 : 4).map((c) => h(i ? 'td' : 'th', clip(c, big ? 200 : 14))))))); return; }
  if (a.k === 'eq' && a.tex) { fill(el, h('small.mono', clip(a.tex, 80))); const r = await mathml(a.tex).catch(() => null); if (r?.ok) { const d = h('div.asset-math-in'); d.innerHTML = r.html; fill(el, d); } return; }
  fill(el, h('small', t('（没有截图）', '(no image)')));
}
function card(R, a, o) {
  const pic = h('div.asset-pic'); fillPic(pic, a, o);
  const tags = [a.guess && tag(a.k === 'tab' ? t('拿不准是不是这张表，请核对', 'Not sure this is the right table; check it') : t('位置是估的', 'Position guessed'), 'warn'), a.parts?.length > 1 && tag(t(`跨 ${a.parts.length} 页，已合并`, `Joined from ${a.parts.length} pages`), 'info'), a.manual && tag(t('手动框选', 'Cropped by hand')), !o.mine && a.k === 'tab' && !rowsOk(a) && tag(t('没有文字层，只有图', 'Image only, no text layer')), !o.mine && a.k === 'eq' && !a.tex && tag(t('还没还原成 LaTeX', 'No LaTeX yet')), a.k === 'eq' && a.extra?.length && tag(t('LaTeX 里有原文没有的符号', 'LaTeX has symbols not in the source'), 'bad'), o.mine && a.k !== 'eq' && (!a.key || !a.refd) && tag(t('正文没引用', 'Not referred to'), 'warn'), o.mine && a.k !== 'eq' && !a.title && tag(t('没有标题', 'No caption'), 'bad')].filter(Boolean);
  const open = () => openAsset(R, a, o);
  return h('article.asset', { tabindex: '0', role: 'button', 'aria-label': `${a.label} ${a.title || ''}`, onclick: (e) => { if (!e.target.closest('input')) open(); }, onkeydown: (e) => { if (e.key === 'Enter' && e.target.tagName !== 'INPUT') open(); } }, pic,
    h('div.asset-cap', !o.mine && a.k !== 'fig' ? h('input', { type: 'checkbox', checked: !!a.on, 'aria-label': t('放进素材', 'Add to materials'), title: t('勾上的放进“素材”', 'Ticked ones go to Materials'), onchange: (e) => { a.on = e.target.checked; touch(); } }) : null, h('strong', a.label), h('span', a.title || (a.k === 'eq' ? '' : '')), h('small', o.mine ? '' : pageText(a))), tags.length ? h('div.row.asset-tags', tags) : null);
}
const missName = (m) => (m.k === 'eq' ? t(`公式 (${m.no})`, `Eq. (${m.no})`) : m.k === 'fig' ? t(`图 ${m.no}`, `Fig. ${m.no}`) : t(`表 ${m.no}`, `Table ${m.no}`));
/** 图、表、公式三个标签页 + 缩略图 */
export function assetPanel(R, o) {
  const A = R.assets || []; R.atab ||= 'fig'; const cur = A.filter((a) => a.k === R.atab); const n = (k) => A.filter((a) => a.k === k).length;
  const tabs = seg([['fig', `${KN().fig} ${n('fig')}`], ['tab', `${KN().tab} ${n('tab')}`], ['eq', `${KN().eq} ${n('eq')}`]], R.atab, (v) => { R.atab = v; touch(); o.redraw(); }, t('图、表、公式', 'Figures, tables, equations'));
  const noEq = A.filter((a) => a.k === 'eq' && !a.tex).length; const miss = o.mine || !o.it ? [] : missingOf(R); const here = miss.filter((m) => m.k === R.atab); const away = Object.entries(KN()).filter(([k]) => k !== R.atab && miss.some((m) => m.k === k)).map(([k, name]) => `${name} ${miss.filter((m) => m.k === k).length}`);
  const missBox = here.length || away.length ? h('div.row.asset-miss', here.length ? [h('span', t('文章里有、但没截到：', 'In the paper but not cropped: ')), here.map((m) => btn(missName(m), () => cropTool(R, o, m), 'chip')), h('small', t('点编号，在原页上框出来。', 'Click a number to frame it on the page.'))] : null, away.length ? h('small', t(`别的标签页里也有没截到的：${away.join('，')}`, `Also missing in other tabs: ${away.join(', ')}`)) : null) : null;
  return [tabs, missBox, cur.length ? h('div.asset-grid', cur.map((a) => card(R, a, o))) : h('p.note', t(`没有找到${KN()[R.atab]}。`, `No ${KN()[R.atab].toLowerCase()} found.`)),
    row(A.length ? btn(t('全部打包下载', 'Download all (ZIP)'), () => zipAll(R, o)) : null, !o.mine && o.it ? btn(t('从原页框选补一个', 'Crop one from the page'), () => cropTool(R, o)) : null, !o.mine && noEq && o.runEq ? btn(t(`还没还原的 ${noEq} 个公式让 AI 还原成 LaTeX`, `Turn the ${noEq} remaining equations into LaTeX`), () => o.runEq(), 'quiet') : null)];
}
/** 某一节里的图表公式：小按钮，点了打开 */
export const assetChips = (R, list, o) => (list.length ? h('div.row.asset-chips', h('small', t('本节的图表公式：', 'In this section: ')), list.map((a) => btn(a.label, () => openAsset(R, a, o), 'chip'))) : null);

/** 放大看、改：图注、表格单元格、公式 LaTeX */
export function openAsset(R, a, o) {
  const back = () => o.redraw?.();
  return modal(`${a.label}${a.title ? ` · ${clip(a.title, 50)}` : ''}`, () => {
    const pic = h('div.asset-big'); fillPic(pic, a, o, true); const body = h('div'); const out = [pic];
    out.push(h('label.field', h('span', a.k === 'eq' ? t('说明（可不填）', 'Note (optional)') : t('标题', 'Caption')), h('input', { type: 'text', value: a.title || '', oninput: (e) => { a.title = e.target.value; touch(); } })));
    out.push(row(!o.mine && o.it ? btn(t(`在原页上看（第 ${a.page} 页）`, `See it on page ${a.page}`), () => showOnPage(o.it, a)) : null, o.mine && a.src ? srcLink(a.src, t('跳到稿件原处', 'Jump to the manuscript')) : null, o.mine && a.key ? h('small.mono', a.key) : null));
    if (a.k === 'fig') out.push(row(a.img || o.mine ? btn(t('下载图片', 'Download the image'), () => saveOne(a, o)) : null, btn(t('复制图注', 'Copy the caption'), () => copyText(`${a.label} ${a.title || ''}`.trim()))));
    if (a.k === 'tab') {
      const grid = h('div.scroll'); const draw = () => fill(grid, rowsOk(a) ? h('table.grid-edit', a.rows.map((r, y) => h('tr', r.map((c, x) => h('td', o.mine ? c : h('input', { type: 'text', value: c, 'aria-label': t(`第 ${y + 1} 行第 ${x + 1} 列`, `Row ${y + 1}, column ${x + 1}`), oninput: (e) => { a.rows[y][x] = e.target.value; touch(); } })))))) : h('p.note', t('这张表在 PDF 里没有文字层（是图片或画出来的字），只能保留截图。需要数据的话可以手动建一张表。', 'This table has no text layer in the PDF (it is an image or drawn text), so only the picture is kept. You can make a table by hand.')));
      draw();
      out.push(grid, row(!o.mine ? btn(t('加一行', 'Add a row'), () => { a.rows = rowsOk(a) ? [...a.rows, a.rows[0].map(() => '')] : [['', '', ''], ['', '', '']]; touch(); draw(); }, 'quiet') : null, !o.mine && rowsOk(a) ? btn(t('加一列', 'Add a column'), () => { a.rows = a.rows.map((r) => [...r, '']); touch(); draw(); }, 'quiet') : null, !o.mine && rowsOk(a) && a.rows.length > 1 ? btn(t('删最后一行', 'Remove the last row'), () => { a.rows = a.rows.slice(0, -1); touch(); draw(); }, 'quiet') : null),
        rowsOk(a) ? row(btn(t('复制（能直接粘到 Excel）', 'Copy (pastes into Excel)'), () => copyText(a.rows.map((r) => r.join('\t')).join('\n'))), btn(t('下载 CSV', 'Download CSV'), () => download(`${safe(a.label)}.csv`, csv(a.rows), 'text/csv;charset=utf-8')), btn(t('复制成 LaTeX 表格', 'Copy as a LaTeX table'), () => copyText(csvTable(a.rows, { caption: a.title || '', label: `tab:${safe(a.no).toLowerCase()}` })))) : null);
    }
    if (a.k === 'eq') {
      const view = h('div.asset-math'); const st = h('div'); const tk = task(`write/split/eq/${a.id}`);
      const render = async () => { if (!a.tex?.trim()) { fill(view, h('small', t('还没有 LaTeX', 'No LaTeX yet'))); fill(st); return; } const r = await mathml(a.tex).catch((e) => ({ ok: false, err: e.message })); if (r.ok) view.innerHTML = r.html; else fill(view, h('small.bad', t('排不出来：', 'Cannot typeset: ') + r.err)); if (!o.mine) a.extra = extraSymbols(a.tex, a.hint || ""); fill(st, a.texAi && !o.mine ? tag(t('AI 还原的，请和上面的截图逐个符号对一遍', 'Rebuilt by the AI; check it symbol by symbol against the picture'), 'warn') : null, a.extra?.length ? tag(t(`原文里没有：${a.extra.join(' ')}`, `Not in the source: ${a.extra.join(' ')}`), 'bad') : null); };
      const later = debounce(() => { render(); back(); }, 400);
      out.push(h('label.field', h('span', 'LaTeX'), h('textarea.mono', { rows: 3, value: a.tex || '', readOnly: !!o.mine, oninput: (e) => { a.tex = e.target.value; a.texAi = false; touch(); later(); } })), view, h('div.row', st),
        row(btn(t('复制 LaTeX', 'Copy LaTeX'), () => copyText(a.tex || '')), btn(t('复制成 equation 环境', 'Copy as an equation environment'), () => copyText(`\\begin{equation}\n${a.tex || ''}\n\\end{equation}`)), !o.mine && a.hint && o.runEq ? btn(a.tex ? t('让 AI 再认一次', 'Let the AI read it again') : t('让 AI 还原成 LaTeX', 'Let the AI rebuild it'), () => tk.run(t('AI 正在认这个公式…', 'Reading this equation…'), async (ctx) => { await eqTex(R, ctx, [a.id]); touch(); render(); back(); })) : null), tk.el);
      if (a.hint) out.push(h('details', h('summary', t('PDF 文字层里读到的（AI 依据的就是它）', 'What the PDF text layer holds (the AI works from this)')), h('pre.mono.preview', a.hint)));
      render();
    }
    if (!o.mine && a.k !== 'fig') out.push(h('label.check', h('input', { type: 'checkbox', checked: !!a.on, onchange: (e) => { a.on = e.target.checked; touch(); back(); } }), h('span', t('放进“素材”（点下面的“把勾选的放进去”时）', 'Add to Materials (with “Add the ticked parts” below)'))));
    return [...out, body];
  }, { wide: true }).then(back);
}
async function saveOne(a, o) {
  if (o.mine) { const im = await floatImage(a.f).catch(() => null); if (im) download(`${safe(a.label)}.${im.ext}`, new Blob([im.data], { type: `image/${im.ext}` })); else toast(t('没找到图片文件', 'Image file not found'), 'bad'); return; }
  const b = await db.get('blobs', akey(o.it.id, a.id)); if (b) download(`${safe(a.label)}.png`, b); else toast(t('没有截图', 'No image'), 'bad');
}
/** 整篇的图表公式打包：图片、表格 CSV、公式 .tex，加一份目录 */
async function zipAll(R, o) {
  const files = []; const enc = (s) => new TextEncoder().encode(s); const idx = [`# ${o.mine ? S.p.name : R.name} · ${t('图、表、公式', 'Figures, tables, equations')}`, '', `${t('导出时间', 'Exported')}: ${today()}`, ''];
  for (const a of R.assets || []) {
    const base = safe(`${{ fig: 'fig', tab: 'tab', eq: 'eq' }[a.k]}_${a.no || a.id}`); idx.push(`- ${a.label} ${a.title || ''}${a.page ? `（${t('第', 'p. ')}${a.page}${t(' 页', '')}）` : ''}`);
    if (!o.mine && a.img) { const b = await db.get('blobs', akey(o.it.id, a.id)); if (b) files.push({ name: `${base}.png`, data: new Uint8Array(await b.arrayBuffer()) }); }
    if (o.mine && a.k === 'fig') { const im = await floatImage(a.f).catch(() => null); if (im) files.push({ name: `${base}.${im.ext}`, data: im.data }); }
    if (a.k === 'tab' && rowsOk(a)) files.push({ name: `${base}.csv`, data: enc(csv(a.rows)) });
    if (a.k === 'eq' && a.tex) files.push({ name: `${base}.tex`, data: enc(`% ${a.label}${a.texAi ? ` ${t('（AI 还原，请核对）', '(rebuilt by AI; check it)')}` : ''}\n\\begin{equation}\n${a.tex}\n\\end{equation}\n`) });
  }
  files.unshift({ name: t('目录.md', 'index.md'), data: enc(idx.join('\n') + '\n') });
  download(`${safe(o.mine ? S.p.name : R.name)}_${t('图表公式', 'figures')}.zip`, makeZip(files)); toast(t(`打包了 ${files.length - 1} 个文件`, `${files.length - 1} files packed`), 'good');
}
/** 原页上框出它的位置 */
async function showOnPage(it, a) {
  const buf = await pdfBytes(it); if (!buf) { toast(t('没有原 PDF 文件', 'The original PDF is missing'), 'bad'); return; }
  const wrap = h('div.pagewrap'); modal(t(`第 ${a.page} 页`, `Page ${a.page}`), () => [wrap], { wide: true });
  const pdf = await openPdf(buf); try { const S2 = 1.6; const cv = await renderPage(pdf, a.page, S2); cv.className = 'pagecanvas'; const mark = h('div.pagebox'); fill(wrap, h('div.cropbox', cv, mark)); const place = () => { const k = cv.clientWidth / cv.width * S2; Object.assign(mark.style, { left: `${(a.box.x0 - 4) * k}px`, top: `${(a.box.y0 - 4) * k}px`, width: `${(a.box.x1 - a.box.x0 + 8) * k}px`, height: `${(a.box.y1 - a.box.y0 + 8) * k}px` }); mark.scrollIntoView({ block: 'center' }); }; requestAnimationFrame(place); } finally { pdf.destroy(); }
}
/** 自动没找到的：在原页上拖一个框，当图、表或公式加进来 */
function cropTool(R, o, want = null) {
  const it = o.it; let page = want?.page || R.assets?.find((a) => a.k === R.atab)?.page || 1; let kind = want?.k || R.atab || 'fig'; let box = null; let cv = null; let pdf = null; let start = null; const S2 = 1.6; const meta = { no: want?.no || '', title: '' };
  const stage = h('div.cropbox'); const sel = h('div.cropsel', { hidden: true }); const label = h('span'); const note = h('p.note', t('在页面上按住拖动，框出要的那一块。表格和公式会顺带读出框里的文字。', 'Drag on the page to frame what you want. Text inside the frame is read for tables and equations.'));
  const load = async () => { box = null; sel.hidden = true; fill(label, t(`第 ${page} / ${pdf.numPages} 页`, `Page ${page} of ${pdf.numPages}`)); cv = await renderPage(pdf, page, S2); cv.className = 'pagecanvas'; fill(stage, cv, sel);
    const pt = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * cv.width / S2, (e.clientY - r.top) / r.height * cv.height / S2]; };
    const show = () => { const k = cv.clientWidth / cv.width * S2; Object.assign(sel.style, { left: `${box.x0 * k}px`, top: `${box.y0 * k}px`, width: `${(box.x1 - box.x0) * k}px`, height: `${(box.y1 - box.y0) * k}px` }); sel.hidden = false; };
    cv.onpointerdown = (e) => { try { cv.setPointerCapture(e.pointerId); } catch { /* 有的浏览器不支持 */ } start = pt(e); box = null; sel.hidden = true; };
    cv.onpointermove = (e) => { if (!start) return; const [x, y] = pt(e); box = { x0: Math.min(x, start[0]), y0: Math.min(y, start[1]), x1: Math.max(x, start[0]), y1: Math.max(y, start[1]) }; show(); };
    cv.onpointerup = () => { start = null; if (box && (box.x1 - box.x0 < 6 || box.y1 - box.y0 < 6)) { box = null; sel.hidden = true; } }; };
  modal(want ? t(`从原页框出${missName(want)}`, `Frame ${missName(want)} on the page`) : t('从原页框选', 'Crop from the page'), (close) => {
    const kinds = seg([['fig', KN().fig], ['tab', KN().tab], ['eq', KN().eq]], kind, (v) => { kind = v; }, t('当作', 'As'));
    (async () => { const buf = await pdfBytes(it); if (!buf) { fill(stage, h('p.note.bad', t('没有原 PDF 文件', 'The original PDF is missing'))); return; } pdf = await openPdf(buf); await load(); })();
    const add = async () => {
      if (!box) { toast(t('先在页面上框出一块', 'Frame an area on the page first'), 'bad'); return; } const buf = await pdfBytes(it); const r = await cropArea(buf, page, box, kind); const id = uid(); await db.put('blobs', akey(it.id, id), r.blob);
      const no = meta.no.trim() || String((R.assets || []).filter((a) => a.k === kind).length + 1); const lab = kind === 'eq' ? `(${no})` : kind === 'fig' ? t(`图 ${no}`, `Fig. ${no}`) : t(`表 ${no}`, `Table ${no}`);
      (R.assets ||= []).push({ id, k: kind, no, label: lab, title: meta.title.trim(), page, box, img: true, manual: true, rows: kind === 'tab' ? r.rows : undefined, hint: kind === 'eq' ? r.hint : undefined, on: kind === 'tab' && (r.rows?.length || 0) >= 2, sec: (R.struct?.secs || []).filter((s) => s.page && s.page <= page).at(-1)?.n || 0 });
      R.atab = kind; touch(); close(); o.redraw(); toast(t(`已加进来：${lab}`, `Added: ${lab}`), 'good');
    };
    return [row(btn('‹', async () => { if (pdf && page > 1) { page--; await load(); } }, 'icon', { 'aria-label': t('上一页', 'Previous page') }), label, btn('›', async () => { if (pdf && page < pdf.numPages) { page++; await load(); } }, 'icon', { 'aria-label': t('下一页', 'Next page') }), h('span.grow'), kinds),
      note, h('div.pagewrap', stage), h('div.two', h('label.field', h('span', t('编号（可不填）', 'Number (optional)')), h('input', { type: 'text', value: meta.no, oninput: (e) => { meta.no = e.target.value; } })), h('label.field', h('span', t('标题（可不填）', 'Caption (optional)')), h('input', { type: 'text', oninput: (e) => { meta.title = e.target.value; } }))),
      h('div.row.end', btn(t('加进来', 'Add it'), add, 'main'))];
  }, { wide: true }).then(() => pdf?.destroy());
}
/** 勾选的表格（CSV）和公式（LaTeX）放进素材 */
export function assetsToMats(w, R) {
  let k = 0;
  for (const a of (R.assets || []).filter((x) => x.on && x.k !== 'fig')) {
    const text = a.k === 'tab' ? (rowsOk(a) ? a.rows.map((r) => r.join(', ')).join('\n') : '') : a.tex ? `$$\n${a.tex}\n$$` : ''; if (!text) continue;
    const title = `${clip(R.name, 30)} ${a.label}${a.title ? ` ${clip(a.title, 40)}` : ''}`; if (w.mats.some((m) => m.title === title)) continue;
    w.mats.push({ id: uid(), kind: a.k === 'tab' ? 'data' : 'note', title, text: `${text}\n\n（${R.name}${t(`，第 ${a.page} 页`, `, p. ${a.page}`)}${a.texAi ? t('；LaTeX 是 AI 还原的，用前请核对', '; LaTeX rebuilt by AI, check before use') : ''}）`, date: today(), from: `${t('拆文章', 'Take apart')} · ${R.name}`, ai: !!a.texAi });
    k++;
  }
  return k;
}
