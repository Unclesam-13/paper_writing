// 从 PDF 里拆出图、表、公式，本机完成，不用 AI。
// 图和表以图注、表题为锚（“Fig. 3.” “TABLE II” “图 3” “表 1”），编号和标题都是原文的；
// 图的范围按页面上画的东西来定，矢量图（线条、填充，比如 matplotlib、TikZ 画的）也能截出来；
// 表格按文字的对齐拆成单元格；公式按行末右对齐的“(n)”找出来。
// Figures, tables and equations from a PDF, locally. Captions anchor figures and tables; vector drawings
// count as figure content; tables are split into cells by alignment; display equations are found by their “(n)”.

import { lib, openPdf, renderPage } from './pdf.js';

const FIG = /^(?:fig(?:ure)?\s*\.?|图|圖)\s*(\d+)/i;
const TAB = /^(?:table|tab\s*\.|表)\s*([ivxlc]+\b|\d+)/i;
// 正文里提到图表的说法（“Fig. 3 shows…”“图 3 中”），不是图注
const REF = /^\s*(?:shows?|illustrates?|depicts?|presents?|compares?|gives?|lists?|summari[sz]es?|displays?|plots?|reports?|demonstrates?|indicates?|confirms?|contains?|provides?|is|are|was|were|has|have|and|or|of|in|on|to|with|for|also|we|our|the|所示|中|给出|列出|表明|显示|可见|为|是|的|展示|说明|里|可以|还)/i;
const EQNO = /^[(（]\s*(\d+(?:\.\d+)?[a-z]?)\s*[)）]$/;
const MATHCH = /[=≈≤≥<>±∑∏∫∂√∞∈∉⊂⊆∀∃→←⇒⇔×·∼∝]/;

const cjk = (s) => (s.match(/[\u3400-\u9fff]/g) || []).length;
const tlen = (s) => s.length + cjk(s); // 中文一个字按两个算
const ovX = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
const union = (xs) => xs.reduce((r, b) => (r ? { x0: Math.min(r.x0, b.x0), y0: Math.min(r.y0, b.y0), x1: Math.max(r.x1, b.x1), y1: Math.max(r.y1, b.y1) } : { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 }), null);
const hit = (a, b, pad = 0) => a.x0 - pad < b.x1 && b.x0 < a.x1 + pad && a.y0 - pad < b.y1 && b.y0 < a.y1 + pad;
const inside = (r, l) => { const cx = (l.x0 + l.x1) / 2; const cy = (l.y0 + l.y1) / 2; return cx >= r.x0 && cx <= r.x1 && cy >= r.y0 && cy <= r.y1; };
const joinText = (items) => { let s = ''; let last = null; for (const it of items) { if (last && it.x0 - last.x1 > 0.15 * Math.max(it.size, last.size) && !(cjk(last.s.slice(-1)) && cjk(it.s[0]))) s += ' '; s += it.s; last = it; } return s.trim().replace(/([\u3400-\u9fff，。、；：！？（）《》“”])\s+(?=[\u3400-\u9fff，。、；：！？（）《》“”])/g, '$1'); }; // 两端对齐的中文字与字之间不留空格

/** 文字项 → 行：先按基线分带（上下标并进主行），再按大的水平空隙切开（双栏、表格的格子、公式编号） */
export function toLines(items) {
  const xs = items.filter((it) => it.s && it.s.trim()).sort((a, b) => a.base - b.base || a.x0 - b.x0); const bands = [];
  for (const it of xs) { const b = bands.at(-1); if (b && Math.abs(it.base - b.base) <= 0.5 * Math.max(b.size, it.size)) { b.items.push(it); if (it.size > b.size) { b.size = it.size; b.base = it.base; } } else bands.push({ base: it.base, size: it.size, items: [it] }); }
  const lines = [];
  for (const b of bands) {
    b.items.sort((p, q) => p.x0 - q.x0); let cur = null;
    for (const it of b.items) { if (cur && it.x0 - cur.x1 <= 1.0 * b.size) { cur.items.push(it); cur.x1 = Math.max(cur.x1, it.x1); } else { cur = { items: [it], x0: it.x0, x1: it.x1 }; lines.push(cur); } cur.base = b.base; cur.size = b.size; }
  }
  // 行末的公式编号“(12)”有时离公式很近，和公式连成了一段：单独切出来
  for (const l of lines.slice()) {
    const last = l.items.at(-1); if (!last || l.items.length < 1) continue; const s = last.s.trim(); let num = null;
    if (EQNO.test(s) && l.items.length > 1) num = last;
    else { const m = s.match(/^(.*\S)\s+([(（]\s*\d+(?:\.\d+)?[a-z]?\s*[)）])$/); if (m) { const k = (last.x1 - last.x0) / s.length; const head = { ...last, s: m[1], x1: last.x0 + k * m[1].length }; num = { ...last, s: m[2], x0: last.x1 - k * m[2].length }; l.items.splice(-1, 1, head, num); } }
    if (num) { l.items = l.items.filter((x) => x !== num); l.x1 = Math.max(...l.items.map((x) => x.x1)); lines.push({ items: [num], x0: num.x0, x1: num.x1, base: l.base, size: l.size }); }
  }
  for (const l of lines) { const big = l.items.reduce((a, i) => (i.size > a.size ? i : a)); l.size = big.size; l.base = big.base; l.y0 = Math.min(...l.items.map((i) => i.y0)); l.y1 = Math.max(...l.items.map((i) => i.y1)); l.text = joinText(l.items); } // 字号、基线按这一段自己的字算（另一栏同一高度的正文不算）
  return lines.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}
