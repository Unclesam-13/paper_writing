// LaTeX 稿件 → Word（.docx）。给不用 LaTeX 的导师和合作者看：标题、章节、图表、公式编号、引用和参考文献都保留
// LaTeX manuscript → Word (.docx) for readers who do not use LaTeX. Keeps headings, figures, tables, numbered equations, citations and references.

import { readBraces, detex } from './latex.js';
import { makeZip } from './zip.js';

const X = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const GREEK = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω' };
const SYM = { times: '×', cdot: '·', pm: '±', mp: '∓', leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠', approx: '≈', sim: '∼', propto: '∝', infty: '∞', sum: '∑', prod: '∏', int: '∫', partial: '∂', nabla: '∇', in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆', cup: '∪', cap: '∩', forall: '∀', exists: '∃', rightarrow: '→', to: '→', leftarrow: '←', Rightarrow: '⇒', leftrightarrow: '↔', mapsto: '↦', ldots: '…', cdots: '⋯', dots: '…', circ: '∘', degree: '°', ell: 'ℓ', Re: 'ℜ', Im: 'ℑ', otimes: '⊗', oplus: '⊕', odot: '⊙', perp: '⊥', parallel: '∥', angle: '∠', star: '⋆', dagger: '†', top: '⊤', quad: ' ', qquad: '  ', ',': ' ', ';': ' ', '!': '' };
const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', n: 'ⁿ', T: 'ᵀ', H: 'ᴴ', '*': '*' };
const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', n: 'ₙ', m: 'ₘ', t: 'ₜ', x: 'ₓ' };
/** 公式写成尽量可读的 Unicode 文本 */
export function mathText(s) {
  let x = String(s).replace(/\\(?:left|right|big|Big|bigg|Bigg)\b\s*/g, '').replace(/\\(?:label|tag)\{[^}]*\}/g, '').replace(/\\nonumber|\\notag/g, '').replace(/&/g, ' ').replace(/\\\\/g, '; ');
  for (let k = 0; k < 4; k++) x = x.replace(/\\(?:frac|dfrac|tfrac)\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (m, a, b) => `${a.length > 1 ? `(${a})` : a}/${b.length > 1 ? `(${b})` : b}`).replace(/\\sqrt\s*(?:\[([^\]]*)\])?\s*\{([^{}]*)\}/g, (m, n, a) => `${n ? n : ''}√(${a})`).replace(/\\(?:mathbf|mathrm|mathit|mathcal|mathbb|boldsymbol|bm|text|textrm|operatorname|mathsf|hat|bar|tilde|vec|widehat|widetilde|overline)\s*\{([^{}]*)\}/g, '\u2060$1\u2060');
  x = x.replace(/\\([A-Za-z]+)/g, (m, n) => GREEK[n] ?? SYM[n] ?? (['sin', 'cos', 'tan', 'log', 'ln', 'exp', 'max', 'min', 'arg', 'det', 'lim', 'sup', 'inf', 'tr', 'diag', 'rank'].includes(n) ? n : '')).replace(/\\([,;!])/g, (m, c) => SYM[c]);
  x = x.replace(/\u2060/g, '');
  x = x.replace(/\^\{([^{}]*)\}|\^(\S)/g, (m, a, b) => { const v = a ?? b; return [...v].every((c) => SUP[c]) ? [...v].map((c) => SUP[c]).join('') : `^(${v})`; }).replace(/_\{([^{}]*)\}|_(\S)/g, (m, a, b) => { const v = a ?? b; return [...v].every((c) => SUB[c]) ? [...v].map((c) => SUB[c]).join('') : `_${v.length > 1 ? `(${v})` : v}`; });
  return x.replace(/[{}\u2060]/g, '').replace(/\s+/g, ' ').trim();
}

