// 投稿前规则体检：全部在本机完成，不用 AI / Local pre-submission checks, no AI involved
import { t, clip, baseName, extName } from './core.js';
import { S, doc, bib } from './store.js';
import { findComments, findGaps, sentences, detex, sectionParas, countWords, normPath, toDoc, isMostlyCJK } from './latex.js';
import { normText } from './bib.js';

const COMMON = new Set('IEEE ACM USA UK EU PDF URL HTTP HTTPS GPU CPU RAM USB WIFI GHZ MHZ KHZ II III IV VI VII VIII IX XI XII ID OK TV DC AC PC OS AM PM BC AD ISO ANSI DNA RNA LED CD DVD NVIDIA AMD API HTML XML JSON CSV TODO CITE ADD TO'.split(' '));
const PAIRS = [['color', 'colour'], ['behavior', 'behaviour'], ['modeling', 'modelling'], ['modeled', 'modelled'], ['signaling', 'signalling'], ['labeled', 'labelled'], ['optimize', 'optimise'], ['optimization', 'optimisation'], ['analyze', 'analyse'], ['normalize', 'normalise'], ['normalization', 'normalisation'], ['generalize', 'generalise'], ['utilize', 'utilise'], ['center', 'centre'], ['defense', 'defence'], ['gray', 'grey'], ['neighbor', 'neighbour'], ['toward', 'towards'], ['data set', 'dataset'], ['real time', 'real-time'], ['on line', 'online'], ['trade off', 'trade-off'], ['state of the art', 'state-of-the-art'], ['end to end', 'end-to-end'], ['pre-train', 'pretrain'], ['fine tune', 'fine-tune'], ['multi path', 'multipath'], ['sub array', 'subarray'], ['wave form', 'waveform']];