/** 正文字号：按字数加权的众数 */
function bodySize(pages) { const m = new Map(); for (const p of pages) for (const l of p.lines) { const k = Math.round(l.size * 2) / 2; m.set(k, (m.get(k) || 0) + tlen(l.text)); } let best = 10; let v = -1; for (const [k, n] of m) if (n > v) { v = n; best = k; } return best; }
const OPN = /^(?:log|ln|lg|max|min|arg|argmax|argmin|det|exp|lim|sin|cos|tan|sup|inf|diag|rank|mod|var|cov|sgn|sinc|rect|tr|pre|est|opt|tot|eff|avg|int|ext|rad|com|th|ref|dB|Hz)$/i;
/** 一行里像正文的词有几个：只看正常字号（下标里的“pre”“max”不算），不算 log、max 这类算子名 */
const wordsIn = (l) => { const its = l.items.filter((it) => it.size >= l.size * 0.9); const en = its.flatMap((it) => it.s.split(/\s+/)).filter((w) => { const x = w.replace(/[^A-Za-z]/g, ''); return /^[a-z]{3,}$/.test(x) && !OPN.test(x); }).length; return en + Math.floor(its.reduce((a, it) => a + cjk(it.s), 0) / 2); }; // 中文按两个字算一个词（两端对齐时一个字就是一段）
const mathy = (s) => { const toks = s.split(/\s+/).filter((w) => w && !/^\[\d+(?:[,–-]\s*\d+)*\][,.;]?$/.test(w)); const words = toks.filter((w) => (/^[a-z]{2,}[,.;:]?$/.test(w) && !OPN.test(w.replace(/[,.;:]$/, ''))) || /[A-Za-z]{4,}/.test(w) || cjk(w) >= 2).length; return (MATHCH.test(s) && words < 6) || (toks.length >= 3 && words / toks.length < 0.4); }; // 引用编号 [55] 不算数学符号
/** 页面是单栏还是双栏，栏的左右边界 */
function columns(p, body) {
  const ls = p.lines.filter((l) => Math.abs(l.size - body) <= body * 0.15 && tlen(l.text) >= 25); const mid = p.w / 2;
  if (!ls.length) return { cols: [{ x0: p.w * 0.08, x1: p.w * 0.92 }], n: 0 };
  const narrow = ls.filter((l) => l.x1 - l.x0 < p.w * 0.6); const L = narrow.filter((l) => (l.x0 + l.x1) / 2 < mid); const R = narrow.filter((l) => (l.x0 + l.x1) / 2 >= mid);
  if (narrow.length >= ls.length * 0.6 && L.length >= 3 && R.length >= 3) { const a = { x0: Math.min(...L.map((l) => l.x0)), x1: Math.max(...L.map((l) => l.x1)) }; const b = { x0: Math.min(...R.map((l) => l.x0)), x1: Math.max(...R.map((l) => l.x1)) }; return { cols: [a, b], gutter: (a.x1 + b.x0) / 2, n: ls.length }; }
  return { cols: [{ x0: Math.min(...ls.map((l) => l.x0)), x1: Math.max(...ls.map((l) => l.x1)) }], n: ls.length };
}
/** 一段内容占哪一栏；横跨中缝的算通栏 */
function spanOf(p, r) { const { cols, gutter } = p.lay; if (cols.length === 1) return cols[0]; const full = { x0: cols[0].x0, x1: cols[1].x1 }; if (r.x0 < gutter - 6 && r.x1 > gutter + 6) return full; return (r.x0 + r.x1) / 2 < gutter ? cols[0] : cols[1]; }
const thin = (g) => g.y1 - g.y0 <= 2.2 && g.x1 - g.x0 > 8;