/** 行内 LaTeX → [{t, b, i, u, m, sup, sub}] */
function runs(s, ctx, st = {}) {
  const out = []; let buf = ''; const push = () => { if (buf) { out.push({ t: buf, ...st }); buf = ''; } };
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === '$') { let j = i + 1; while (j < s.length && s[j] !== '$') { if (s[j] === '\\') j++; j++; } push(); out.push({ t: mathText(s.slice(i + 1, j)), ...st, m: true }); i = j + 1; continue; }
    if (c === '{') { const [inner, end] = readBraces(s, i); push(); out.push(...runs(inner, ctx, st)); i = end; continue; }
    if (c === '}') { i++; continue; }
    if (c === '~') { buf += '\u00a0'; i++; continue; }
    if (c === '\n') { buf += ' '; i++; continue; }
    if (s.startsWith('---', i)) { buf += '—'; i += 3; continue; } if (s.startsWith('--', i)) { buf += '–'; i += 2; continue; }
    if (s.startsWith('``', i)) { buf += '“'; i += 2; continue; } if (s.startsWith("''", i)) { buf += '”'; i += 2; continue; }
    if (c !== '\\') { buf += c; i++; continue; }
    const m = s.slice(i).match(/^\\([A-Za-z]+)\*?|^\\([\s\S])/); if (!m) { i++; continue; }
    if (m[2] !== undefined) { const e = { '\\': '\n', ',': ' ', ';': ' ', ':': ' ', '!': '', ' ': ' ', '\n': ' ', '(': null, '[': null }[m[2]]; if (e === null) { const close = m[2] === '(' ? '\\)' : '\\]'; const j = s.indexOf(close, i + 2); push(); out.push({ t: mathText(s.slice(i + 2, j < 0 ? s.length : j)), ...st, m: true }); i = j < 0 ? s.length : j + 2; continue; } buf += e ?? m[2]; i += 2; continue; }
    const name = m[1]; i += m[0].length;
    const opt = () => { const mm = s.slice(i).match(/^\s*\[[^\]]*\]/); if (mm) { i += mm[0].length; return mm[0].trim().slice(1, -1); } return null; };
    const arg = () => { const mm = s.slice(i).match(/^\s*\{/); if (!mm) { const one = s.slice(i).match(/^\s*(\\[A-Za-z]+|\S)/); if (one) { i += one[0].length; return one[1]; } return ''; } const [inner, end] = readBraces(s, i + mm[0].length - 1); i = end; return inner; };
    const style = { textbf: { b: true }, mathbf: { b: true }, emph: { i: true }, textit: { i: true }, textsl: { i: true }, underline: { u: true }, textsuperscript: { sup: true }, textsubscript: { sub: true } }[name];
    if (style) { push(); out.push(...runs(arg(), ctx, { ...st, ...style })); continue; }
    if (['bf', 'bfseries'].includes(name)) { push(); st = { ...st, b: true }; continue; } if (['it', 'itshape', 'em', 'sl'].includes(name)) { push(); st = { ...st, i: true }; continue; }
    if (/cite/i.test(name)) { opt(); opt(); const keys = arg().split(',').map((k) => k.trim()).filter(Boolean); push(); out.push({ t: `[${keys.map((k) => ctx.cite(k)).join(', ')}]`, ...st }); continue; }
    if (/^(?:auto|c|C|fig|tab|sec)?ref$/.test(name) || name === 'eqref') { const k = arg(); const n = ctx.ref(k); buf += name === 'eqref' ? `(${n})` : /^(auto|c|C)ref$/.test(name) ? ctx.refName(k) : n; continue; }
    if (['label', 'index', 'hspace', 'vspace', 'includegraphics', 'bibliographystyle', 'bibliography', 'addbibresource', 'thanks', 'pagestyle', 'thispagestyle', 'setlength', 'graphicspath', 'input', 'include'].includes(name)) { opt(); arg(); if (name === 'setlength') arg(); continue; }
    if (name === 'url') { buf += arg(); continue; } if (name === 'href') { arg(); push(); out.push(...runs(arg(), ctx, st)); continue; }
    if (name === 'footnote') { push(); out.push({ t: ' (', ...st }, ...runs(arg(), ctx, st), { t: ')', ...st }); continue; }
    if (name === 'SI' || name === 'qty') { const a = arg(); const u = arg(); buf += `${a} ${mathText(u.replace(/\\per/g, '/').replace(/\\(\w+)/g, (q, w) => ({ hertz: 'Hz', decibel: 'dB', meter: 'm', second: 's', kilo: 'k', mega: 'M', giga: 'G', milli: 'm', micro: 'µ', nano: 'n', degree: '°', percent: '%', watt: 'W', volt: 'V' }[w] ?? w)))}`; continue; }
    if (['textcolor', 'colorbox'].includes(name)) { arg(); continue; } if (name === 'color') { arg(); continue; }
    if (GREEK[name] || SYM[name]) { buf += GREEK[name] || SYM[name]; continue; }
    if (s.slice(i).match(/^\s*\{/)) { push(); out.push(...runs(arg(), ctx, st)); continue; }
  }
  push(); return out.filter((r) => r.t);
}

