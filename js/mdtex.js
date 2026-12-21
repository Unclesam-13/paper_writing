// Markdown 稿 → LaTeX。支持标题、摘要、强调、公式、[@key] 引用、列表、图、表、注释
// Markdown draft → LaTeX: headings, abstract, emphasis, math, [@key] citations, lists, figures, pipe tables, comments

import { makePaper } from './templates.js';

const SPECIAL = /([&%#_])/g;
/** 行内：先把公式、命令、引用保护起来，再转义和换强调 */
export function inlineTex(s) {
  const keep = []; const K = (x) => `\u0000${keep.push(x) - 1}\u0000`;
  s = s.replace(/\$\$[\s\S]*?\$\$|\$(?:\\.|[^$\\\n])+\$|\\\([\s\S]*?\\\)/g, K)
    .replace(/`([^`]+)`/g, (m, x) => K(`\\texttt{${x.replace(SPECIAL, '\\$1')}}`))
    .replace(/\[(@[^\]]+)\]/g, (m, x) => K(`\\cite{${x.split(/[;,]/).map((k) => k.trim().replace(/^@/, '')).filter(Boolean).join(',')}}`))
    .replace(/@((?:fig|tab|sec|eq):[\w:-]+)/g, (m, x) => K(`\\ref{${x}}`))
    .replace(/\\[A-Za-z]+\*?(?:\[[^\]]*\])?(?:\{[^{}]*\})*/g, K)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (m, a, u) => `${a} (${K(`\\url{${u}}`)})`)
    .replace(SPECIAL, '\\$1')
    .replace(/\*\*([^*\n]+)\*\*/g, '\\textbf{$1}').replace(/(^|[^*\\])\*([^*\s][^*\n]*?)\*/g, '$1\\emph{$2}')
    .replace(/"([^"\n]+)"/g, '``$1\'\'');
  for (let i = 0; i < 5 && s.includes('\u0000'); i++) s = s.replace(/\u0000(\d+)\u0000/g, (m, n) => keep[Number(n)]);
  return s;
}
const labelOf = (s) => { const m = s.match(/\s*\{#([^}\s]+)[^}]*\}\s*$/); return m ? [s.slice(0, m.index), m[1]] : [s, '']; };
function table(rows, cap, lab) {
  const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((x) => inlineTex(x.trim()));
  const head = cells(rows[0]); const body = rows.slice(2).map(cells); const n = head.length;
  return ['\\begin{table}[t]', '\\centering', cap ? `\\caption{${inlineTex(cap)}}` : null, lab ? `\\label{${lab}}` : null, `\\begin{tabular}{${'l'.repeat(n)}}`, '\\toprule', head.join(' & ') + ' \\\\', '\\midrule', ...body.map((r) => r.concat(Array(Math.max(0, n - r.length)).fill('')).slice(0, n).join(' & ') + ' \\\\'), '\\bottomrule', '\\end{tabular}', '\\end{table}'].filter((x) => x !== null).join('\n');
}
/** 把 Markdown 正文转成 LaTeX 正文（不含导言区）。返回 { title, abstract, body } */
export function mdBody(md, { book = false } = {}) {
  const L = md.replace(/\r\n?/g, '\n').split('\n'); const out = []; let title = ''; let abs = null; let para = []; let list = null; let i = 0; let target = out;
  const cmd = book ? ['chapter', 'section', 'subsection', 'subsubsection'] : ['section', 'subsection', 'subsubsection', 'paragraph'];
  const flush = () => { if (para.length) { target.push(inlineTex(para.join('\n')), ''); para = []; } if (list) { target.push(`\\begin{${list.env}}`, ...list.items.map((x) => `  \\item ${inlineTex(x)}`), `\\end{${list.env}}`, ''); list = null; } };
  while (i < L.length) {
    const l = L[i];
    let m;
    if ((m = l.match(/^(#{1,6})\s+(.+)$/))) {
      flush(); const [txt, lab] = labelOf(m[2].trim());
      if (m[1].length === 1 && !title) title = txt;
      else if (/^(abstract|摘要)$/i.test(txt)) { abs = []; target = abs; }
      else { target = out; out.push(`\\${cmd[Math.min(3, m[1].length - 2)] || 'section'}{${inlineTex(txt)}}${lab ? `\\label{${lab}}` : ''}`, ''); }
      i++; continue;
    }
    if (/^\s*<!--/.test(l)) { flush(); let s = l; while (!s.includes('-->') && i + 1 < L.length) s += '\n' + L[++i]; target.push(...s.replace(/^\s*<!--\s?|\s?-->\s*$/g, '').split('\n').map((x) => `% ${x}`)); i++; continue; }
    if (/^\s*\$\$/.test(l)) { flush(); let s = l.replace(/^\s*\$\$/, ''); let tail = ''; if (s.includes('$$')) { [s, tail] = s.split('$$'); } else { while (i + 1 < L.length && !L[i + 1].includes('$$')) s += '\n' + L[++i]; if (i + 1 < L.length) { i++; s += '\n' + L[i].split('$$')[0]; tail = L[i].split('$$')[1] || ''; } } const lab = (tail.match(/\{#([^}\s]+)/) || [])[1]; target.push('\\begin{equation}', s.trim(), lab ? `\\label{${lab}}` : null, '\\end{equation}', ''); i++; continue; }
    if (/^\s*```/.test(l)) { flush(); const buf = []; while (i + 1 < L.length && !/^\s*```/.test(L[i + 1])) buf.push(L[++i]); i += 2; target.push('\\begin{verbatim}', ...buf, '\\end{verbatim}', ''); continue; }
    if ((m = l.match(/^\s*!\[([^\]]*)\]\(([^)\s]+)[^)]*\)(.*)$/))) { flush(); const lab = (m[3].match(/\{#([^}\s]+)/) || [])[1]; target.push('\\begin{figure}[t]', '\\centering', `\\includegraphics[width=\\linewidth]{${m[2]}}`, m[1] ? `\\caption{${inlineTex(m[1])}}` : null, lab ? `\\label{${lab}}` : null, '\\end{figure}', ''); i++; continue; }
    if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|?\s*:?-{2,}/.test(L[i + 1] || '')) {
      flush(); const rows = []; while (i < L.length && /^\s*\|/.test(L[i])) rows.push(L[i++]); let cap = ''; let lab = '';
      let j = i; while (j < L.length && !L[j].trim() && j - i < 2) j++; const c = (L[j] || '').match(/^\s*(?:Table|表)\s*[:：]\s*(.+)$/); if (c) { [cap, lab] = labelOf(c[1]); i = j + 1; }
      target.push(table(rows, cap, lab), ''); continue;
    }
    if ((m = l.match(/^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/))) { if (para.length) { target.push(inlineTex(para.join('\n')), ''); para = []; } const env = m[1] ? 'itemize' : 'enumerate'; if (!list || list.env !== env) { flush(); list = { env, items: [] }; } list.items.push(m[3]); i++; continue; }
    if (list && /^\s{2,}\S/.test(l)) { list.items[list.items.length - 1] += ' ' + l.trim(); i++; continue; }
    if ((m = l.match(/^\s*>\s?(.*)$/))) { flush(); const buf = [m[1]]; while (i + 1 < L.length && /^\s*>/.test(L[i + 1])) buf.push(L[++i].replace(/^\s*>\s?/, '')); target.push('\\begin{quote}', inlineTex(buf.join('\n')), '\\end{quote}', ''); i++; continue; }
    if (!l.trim()) { flush(); i++; continue; }
    if (list) flush(); para.push(l); i++;
  }
  flush();
  const tidy = (xs) => xs.filter((x) => x !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { title, abstract: abs ? tidy(abs) : '', body: tidy(out) };
}
/** 整篇：用新建时选的模板包起来 */
export function mdToTex(md, { tplId = 'article', authors = [], keywords = '' } = {}) {
  const book = tplId === 'cn-thesis'; const r = mdBody(md, { book }); const au = authors.length ? authors : (md.match(/<!--\s*(?:作者|Authors)\s*[:：]\s*([^>]*?)\s*-->/) || [])[1]?.split(/[;；]/).map((x) => x.trim()).filter(Boolean) || [];
  const [shell] = makePaper({ tplId, title: r.title, authors: au, secs: [], abstract: r.abstract, keywords });
  const at = shell.text.search(/\n(?:% 中文参考文献[^\n]*\n)?\\bibliographystyle/); const pos = at < 0 ? shell.text.lastIndexOf('\\end{document}') : at;
  return shell.text.slice(0, pos) + r.body + '\n' + shell.text.slice(pos);
}