/** 从一段开始，把同一行里右边接着的几段连起来（两端对齐时词距很大，一行会被切成几段）；不会连到另一栏去 */
function rowAt(p, l0, sp = null) {
  const out = [l0]; const g = p.lay.gutter;
  for (const l of p.lines.filter((x) => x !== l0 && x.x0 > l0.x0 && Math.abs(x.base - l0.base) < 0.2 * l0.size && Math.abs(x.size - l0.size) < 0.6).sort((a, b) => a.x0 - b.x0)) {
    const last = out.at(-1); if (l.x0 < last.x1 - 1) continue; const gap = l.x0 - last.x1; const cross = g && last.x1 <= g && l.x0 >= g;
    if (gap > (cross ? 1.0 : 3) * l0.size || EQNO.test(l.text) || (sp && l.x1 > sp.x1 + 2)) break; out.push(l);
  }
  return out;
}
/** 是不是图注 / 表题（看整行，不只看第一段）：返回 { k, no, score } 或 null */
function capOf(p, row, body) {
  const s = row.map((x) => x.text).join(' '); const U = union(row); const size = row[0].size; let k = null; let m = s.match(FIG); if (m) k = 'fig'; else { m = s.match(TAB); if (m) k = 'tab'; } if (!k) return null;
  const after = s.slice(m[0].length).replace(/^\s*[(（][a-z][)）]/i, ''); let sc = 0;
  if (/^\s*([.:：。、|\-–—]|$)/.test(after)) sc += 2; else if (/^\s*[\u3400-\u9fff]/.test(after)) sc += 1; // 中文图注常写成“图 3 标题”，编号后面不带标点
  if (REF.test(after)) sc -= 3;
  if (k === 'fig' && p.gfx.some((g) => g.y1 <= U.y0 + 2 && g.y1 >= U.y0 - 0.3 * p.h && ovX(g, U) > 0)) sc += 1; // 紧挨着画出来的东西
  if (k === 'tab' && p.gfx.some((g) => thin(g) && Math.abs(g.y0 - U.y1) < 4 * size && ovX(g, U) > 0)) sc += 1;
  const above = p.lines.filter((x) => !row.includes(x) && ovX(x, U) > 0 && x.y1 <= U.y0 + 1).reduce((a, x) => Math.max(a, x.y1), -Infinity);
  if (U.y0 - above > 0.5 * size) sc += 1;
  if (size < body * 0.97) sc += 1;
  const sp = spanOf(p, U); if (Math.abs((U.x0 + U.x1) / 2 - (sp.x0 + sp.x1) / 2) < (sp.x1 - sp.x0) * 0.12 && U.x1 - U.x0 < (sp.x1 - sp.x0) * 0.9) sc += 1;
  return { k, no: m[1], score: sc };
}
/** 图注 / 表题可能有好几行，每一行也可能被切成几段 */
function capBlock(p, row) {
  const U0 = union(row); const sp0 = spanOf(p, U0); const size = row[0].size; const out = [...row]; let last = U0;
  // 往下接的行要落在第一行的宽度里（并排的两个图注不会串）；隔着一条横线、字号变了，就说明图注结束了（下面是表格）
  const label = /^(?:table|tab\s*\.|表)\s*(?:[ivxlc]+|\d+)\s*[.:：]?\s*$/i.test(row.map((x) => x.text).join(" ")); // 只有“TABLE I”的一行很窄，下一行表题比它宽
  const sp = label ? sp0 : { x0: Math.max(sp0.x0, U0.x0 - 12), x1: Math.min(sp0.x1, U0.x1 + 12) };
  for (;;) {
    const next = p.lines.filter((l) => !out.includes(l) && l.y0 > last.y0 + 0.5 * size && ovX(l, sp) > (l.x1 - l.x0) * 0.5).sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)[0];
    const bare = out.length === row.length && /^(?:table|tab\s*\.|表)\s*(?:[ivxlc]+|\d+)\s*[.:：]?\s*$/i.test(row.map((x) => x.text).join(' ')); // “TABLE I”单独一行，下一行就是表题（常用小型大写，字号不同）
    if (!next || next.y0 - last.y1 > 0.75 * size || out.length >= 30 || next.cap || FIG.test(next.text) || TAB.test(next.text) || (!bare && Math.abs(next.size - size) > size * 0.12)) break;
    if (p.gfx.some((g) => thin(g) && g.y0 >= last.y1 - 1 && g.y1 <= next.y0 + 1 && ovX(g, sp) > 0)) break;
    const first = p.lines.filter((l) => Math.abs(l.base - next.base) < 0.2 * next.size && ovX(l, sp) > (l.x1 - l.x0) * 0.5).sort((a, b) => a.x0 - b.x0)[0] || next;
    const r = rowAt(p, first, sp); out.push(...r.filter((x) => !out.includes(x))); last = union(r);
  }
  return out;
}