const rPr = (r) => `<w:rPr>${r.m ? '<w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/>' : ''}${r.b ? '<w:b/>' : ''}${r.i || r.m ? '<w:i/>' : ''}${r.u ? '<w:u w:val="single"/>' : ''}${r.sup ? '<w:vertAlign w:val="superscript"/>' : r.sub ? '<w:vertAlign w:val="subscript"/>' : ''}</w:rPr>`;
const runXml = (r) => (r.img ? r.img : String(r.t).split('\n').map((p, k) => `${k ? '<w:r><w:br/></w:r>' : ''}${p.split('\t').map((q, j) => `${j ? '<w:r><w:tab/></w:r>' : ''}${q ? `<w:r>${rPr(r)}<w:t xml:space="preserve">${X(q)}</w:t></w:r>` : ''}`).join('')}`).join(''));
const P = (rs, style = '', ppr = '') => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${ppr}</w:pPr>${rs.map(runXml).join('')}</w:p>`;
const plain = (s) => [{ t: s }];

function tableXml(inner, ctx) {
  const tab = inner.match(/\\begin\{(tabular\*?|tabularx)\}(?:\{[^}]*\})?\s*\{/); if (!tab) return '';
  const start = readBraces(inner, tab.index + tab[0].length - 1)[1]; const end = inner.indexOf(`\\end{${tab[1]}}`, start); const body = inner.slice(start, end < 0 ? undefined : end).replace(/\\(?:hline|toprule|midrule|bottomrule|cline\{[^}]*\}|cmidrule(?:\([^)]*\))?\{[^}]*\})/g, '');
  const rows = body.split(/\\\\(?:\[[^\]]*\])?/).map((r) => r.trim()).filter(Boolean);
  const cells = (r) => { const out = []; let cur = ''; let depth = 0; for (let i = 0; i < r.length; i++) { const ch = r[i]; if (ch === '\\') { cur += ch + (r[i + 1] || ''); i++; continue; } if (ch === '{') depth++; if (ch === '}') depth--; if (ch === '&' && !depth) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out; };
  const tc = (c, first) => { let span = 1; const mc = c.trim().match(/^\\multicolumn\s*\{(\d+)\}\s*\{[^}]*\}\s*\{([\s\S]*)\}$/); if (mc) { span = Number(mc[1]); c = mc[2]; } return `<w:tc><w:tcPr>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}</w:tcPr>${P(runs(c.trim(), ctx).map((r) => (first ? { ...r, b: true } : r)), '', '<w:spacing w:before="20" w:after="20"/>')}</w:tc>`; };
  const border = '<w:top w:val="single" w:sz="8"/><w:bottom w:val="single" w:sz="8"/><w:insideH w:val="single" w:sz="2" w:color="BBBBBB"/>';
  return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:jc w:val="center"/><w:tblBorders>${border}</w:tblBorders><w:tblLook w:val="04A0"/></w:tblPr>${rows.map((r, k) => `<w:tr>${cells(r).map((c) => tc(c, k === 0)).join('')}</w:tr>`).join('')}</w:tbl>`;
}

const MATH = /^(equation|align|gather|multline|eqnarray|flalign|alignat)(\*?)$/;
/**
 * d: parse() 的结果；bibs: [{key, authors, title, venue, year, volume, number, pages, doi, raw}]；
 * image(float) → {data, ext:'png'|'jpeg', w, h} | null；zh: 用中文写“图”“表”
 */
