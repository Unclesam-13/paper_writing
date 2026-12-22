// PDF 全文：提取文字、切块、检索、核对引文页码
// PDF text: extraction, chunking, retrieval and quote checking

import { t, uid, baseName } from './core.js';
import * as db from './db.js';
import { S, bib, touch } from './store.js';
import { similar, normText, cleanDoi } from './bib.js';

const V = '4.10.38';
const LIB = { 'pdf.min.mjs': 'sha384-+0ti2moQlmLN7WZHE2RHIf5lV8hHxhxEalN0il3YZceG26fUPyOkR0hp9daxk1i7', 'pdf.worker.min.mjs': 'sha384-ToeVvShCxKc6CEvhHeMt0Q8A06pSPDbAlngO9nokrDmh914gk/pYd0N7D0a4Lz2o' };
const HOSTS = (f) => [`https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${V}/${f}`, `https://cdn.jsdelivr.net/npm/pdfjs-dist@${V}/build/${f}`, `https://unpkg.com/pdfjs-dist@${V}/build/${f}`];
/** 下载固定版本的 pdf.js，校验指纹后再用；第一次用过之后离线也能读 PDF */
async function pull(f) {
  for (const url of HOSTS(f)) { try { const r = await fetch(url, { integrity: LIB[f], mode: 'cors' }); if (r.ok) return URL.createObjectURL(new Blob([await r.text()], { type: 'text/javascript' })); } catch { /* 换下一个地址 */ } }
  throw new Error(t('PDF 组件没下载下来。第一次读 PDF 需要联网。', 'Could not load the PDF component. The first use needs a network connection.'));
}
let libp;
export function lib() {
  libp ||= (async () => { const [a, b] = await Promise.all([pull('pdf.min.mjs'), pull('pdf.worker.min.mjs')]); const m = await import(a); m.GlobalWorkerOptions.workerSrc = b; return m; })();
  libp.catch(() => { libp = null; });
  return libp;
}
/** 打开 PDF。传进去的是副本：pdf.js 会把数据转交给后台线程，原来的 ArrayBuffer 就不能再用了 */
export const openPdf = async (buf) => (await lib()).getDocument({ data: new Uint8Array(buf.slice(0)), cMapUrl: `https://cdn.jsdelivr.net/npm/pdfjs-dist@${V}/cmaps/`, cMapPacked: true, isEvalSupported: false }).promise;
/** 把一页画到画布上；scale 是相对 72dpi 的倍数。intent 用 print：默认方式靠屏幕刷新推进，页面切到后台就停住不画了 */
export async function renderPage(pdf, n, scale = 2) {
  const p = await pdf.getPage(n); const v = p.getViewport({ scale }); const c = document.createElement('canvas'); c.width = Math.ceil(v.width); c.height = Math.ceil(v.height);
  await p.render({ canvasContext: c.getContext('2d'), viewport: v, background: '#fff', intent: 'print' }).promise; p.cleanup(); return c;
}

