// LaTeX 解析。所有步骤都保持字符位置不变，这样任何结果都能跳回原文。
// LaTeX parsing. Every step preserves offsets, so any finding can jump back to the source.

import { dirName } from './core.js';

/** 一行里第一个没被转义的 % */
export function commentStart(line) {
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') { i++; continue; }
    if (line[i] === '%') return i;
  }
  return -1;
}
/** 把注释换成等长空格，位置不变 */
export function maskComments(s) {
  if (!s.includes('%')) return s;
  return s.split('\n').map((l) => { const k = commentStart(l); return k < 0 ? l : l.slice(0, k) + ' '.repeat(l.length - k); }).join('\n');
}
/** 去掉注释（给 AI 看的文本） */
export function stripComments(s) {
  return s.split('\n').map((l) => { const k = commentStart(l); return k < 0 ? l : k === 0 || !l.slice(0, k).trim() ? null : l.slice(0, k); })
    .filter((l) => l !== null).join('\n');
}
/** 从左花括号位置读到配对的右括号，返回 [内容, 结束位置] */
export function readBraces(s, open) {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') { i++; continue; }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return [s.slice(open + 1, i), i + 1];
  }
  return [s.slice(open + 1), s.length];
}

export function normPath(p) {
  const out = [];
  for (const part of p.replace(/\\/g, '/').split('/')) { if (part === '..') out.pop(); else if (part && part !== '.') out.push(part); }
  return out.join('/');
}
/** files: Map(path -> text)。按 \input 展开成一整篇，并记录每一段来自哪个文件 */
export function flatten(files, main) {
  const pieces = []; let text = ''; const missing = [];
  const root = dirName(main);
  const emitPiece = (file, from, s) => { if (s) { pieces.push({ file, from, to: from + s.length, at: text.length }); text += s; } };
  const find = (target, cur) => {
    for (const base of [root, dirName(cur)]) for (const suf of ['', '.tex']) {
      const p = normPath((base ? base + '/' : '') + target.trim() + suf); if (files.has(p)) return p;
    }
    return null;
  };
  const walk = (path, stack) => {
    const raw = files.get(path) ?? ''; const masked = maskComments(raw);
    const re = /\\(?:input|include|subfile)\s*\{([^}]+)\}/g; let last = 0; let m;
    while ((m = re.exec(masked))) {
      const hit = find(m[1], path);
      if (!hit || stack.includes(hit)) { if (!hit) missing.push(m[1]); continue; }
      emitPiece(path, last, raw.slice(last, m.index));
      walk(hit, [...stack, hit]);
      last = m.index + m[0].length;
    }
    emitPiece(path, last, raw.slice(last));
  };
  walk(main, [main]);
  return { text, pieces, missing };
}
export function toFile(flat, pos) {
  const p = flat.pieces.findLast((x) => x.at <= pos) || flat.pieces[0];
  return p ? { file: p.file, pos: Math.min(p.from + (pos - p.at), p.to) } : null;
}
export function toDoc(flat, file, pos) {
  const p = flat.pieces.find((x) => x.file === file && pos >= x.from && pos <= x.to);
  return p ? p.at + (pos - p.from) : -1;
}

const MATH_ENV = 'equation|align|alignat|gather|multline|eqnarray|displaymath|flalign';
const FLOAT_ENV = 'figure|table|algorithm|algorithm2e|algorithmic|tabular|tabularx|longtable|wrapfigure|tikzpicture|lstlisting|verbatim|minted|thebibliography|IEEEbiography|IEEEbiographynophoto|IEEEkeywords|keywords|keyword|CCSXML|nomenclature|titlepage|filecontents';