/** 返回 [{group, level:'bad'|'warn'|'info', text, hits:[[from,to,label]]}] */
export function runRules() {
  const d = doc(); const all = bib(); const out = []; const add = (group, level, text, hits = []) => out.push({ group, level, text, hits }); const G = { cite: t('引用', 'Citations'), fig: t('图表和交叉引用', 'Figures and cross-references'), abbr: t('缩写', 'Abbreviations'), text: t('文字', 'Text'), left: t('遗留内容', 'Leftovers') };
  const cjk = isMostlyCJK(d.paras.map((p) => p.plain).join(' ').slice(0, 20000)); const plain = d.paras.map((p) => p.plain).join('\n');

  // ---- 引用 ----
  const keys = new Set(all.map((b) => b.key)); const used = new Map(); for (const c of d.cites) for (const k of c.keys) { if (!used.has(k)) used.set(k, []); used.get(k).push([c.from, c.to]); }
  if (!used.has('*')) { const miss = [...used].filter(([k]) => !keys.has(k)); if (miss.length) add(G.cite, 'bad', t(`${miss.length} 个引用在 .bib 里找不到，编译后会显示 [?]`, `Cited but missing from the .bib (${miss.length}); prints as [?]`), miss.map(([k, v]) => [...v[0], k])); const idle = all.filter((b) => !used.has(b.key)); if (idle.length && d.cites.length) add(G.cite, 'info', t(`${idle.length} 条文献从没被引用：${idle.map((b) => b.key).slice(0, 12).join('、')}${idle.length > 12 ? '…' : ''}`, `Never cited (${idle.length}): ${idle.map((b) => b.key).slice(0, 12).join(', ')}${idle.length > 12 ? '…' : ''}`)); }
  const dupe = new Map(); for (const b of all) { const k = b.doi || normText(b.title); if (k) dupe.set(k, [...(dupe.get(k) || []), b.key]); } const ds = [...dupe.values()].filter((x) => x.length > 1); if (ds.length) add(G.cite, 'bad', t(`可能重复的文献：${ds.map((x) => x.join(' = ')).join('；')}`, `Possible duplicate references: ${ds.map((x) => x.join(' = ')).join('; ')}`));
  const bare = all.filter((b) => b.type !== 'bibitem' && !(b.title && b.year && b.authors.length && (b.venue || ['book', 'misc', 'phdthesis', 'online'].includes(b.type)))); if (bare.length) add(G.cite, 'warn', t(`${bare.length} 条文献缺作者、年份、标题或期刊：${bare.map((b) => b.key).slice(0, 10).join('、')}`, `${bare.length} references lack an author, year, title or venue: ${bare.map((b) => b.key).slice(0, 10).join(', ')}`));
  if (d.sections.some((s) => s.abstract)) { const a = d.sections.find((s) => s.abstract); const inAbs = d.cites.filter((c) => c.from > a.from && c.from < a.to); if (inAbs.length) add(G.cite, 'warn', t('摘要里有引用，多数期刊不允许', 'The abstract contains citations, which most journals do not allow'), inAbs.map((c) => [c.from, c.to, c.keys.join(',')])); }

  // ---- 图表 ----
  const labels = new Map(); for (const l of d.labels) labels.set(l.key, [...(labels.get(l.key) || []), l.from]); const refd = new Set(d.refs.map((r) => r.key));
  const undef = d.refs.filter((r) => !labels.has(r.key)); if (undef.length) add(G.fig, 'bad', t(`${undef.length} 处交叉引用没有对应的标签，编译后会显示 ??`, `Cross-references without a label (${undef.length}); prints as ??`), undef.map((r) => [r.from, r.from + r.key.length + 5, r.key])); const twice = [...labels].filter(([, v]) => v.length > 1); if (twice.length) add(G.fig, 'bad', t(`标签重复定义：${twice.map((x) => x[0]).join('、')}`, `Labels defined more than once: ${twice.map((x) => x[0]).join(', ')}`), twice.map(([k, v]) => [v[1], v[1] + 8, k]));
  const name = { figure: t('图', 'figure'), table: t('表', 'table'), algorithm: t('算法', 'algorithm') }; const idle = d.floats.filter((f) => { const inner = d.labels.filter((l) => l.from > f.from && l.from < f.to).map((l) => l.key); return inner.length && !inner.some((k) => refd.has(k)); }); if (idle.length) add(G.fig, 'warn', t(`${idle.length} 个图表正文没提到`, `Figures or tables never mentioned in the text (${idle.length})`), idle.map((f) => [f.from, f.from + 10, `${name[f.type]} ${f.label}`]));
  const noCap = d.floats.filter((f) => !f.caption); if (noCap.length) add(G.fig, 'warn', t(`${noCap.length} 个图表没有标题`, `Figures or tables without a caption (${noCap.length})`), noCap.map((f) => [f.from, f.from + 10, f.label || name[f.type]])); const noLab = d.floats.filter((f) => f.caption && !f.label); if (noLab.length) add(G.fig, 'info', t(`${noLab.length} 个图表没有标签`, `Figures or tables without a label (${noLab.length})`), noLab.map((f) => [f.from, f.from + 10, clip(f.caption, 30)]));
  const have = S.p.files.filter((f) => f.kind === 'bin').map((f) => f.path); if (have.length) { const root = S.p.main.includes('/') ? S.p.main.slice(0, S.p.main.lastIndexOf('/') + 1) : ''; const lost = d.floats.flatMap((f) => f.images.filter((im) => !['', ...d.graphicsPath].some((g) => { const x = normPath(root + g + im); return have.some((h) => h === x || (!extName(x) && h.replace(/\.[^.]+$/, '') === x)); }) && !have.some((h) => baseName(h) === baseName(im))).map((im) => [f.from, f.from + 10, im])); if (lost.length) add(G.fig, 'bad', t(`${lost.length} 个图片文件不在文件夹里`, `Image files not in the folder (${lost.length})`), lost); }
  // 图表第一次被提到的顺序
  for (const ty of ['figure', 'table']) { const fs = d.floats.filter((f) => f.type === ty && f.label); const first = fs.map((f) => d.refs.find((r) => r.key === f.label)?.from ?? Infinity); const bad = fs.filter((f, i) => i && first[i] < Math.max(...first.slice(0, i).filter(Number.isFinite), -1)); if (bad.length) add(G.fig, 'info', t(`${ty === 'figure' ? '图' : '表'}没有按第一次提到的顺序排：${bad.map((f) => f.label).join('、')}`, `Some ${ty}s are not in order of first mention: ${bad.map((f) => f.label).join(', ')}`), bad.map((f) => [f.from, f.from + 10, f.label])); }

  // ---- 缩写 ----
  if (!cjk) {
    const seen = new Map(); const body = d.paras.filter((p) => !d.sections[p.sec]?.abstract); const reg = /\b([A-Z][A-Za-z]?[A-Z0-9][A-Za-z0-9]{0,6})(s)?\b/g;
    for (const p of body) { const m0 = p.plain; for (const m of m0.matchAll(reg)) { const a = m[1].replace(/^([A-Z0-9]{2,})s$/, '$1'); if (!/[A-Z].*[A-Z]/.test(a) || COMMON.has(a.toUpperCase()) || /^\d/.test(a)) continue; if (!seen.has(a)) seen.set(a, { n: 0, at: p, i: m.index }); seen.get(a).n++; } }
    const glossary = d.masked.slice(d.bodyFrom, d.bodyTo); const undefd = []; const late = [];
    for (const [a, x] of seen) { const e = a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); const def = plain.search(new RegExp(`\\(\\s*${e}s?\\s*[,;)]|\\b${e}\\s*\\((?:[a-z-]+\\s+){1,}`)); const inTable = new RegExp(`\\b${e}\\b[^\\n&]{0,20}&\\s*[A-Za-z]`).test(glossary) || new RegExp(`\\\\(?:acro|newacronym|DeclareAcronym)[^\\n]*\\b${e}\\b`).test(d.masked);
      if (def < 0 && !inTable) { const i = x.at.text.search(new RegExp(`\\b${e}`)); undefd.push([x.at.from + Math.max(0, i), x.at.from + Math.max(0, i) + a.length, `${a} ×${x.n}`]); } else if (def >= 0) { const bodyPlain = body.map((p) => p.plain).join('\n'); const d2 = bodyPlain.search(new RegExp(`\\(\\s*${e}s?\\s*[,;)]`)); const u = bodyPlain.search(new RegExp(`(?<!\\(\\s*)\\b${e}\\b`)); if (d2 > 0 && u >= 0 && u < d2 - 2) { const i = x.at.text.search(new RegExp(`\\b${e}`)); late.push([x.at.from + Math.max(0, i), x.at.from + Math.max(0, i) + a.length, a]); } } }
    if (undefd.length) add(G.abbr, 'warn', t(`${undefd.length} 个缩写没找到全称。可能是误报，比如写成“全称, 缩写”或大家都认识的`, `Abbreviations without a full form (${undefd.length}). Some may be false alarms, such as widely known ones`), undefd); if (late.length) add(G.abbr, 'warn', t('这些缩写先用了，后面才给全称', 'These abbreviations are used before they are defined'), late);
  }

  // ---- 文字 ----
  const abs = d.sections.find((s) => s.abstract); if (abs) { const n = sectionParas(d, abs).reduce((a, p) => a + p.words, 0); add(G.text, n > 250 ? 'warn' : 'info', t(`摘要 ${n} 词${n > 250 ? '，超过多数期刊 250 词的上限' : ''}`, `The abstract has ${n} words${n > 250 ? ', above the usual limit of 250' : ''}`), [[abs.from, abs.to, t('摘要', 'Abstract')]]); } else if (!abs && d.sections.length) add(G.text, 'warn', t('没找到摘要', 'No abstract found'));
  const long = []; const rep = []; const contr = [];
  for (const p of d.paras) { for (const s of sentences(p.text)) { const n = countWords(detex(s.text)); if (n > (cjk ? 110 : 45)) long.push([p.from + s.from, p.from + s.to, t(`${n} 词`, `${n} words`)]); } for (const m of p.text.matchAll(/\b([a-z]{2,})\s+\1\b/gi)) if (!/^(that|had)$/i.test(m[1]) || 0) rep.push([p.from + m.index, p.from + m.index + m[0].length, m[0].replace(/\s+/g, ' ')]); for (const m of p.text.matchAll(/\b(?:don|doesn|didn|isn|aren|wasn|weren|can|won|couldn|wouldn|shouldn|hasn|haven)['’]t\b|\b(?:it|that|there|let)['’]s\b/gi)) contr.push([p.from + m.index, p.from + m.index + m[0].length, m[0]]); }
  if (long.length) add(G.text, 'info', t(`${long.length} 个句子很长`, `Very long sentences (${long.length})`), long); if (rep.length) add(G.text, 'bad', t('重复的词', 'Repeated words'), rep); if (contr.length) add(G.text, 'warn', t('口语缩写，正式论文里要写全', 'Contractions; write them out in a formal paper'), contr);
  const low = ' ' + plain.toLowerCase().replace(/\s+/g, ' ') + ' '; const cnt = (w) => (low.match(new RegExp(`[^a-z-]${w.replace(/-/g, '\\-')}(?:s|d|ed|ing)?(?=[^a-z-])`, 'g')) || []).length; const mix = PAIRS.map(([a, b]) => [a, cnt(a), b, cnt(b)]).filter((x) => x[1] && x[3]); if (mix.length) add(G.text, 'warn', t(`同一个词有两种写法：${mix.map((x) => `${x[0]} ×${x[1]} / ${x[2]} ×${x[3]}`).join('；')}`, `Mixed spellings: ${mix.map((x) => `${x[0]} ×${x[1]} / ${x[2]} ×${x[3]}`).join('; ')}`));

  // ---- 遗留 ----
  const gaps = findGaps(d); if (gaps.length) add(G.left, 'bad', t(`${gaps.length} 处占位没填`, `Placeholders not filled (${gaps.length})`), gaps.map((g) => [g.from, g.to, clip(g.text, 30)]));
  const notes = [...new Set(d.flat.pieces.map((x) => x.file))].flatMap((path) => findComments(S.p.files.find((f) => f.path === path).text).map((c) => [toDoc(d.flat, path, c.from), toDoc(d.flat, path, c.to), `${c.who ? c.who + ': ' : ''}${clip(c.text, 30)}`])).filter((x) => x[0] >= 0); if (notes.length) add(G.left, 'warn', t(`稿子里还留着 ${notes.length} 条批注，投稿前要删掉。有的系统会连源码一起公开`, `Comments still in the source (${notes.length}). Remove them before submitting; some systems publish the source`), notes);
  if (d.flat.missing.length) add(G.left, 'bad', t(`\\input 的文件不存在：${d.flat.missing.join('、')}`, `\\input files not found: ${d.flat.missing.join(', ')}`));
  if (!out.some((x) => x.level !== 'info')) add(G.left, 'info', t('没有发现要紧的问题', 'No serious problems found'));
  return out;
}