function pageText(items) {
  let s = ''; let lastY = null; let lastEnd = null; let hgt = 10;
  for (const it of items) {
    if (!('str' in it)) continue; const [, , , , x, y] = it.transform;
    if (lastY !== null && Math.abs(y - lastY) > hgt * 0.45) { s = s.trimEnd(); s += Math.abs(y - lastY) > hgt * 1.9 ? '\n\n' : '\n'; } else if (lastEnd !== null && x - lastEnd > hgt * 0.18 && !/\s$/.test(s) && it.str.trim()) s += ' ';
    s += it.str; if (it.height) hgt = it.height; if (it.str) { lastY = y; lastEnd = x + it.width; }
  }
  return s.replace(/([a-z])-\n([a-z])/g, '$1$2').replace(/([^\n])\n(?!\n)/g, '$1 ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}
export async function readPdf(buf, say) {
  const pdf = await openPdf(buf); const pages = []; let meta = {};
  try { meta = (await pdf.getMetadata()).info || {}; } catch { /* 没有元数据 */ }
  for (let i = 1; i <= pdf.numPages; i++) { say?.(i, pdf.numPages); const p = await pdf.getPage(i); pages.push(pageText((await p.getTextContent()).items)); p.cleanup(); }
  await pdf.destroy(); return { pages, title: meta.Title || '' };
}
/** PDF 图转成 PNG，做幻灯片用 */
export async function pdfToPng(buf, width = 1400) {
  const pdf = await openPdf(buf); const p = await pdf.getPage(1); const v0 = p.getViewport({ scale: 1 }); const v = p.getViewport({ scale: width / v0.width });
  const c = document.createElement('canvas'); c.width = v.width; c.height = v.height; await p.render({ canvasContext: c.getContext('2d'), viewport: v, background: '#fff', intent: 'print' }).promise; await pdf.destroy();
  return new Promise((r) => c.toBlob((b) => r({ blob: b, w: c.width, h: c.height }), 'image/png'));
}

const textKey = (id) => `${S.p.id}/lib/${id}`;
const binKey = (id) => `${S.p.id}/libpdf/${id}`;
export const pagesOf = async (it) => (await db.get('blobs', textKey(it.id))) || [];
/** 原 PDF 文件（拆图表、看原页要用）。以前导入的只存了文字，这时返回 null */
export const pdfBytes = async (it) => (await db.get('blobs', binKey(it.id))) || null;
export const savePdfBytes = (it, buf) => db.put('blobs', binKey(it.id), buf);
export async function addPdf(f, say) {
  const buf = await f.arrayBuffer(); const { pages, title } = await readPdf(buf.slice(0), say); const head = pages.slice(0, 2).join('\n'); const name = baseName(f.name).replace(/\.pdf$/i, '');
  const chars = pages.join('').length; const doi = cleanDoi(head); const good = title && title.length > 12 && !/^(microsoft word|untitled|paper|main|output)/i.test(title) && !/\.(docx?|tex|dvi|indd)$/i.test(title);
  const it = { id: uid(), type: 'pdf', name: f.name, title: good ? title : name, doi, pages: pages.length, chars, scanned: chars < pages.length * 120, key: '' };
  it.key = guessKey(it, head); const b = bib().find((x) => x.key === it.key); if (b) it.title = b.title;
  const same = S.p.lib.find((x) => x.type === 'pdf' && x.name === it.name && x.pages === it.pages); if (same) { if (!(await pdfBytes(same))) await savePdfBytes(same, buf); return same; }
  await db.put('blobs', textKey(it.id), pages); await savePdfBytes(it, buf); S.p.lib.push(it); touch(); return it;
}
export async function addNote(n) {
  const same = S.p.lib.find((x) => x.type === 'note' && x.name === n.name); if (same) return same;
  const it = { id: uid(), type: 'note', name: n.name, title: n.title, doi: cleanDoi(n.doi), pages: 1, chars: n.text.length, key: n.citekey || '' }; if (!bib().some((b) => b.key === it.key)) it.key = guessKey(it, n.title);
  await db.put('blobs', textKey(it.id), [n.text]); S.p.lib.push(it); touch(); return it;
}
export async function dropItem(it) { S.p.lib = S.p.lib.filter((x) => x !== it); await db.del('blobs', textKey(it.id)); await db.del('blobs', binKey(it.id)); await db.delPrefix('blobs', `${S.p.id}/asset/${it.id}/`); touch(); }
/** 猜这份 PDF 对应 .bib 里的哪一条 */
export function guessKey(it, head = '') {
  const all = bib(); if (it.doi) { const m = all.find((b) => b.doi && b.doi === it.doi); if (m) return m.key; }
  const h0 = normText(head).slice(0, 1500); let best = null; let s = 0;
  for (const b of all) { if (!b.title || b.title.length < 12) continue; const n = normText(b.title); const v = h0.includes(n) ? 1 : Math.max(similar(b.title, it.title), similar(b.title, it.name.replace(/\.pdf$/i, ''))); if (v > s) { s = v; best = b; } }
  return s >= 0.8 ? best.key : '';
}

// ---------- 检索 ----------
const words = (s) => (s.toLowerCase().match(/[a-z][a-z0-9-]{1,}|\d+(?:\.\d+)?|[\u3400-\u9fff]/g) || []).map((w) => w.replace(/(?:ies)$/, 'y').replace(/(?<=[a-z]{3})s$/, ''));
const STOP = new Set('the of and to in a is for that with are on by as be this we an from which or it at can our were has have was not these also their its using used use based such between than more other may been each two one where when into both however thus'.split(' '));
export function chunk(pages, size = 1300) {
  const out = [];
  pages.forEach((txt, i) => { let cur = ''; for (const s of txt.split(/(?<=[.。!?！？])\s+|\n\n/)) { if (cur && cur.length + s.length > size) { out.push({ page: i + 1, text: cur.trim() }); cur = cur.slice(-160).replace(/^\S*\s/, ''); } cur += (cur ? ' ' : '') + s; } if (cur.trim().length > 40) out.push({ page: i + 1, text: cur.trim() }); });
  return out;
}
/** BM25 检索：items 里找与 query 最相关的 k 段 */
export async function retrieve(items, query, k = 8, perItem = Infinity) {
  const cs = []; for (const it of items) for (const c of chunk(await pagesOf(it))) cs.push({ ...c, it });
  const qs = [...new Set(words(query).filter((w) => !STOP.has(w)))]; if (!cs.length || !qs.length) return [];
  const df = new Map(); let total = 0;
  for (const c of cs) { c.tf = new Map(); const w = words(c.text); c.len = w.length; total += w.length; for (const x of w) c.tf.set(x, (c.tf.get(x) || 0) + 1); for (const q of qs) if (c.tf.has(q)) df.set(q, (df.get(q) || 0) + 1); }
  const avg = total / cs.length;
  for (const c of cs) { c.score = 0; for (const q of qs) { const f = c.tf.get(q); if (!f) continue; const n = df.get(q); c.score += Math.log(1 + (cs.length - n + 0.5) / (n + 0.5)) * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * c.len / avg)); } delete c.tf; }
  const used = new Map(); const out = [];
  for (const c of cs.filter((x) => x.score > 0).sort((a, b) => b.score - a.score)) { const n = used.get(c.it.id) || 0; if (n >= perItem) continue; used.set(c.it.id, n + 1); out.push(c); if (out.length >= k) break; }
  return out;
}
const loose = (s) => s.normalize('NFKC').toLowerCase().replace(/[^a-z0-9\u3400-\u9fff]+/g, '');
/** 引文到底在不在这篇里？在的话返回真实页码 */
export function verifyQuote(q, pages, page) {
  const n = loose(q || ''); if (n.length < 12) return null; const hit = (i) => loose(pages[i] || '').includes(n);
  if (page && hit(page - 1)) return page;
  for (let i = 0; i < pages.length; i++) if (hit(i)) return i + 1;
  const all = loose(pages.join(' ')); if (all.includes(n)) { let acc = 0; const at = all.indexOf(n); for (let i = 0; i < pages.length; i++) { acc += loose(pages[i]).length; if (at < acc) return i + 1; } }
  return null;
}
export const itemName = (it) => it.key || it.title;
