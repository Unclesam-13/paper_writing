// “起草”栏目共用：数据、插入段落、素材和构思的文字版、跳回原文、按要点改写一段
import { h, t, fill, clip, modal, explainIn } from '../../core.js';
import { S, doc, secName, jump, touch } from '../../store.js';
import { queue, locate, findQuote } from '../../edits.js';
import { similar } from '../../bib.js';
import { sectionParas } from '../../latex.js';
import { empty, goBtn, btn, tag } from '../../ui.js';
import { chat, one } from '../../ai.js';
import { brief, paperLang, styleHint } from '../../context.js';
import { pagesOf, itemName } from '../../pdf.js';
import { KIND_OF } from '../../templates.js';

/** 起草相关的数据都放在 S.p.w 里 */
export function W() {
  const w = (S.p.w ||= {});
  w.idea ||= {}; w.idea.card ||= {}; w.idea.asks ||= []; w.idea.contribs ||= []; w.idea.hist ||= [];
  w.mats ||= []; w.notes ||= {}; w.gaps ||= []; w.sec ||= {}; w.days ||= {}; w.snaps ||= []; w.bi ||= {}; w.symbols ||= {}; w.terms ||= []; w.budget ||= {}; w.takes ||= {};
  const old = w.split?.res?.other; if (old) { if (old.item && !w.takes[old.item]) w.takes[old.item] = old; delete w.split.res.other; } // 以前只存最近拆的一篇，现在每篇各存各的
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

/** 段落在文章里起的作用 */
export const ROLES = () => [['background', t('背景', 'Background')], ['problem', t('提出问题', 'Problem')], ['gap', t('指出不足', 'Gap')], ['aim', t('本文做什么', 'Aim')], ['contribution', t('列贡献', 'Contributions')], ['organisation', t('结构安排', 'Organisation')], ['definition', t('定义和模型', 'Definitions')], ['method', t('方法步骤', 'Method')], ['theory', t('推导和证明', 'Derivation')], ['setup', t('实验设置', 'Setup')], ['result', t('给出结果', 'Result')], ['comparison', t('和别人比', 'Comparison')], ['explanation', t('解释原因', 'Explanation')], ['limitation', t('局限', 'Limitation')], ['implication', t('意义', 'Implication')], ['future', t('展望', 'Future work')], ['summary', t('总结', 'Summary')], ['transition', t('过渡', 'Transition')], ['other', t('其他', 'Other')]];
export const roleName = (k) => ROLES().find((r) => r[0] === k)?.[1] || k || '';
/** AI 拆出来、还没人看过的内容 */
export const aiTag = () => tag(t('AI 拆的，请核对', 'From the AI, check it'), 'warn');
/** 一段的“指纹”：开头的原文，稿件改了别处也找得到它 */
export const paraKey = (p) => p.text.slice(0, 90);
/** 跳回稿件原处的小按钮；稿件里已经没有这段时标红 */
export function srcLink(key, label = t('原文', 'Source')) {
  if (!key) return null; const hit = findQuote(key);
  return hit ? btn(label, () => jump(hit.from, hit.to), 'link', { title: clip(key, 120) }) : tag(t('原文里找不到了', 'No longer in the text'), 'bad');
}
/** 这段让 AI 改写过、而且已经接受：指纹换成新文字，要点就算改好了 */
export function freshKey(x) {
  if (!x.edit || !S.p) return; const e = S.p.edits.find((y) => y.id === x.edit);
  if (e?.state === 'accepted') { x.src = e.new.slice(0, 90); x.orig = x.point; delete x.edit; touch(); } else if (!e || e.state !== 'todo') { delete x.edit; touch(); }
}
/** 摘出来的原话核对结果：ok=true 找到了，false 找不到（标红），null 没给原话 */
export const quoteTag = (ok) => (ok === false ? tag(t('原文里找不到这句，可能是 AI 编的', 'Quote not in the source; the AI may have made it up'), 'bad') : null);
/** 看 PDF 某一页的文字，把摘出来的那句标亮 */
export async function pageView(it, page, quote = '') {
  const txt = (await pagesOf(it))[page - 1] || ''; let body = [txt]; const q = String(quote || '').trim();
  if (q) { const m = txt.match(new RegExp(q.split(/\s+/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*'), 'i')); if (m) body = [txt.slice(0, m.index), h('mark', m[0]), txt.slice(m.index + m[0].length)]; }
  return modal(`${clip(itemName(it), 60)} · ${t(`第 ${page} 页`, `p. ${page}`)}`, () => { const el = h('div.paper.pageview', body); setTimeout(() => el.querySelector('mark')?.scrollIntoView({ block: 'center' }), 60); return [q && body.length < 2 ? h('p.note', t('这一页里没有逐字对上原句，下面是整页文字。', 'The sentence did not match word for word; the whole page is shown.')) : null, el]; }, { wide: true });
}
export const pageLink = (it, page, quote) => (it && page ? btn(t(`第 ${page} 页`, `p. ${page}`), () => pageView(it, page, quote), 'link') : null);
/** 按说明改写稿件里的一段：先进修改队列，接受了才写进稿件 */
export async function rewritePara(key, how, { signal, task = t('按要点改写', 'Rewrite to the point'), extra = '' } = {}) {
  const d = doc(); const hit = findQuote(key); const pa = hit && d.paras.find((x) => hit.from >= x.from && hit.from < x.to);
  if (!pa) throw new Error(t('稿件里找不到这一段了', 'This paragraph is no longer in the manuscript'));
  // 段中整行的 % 批注不交给 AI：改法按“夹着批注”的方式写回，批注会留下
  const sec = d.sections[pa.sec]; const body = isMd() ? pa.text : pa.text.split('\n').filter((l) => !/^\s*%/.test(l)).join('\n');
  const r = await chat({ task, signal, system: `Task: rewrite ONE paragraph of the author's paper as instructed. Language: ${paperLang()}. Keep every citation, label, cross-reference, equation and number that still fits. Do not invent facts, numbers or sources; where something is needed but not known, write [TO ADD: what is needed]. Keep the paper's terms and notation. ${isMd() ? 'Write Markdown; cite as [@key].' : 'Write LaTeX.'}${styleHint()}\nReturn: <para>the new paragraph</para><why>in ${explainIn()}: what you changed, one or two sentences</why>`,
    user: `${brief()}\n\nSection: ${sec ? secName(sec) : ''}\nInstruction: ${how}\n\nParagraph:\n${body}` });
  const text = one(r, 'para')?.text || ''; if (!text.trim()) throw new Error(t('AI 没有给出改写', 'No rewrite came back'));
  return queue([{ old: body, new: text, at: pa.from, why: one(r, 'why')?.text || '', task, extra: `${how}\n${extra}` }]);
}
