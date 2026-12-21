// “起草”栏目共用：数据、插入段落、素材和构思的文字版
import { h, t, fill, clip } from '../../core.js';
import { S, doc, secName } from '../../store.js';
import { queue, locate } from '../../edits.js';
import { similar } from '../../bib.js';
import { sectionParas } from '../../latex.js';
import { empty, goBtn } from '../../ui.js';
import { KIND_OF } from '../../templates.js';

/** 起草相关的数据都放在 S.p.w 里 */
export function W() {
  const w = (S.p.w ||= {});
  w.idea ||= {}; w.idea.card ||= {}; w.idea.asks ||= []; w.idea.contribs ||= []; w.idea.hist ||= [];
  w.mats ||= []; w.notes ||= {}; w.gaps ||= []; w.sec ||= {}; w.days ||= {}; w.snaps ||= []; w.bi ||= {}; w.symbols ||= {}; w.terms ||= []; w.budget ||= {};
  return w;
}
export const noPaper = (el) => fill(el, empty(t('先新建一篇论文，或者打开已有的稿件。', 'Start a new paper or open an existing manuscript first.'), goBtn(t('新建论文', 'New paper'), 'write/new', 'main'), goBtn(t('打开稿件', 'Open a manuscript'), 'home/overview')));
export const isMd = () => /\.md$/i.test(S.p?.main || '');
export const MAT_KINDS = () => ({ idea: t('灵感', 'Idea'), exp: t('实验记录', 'Experiment'), data: t('数据', 'Data'), meeting: t('会议纪要', 'Meeting'), doc: t('文档', 'Document'), note: t('笔记', 'Note'), project: t('项目主页', 'Project page'), draft: t('草稿', 'Draft') });

/** 稿件里的主要章节（不含摘要） */
export const bodySecs = () => doc().sections.filter((s) => !s.abstract && s.level <= 2);
export function secSelect(value, onchange, { label = t('章节', 'Section'), abstract = false } = {}) {
  const xs = doc().sections.filter((s) => s.level <= 2 && (abstract || !s.abstract));
  return h('select', { 'aria-label': label, value, onchange: (e) => onchange(e.target.value) }, h('option', { value: '' }, t('选一节', 'Choose a section')), xs.map((s) => h('option', { value: s.key }, `${s.level > 1 ? '　' : ''}${secName(s)}`)));
}
export const secOfKind = (kind) => doc().sections.find((s) => !s.abstract && KIND_OF(s.title) === kind) || null;
export const secKey = (k) => doc().sections.find((s) => s.key === k) || null;

/** 一节正文的末尾（参考文献、附录之前）最后一行非空文字：插入新段落的锚点 */
export function anchorOf(sec) {
  const d = doc(); const a = sec ? sec.from : d.bodyFrom; let b = sec ? sec.to : d.bodyTo;
  const cut = d.masked.slice(a, b).search(/\\(?:bibliographystyle|bibliography|printbibliography|begin\{thebibliography\}|appendix|end\{document\})\b/); if (cut >= 0) b = a + cut;
  const lines = [...d.raw.slice(a, b).matchAll(/[^\n]*\S[^\n]*/g)]; const m = lines.pop(); return m ? { text: m[0], at: a + m.index } : null;
}
/** 把新写的段落作为一条待接受的修改，插到某一节末尾；after 给了就插在那一行后面 */
export function insertInto(sec, text, { why = '', task = '', cat = '', after = null, extra = '' } = {}) {
  const d = doc(); let an = null;
  if (after) { const hit = locate(d.raw, after, sec ? sec.from : 0); if (hit) an = { text: d.raw.slice(hit.from, hit.to), at: hit.from }; }
  an ||= anchorOf(sec); if (!an) return [];
  const old = an.text.trim(); return queue([{ old, new: after ? `${old}\n${text.trim()}\n` : `${old}\n\n${text.trim()}`, raw: !!after, why, task, cat, extra, at: an.at + (an.text.length - an.text.trimStart().length) }]);
}

/** 一节里用 “% · 要点” 写下的段落要点（Markdown 里是 <!-- · 要点 -->） */
export function pointLines(sec) {
  if (!sec) return []; const d = doc(); const s = d.raw.slice(sec.bodyFrom, sec.to);
  return [...s.matchAll(/^[ \t]*(?:%\s*·|<!--\s*·)\s*(.*?)\s*(?:-->)?[ \t]*$/gm)].map((m) => ({ line: m[0].trim(), text: m[1] }));
}
/** 大纲里和这一节对应的那一项 */
export function outlineItem(sec) { const o = W().outline; if (!o || !sec) return null; let best = null; let v = 0; for (const x of o.items) { const s = similar(x.title, sec.title); if (s > v) { v = s; best = x; } } return v >= 0.7 ? best : null; }

/** 构思和素材的文字版，给 AI 当背景 */
export function ideaText() {
  const w = W(); const c = w.idea.card; const parts = [];
  if (w.idea.one) parts.push(`One-sentence contribution: ${w.idea.one}`);
  const F = { problem: 'Problem', gap: 'Gap', method: 'Method', evidence: 'Evidence', conclusion: 'Expected conclusion' }; for (const [k, n] of Object.entries(F)) if (c[k]) parts.push(`${n}: ${c[k]}`);
  if (w.idea.contribs.length) parts.push('Contributions:\n' + w.idea.contribs.map((x, i) => `${i + 1}. ${x.text}${x.ev ? ` (evidence: ${x.ev})` : ''}`).join('\n'));
  return parts.join('\n') || '(the author has not written the idea card yet)';
}
export function matText(ids, max = 24000) {
  const xs = W().mats.filter((m) => !ids || ids.includes(m.id)); let s = ''; for (const m of xs) { const k = `### [M${W().mats.indexOf(m) + 1}] ${m.title} (${MAT_KINDS()[m.kind] || m.kind})\n${clip(m.text, 8000)}\n\n`; if (s.length + k.length > max) break; s += k; } return s.trim();
}
/** 素材勾选框 */
export function matPicker(sel, kinds = null) {
  const xs = W().mats.filter((m) => !kinds || kinds.includes(m.kind)); if (!xs.length) return h('p.note', t('还没有素材。可以在“素材”里导入实验记录、数据和笔记。', 'No materials yet. Import notes, data and records under Materials.'));
  return h('details', { open: sel.size > 0 }, h('summary', t(`带上素材（已选 ${sel.size} 份）`, `Include materials (${sel.size} chosen)`)), h('div.checks', xs.map((m) => h('label.check', h('input', { type: 'checkbox', checked: sel.has(m.id), onchange: (e) => { if (e.target.checked) sel.add(m.id); else sel.delete(m.id); } }), h('span', `${clip(m.title, 40)} · ${MAT_KINDS()[m.kind] || m.kind}`)))));
}
/** 某一节现在的字数 */
export const secWords = (sec) => (sec ? sectionParas(doc(), sec).reduce((a, p) => a + p.words, 0) : 0);
export const STATUS = () => [['outline', t('大纲', 'Outline')], ['draft', t('初稿', 'Draft')], ['revise', t('修改中', 'Revising')], ['final', t('定稿', 'Final')]];
export const ZH_STATUS = { outline: '大纲', draft: '初稿', revise: '修改中', final: '定稿' };