/** 表格：文字项 → 行 → 用“大多数行在这里都是空的”找出列与列的分界 → 单元格 */
export function tableCells(items) {
  const its = items.filter((it) => it.s.trim()).sort((a, b) => a.base - b.base); const rows = [];
  for (const it of its) { const r = rows.at(-1); if (r && Math.abs(it.base - r.base) <= 0.5 * Math.max(r.size, it.size)) { r.items.push(it); if (it.size > r.size) { r.size = it.size; r.base = it.base; } } else rows.push({ base: it.base, size: it.size, items: [it] }); }
  if (!rows.length) return { rows: [], bases: [], cuts: [] };
  for (const r of rows) { r.items.sort((a, b) => a.x0 - b.x0); r.chunks = []; for (const it of r.items) { const c = r.chunks.at(-1); if (c && it.x0 - c.x1 < 0.6 * r.size) { c.items.push(it); c.x1 = Math.max(c.x1, it.x1); } else r.chunks.push({ x0: it.x0, x1: it.x1, items: [it] }); } for (const c of r.chunks) c.s = joinText(c.items); }
  const X0 = Math.min(...rows.flatMap((r) => r.chunks.map((c) => c.x0))); const X1 = Math.max(...rows.flatMap((r) => r.chunks.map((c) => c.x1))); const st = 0.5; const n = Math.max(1, Math.ceil((X1 - X0) / st));
  const multi = rows.filter((r) => r.chunks.length >= 2); const use = multi.length ? multi : rows; const free = new Array(n).fill(0);
  for (const r of use) { const occ = new Uint8Array(n); for (const c of r.chunks) for (let b = Math.max(0, Math.floor((c.x0 - X0) / st)); b < Math.min(n, Math.ceil((c.x1 - X0) / st)); b++) occ[b] = 1; for (let b = 0; b < n; b++) if (!occ[b]) free[b]++; }
  const need = Math.max(1, Math.ceil(use.length * 0.75)); const size = use.reduce((a, r) => a + r.size, 0) / use.length; const cuts = [];
  for (let b = 0; b < n;) { if (free[b] < need) { b++; continue; } let e = b; while (e < n && free[e] >= need) e++; if (b > 0 && e < n && (e - b) * st >= 0.4 * size) cuts.push(X0 + ((b + e) / 2) * st); b = e; }
  let grid = rows.map((r) => { const cells = new Array(cuts.length + 1).fill(''); for (const c of r.chunks) { const k = cuts.filter((x) => x < (c.x0 + c.x1) / 2).length; cells[k] = cells[k] ? `${cells[k]} ${c.s}` : c.s; } return cells; });
  const keep = grid[0].map((_, k) => grid.some((r) => r[k])); grid = grid.map((r) => r.filter((_, k) => keep[k]));
  return { rows: grid, bases: rows.map((r) => r.base), cuts };
}
/** 公式里的文字：小一号、抬高的当上标，压低的当下标；上下叠着的几行（分式）按从上到下列出 */
export function mathHint(lines) {
  return lines.map((l) => { const its = l.items.slice().sort((a, b) => a.x0 - b.x0); const main = its.reduce((a, b) => (b.size > a.size ? b : a)); return its.map((it) => (it.size < main.size * 0.86 ? (it.base < main.base - 0.15 * main.size ? `^{${it.s}}` : it.base > main.base + 0.08 * main.size ? `_{${it.s}}` : it.s) : it.s)).join(' ').replace(/\s+/g, ' ').trim(); }).join('\n');
}

/**
 * 主分析：pages = [{ n, w, h, items: [{ s, x0, x1, y0, y1, base, size }], gfx: [{ x0, y0, x1, y1, k }] }]，坐标以页面左上角为原点。
 * 返回 [{ k: 'fig'|'tab'|'eq', no, label, title, page, box, rows?, head?, hint?, guess? }]
 */