/** 去掉 LaTeX 命令，留下可读文字 */
export function detex(s) {
  return s
    .replace(new RegExp(`\\\\begin\\{(${MATH_ENV})\\*?\\}[\\s\\S]*?\\\\end\\{\\1\\*?\\}`, 'g'), ' [eq] ')
    .replace(/\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]/g, ' [eq] ')
    .replace(/\\\([\s\S]*?\\\)|\$(?:\\.|[^$\\])*\$/g, ' x ')
    .replace(/\\(?:label|[vh]space|includegraphics|bibliographystyle|bibliography|setlength|addtolength|renewcommand|newcommand|input|include|pagestyle|thispagestyle)\*?(?:\[[^\]]*\])?(?:\{[^{}]*\})+/g, ' ')
    .replace(/\s*\\[A-Za-z]*cite[A-Za-z]*\*?(?:\[[^\]]*\])*\s*\{[^}]*\}/g, '')
    .replace(/\\(?:eq|auto|c|C|page|name)?ref\*?\{[^}]*\}/g, '1')
    .replace(/\\(?:begin|end)\{[^}]*\}(?:\[[^\]]*\])?/g, ' ')
    .replace(/\\color\{[^}]*\}|\\textcolor\{[^}]*\}/g, ' ')
    .replace(/\\[a-zA-Z]+\*?(?:\[[^\]]*\])?/g, ' ')
    .replace(/\\([%&_#$])/g, '$1').replace(/\\./g, ' ')
    .replace(/[{}~]/g, ' ').replace(/``|''/g, '"').replace(/\s+([.,;:)])/g, '$1').replace(/\s+/g, ' ').trim();
}
export function countWords(plain) {
  const cjk = (plain.match(/[\u3400-\u9fff]/g) || []).length;
  const en = (plain.replace(/[\u3400-\u9fff]/g, ' ').match(/[A-Za-z0-9][A-Za-z0-9'’.-]*/g) || []).length;
  return en + cjk;
}
export const isMostlyCJK = (s) => (s.match(/[\u3400-\u9fff]/g) || []).length > s.length * 0.15;

const ABBR = /(?:\b(?:e\.g|i\.e|et al|etc|vs|cf|Fig|Figs|Eq|Eqs|Sec|Secs|Ref|Refs|Tab|No|Dr|Prof|approx|resp|St|Mr|Ms|w\.r\.t)|\b[A-Z])\.$/;
/** 把一段切成句子，from/to 是相对传入文本的位置 */
export function sentences(s) {
  const out = []; let start = 0;
  const push = (end) => {
    const raw = s.slice(start, end); const lead = raw.length - raw.trimStart().length; const body = raw.trim();
    if (body && /[A-Za-z\u3400-\u9fff]/.test(body)) out.push({ from: start + lead, to: start + lead + body.length, text: body });
    start = end;
  };
  const re = /[.!?](?:['”’)}\]]|'')*(?=\s|$)|[。！？](?:[”’）])*/g; let m;
  while ((m = re.exec(s))) {
    const end = m.index + m[0].length;
    if (m[0][0] === '.') {
      if (ABBR.test(s.slice(Math.max(0, m.index - 12), m.index + 1))) continue;
      const next = s.slice(end).match(/^\s*(\S)/);
      if (next && /[a-z,;]/.test(next[1])) continue;
      const before = s.slice(start, m.index); // 不在行内公式中间断句
      if ((before.match(/(?<!\\)\$/g) || []).length % 2) continue;
    }
    push(end);
  }
  push(s.length);
  return out;
}

const LEVELS = { part: 0, chapter: 0, section: 1, subsection: 2, subsubsection: 3, paragraph: 4 };
const slug = (s) => detex(s).toLowerCase().replace(/[^a-z0-9\u3400-\u9fff]+/g, '-').replace(/^-|-$/g, '') || 'sec';

export function parse(flat, { markdown = false } = {}) {
  const raw = flat.text; const masked = markdown ? raw.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' ')) : maskComments(raw);
  const d = { raw, masked, flat, title: '', sections: [], paras: [], cites: [], labels: [], refs: [], floats: [], bibFiles: [], bibitems: [] };
  let bodyFrom = 0; let bodyTo = raw.length;
  if (!markdown) {
    const b = masked.indexOf('\\begin{document}'); if (b >= 0) bodyFrom = b + 16;
    const e = masked.indexOf('\\end{document}'); if (e >= 0) bodyTo = e;
    const ti = masked.match(/\\title\s*(?:\[[^\]]*\])?\s*\{/);
    if (ti) d.title = detex(readBraces(masked, ti.index + ti[0].length - 1)[0].replace(/\\\\/g, ' ').replace(/\\thanks\s*\{[\s\S]*?\}/g, ''));
  }
  d.bodyFrom = bodyFrom; d.bodyTo = bodyTo;

  // ---- 章节 ----
  const heads = [];
  if (markdown) {
    for (const m of masked.matchAll(/^(#{1,6})\s+(.+)$/gm)) {
      if (m[1].length === 1 && !d.title) { d.title = m[2].trim(); continue; }
      const title = m[2].replace(/\s*\{#[^}]*\}\s*$/, '').trim(); heads.push({ level: Math.max(1, m[1].length - 1), title, abstract: /^(abstract|摘要)$/i.test(title), from: m.index, bodyFrom: m.index + m[0].length });
    }
  } else {
    const abs = masked.match(/\\begin\{abstract\}/);
    if (abs) { const end = masked.indexOf('\\end{abstract}', abs.index); heads.push({ level: 1, title: 'Abstract', abstract: true, from: abs.index, bodyFrom: abs.index + abs[0].length, hardTo: end < 0 ? undefined : end }); }
    const re = /\\(part|chapter|section|subsection|subsubsection|paragraph)(\*?)\s*(?:\[[^\]]*\])?\s*\{/g; let m;
    while ((m = re.exec(masked))) {
      if (m.index < bodyFrom || m.index > bodyTo) continue;
      const [title, end] = readBraces(masked, m.index + m[0].length - 1);
      heads.push({ level: LEVELS[m[1]], star: !!m[2], title: detex(title.replace(/\$/g, '')) || title, from: m.index, bodyFrom: end });
    }
    const ap = masked.search(/\\appendix\b/); if (ap >= 0) d.appendixAt = ap;
    heads.sort((a, b) => a.from - b.from);
  }
  const nums = [0, 0, 0, 0, 0]; const used = new Map();
  heads.forEach((x, i) => {
    if (!x.star && !x.abstract) { nums[x.level]++; for (let k = x.level + 1; k < 5; k++) nums[k] = 0; x.num = nums.slice(nums[0] ? 0 : 1, x.level + 1).join('.'); } else x.num = '';
    x.to = Math.min(x.hardTo ?? Infinity, heads[i + 1]?.from ?? bodyTo);
    x.deepTo = heads.slice(i + 1).find((y) => y.level <= x.level)?.from ?? bodyTo;
    if (x.abstract) x.deepTo = x.to;
    const s = slug(x.title); const n = (used.get(s) || 0) + 1; used.set(s, n);
    x.key = n > 1 ? `${s}-${n}` : s; x.index = i; delete x.hardTo;
  });
  d.sections = heads;

  // ---- 段落 ----
  const blocks = heads.length ? heads.map((x) => [x.bodyFrom, x.to, x]) : [[bodyFrom, bodyTo, null]];
  const floatRe = new RegExp(`\\\\begin\\{(${FLOAT_ENV})\\*?\\}`); let n = 0;
  for (const [a, b, sec] of blocks) {
    let pos = a; let cur = null; let skip = null;
    const close = () => {
      if (cur) {
        const text = raw.slice(cur[0], cur[1]); const plain = markdown ? masked.slice(cur[0], cur[1]).replace(/\[@([^\]]+)\]/g, '').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim() : detex(masked.slice(cur[0], cur[1]));
        if ((plain.match(/[A-Za-z\u3400-\u9fff]/g) || []).length >= 12) d.paras.push({ n: ++n, from: cur[0], to: cur[1], text, plain, sec: sec ? sec.index : -1, words: countWords(plain) });
      }
      cur = null;
    };
    for (const line of raw.slice(a, b).split('\n')) {
      const ml = masked.slice(pos, pos + line.length);
      if (skip) { if (ml.includes(`\\end{${skip}`)) skip = null; }
      else if (!line.trim()) close();
      else {
        const f = markdown ? null : ml.match(floatRe);
        if (f) { close(); const tail = ml.slice(f.index); if (!new RegExp(`\\\\end\\{${f[1]}`).test(tail)) skip = f[1]; }
        else if (!cur && /^\s*\\label\s*\{[^}]*\}\s*$/.test(ml)) { /* 标题后单独一行的 \label 不算正文 */ }
        else if (ml.trim() && !(markdown && /^\s*!\[/.test(ml))) { const s = pos + (ml.length - ml.trimStart().length); const e = pos + ml.trimEnd().length; cur = cur ? [cur[0], e] : [s, e]; }
      }
      pos += line.length + 1;
    }
    close();
  }

  if (!markdown) {
    for (const m of masked.matchAll(/\\([A-Za-z]*cite[A-Za-z]*)\*?\s*(?:\[[^\]]*\])*\s*\{([^}]+)\}/g)) {
      if (/newcommand|citestyle|setcite/.test(m[1])) continue;
      d.cites.push({ cmd: m[1], keys: m[2].split(',').map((x) => x.trim()).filter(Boolean), from: m.index, to: m.index + m[0].length });
    }
    for (const m of masked.matchAll(/\\label\s*\{([^}]+)\}/g)) d.labels.push({ key: m[1].trim(), from: m.index });
    for (const m of masked.matchAll(/\\(?:eq|auto|c|C|page|name|v|sub|fig|tab|sec)?ref\*?\s*\{([^}]+)\}/g)) for (const k of m[1].split(',')) d.refs.push({ key: k.trim(), from: m.index });
    for (const m of masked.matchAll(/\\begin\{(figure|table|algorithm|wrapfigure)(\*?)\}/g)) {
      const endTag = `\\end{${m[1]}${m[2]}}`; const e = masked.indexOf(endTag, m.index); const to = e < 0 ? m.index : e + endTag.length;
      const inner = masked.slice(m.index, to); const c = inner.match(/\\caption\s*(?:\[[^\]]*\])?\s*\{/);
      d.floats.push({
        type: m[1] === 'wrapfigure' ? 'figure' : m[1], from: m.index, to,
        caption: c ? detex(readBraces(inner, c.index + c[0].length - 1)[0]) : '',
        label: (inner.match(/\\label\s*\{([^}]+)\}/) || [])[1] || '',
        images: [...inner.matchAll(/\\includegraphics\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}/g)].map((x) => x[1].trim()),
      });
    }
    for (const m of masked.matchAll(/\\(?:bibliography|addbibresource)\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}/g)) d.bibFiles.push(...m[1].split(',').map((x) => x.trim()));
    const items = [...masked.matchAll(/\\bibitem\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}/g)];
    items.forEach((m, i) => {
      const end = Math.min(items[i + 1]?.index ?? Infinity, (masked.indexOf('\\end{thebibliography}', m.index) + 1 || Infinity) - 1);
      d.bibitems.push({ key: m[1].trim(), from: m.index, text: detex(masked.slice(m.index + m[0].length, Number.isFinite(end) ? end : undefined).replace(/\\newblock/g, ' ')) });
    });
    const gp = masked.match(/\\graphicspath\s*\{((?:\s*\{[^}]*\})+)\s*\}/); d.graphicsPath = gp ? [...gp[1].matchAll(/\{([^}]*)\}/g)].map((x) => x[1]) : [];
  }
  if (markdown) {
    for (const m of masked.matchAll(/\[(@[^\]]+)\]/g)) d.cites.push({ cmd: 'pandoc', keys: m[1].split(/[;,]/).map((x) => x.trim().replace(/^@/, '')).filter(Boolean), from: m.index, to: m.index + m[0].length });
    for (const m of masked.matchAll(/\\([A-Za-z]*cite[A-Za-z]*)\*?\s*(?:\[[^\]]*\])*\s*\{([^}]+)\}/g)) d.cites.push({ cmd: m[1], keys: m[2].split(',').map((x) => x.trim()).filter(Boolean), from: m.index, to: m.index + m[0].length });
    for (const m of masked.matchAll(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)(?:\{#([^}\s]+)[^}]*\})?/g)) d.floats.push({ type: 'figure', from: m.index, to: m.index + m[0].length, caption: m[1], label: m[3] || '', images: [m[2]] });
    d.graphicsPath = [];
  }
  d.words = d.paras.reduce((a, p) => a + p.words, 0);
  return d;
}

/** 章节自身正文；deep=true 时含下级小节 */
export function sectionParas(d, sec, deep = true) {
  return d.paras.filter((p) => p.from >= sec.bodyFrom && p.to <= (deep ? sec.deepTo : sec.to));
}
export function sectionAt(d, pos) { return d.sections.findLast((s) => s.from <= pos) || null; }
export function lineOf(text, pos) { let n = 1; for (let i = text.indexOf('\n'); i >= 0 && i < pos; i = text.indexOf('\n', i + 1)) n++; return n; }

// ---------- 导师 / 合作者批注 ----------
const cleanNote = (s) => {
  let x = s.replace(/^\s*%+\s?/gm, '').replace(/\{?\s*\\color\{[^}]*\}/g, '').replace(/\\textcolor\{[^}]*\}/g, '')
    .replace(/\\(?:bf|it|hl|textbf|textit|emph|todo)\b/g, '').replace(/``|''/g, '"').replace(/\s+/g, ' ').trim();
  const bal = (o, c) => { while ((x.split(c).length) > (x.split(o).length) && x.endsWith(c)) x = x.slice(0, -1).trim(); };
  bal('{', '}'); x = x.replace(/^\[\s*/, (m) => (x.includes(']') && x.endsWith(']') ? '' : m)); if (!x.includes('[')) bal('[', ']');
  bal('{', '}');
  return x.replace(/^\{\s*/, '').replace(/(?<![A-Za-z\]])\{([^{}]*)\}/g, '$1').trim();
};
const WHO = /^\[?\s*([A-Z][A-Za-z]{1,14}|[\u4e00-\u9fa5]{1,4}老师|导师)\s*[:：]\s*/;
const TODO = /^(?:TODO|FIXME|XXX|待办|待改)\s*(?:\([^)]*\))?\s*[:：]?\s*/i;
const NOT_WHO = /^(Note|Figure|Table|Remark|Theorem|Section|Step|Input|Output|Source|Please|Abstract|Keywords|Example|Response)$/i;

export function findComments(text) {
  const out = []; const lines = text.split('\n'); const starts = []; let acc = 0;
  for (const l of lines) { starts.push(acc); acc += l.length + 1; }
  const macros = new Map(); // \newcommand{\ab}[1]{{\color{cyan}[Ann: #1]}}
  for (const m of text.matchAll(/\\(?:re)?newcommand\s*\{?\\([A-Za-z]+)\}?\s*\[1\]\s*\{/g)) {
    const [body] = readBraces(text, m.index + m[0].length - 1);
    if (/\\(?:text)?color/.test(body) && /#1/.test(body)) {
      const who = (body.replace(/\\[a-z]+(\{[^}]*\})?/gi, ' ').match(/([A-Za-z\u4e00-\u9fa5]+)\s*:\s*#1/) || [])[1] || m[1];
      if (!/response|reply/i.test(m[1] + who)) macros.set(m[1], who);
    }
  }
  const pushNote = (from, to, rawNote, whoHint, color) => {
    let body = cleanNote(rawNote); if (whoHint === 'TODO') body = body.replace(TODO, ''); let who = whoHint || '';
    const w = body.match(WHO); if (w && !NOT_WHO.test(w[1])) { who = w[1]; body = body.slice(w[0].length); }
    if (body.replace(/[^A-Za-z\u3400-\u9fff]/g, '').length < 4) return;
    out.push({ from, to, who, text: body.trim(), color: color || '' });
  };
  // 1) 注释里的批注（可以跨多行 %）
  for (let i = 0; i < lines.length; i++) {
    const k = commentStart(lines[i]); if (k < 0) continue; // 也读写在正文行末的批注
    const s = lines[i].slice(k).replace(/^%+\s*/, ''); const color = (s.match(/\\(?:text)?color\{([^}]*)\}/) || [])[1];
    const named = s.match(WHO); const todo = TODO.test(s);
    const isColor = color && /^\s*\{?\s*\\(?:text)?color/.test(s) && s.replace(/\\[a-z]+(\{[^}]*\})?/gi, '').trim().length > 8;
    if (!(isColor || (named && !NOT_WHO.test(named[1])) || todo || /^\\todo\b/.test(s))) continue;
    let j = i; const depth = (x) => (x.match(/(?<!\\)\{/g) || []).length - (x.match(/(?<!\\)\}/g) || []).length;
    let open = depth(s); let block = lines[i].slice(k);
    // 花括号没闭合，就继续读后面连续的注释行
    while (open > 0 && j + 1 < lines.length && /^\s*%/.test(lines[j + 1])) {
      const nx = lines[j + 1].replace(/^\s*%+\s*/, ''); if (/^\{?\s*\\(?:text)?color\{/.test(nx) || /^\\(?:begin|end|section|subsection|includegraphics)/.test(nx)) break;
      j++; open += depth(nx); block += '\n' + lines[j];
    }
    if (!color) while (j + 1 < lines.length && /^\s*%+\s*[^\s\\%\-=]/.test(lines[j + 1])) { // 没用颜色的批注：接着读下面成句的注释行
      const nx = lines[j + 1].replace(/^\s*%+\s*/, ''); if (WHO.test(nx) || TODO.test(nx)) break; j++; block += '\n' + lines[j];
    }
    pushNote(starts[i] + k, starts[j] + lines[j].length, block, todo && !named ? 'TODO' : '', color);
    i = j;
  }
  // 2) 正文里用宏写的批注，以及 \todo{}
  const masked = maskComments(text);
  for (const [name, who] of [...macros, ['todo', '']]) {
    for (const m of masked.matchAll(new RegExp(`\\\\${name}\\s*(?:\\[[^\\]]*\\])?\\{`, 'g'))) {
      const before = masked.slice(Math.max(0, m.index - 24), m.index); if (/newcommand\s*\{?\s*$/.test(before)) continue;
      const [body, end] = readBraces(masked, m.index + m[0].length - 1); pushNote(m.index, end, body, who);
    }
  }
  // 3) 正文里 {\color{red} Bob: ...}
  for (const m of masked.matchAll(/\{\s*\\color\{([^}]*)\}/g)) {
    const [body, end] = readBraces(masked, m.index); const inner = body.replace(/^\s*\\color\{[^}]*\}\s*/, '');
    const w = inner.match(WHO); if (w && !NOT_WHO.test(w[1]) && !/#1/.test(body)) pushNote(m.index, end, inner, '', m[1]);
  }
  return out.sort((a, b) => a.from - b.from);
}

/** 稿子里还没补的占位 */
export function findGaps(d) {
  const out = []; const re = /\[TO ADD:[^\]]*\]|【待补[^】]*】|\\todo\s*\{[^}]*\}|\[CITE[^\]]*\]|\bTODO\b[^\n]{0,60}|\?\?\?/g; let m;
  while ((m = re.exec(d.masked))) if (m.index >= d.bodyFrom && m.index <= d.bodyTo) out.push({ from: m.index, to: m.index + m[0].length, text: m[0] });
  return out;
}