export async function makeDocx({ d, bibs = [], image = async () => null, zh = false, authors = '' }) {
  const text = d.masked; const from = d.bodyFrom; const to = d.bodyTo; const media = [];
  // ---- 编号：图、表、公式、章节、引用 ----
  const labelNum = new Map(); const kindOf = new Map(); let fig = 0; let tab = 0; let eq = 0;
  const floats = [...d.floats].sort((a, b) => a.from - b.from); const floatNo = new Map();
  for (const f of floats) { const n = f.type === 'table' ? ++tab : f.type === 'figure' ? ++fig : 0; floatNo.set(f.from, n); if (f.label) { labelNum.set(f.label, String(n)); kindOf.set(f.label, f.type); } }
  for (const m of text.slice(from, to).matchAll(/\\begin\{(equation|align|gather|multline|eqnarray|flalign|alignat)\}([\s\S]*?)\\end\{\1\}/g)) { eq++; for (const l of m[2].matchAll(/\\label\{([^}]+)\}/g)) { labelNum.set(l[1], String(eq)); kindOf.set(l[1], 'eq'); } }
  for (const s of d.sections) { const near = text.slice(s.bodyFrom, s.bodyFrom + 160).match(/^\s*\\label\{([^}]+)\}/); if (near) { labelNum.set(near[1], s.num || ''); kindOf.set(near[1], 'sec'); } }
  const citeNo = new Map(); for (const c of d.cites) for (const k of c.keys) if (!citeNo.has(k)) citeNo.set(k, citeNo.size + 1);
  const ctx = { cite: (k) => citeNo.get(k) ?? '?', ref: (k) => labelNum.get(k) ?? '??', refName: (k) => { const n = labelNum.get(k) ?? '??'; const w = { figure: zh ? '图' : 'Fig.', table: zh ? '表' : 'Table', eq: zh ? '式' : 'Eq.', sec: zh ? '第' : 'Section' }[kindOf.get(k)] || ''; return zh && kindOf.get(k) === 'sec' ? `第 ${n} 节` : `${w}${zh ? ' ' : '\u00a0'}${n}`; } };

  const body = [];
  body.push(P(plain(d.title || ''), 'Title')); if (authors) body.push(P(plain(authors), 'Subtitle'));
  const paras = (s) => { for (const p of s.split(/\n\s*\n/)) { const x = p.replace(/\\(?:maketitle|centering|noindent|newpage|clearpage|appendix|tableofcontents|frontmatter|mainmatter|backmatter|IEEEpeerreviewmaketitle|IEEEPARstart)\b/g, '').trim(); if (!x) continue; const rs = runs(x, ctx); if (rs.some((r) => r.t.trim())) body.push(P(rs)); } };
  const re = /\\(part|chapter|section|subsection|subsubsection|paragraph)(\*?)\s*(?:\[[^\]]*\])?\s*\{|\\begin\{([A-Za-z]+\*?)\}|\\\[|\$\$/g; re.lastIndex = from; let pos = from; let m;
  const lv = { part: 1, chapter: 1, section: d.sections.some((s) => s.level === 0) ? 2 : 1, subsection: 2, subsubsection: 3, paragraph: 3 };
  const secAt = new Map(d.sections.map((s) => [s.from, s])); let eqWalk = 0;
  while ((m = re.exec(text)) && m.index < to) {
    paras(text.slice(pos, m.index));
    if (m[1]) { const [title, end] = readBraces(text, m.index + m[0].length - 1); const s = secAt.get(m.index); body.push(P(plain(`${s?.num ? s.num + ' ' : ''}${detex(title.replace(/\$([^$]*)\$/g, (q, a) => mathText(a)))}`), `Heading${Math.min(3, lv[m[1]])}`)); pos = re.lastIndex = end; continue; }
    if (m[0] === '\\[' || m[0] === '$$') { const close = m[0] === '\\[' ? '\\]' : '$$'; const e = text.indexOf(close, re.lastIndex); const inner = text.slice(re.lastIndex, e < 0 ? to : e); body.push(P([{ t: mathText(inner), m: true }], 'Equation')); pos = re.lastIndex = e < 0 ? to : e + close.length; continue; }
    const env = m[3]; const endTag = `\\end{${env}}`; const e = text.indexOf(endTag, re.lastIndex); const inner = text.slice(re.lastIndex, e < 0 ? to : e); pos = re.lastIndex = e < 0 ? to : e + endTag.length; const base = env.replace(/\*$/, '');
    if (base === 'abstract') { body.push(P(plain(zh ? '摘要' : 'Abstract'), 'Heading1')); paras(inner); continue; }
    if (['IEEEkeywords', 'keyword', 'keywords'].includes(base)) { body.push(P([{ t: zh ? '关键词：' : 'Keywords: ', b: true }, ...runs(inner.replace(/\\sep/g, ';'), ctx)])); continue; }
    if (MATH.test(env)) { const numbered = !MATH.exec(env)[2]; const n = numbered ? ++eqWalk : 0; body.push(P([{ t: `\t` }, { t: mathText(inner), m: true }, ...(numbered ? [{ t: `\t(${n})` }] : [])], 'Equation')); continue; }
    if (['itemize', 'enumerate', 'description'].includes(base)) { inner.split(/\\item\b/).slice(1).forEach((it, k) => { const lab = it.match(/^\s*\[([^\]]*)\]/); body.push(P([{ t: base === 'enumerate' ? `${k + 1}. ` : lab ? '' : '• ' }, ...(lab ? [{ t: lab[1] + ' ', b: true }] : []), ...runs(it.replace(/^\s*\[[^\]]*\]/, '').trim(), ctx)], 'ListParagraph')); }); continue; }
    if (['figure', 'table', 'wrapfigure'].includes(base)) {
      const f = d.floats.find((x) => x.from === m.index); const isTab = base === 'table'; const n = f ? floatNo.get(f.from) : '';
      const cap = inner.match(/\\caption\s*(?:\[[^\]]*\])?\s*\{/); const capRuns = cap ? runs(readBraces(inner, cap.index + cap[0].length - 1)[0], ctx) : [];
      const capP = P([{ t: `${isTab ? (zh ? '表' : 'Table') : (zh ? '图' : 'Fig.')} ${n}${zh ? '　' : '. '}`, b: true }, ...capRuns], 'Caption');
      if (isTab) { body.push(capP, tableXml(inner, ctx) || P(plain(zh ? '（表格内容请看 LaTeX 原稿）' : '(See the LaTeX source for this table.)'))); continue; }
      let pic = null; try { pic = f ? await image(f) : null; } catch { pic = null; }
      if (pic) { const id = media.length + 1; media.push({ name: `image${id}.${pic.ext === 'jpeg' ? 'jpeg' : 'png'}`, data: pic.data }); const W = 5486400; const k = Math.min(1, W / (pic.w * 9525)); const cx = Math.round(pic.w * 9525 * k); const cy = Math.round(pic.h * 9525 * k);
        body.push(P([{ img: `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Figure ${id}" descr="${X(f?.caption || '')}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="image${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rImg${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>` }], 'Figure'));
      } else body.push(P(plain(zh ? `［图 ${n}：图片文件没有找到或格式不支持］` : `[Figure ${n}: image file not found or not supported]`), 'Figure'));
      body.push(capP); continue;
    }
    if (['thebibliography', 'verbatim', 'lstlisting', 'algorithm', 'algorithmic', 'tikzpicture', 'filecontents'].includes(base)) { if (base !== 'thebibliography') body.push(P(plain(zh ? `［${base} 内容请看 LaTeX 原稿］` : `[${base}: see the LaTeX source]`))); continue; }
    paras(inner);
  }
  paras(text.slice(pos, to));
  // ---- 参考文献 ----
  if (citeNo.size) {
    body.push(P(plain(zh ? '参考文献' : 'References'), 'Heading1')); const by = new Map(bibs.map((b) => [b.key, b]));
    for (const [k, n] of citeNo) { const b = by.get(k); const au = (b?.authors || []).map((a) => `${a.given ? a.given.split(/[\s-]+/).map((g) => g[0] + '.').join(' ') + ' ' : ''}${a.family}`); const line = !b ? `${k}${zh ? '（.bib 里没有这一条）' : ' (not in the .bib)'}` : b.type === 'bibitem' ? b.raw : `${au.length > 3 ? au[0] + ' et al.' : au.join(', ')}, “${b.title},” ${[b.venue, b.volume && `vol. ${b.volume}`, b.number && `no. ${b.number}`, b.pages && `pp. ${b.pages}`, b.year].filter(Boolean).join(', ')}.${b.doi ? ` doi: ${b.doi}` : ''}`; body.push(P([{ t: `[${n}]\t` }, { t: line }], 'Bibliography')); }
  }
  const NSS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';
  const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const docXml = `${HEAD}<w:document ${NSS}><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const font = zh ? '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="SimSun" w:cs="Times New Roman"/>' : '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="SimSun" w:cs="Times New Roman"/>';
  const st = (id, name, ppr, rpr, extra = '') => `<w:style w:type="paragraph" w:styleId="${id}"${id === 'Normal' ? ' w:default="1"' : ''}><w:name w:val="${name}"/>${id !== 'Normal' ? '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>' : ''}${extra}<w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
  const stylesXml = `${HEAD}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr>${font}<w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US" w:eastAsia="zh-CN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="300" w:lineRule="auto"/><w:jc w:val="both"/></w:pPr></w:pPrDefault></w:docDefaults>${
    st('Normal', 'Normal', '', '')}${st('Title', 'Title', '<w:jc w:val="center"/><w:spacing w:before="240" w:after="240"/>', '<w:b/><w:sz w:val="34"/>')}${st('Subtitle', 'Subtitle', '<w:jc w:val="center"/><w:spacing w:after="360"/>', '<w:sz w:val="22"/>')}${
    st('Heading1', 'heading 1', '<w:keepNext/><w:spacing w:before="320" w:after="120"/><w:jc w:val="left"/><w:outlineLvl w:val="0"/>', '<w:b/><w:sz w:val="28"/>', '<w:uiPriority w:val="9"/><w:qFormat/>')}${st('Heading2', 'heading 2', '<w:keepNext/><w:spacing w:before="240" w:after="100"/><w:jc w:val="left"/><w:outlineLvl w:val="1"/>', '<w:b/><w:sz w:val="24"/>', '<w:uiPriority w:val="9"/><w:qFormat/>')}${st('Heading3', 'heading 3', '<w:keepNext/><w:spacing w:before="200" w:after="80"/><w:jc w:val="left"/><w:outlineLvl w:val="2"/>', '<w:b/><w:i/><w:sz w:val="22"/>', '<w:uiPriority w:val="9"/><w:qFormat/>')}${
    st('Caption', 'caption', '<w:jc w:val="center"/><w:spacing w:after="240"/>', '<w:sz w:val="20"/>')}${st('Figure', 'Figure', '<w:keepNext/><w:jc w:val="center"/><w:spacing w:before="120" w:after="60"/>', '')}${st('Equation', 'Equation', '<w:tabs><w:tab w:val="center" w:pos="4513"/><w:tab w:val="right" w:pos="9026"/></w:tabs><w:jc w:val="center"/>', '')}${st('ListParagraph', 'List Paragraph', '<w:ind w:left="420" w:hanging="300"/><w:spacing w:after="60"/>', '')}${st('Bibliography', 'Bibliography', '<w:ind w:left="480" w:hanging="480"/><w:jc w:val="left"/><w:spacing w:after="60"/>', '<w:sz w:val="20"/>')}<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`;
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const files = [
    { name: '[Content_Types].xml', data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>` },
    { name: '_rels/.rels', data: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>` },
    { name: 'word/_rels/document.xml.rels', data: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rStyles" Type="${REL}/styles" Target="styles.xml"/>${media.map((x, k) => `<Relationship Id="rImg${k + 1}" Type="${REL}/image" Target="media/${x.name}"/>`).join('')}</Relationships>` },
    { name: 'word/document.xml', data: docXml }, { name: 'word/styles.xml', data: stylesXml },
    ...media.map((x) => ({ name: `word/media/${x.name}`, data: x.data })),
  ];
  return makeZip(files, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
}