export function analyze(pages) {
  const P = pages.map((p) => ({ ...p, lines: toLines(p.items), gfx: (p.gfx || []).filter((g) => g.x1 - g.x0 > 0.3 || g.y1 - g.y0 > 0.3).filter((g) => (g.x1 - g.x0) * (g.y1 - g.y0) < p.w * p.h * 0.6).filter((g) => !(thin(g) && (g.y0 < p.h * 0.07 || g.y1 > p.h * 0.93))) }));
  const body = bodySize(P); const out = [];
  for (const p of P) {
    p.lay = columns(p, body);
  }
  // 满页都是图的那几页，正文太少看不出分栏：借用全文多数页的分栏
  const two = P.filter((p) => p.lay.cols.length === 2 && p.lay.n >= 6); if (two.length >= P.length * 0.5) { const ref = two[Math.floor(two.length / 2)].lay; for (const p of P) if (p.lay.cols.length === 1 && p.lay.n < 12) p.lay = ref; }
  for (const p of P) {
    for (const l of p.lines) { const sp = spanOf(p, l); l.body = Math.abs(l.size - body) <= body * 0.12 && tlen(l.text) >= 30 && l.x1 - l.x0 >= (sp.x1 - sp.x0) * 0.5 && !mathy(l.text); }
    // 段落的最后一行往往很短，但紧贴着上一行正文，也算正文
    for (const l of p.lines) if (!l.body && Math.abs(l.size - body) <= body * 0.12 && !mathy(l.text) && !EQNO.test(l.text) && l.x0 <= spanOf(p, l).x0 + 3 && /[a-z]{2,}|[\u3400-\u9fff]/.test(l.text) && p.lines.some((x) => x.body && ovX(x, l) > 0 && l.y0 - x.y1 > -1 && l.y0 - x.y1 < 0.6 * body)) l.tail = true;
  }
  const text = (l) => l.body || l.tail;
  // 1. 图注、表题：同一编号只留得分最高的那一处
  const best = new Map();
  for (const p of P) for (const l of p.lines) { if (!FIG.test(l.text) && !TAB.test(l.text)) continue; const row = rowAt(p, l); const c = capOf(p, row, body); if (!c || c.score < 2) continue; const key = `${c.k}:${c.no.toUpperCase()}`; const o = best.get(key); if (!o || c.score > o.c.score) best.set(key, { c, p, row }); }
  for (const { c, p, row } of best.values()) { const ls = capBlock(p, row); for (const l of ls) { l.cap = true; l.body = false; } p.caps ||= []; p.caps.push({ ...c, lines: ls, ...union(ls), text: ls.map((l) => l.text).join(' ') }); }
  for (const p of P) {
    const caps = (p.caps || []).sort((a, b) => a.y0 - b.y0); const taken = [];
    const free = (r) => !taken.some((t) => hit(t, r, -1));
    // 2. 表格：先往表题下面找（多数期刊表题在上），找不到再往上
    for (const c of caps.filter((x) => x.k === 'tab')) {
      const sp = spanOf(p, c); const W = sp.x1 - sp.x0; const nextCap = caps.find((x) => x !== c && x.y0 > c.y1 && ovX(x, sp) > 0);
      const down = () => {
        const limit = nextCap ? nextCap.y0 : p.h; const rules = p.gfx.filter((g) => thin(g) && ovX(g, sp) > W * 0.25 && g.y0 >= c.y1 - 2 && g.y1 <= limit).sort((a, b) => a.y0 - b.y0);
        const ls = p.lines.filter((l) => !l.cap && ovX(l, sp) > (l.x1 - l.x0) * 0.5 && l.y0 >= c.y1 - 1 && l.y1 <= limit);
        let bottom = null;
        if (rules.length >= 2 && rules[0].y0 - c.y1 < 4 * c.lines[0].size) { // 三线表：从表题下的第一条线开始，接着往下数线，中间夹了大段正文就停
          let last = rules[0]; for (const r of rules.slice(1)) { const mid = ls.filter((l) => l.y0 > last.y1 - 1 && l.y0 < r.y0); if (mid.some((l) => l.body) || r.y0 - last.y1 > p.h * 0.5) break; last = r; } bottom = last.y1; // 两条线之间夹了一行正文，就说明表已经结束了
        }
        if (bottom === null) { let lastY = c.y1; for (const l of ls) { if (l.body || l.y0 - lastY > 3 * l.size) break; bottom = Math.max(bottom ?? 0, l.y1); lastY = l.y1; } }
        if (bottom === null || bottom - c.y1 < c.lines[0].size * 1.5) return null;
        return { x0: sp.x0, y0: c.y1 + 0.5, x1: sp.x1, y1: bottom };
      };
      const up = () => { const prev = p.lines.filter((l) => (text(l) || (l.cap && !c.lines.includes(l))) && ovX(l, sp) > 0 && l.y1 <= c.y0).reduce((a, l) => Math.max(a, l.y1), 0); const ls = p.lines.filter((l) => !l.cap && ovX(l, sp) > (l.x1 - l.x0) * 0.5 && l.y0 >= prev && l.y1 <= c.y0); return ls.length >= 2 ? { x0: sp.x0, y0: prev, x1: sp.x1, y1: c.y0 - 0.5 } : null; };
      const reg = down() || up(); if (!reg) { out.push({ k: 'tab', no: c.no, title: c.text, page: p.n, box: { x0: sp.x0, y0: c.y0, x1: sp.x1, y1: Math.min(p.h, c.y1 + body * 8) }, rows: [], guess: true }); continue; }
      const its = p.items.filter((it) => it.s.trim() && inside(reg, it) && !c.lines.some((l) => l.items.includes(it)));
      const rows = p.lines.filter((l) => inside(reg, l)); const note = rows.find((l) => /^(?:note|notes|注|说明)\s*[:：.]/i.test(l.text)); const its2 = note ? its.filter((it) => it.y0 < note.y0 - 0.5) : its;
      const tc = tableCells(its2); const rules = p.gfx.filter((g) => thin(g) && inside({ ...reg, y0: reg.y0 - 3, y1: reg.y1 + 3 }, g)).map((g) => (g.y0 + g.y1) / 2).sort((a, b) => a - b);
      const head = rules.length >= 3 ? Math.max(1, tc.bases.filter((b) => b < rules[1]).length) : 1;
      const box = union([...its2, ...p.gfx.filter((g) => inside(reg, g))]) || reg; taken.push(box, reg, c); // 表格范围里画的东西（竖线、底纹）都归这张表
      out.push({ k: 'tab', no: c.no, title: c.text, page: p.n, box, rows: tc.rows, head });
    }
    // 3. 图：图注上面、到最近的正文（或上一个图注）为止，范围里画的东西和夹在其中的文字（坐标轴、图例）
    for (const c of caps.filter((x) => x.k === 'fig')) {
      // 同一高度并排的几个图注：各管各的那一块，从中间分开
      let sp = spanOf(p, c); const peers = caps.filter((x) => x !== c && x.k === 'fig' && Math.abs(x.y0 - c.y0) < 2 * c.lines[0].size && ovX(x, c) <= 0 && ovX(x, sp) > 0);
      for (const x of peers) { const mx = (x.x0 + x.x1) / 2; const mc = (c.x0 + c.x1) / 2; const mid = Math.max(x.x1, c.x1) > Math.min(x.x0, c.x0) ? (mx > mc ? (c.x1 + x.x0) / 2 : (x.x1 + c.x0) / 2) : (mx + mc) / 2; sp = mx > mc ? { x0: sp.x0, x1: Math.min(sp.x1, mid) } : { x0: Math.max(sp.x0, mid), x1: sp.x1 }; }
      const look = (dir) => {
        const lim = dir < 0 ? [...p.lines.filter((l) => (text(l) || (l.cap && !c.lines.includes(l))) && ovX(l, sp) > 0 && l.y1 <= c.y0 + 1), ...taken.filter((r) => ovX(r, sp) > 0 && r.y1 <= c.y0 + 1)].reduce((a, l) => Math.max(a, l.y1), 0) : [...p.lines.filter((l) => (text(l) || (l.cap && !c.lines.includes(l))) && ovX(l, sp) > 0 && l.y0 >= c.y1 - 1), ...taken.filter((r) => ovX(r, sp) > 0 && r.y0 >= c.y1 - 1)].reduce((a, l) => Math.min(a, l.y0), p.h); // 不越过正文、别的图注，也不越过已经归给别的图表的地方
        const inRange = (g) => (dir < 0 ? g.y1 <= c.y0 + 2 && g.y0 >= lim - 1 : g.y0 >= c.y1 - 2 && g.y1 <= lim + 1);
        const ok = (g) => !taken.some((t) => hit(t, g, 1.5) && !(t.fig && peers.includes(t.fig))) && !(thin(g) && g.x1 - g.x0 > (sp.x1 - sp.x0) * 1.15); // 并排的图可能画在同一张图片里，各取自己那一半
        let gs = p.gfx.filter((g) => inRange(g) && ovX(g, sp) > (g.x1 - g.x0) * 0.3 && ok(g)); if (!gs.length) return null;
        const u = union(gs.filter((g) => !thin(g))) || union(gs); if (!peers.length && p.lay.gutter && u.x0 < p.lay.gutter - 20 && u.x1 > p.lay.gutter + 20 && sp.x1 - sp.x0 < p.w * 0.6) { sp = { x0: p.lay.cols[0].x0, x1: p.lay.cols[1].x1 }; gs = p.gfx.filter((g) => inRange(g) && ovX(g, sp) > 0 && ok(g)); }
        let R = union(gs); for (let k = 0; k < 2; k++) for (const l of p.lines) if (!text(l) && !l.cap && ovX(l, sp) > (l.x1 - l.x0) * 0.5 && (dir < 0 ? l.y1 <= c.y0 + 1 && l.y0 >= lim - 1 : l.y0 >= c.y1 - 1 && l.y1 <= lim + 1) && hit(R, l, 1.6 * l.size)) R = union([R, l]);
        if (peers.length) R = { ...R, x0: Math.max(R.x0, sp.x0), x1: Math.min(R.x1, sp.x1) };
        return R;
      };
      // 图注一般在图下面；往下找时，找到的图下面紧跟着别的图注，说明那是别的图
      let R = look(-1); if (!R) { const b = look(1); if (b && !caps.some((x) => x !== c && x.k === "fig" && x.y0 >= b.y1 - 2 && x.y0 - b.y1 < 3 * x.lines[0].size && ovX(x, b) > 0)) R = b; } let guess = false;
      if (!R) { const lim = p.lines.filter((l) => (text(l) || (l.cap && !c.lines.includes(l))) && ovX(l, sp) > 0 && l.y1 <= c.y0 + 1).reduce((a, l) => Math.max(a, l.y1), p.h * 0.06); R = { x0: sp.x0, y0: lim, x1: sp.x1, y1: c.y0 - 1 }; guess = true; }
      if (R.y1 - R.y0 < 6) continue; R.fig = c; taken.push(R, c); out.push({ k: "fig", no: c.no, title: c.text, page: p.n, box: R, guess });
    }
    // 4. 公式：行末右对齐的“(n)”，带上它上下挨着、不是正文的几行（分式的分子分母、多行公式）
    // 编号要右对齐，而且左边紧挨着的不能是一句话（“…given in (40)” 是正文在引用公式，不是公式编号）
    const nums = p.lines.filter((l) => EQNO.test(l.text) && free(l) && !l.cap).filter((l) => { const sp = spanOf(p, l); if (!(l.x1 >= sp.x1 - (sp.x1 - sp.x0) * 0.08 && l.x0 > sp.x0 + (sp.x1 - sp.x0) * 0.5)) return false; const left = p.lines.filter((x) => x !== l && Math.abs(x.base - l.base) < 0.25 * l.size && x.x1 <= l.x0 + 1 && ovX(x, sp) > 0).sort((a, b) => b.x1 - a.x1)[0]; return !(left && l.x0 - left.x1 < 0.8 * l.size && (text(left) || wordsIn(left) >= 1)); });
    const used = new Set();
    for (const nl of nums) {
      // 上下的“墙”：正文、图注，以及读起来像句子的行（“where … is …”“given by”）。公式只在两道墙之间长
      const sp = spanOf(p, nl); const inCol = (l) => ovX(l, sp) > 0 && (l.x1 < nl.x0 + 2 || l.y1 < nl.y0 + 1 || l.y0 > nl.y1 - 1); // 和编号不在同一行的，可以伸到编号上方
      const band = (l) => p.lines.filter((x) => Math.abs(x.base - l.base) < 0.25 * l.size && ovX(x, sp) > 0 && x !== nl && !nums.includes(x)); // 两端对齐时一行会碎成好几段，按整行数词
      const wall = (l) => text(l) || l.cap || band(l).reduce((a, x) => a + wordsIn(x), 0) >= 2 || (l.x0 <= sp.x0 + 3 && !mathy(l.text) && wordsIn(l) >= 1);
      const top = p.lines.filter((l) => ovX(l, sp) > 0 && l !== nl && wall(l) && l.y1 <= nl.y0 + 1).reduce((a, l) => Math.max(a, l.y1), -Infinity);
      const bot = p.lines.filter((l) => ovX(l, sp) > 0 && l !== nl && wall(l) && l.y0 >= nl.y1 - 1).reduce((a, l) => Math.min(a, l.y0), Infinity);
      const near = (l) => inCol(l) && !wall(l) && !nums.includes(l) && free(l) && !used.has(l) && l.y0 >= top - 0.3 * l.size && l.y1 <= bot + 0.3 * l.size;
      const mine = [nl]; let grow = true;
      while (grow) { grow = false; for (const l of p.lines) { if (mine.includes(l) || !near(l)) continue; const d = Math.min(...mine.map((m) => Math.max(m.y0 - l.y1, l.y0 - m.y1))); if (d > 0.9 * Math.max(l.size, nl.size)) continue; const other = nums.find((x) => x !== nl && Math.abs(x.base - l.base) < Math.abs(nl.base - l.base)); if (other) continue; mine.push(l); grow = true; } }
      const ls = mine.filter((l) => l !== nl); if (!ls.length) continue; for (const l of ls) used.add(l);
      const bars = p.gfx.filter((g) => thin(g) && g.x1 - g.x0 < (sp.x1 - sp.x0) * 0.9 && g.y0 >= Math.min(...ls.map((l) => l.y0)) - 2 && g.y1 <= Math.max(...ls.map((l) => l.y1)) + 2 && g.x0 >= sp.x0 - 2 && g.x1 <= nl.x0);
      const box = union([...ls, ...bars]); box.y0 = Math.max(box.y0, top); box.y1 = Math.min(box.y1, bot); taken.push(box); // 截图不越过上下的正文
      out.push({ k: 'eq', no: nl.text.match(EQNO)[1], page: p.n, box, lim: [top, bot], mask: { x0: nl.x0 - 1, y0: nl.y0 - 1, x1: nl.x1 + 1, y1: nl.y1 + 1 }, hint: mathHint(ls.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)), ctx: p.lines.filter((l) => l.body && l.y1 <= box.y0 && ovX(l, sp) > 0).at(-1)?.text || '' });
    }
  }
  // 同一个公式编号出现两次时，留内容多的那个
  const seen = new Map(); for (const a of out.filter((x) => x.k === "eq")) { const o = seen.get(a.no); const area = (b) => (b.box.x1 - b.box.x0) * (b.box.y1 - b.box.y0); if (!o) seen.set(a.no, a); else { const drop = area(a) > area(o) ? o : a; out.splice(out.indexOf(drop), 1); seen.set(a.no, drop === o ? a : o); } }
  // 编号、标签、标题
  for (const a of out) { const c = a.title || ''; const m = a.k === 'fig' ? c.match(FIG) : a.k === 'tab' ? c.match(TAB) : null; a.label = a.k === 'eq' ? `(${a.no})` : m ? c.slice(0, m.index + m[0].length).trim() : `${a.k === 'fig' ? 'Fig.' : 'Table'} ${a.no}`; a.title = m ? c.slice(m.index + m[0].length).replace(/^\s*[.:：。、|\-–—]\s*/, '').trim() : c; }
  const ord = { fig: 0, tab: 1, eq: 2 }; const roman = (s) => { const v = { i: 1, v: 5, x: 10, l: 50, c: 100 }; let n = 0; const t = s.toLowerCase(); for (let i = 0; i < t.length; i++) { const a = v[t[i]]; const b = v[t[i + 1]] || 0; n += a < b ? -a : a; } return n; };
  const num = (a) => (/^\d/.test(a.no) ? parseFloat(a.no) : roman(a.no));
  return out.sort((a, b) => ord[a.k] - ord[b.k] || num(a) - num(b) || a.page - b.page);
}