// ---------- 空话和 AI 腔 ----------
const TELLS = [
  [/\b(?:delv(?:e|es|ing)|tapestry|testament to|realm of|landscape of|multifaceted|ever-evolving|game.?chang\w+|groundbreaking|revolutioni[sz]\w+|unprecedented|paramount|pivotal|seamless(?:ly)?|meticulous(?:ly)?|intricate|underscor(?:e|es|ing)|showcas(?:e|es|ing)|bolster(?:s|ed|ing)?|foster(?:s|ed|ing)?|harness(?:es|ed|ing)?|leverag(?:e|es|ed|ing)|holistic|synerg\w+)\b/gi, () => t('AI 常用词', 'Typical AI wording')],
  [/\b(?:it is (?:worth|important to) not(?:e|ing|ed)(?: that)?|it should be noted that|it can be (?:seen|observed) that|needless to say|as is well known|in order to|due to the fact that|in the context of|a (?:large|wide|broad) (?:number|range|variety) of|plays? an? (?:crucial|vital|key|important|significant|critical) role|has (?:attracted|gained|received) (?:significant|considerable|increasing|much|extensive) attention)\b/gi, () => t('套话，可以删或缩短', 'Filler; cut or shorten')],
  [/\b(?:very|extremely|remarkably|significantly|substantially|dramatically|highly|greatly|clearly|obviously|undoubtedly)\b/gi, () => t('强调词，最好换成数字', 'Intensifier; a number is better')],
  [/\bnot only\b[^.]{3,120}\bbut also\b/gi, () => t('not only … but also，用多了很像模板', '“not only … but also” reads like a template when repeated')],
  [/众所周知|值得注意的是|需要指出的是|不难发现|综上所述|具有重要(?:的)?(?:理论)?(?:意义|价值)|发挥着?(?:重要|关键|至关重要的)作用|随着[^，。]{2,20}的(?:快速|飞速|不断|迅猛)发展|近年来[，,]?|得到了?广泛(?:的)?(?:关注|应用)|为[^，。]{2,20}(?:奠定了|提供了)[^，。]{0,10}(?:基础|支撑|思路)|赋能|助力|闭环|抓手|全方位|深入探讨/g, () => t('套话', 'Filler')],
  [/不仅[^。]{2,60}(?:而且|还|更)|不是[^。，]{2,30}，?而是/g, () => t('固定句式，用多了像模板', 'Stock pattern')],
];
export function findTells(paras) {
  const hits = []; for (const p of paras) for (const [re, why] of TELLS) for (const m of p.text.matchAll(re)) hits.push({ from: p.from + m.index, to: p.from + m.index + m[0].length, word: m[0], why: why(), p: p.n });
  const opener = new Map(); const seq = [];
  for (const p of paras) for (const s of sentences(p.text)) { const w = detex(s.text).split(/\s+/).slice(0, 2).join(' ').toLowerCase().replace(/[^a-z\u3400-\u9fff ]/g, ''); if (w.length > 2) { opener.set(w, [...(opener.get(w) || []), [p.from + s.from, p.from + s.to]]); seq.push(w); } }
  const starts = [...opener].filter(([w, v]) => v.length >= 4 && /^(moreover|furthermore|additionally|however|therefore|in addition|in this|we also|this paper|in particular|specifically|thus|it is|there are|此外|然而|因此)/.test(w)).sort((a, b) => b[1].length - a[1].length); const dash = paras.reduce((a, p) => a + (p.text.match(/---|—/g) || []).length, 0);
  return { hits: hits.sort((a, b) => a.from - b.from), starts, dash, total: seq.length };
}
