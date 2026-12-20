// 给 AI 准备材料：全文概要、带编号的段落、本节目标、文风
// Material for the AI: paper brief, numbered paragraphs, section goals, style profile

import { prefs, t, h, clip } from './core.js';
import { S, doc, bib, secName } from './store.js';
import { stripComments, sectionParas, isMostlyCJK } from './latex.js';

export const numbered = (ps) => ps.map((p) => `[P${p.n}] ${stripComments(p.text)}`).join('\n\n');
export const paperIsCJK = () => isMostlyCJK(doc().paras.slice(0, 12).map((p) => p.plain).join(' '));
export const paperLang = () => (paperIsCJK() ? 'Chinese' : 'English');
export function abstractText() { const d = doc(); const a = d.sections.find((s) => s.abstract || /^(abstract|摘要)$/i.test(s.title)); return a ? sectionParas(d, a).map((p) => p.plain).join(' ') : ''; }
/** 标题、摘要、章节目录（带已写的本节目标） */
export function brief() {
  const d = doc();
  return `Title: ${d.title || S.p.name}\nLanguage of the paper: ${paperLang()}\nAbstract: ${clip(abstractText(), 1800) || '(none)'}\nSections:\n${d.sections.map((s) => `${'  '.repeat(Math.max(0, s.level - 1))}S${s.index} ${secName(s)}${S.p.goals[s.key]?.goal ? ` — author's goal: ${S.p.goals[s.key].goal}` : ''}`).join('\n')}`;
}
/** 连续段落按章节和长度切块 */
export function chunks(paras, max = 9000) {
  const out = []; let cur = null; const top = (p) => { const d = doc(); const s = d.sections[p.sec]; return s ? (s.level <= 1 ? s.index : d.sections.findLast((x) => x.index <= s.index && x.level <= 1)?.index ?? s.index) : -1; };
  for (const p of paras) { const k = top(p); if (!cur || cur.k !== k || cur.len + p.text.length > max) { cur = { k, len: 0, paras: [] }; out.push(cur); } cur.paras.push(p); cur.len += p.text.length; }
  for (const c of out) { const s = doc().sections[c.k]; c.name = s ? secName(s) : t('正文', 'Body'); }
  return out;
}
export function goalHint(paras) {
  const d = doc(); const ks = new Set(); for (const p of paras) for (const s of d.sections) if (p.from >= s.bodyFrom && p.to <= s.deepTo && S.p.goals[s.key]?.goal) ks.add(s);
  return ks.size ? `\nThe author set these goals. Keep the text serving them:\n${[...ks].map((s) => `- ${secName(s)}: ${S.p.goals[s.key].goal}`).join('\n')}` : '';
}
export const styleProfile = () => prefs.get('style', null);
export function styleHint() { const s = styleProfile(); return s?.on && s.text ? `\nMatch the author's own writing style, described here:\n${s.text}` : ''; }
export const bibList = (n = 200) => bib().slice(0, n).map((b) => `${b.key} | ${clip(b.title, 140)} | ${b.year}`).join('\n');
export const floatList = () => doc().floats.filter((f) => f.label || f.caption).map((f) => `${f.label || '(no label)'} | ${f.type} | ${clip(f.caption, 160)}`).join('\n');

export const EDIT_FORMAT = `Return each change as:
<edit p="paragraph number"><old>the exact text to replace, copied verbatim from that paragraph</old><new>the replacement</new><why>one short reason</why></edit>
Rules for edits: "old" is one to three consecutive sentences, long enough to be unique, and never crosses paragraphs. Edits must not overlap. To insert new text, put the sentence just before the insertion point in "old" and repeat it at the start of "new". Skip anything that needs no change. If nothing needs changing, return nothing but the word NONE.`;

/** 范围选择：全文或某一节 */
export function scopePicker(def = 'all', { abstract = true } = {}) {
  const d = doc(); const el = h('select', { 'aria-label': t('范围', 'Scope') }, h('option', { value: 'all' }, t('全文', 'Whole paper')), d.sections.filter((s) => s.level <= 2 && (abstract || !s.abstract)).map((s) => h('option', { value: s.key }, `${s.level > 1 ? '　' : ''}${secName(s)}`)));
  el.value = def; if (!el.value) el.value = 'all';
  return { el, paras() { const x = doc(); const s = x.sections.find((y) => y.key === el.value); return s ? sectionParas(x, s) : x.paras; }, sec() { return doc().sections.find((y) => y.key === el.value) || null; } };
}
export const fullText = (max = 90000) => { const d = doc(); let s = ''; let cur = null; for (const p of d.paras) { const sec = d.sections[p.sec]; if (sec !== cur) { cur = sec; if (sec) s += `\n\n## ${secName(sec)}\n`; } s += `\n[P${p.n}] ${stripComments(p.text)}\n`; if (s.length > max) return { text: s.slice(0, max), cut: true }; } return { text: s, cut: false }; };