/** pdf.js 读一页：文字项和画出来的东西（线、填充、图片）的外框，换成页面左上角为原点的坐标 */
export async function pageLayout(pdf, n) {
  const L = await lib(); const O = L.OPS; const U = L.Util; const pg = await pdf.getPage(n); const vp = pg.getViewport({ scale: 1 });
  const items = [];
  for (const it of (await pg.getTextContent()).items) { if (!it.str || !it.str.trim()) continue; const [x, y] = vp.convertToViewportPoint(it.transform[4], it.transform[5]); const size = Math.hypot(it.transform[2], it.transform[3]) || it.height || 10; items.push({ s: it.str, x0: x, x1: x + it.width, y0: y - size * 0.8, y1: y + size * 0.22, base: y, size }); }
  const gfx = []; const ops = await pg.getOperatorList(); let m = vp.transform; const st = []; let pend = null;
  const box = (q, mat) => { const ps = [[q[0], q[1]], [q[2], q[1]], [q[0], q[3]], [q[2], q[3]]].map((pt) => U.applyTransform(pt, mat)); const xs = ps.map((pt) => pt[0]); const ys = ps.map((pt) => pt[1]); return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }; };
  const PAINT = new Set([O.stroke, O.closeStroke, O.fill, O.eoFill, O.fillStroke, O.eoFillStroke, O.closeFillStroke, O.closeEOFillStroke]);
  const IMG = new Set([O.paintImageXObject, O.paintInlineImageXObject, O.paintImageMaskXObject, O.paintImageXObjectRepeat, O.paintSolidColorImageMask, O.paintInlineImageXObjectGroup, O.paintImageMaskXObjectGroup].filter((x) => x !== undefined));
  for (let i = 0; i < ops.fnArray.length; i++) {
    const f = ops.fnArray[i]; const a = ops.argsArray[i];
    if (f === O.save) st.push(m); else if (f === O.restore) m = st.pop() || vp.transform; else if (f === O.transform) m = U.transform(m, a);
    else if (f === O.paintFormXObjectBegin) { st.push(m); if (Array.isArray(a?.[0]) || ArrayBuffer.isView(a?.[0])) m = U.transform(m, a[0]); }
    else if (f === O.paintFormXObjectEnd) m = st.pop() || vp.transform;
    else if (f === O.constructPath) { const q = a?.[2]; pend = q && Number.isFinite(q[0]) && Number.isFinite(q[2]) ? box(q, m) : null; }
    else if (PAINT.has(f)) { if (pend) gfx.push({ ...pend, k: 'path' }); pend = null; }
    else if (f === O.endPath) pend = null; // 裁剪路径，不算画出来的东西
    else if (IMG.has(f)) gfx.push({ ...box([0, 0, 1, 1], m), k: 'img' });
  }
  pg.cleanup(); return { n, w: vp.width, h: vp.height, items, gfx };
}

