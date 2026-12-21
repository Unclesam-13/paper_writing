// 读外部文件：Word、Zotero 导出（RIS、CSL JSON）、CSV 数据表
// Readers for outside files: Word, Zotero exports (RIS, CSL JSON) and CSV tables

/** 解开 zip（docx 就是 zip），返回 Map(文件名 -> Uint8Array) */
export async function unzip(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer()); const v = new DataView(buf.buffer); const out = new Map();
  let e = buf.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('not a zip');
  let p = v.getUint32(e + 16, true); const n = v.getUint16(e + 10, true); const dec = new TextDecoder();
  for (let k = 0; k < n; k++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true); const size = v.getUint32(p + 20, true); const nl = v.getUint16(p + 28, true); const xl = v.getUint16(p + 30, true); const cl = v.getUint16(p + 32, true); const off = v.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
    const at = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true); const raw = buf.subarray(at, at + size);
    if (method === 0) out.set(name, raw);
    else if (method === 8) out.set(name, new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()));
  }
  return out;
}
/** Word 正文 → 带 # 标题的纯文本 */
export async function docxText(blob) {
  const files = await unzip(blob); const xml = files.get('word/document.xml'); if (!xml) throw new Error('word/document.xml missing');
  const d = new DOMParser().parseFromString(new TextDecoder().decode(xml), 'application/xml'); const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const text = (node) => { let s = ''; for (const x of node.getElementsByTagNameNS(W, '*')) { if (x.localName === 't') s += x.textContent; else if (x.localName === 'tab') s += '\t'; else if (x.localName === 'br') s += '\n'; } return s; };
  const out = []; const body = d.getElementsByTagNameNS(W, 'body')[0]; if (!body) return '';
  for (const el of body.children) {
    if (el.localName === 'p') { const st = el.getElementsByTagNameNS(W, 'pStyle')[0]?.getAttributeNS(W, 'val') || ''; const s = text(el).trim(); if (!s) continue; const lv = st.match(/^(?:Heading|标题)\s*(\d)$/i)?.[1] || (/^\d$/.test(st) ? st : ''); out.push(/^Title$/i.test(st) ? `# ${s}` : lv ? `${'#'.repeat(Math.min(6, Number(lv) + 1))} ${s}` : s); }
    else if (el.localName === 'tbl') { for (const tr of el.getElementsByTagNameNS(W, 'tr')) out.push('| ' + [...tr.getElementsByTagNameNS(W, 'tc')].map((c) => text(c).trim().replace(/\|/g, '/')).join(' | ') + ' |'); }
  }
  return out.join('\n\n');
}

const TYPES = { JOUR: 'journal-article', JFULL: 'journal-article', MGZN: 'journal-article', CONF: 'proceedings-article', CPAPER: 'proceedings-article', BOOK: 'book', CHAP: 'book-chapter', THES: 'posted-content', RPRT: 'posted-content', UNPB: 'posted-content', ELEC: 'posted-content', GEN: 'posted-content' };
const person = (s) => { s = String(s || '').trim(); if (s.includes(',')) { const [f, g] = s.split(','); return { family: f.trim(), given: (g || '').trim() }; } const w = s.split(/\s+/); return { family: w.pop() || '', given: w.join(' ') }; };
/** RIS（Zotero、EndNote、知网都能导出）→ [{type,title,authors,year,venue,volume,number,pages,doi}] */
export function parseRis(text) {
  const out = []; let cur = null;
  for (const l of text.replace(/\r\n?/g, '\n').split('\n')) {
    const m = l.match(/^([A-Z][A-Z0-9])\s{1,2}-\s?(.*)$/); if (!m) { if (cur && cur._last && l.trim()) cur[cur._last] += ' ' + l.trim(); continue; }
    const [, k, v0] = m; const v = v0.trim();
    if (k === 'TY') { cur = { type: TYPES[v] || 'journal-article', title: '', authors: [], year: '', venue: '', volume: '', number: '', pages: '', doi: '', sp: '', ep: '' }; continue; }
    if (!cur) continue; if (k === 'ER') { cur.pages = cur.sp && cur.ep ? `${cur.sp}-${cur.ep}` : cur.sp; delete cur.sp; delete cur.ep; delete cur._last; out.push(cur); cur = null; continue; }
    if (k === 'AU' || k === 'A1') cur.authors.push(person(v)); else if (['TI', 'T1'].includes(k)) { cur.title = cur.title || v; cur._last = 'title'; } else if (['PY', 'Y1', 'DA'].includes(k)) cur.year = cur.year || (v.match(/\d{4}/) || [''])[0]; else if (['JO', 'JF', 'T2', 'JA', 'BT', 'J2'].includes(k)) cur.venue = cur.venue || v; else if (k === 'VL') cur.volume = v; else if (k === 'IS') cur.number = v; else if (k === 'SP') cur.sp = v; else if (k === 'EP') cur.ep = v; else if (k === 'DO') cur.doi = v.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').toLowerCase();
  }
  return out.filter((x) => x.title);
}
const CSL = { 'article-journal': 'journal-article', 'paper-conference': 'proceedings-article', book: 'book', chapter: 'book-chapter', thesis: 'posted-content', report: 'posted-content', 'article': 'posted-content', manuscript: 'posted-content' };
/** CSL JSON（Zotero 的“导出 → CSL JSON”）*/
export function parseCsl(text) {
  let j; try { j = JSON.parse(text); } catch { return []; } if (!Array.isArray(j)) j = j.items || [j];
  return j.filter((x) => x && x.title).map((x) => ({ type: CSL[x.type] || 'journal-article', title: String(x.title), authors: (x.author || []).map((a) => (a.family ? { family: a.family, given: a.given || '' } : person(a.literal))), year: String(x.issued?.['date-parts']?.[0]?.[0] || ''), venue: x['container-title'] || x.publisher || '', volume: String(x.volume || ''), number: String(x.issue || ''), pages: String(x.page || ''), doi: String(x.DOI || '').toLowerCase(), key: x['citation-key'] || '' }));
}