/** 整篇 PDF：读版面 → 分析 → 把每个图、表、公式从原页上截成 PNG（blob） */
export async function extractPdf(buf, { say = () => {}, signal } = {}) {
  const pdf = await openPdf(buf); const stop = () => { if (signal?.aborted) throw new DOMException('Aborted', 'AbortError'); };
  try {
    const pages = []; for (let n = 1; n <= pdf.numPages; n++) { stop(); say(n, pdf.numPages, 'read'); pages.push(await pageLayout(pdf, n)); }
    const assets = analyze(pages); const byPage = new Map(); for (const a of assets) { if (!byPage.has(a.page)) byPage.set(a.page, []); byPage.get(a.page).push(a); }
    let k = 0;
    for (const [n, xs] of byPage) {
      stop(); say(++k, byPage.size, 'crop'); const pw = pages[n - 1].w; const S = Math.min(3, 2600 / pw); const cv = await renderPage(pdf, n, S);
      for (const a of xs) {
        const pad = a.k === 'eq' ? 3 : 4; const top = Math.max(a.box.y0 - pad, a.lim ? a.lim[0] + 0.5 : -Infinity); const bot = Math.min(a.box.y1 + pad, a.lim ? a.lim[1] - 0.5 : Infinity); // 留一点边，但不碰到上下的正文
        const x = Math.max(0, (a.box.x0 - pad) * S); const y = Math.max(0, top * S); const w = Math.min(cv.width - x, (a.box.x1 - a.box.x0 + 2 * pad) * S); const h = Math.min(cv.height - y, (bot - top) * S);
        if (w < 4 || h < 4) continue; const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); const g2 = c.getContext('2d'); g2.drawImage(cv, x, y, w, h, 0, 0, c.width, c.height); if (a.mask) { g2.fillStyle = '#fff'; g2.fillRect(a.mask.x0 * S - x, a.mask.y0 * S - y, (a.mask.x1 - a.mask.x0) * S, (a.mask.y1 - a.mask.y0) * S); } // 盖掉截进来的公式编号
        a.blob = await new Promise((ok) => c.toBlob(ok, 'image/png')); a.px = [c.width, c.height];
      }
    }
    return { assets, pages: pages.map((p) => ({ w: p.w, h: p.h })) };
  } finally { pdf.destroy(); }
}
/** 手动框选：页面上的一块区域 → 图片，或者按表格拆成单元格，或者当公式取文字 */
export async function cropArea(buf, n, box, kind) {
  const pdf = await openPdf(buf);
  try {
    const p = await pageLayout(pdf, n); const S = Math.min(3, 2600 / p.w); const cv = await renderPage(pdf, n, S);
    const c = document.createElement('canvas'); c.width = Math.round((box.x1 - box.x0) * S); c.height = Math.round((box.y1 - box.y0) * S); c.getContext('2d').drawImage(cv, box.x0 * S, box.y0 * S, c.width, c.height, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/png')); const its = p.items.filter((it) => inside(box, it));
    return { blob, px: [c.width, c.height], rows: kind === 'tab' ? tableCells(its).rows : null, hint: kind === 'eq' ? mathHint(toLines(its)) : '' };
  } finally { pdf.destroy(); }
}