/** CSV / TSV → 二维数组，自动认分隔符 */
export function parseCsv(text) {
  text = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/\n+$/, ''); const first = text.split('\n')[0];
  const sep = ['\t', ';', ','].map((c) => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; continue; }
    if (c === '"' && !cell) q = true; else if (c === sep) { row.push(cell.trim()); cell = ''; } else if (c === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; } else cell += c;
  }
  row.push(cell.trim()); rows.push(row); return rows.filter((r) => r.some((x) => x !== ''));
}
const isNum = (s) => /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?%?$/.test(String(s).trim());
const texEsc = (s) => String(s).replace(/\\/g, '\\textbackslash{}').replace(/([&%$#_{}])/g, '\\$1').replace(/~/g, '\\~{}').replace(/\^/g, '\\^{}');
/** 数据表 → booktabs 表格。best: 'max' | 'min' | '' 每列加粗最好的值 */
export function csvTable(rows, { caption = '', label = '', digits = -1, best = '' } = {}) {
  const [head, ...body] = rows; const n = Math.max(...rows.map((r) => r.length));
  const fmt = (s) => { if (!isNum(s) || digits < 0) return texEsc(s); const pct = /%$/.test(s); const x = Number(String(s).replace('%', '')); return x.toFixed(digits) + (pct ? '\\%' : ''); };
  const bestAt = []; if (best) for (let c = 1; c < n; c++) { const vals = body.map((r) => (isNum(r[c]) ? Number(String(r[c]).replace('%', '')) : null)); const ok = vals.filter((x) => x !== null); if (ok.length > 1) bestAt[c] = best === 'max' ? Math.max(...ok) : Math.min(...ok); }
  const cellOf = (r, c) => { const s = r[c] ?? ''; const v = fmt(s); return best && bestAt[c] !== undefined && isNum(s) && Number(String(s).replace('%', '')) === bestAt[c] ? `\\textbf{${v}}` : v; };
  const align = 'l' + 'c'.repeat(Math.max(0, n - 1));
  return ['\\begin{table}[t]', '\\centering', caption ? `\\caption{${texEsc(caption)}}` : null, label ? `\\label{${label}}` : null, `\\begin{tabular}{${align}}`, '\\toprule', Array.from({ length: n }, (_, c) => texEsc(head[c] ?? '')).join(' & ') + ' \\\\', '\\midrule', ...body.map((r) => Array.from({ length: n }, (_, c) => cellOf(r, c)).join(' & ') + ' \\\\'), '\\bottomrule', '\\end{tabular}', '\\end{table}'].filter((x) => x !== null).join('\n');
}
/** 表里出现过的所有数字（含常见的四舍五入写法），用来核对 AI 写的结果描述 */
export function tableNumbers(rows) {
  const out = new Set(); const add = (x) => { out.add(String(x)); };
  for (const r of rows) for (const s of r) { for (const m of String(s).matchAll(/[-+]?\d+(?:\.\d+)?/g)) { const x = Number(m[0]); add(m[0].replace(/^\+/, '')); for (let d = 0; d <= 4; d++) add(x.toFixed(d)); add(Math.abs(x).toFixed(1)); } }
  // 两两之差和比例也算（“提高了 0.3”“降低 25%”）
  const nums = [...rows.flat()].filter(isNum).map((s) => Number(String(s).replace('%', ''))).slice(0, 80);
  for (const a of nums) for (const b of nums) if (a !== b) { const d = Math.abs(a - b); for (let k = 0; k <= 3; k++) add(d.toFixed(k)); if (b) { const r = Math.abs((a - b) / b) * 100; for (let k = 0; k <= 1; k++) add(r.toFixed(k)); add(Math.round(r)); } }
  return out;
}
/** 文本里出现、但数据里没有的数字 */
export function strayNumbers(text, known) {
  const plain = text.replace(/\\(?:label|ref|eqref|cite[a-z]*|includegraphics|caption)\*?(?:\[[^\]]*\])?\{[^}]*\}/g, ' ').replace(/\[TO ADD:[^\]]*\]/g, ' ');
  return [...new Set((plain.match(/\d+(?:\.\d+)?/g) || []))].filter((x) => !known.has(x) && !(Number(x) <= 10 && /^\d$/.test(x)) && !/^(19|20)\d\d$/.test(x));
}
