// 起草 · 规范（符号表、术语表、中文写作规范）和 中英对照
import { h, t, fill, uid, toast, clip, explainIn, copyText, download } from '../../core.js';
import { S, doc, touch, jump, secName } from '../../store.js';
import { chat, askItems, one, pool } from '../../ai.js';
import { sentences, stripComments, sectionParas, isMostlyCJK } from '../../latex.js';
import { queue, editList } from '../../edits.js';
import { head, btn, row, tag, task, seg, area, empty, refresh, subOf, setSub } from '../../ui.js';
import { brief, paperLang } from '../../context.js';
import { W, noPaper, secSelect, secKey, insertInto, aiTag } from './common.js';
import { fromPaper } from './use.js';

// ---------- 符号 ----------
const GREEK = 'alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|kappa|lambda|mu|nu|xi|pi|varpi|rho|varrho|sigma|varsigma|tau|upsilon|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega';
const SUBSCR = '(?:_\\{[^{}]*\\}|_[A-Za-z0-9])?';
const TOK = new RegExp(`\\\\(?:mathbf|boldsymbol|bm|mathcal|mathbb|mathsf|hat|bar|tilde|vec|widehat|widetilde|dot|check)\\s*\\{\\\\?[A-Za-z]+\\}${SUBSCR}|\\\\(?:${GREEK})(?![A-Za-z])${SUBSCR}|(?<![\\\\A-Za-z])[A-Za-z](?![A-Za-z])${SUBSCR}`, 'g');
const MATH = /\$\$([\s\S]*?)\$\$|\\\[([\s\S]*?)\\\]|\\begin\{(equation|align|gather|multline|eqnarray|flalign)\*?\}([\s\S]*?)\\end\{\3\*?\}|\$((?:\\.|[^$\\])+)\$|\\\(([\s\S]*?)\\\)/g;
const DEF = /\b(?:denote[sd]?|represents?|is the|are the|is a|are|where|let|define[sd]?|stands? for|refers? to)\b|表示|为|记为|记作|定义|代表|是/i;
/** 稿件里用到的数学符号：第一次出现的位置、次数、附近有没有像在定义它 */
export function symbolsOf(d) {
  const out = new Map(); const body = d.masked.slice(d.bodyFrom, d.bodyTo);
  for (const m of body.matchAll(MATH)) {
    const s = (m[1] ?? m[2] ?? m[4] ?? m[5] ?? m[6] ?? '').replace(/\\(?:text|mathrm|operatorname|textrm|textit|label|tag|mbox)\s*\{[^{}]*\}/g, (x) => ' '.repeat(x.length)).replace(/\\(?:left|right|big|Big|frac|sqrt|sum|prod|int|lim|log|ln|exp|sin|cos|tan|max|min|arg|det|cdot|times|leq|geq|neq|approx|in|to|infty|partial|nabla|ldots|cdots|quad|qquad|mid|top|dagger|circ|odot|otimes|ell|forall|exists)(?![A-Za-z])/g, (x) => ' '.repeat(x.length));
    const at = d.bodyFrom + m.index; const display = !!(m[1] ?? m[2] ?? m[4]);
    for (const k of s.matchAll(TOK)) { const sym = k[0].replace(/\s+/g, ''); if (/^[a-z]$/.test(sym) && /^(d|e|i|j)$/.test(sym)) continue; if (!out.has(sym)) out.set(sym, { sym, n: 0, first: at, display }); out.get(sym).n++; }
  }
  for (const x of out.values()) { const p = d.paras.find((y) => x.first >= y.from && x.first <= y.to); if (p) { const rel = x.first - p.from; const s = sentences(p.text).find((y) => rel >= y.from && rel <= y.to); x.sentence = s ? stripComments(s.text) : clip(p.plain, 200); x.def = DEF.test(x.sentence); } else x.def = x.display; }
  return [...out.values()].sort((a, b) => a.first - b.first);
}
// ---------- 缩写 ----------
const KNOWN = new Set('IEEE ACM USA UK EU PDF URL HTTP GPU CPU RAM ID OK DC AC AI II III IV DNA RNA LED API XML JSON CSV TODO'.split(' '));
export function abbrevsOf(d) {
  const text = d.masked.slice(d.bodyFrom, d.bodyTo); const defs = new Map(); const uses = new Map();
  /** 从括号前面往回找，直到各词首字母拼出缩写 */
  const fullOf = (words, k) => { const skip = /^(of|and|the|for|in|on|to|a|an|with|by)$/i; const want = k.toLowerCase(); for (let n = 1; n <= Math.min(words.length, k.length + 4); n++) { const ws = words.slice(-n); const ini = ws.filter((w2) => !skip.test(w2)).map((w2) => w2[0].toLowerCase()).join(''); const all = ws.map((w2) => w2[0].toLowerCase()).join(''); if (ini === want || all === want) return ws.join(' '); } return words.slice(-k.length).join(' '); };
  for (const m of text.matchAll(/([A-Za-z][A-Za-z]*(?:[\s-]+[A-Za-z][a-z]*){0,8})\s*\(([A-Z][A-Za-z]*[A-Z])s?\)|([\u4e00-\u9fa5]{2,12})\s*[（(]\s*([A-Za-z][A-Za-z\s-]*?)\s*[,，]\s*([A-Z][A-Za-z]*[A-Z])s?\s*[)）]/g)) { const k = m[2] || m[5]; const at = d.bodyFrom + m.index; if (!defs.has(k)) defs.set(k, { full: m[1] ? fullOf(m[1].split(/[\s-]+/), k) : `${m[3]}（${m[4]}）`, at, n: 0 }); defs.get(k).n++; }
  for (const m of text.matchAll(/(?<![A-Za-z\\{])([A-Z][A-Za-z]*[A-Z])s?(?![A-Za-z])/g)) { const k = m[1]; if (k.length < 2 || k.length > 8) continue; if (!uses.has(k)) uses.set(k, { first: d.bodyFrom + m.index, n: 0 }); uses.get(k).n++; }
  return [...uses].filter(([k, u]) => u.n >= 1 && !KNOWN.has(k)).map(([k, u]) => { const df = defs.get(k); return { abbr: k, n: u.n, first: u.first, def: df || null, late: df && df.at > u.first + 2, twice: df && df.n > 1 }; }).sort((a, b) => a.first - b.first);
}
// ---------- 中文规范 ----------
const UNIT = '(?:Hz|kHz|MHz|GHz|THz|dB|dBm|dBi|ms|μs|us|ns|ps|km|cm|mm|μm|nm|kg|mg|mA|mV|kV|kW|MW|mW|W|V|A|K|°C|Pa|kPa|MPa|rpm|bit|bps|kbps|Mbps|Gbps|GB|MB|KB|TB)';
export function zhChecks(d) {
  const R = [
    ['bad', t('中文句子里用了半角标点（, ; : ? !），应该用全角', 'Half-width punctuation inside Chinese text'), /[\u4e00-\u9fa5][,;:?!]|[,;:?!](?=\s*[\u4e00-\u9fa5])|[\u4e00-\u9fa5]\.(?=\s*[\u4e00-\u9fa5]|\s*$)/g],
    ['warn', t('中文外面用了半角括号，应该用全角（）', 'Half-width brackets around Chinese text'), /\([^()\n]*[\u4e00-\u9fa5][^()\n]*\)/g],
    ['bad', t('出现了全角的数字或字母', 'Full-width digits or letters'), /[０-９Ａ-Ｚａ-ｚ]+/g],
    ['warn', t('数值和单位之间要空一格（GB 3101），比如“10 Hz”', 'Put a space between a number and its unit, e.g. “10 Hz”'), new RegExp(`\\d${UNIT}(?![A-Za-z])`, 'g')],
    ['bad', t('重复或连用的标点', 'Doubled punctuation'), /([，。、；：！？])\1+|。，|，。|，、|、，/g],
    ['warn', t('中文里用了英文双引号，应该用“”', 'English double quotes in Chinese text'), /[\u4e00-\u9fa5]\s*"|"\s*[\u4e00-\u9fa5]/g],
    ['warn', t('省略号应写成“……”', 'Ellipsis should be “……”'), /(?<!\.)\.{3}(?!\.)|。。。|(?<!…)…(?!…)/g],
    ['info', t('破折号应写成“——”', 'Dash should be “——”'), /[\u4e00-\u9fa5](?:--|—)(?!—)[\u4e00-\u9fa5]/g],
  ];
  const out = R.map(([level, text]) => ({ level, text, hits: [] })); const end = { level: 'info', text: t('段落末尾没有句号', 'Paragraph does not end with a full stop'), hits: [] };
  for (const p of d.paras) {
    if (!isMostlyCJK(p.plain)) continue; const s = d.masked.slice(p.from, p.to).replace(/\$(?:\\.|[^$\\])*\$|\\(?:cite|ref|eqref|label|url|includegraphics)[a-z]*\*?(?:\[[^\]]*\])?\{[^}]*\}/g, (x) => ' '.repeat(x.length));
    R.forEach(([, , re], i) => { for (const m of s.matchAll(re)) out[i].hits.push([p.from + m.index, p.from + m.index + m[0].length, m[0].trim().slice(0, 12)]); });
    if (!/[。！？：”）)\]}]\s*$/.test(p.plain) && !/\\(?:item|end)/.test(p.text) && p.plain.length > 30) end.hits.push([p.to - 1, p.to, clip(p.plain.slice(-8), 10)]);
  }
  return [...out, end].filter((x) => x.hits.length);
}

let part = 'symbols';
export async function norms(el, rest) {
  if (!S.p) { noPaper(el); return; } part = subOf(rest, ['symbols', 'terms', 'zh'], part); const w = W(); const tk = task('write/norms'); const box = h('div');
  const tabs = seg([['symbols', t('符号表', 'Symbols')], ['terms', t('术语和缩写', 'Terms and abbreviations')], ['zh', t('中文写作规范', 'Chinese conventions')]], part, (v) => { part = v; setSub(`write/norms/${v}`); draw(); }, t('用词和符号', 'Terms and symbols'));
  const draw = () => fill(box, { symbols: symPart, terms: termPart, zh: zhPart }[part](w, tk, draw));
  fill(el, head(t('用词和符号', 'Terms and symbols'), t('符号第一次出现有没有定义、同一个东西是不是一直叫同一个名字、中文标点和单位写得对不对。查找都在本机完成。', 'Is every symbol defined at first use, is each thing always called the same, are Chinese punctuation and units right. The scans run locally.')), tabs, tk.el, box); draw();
}
function symPart(w, tk, redraw) {
  const xs = symbolsOf(doc()); if (!xs.length) return [empty(t('稿件里没有数学符号', 'No mathematical symbols in the manuscript'))];
  const V = { ok: [t('没问题', 'OK'), 'good'], undefined: [t('没有定义', 'Not defined'), 'bad'], conflict: [t('一个符号两个意思', 'Two meanings'), 'bad'], late: [t('定义晚于第一次使用', 'Defined after first use'), 'warn'] };
  const check = () => tk.run(t('正在检查符号…', 'Checking symbols…'), async ({ signal }) => { const ys = xs.slice(0, 80); const rs = await askItems('s', { task: t('检查符号定义', 'Check notation'), signal, system: `Task: check the mathematical notation of a paper. For each symbol, using its first sentence and the author's table, judge: ok, undefined (never explained near its first use), late (explained only later), or conflict (used for two different things). Also give its meaning in a few words if you can tell. Write in ${explainIn()}.\nReturn for each symbol: <s sym="the symbol exactly as listed" verdict="ok|undefined|late|conflict"><meaning>...</meaning><why>short reason, or empty</why></s>`, user: ys.map((x) => `${x.sym} | first sentence: ${x.sentence || '(display equation)'} | author's meaning: ${w.symbols[x.sym] || '-'}`).join('\n') }); w.symCheck = Object.fromEntries(rs.filter((r) => r.sym).map((r) => [r.sym, { verdict: r.verdict, why: r.why || '' }])); for (const r of rs) if (r.sym && r.meaning && !w.symbols[r.sym]) w.symbols[r.sym] = r.meaning; touch(); redraw(); });
  const nomen = () => { const ys = xs.filter((x) => w.symbols[x.sym]); if (!ys.length) { toast(t('先填几个符号的含义', 'Fill in some meanings first'), 'bad'); return; } copyText(`\\begin{table}[t]\n\\centering\n\\caption{${t('符号说明', 'Notation')}}\n\\begin{tabular}{ll}\n\\toprule\n${t('符号', 'Symbol')} & ${t('含义', 'Meaning')} \\\\\n\\midrule\n${ys.map((x) => `$${x.sym}$ & ${w.symbols[x.sym].replace(/([&%#_])/g, '\\$1')} \\\\`).join('\n')}\n\\bottomrule\n\\end{tabular}\n\\end{table}`); };
  const und = xs.filter((x) => !x.def && !w.symbols[x.sym]).length;
  return [h('p.note', t(`共 ${xs.length} 个符号；${und} 个第一次出现的那句话里看不出定义（本机按“表示、为、denote、where”等词粗略判断）。`, `${xs.length} symbols; for ${und}, the first sentence does not look like a definition (a rough local check for words like “denote” or “where”).`)), row(btn(t('让 AI 查定义和冲突', 'Check definitions and conflicts'), check, 'main'), btn(t('复制符号说明表', 'Copy a notation table'), nomen)),
    h('div.scroll', h('table', h('thead', h('tr', [t('符号', 'Symbol'), t('次数', 'Uses'), t('第一次', 'First use'), t('判断', 'Check'), t('含义', 'Meaning')].map((x) => h('th', x)))), h('tbody', xs.map((x) => { const c = w.symCheck?.[x.sym]; const v = c ? V[c.verdict] : null; return h('tr', h('td.mono', x.sym), h('td.num', x.n), h('td', btn(clip(x.sentence || t('公式', 'equation'), 50), () => jump(x.first), 'link', { title: x.sentence || '' })), h('td', v ? tag(v[0], v[1]) : x.def ? tag(t('像是定义了', 'Looks defined'), 'good') : tag(t('看不出定义', 'No definition seen'), 'warn'), c?.why ? h('div', h('small', c.why)) : null), h('td', h('input', { type: 'text', value: w.symbols[x.sym] || '', 'aria-label': t('含义', 'Meaning'), style: { 'min-width': '140px' }, oninput: (e) => { w.symbols[x.sym] = e.target.value; touch(); } }))); }))))];
}
function termPart(w, tk, redraw) {
  const d = doc(); const ab = abbrevsOf(d); const T = w.terms;
  const count = (s) => (s ? [...d.masked.slice(d.bodyFrom, d.bodyTo).matchAll(new RegExp(`(?<![A-Za-z])${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s~-]+')}(?![A-Za-z])`, 'gi'))].map((m) => d.bodyFrom + m.index) : []);
  const find = () => tk.run(t('正在找术语不统一的地方…', 'Looking for inconsistent terms…'), async ({ signal }) => { const text = d.paras.map((p) => p.plain).join('\n').slice(0, 60000); const xs = await askItems('t', { task: t('术语统一', 'Consistent terms'), signal, system: `Task: find concepts that this paper names in more than one way (for example "data set" / "dataset", "DOA estimation" / "direction finding", or two Chinese translations of one term). Only real inconsistencies, at most ten. Pick the form used most often as preferred. Write reasons in ${explainIn()}.\nReturn: <t><pref>preferred form</pref><avoid>other forms, comma separated</avoid><why>short</why></t>\nIf there are none, return NONE.`, user: text }); for (const x of xs) if (x.pref && !T.some((y) => y.pref === x.pref)) T.push({ id: uid(), pref: x.pref, avoid: String(x.avoid || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean), why: x.why || '' }); touch(); redraw(); });
  return [h('h3', t('缩写', 'Abbreviations')), ab.length ? h('ul.list', ab.map((a) => h('li', h('span.mono', { style: { 'min-width': '70px' } }, a.abbr), h('div.fill', a.def ? h('span', a.def.full) : h('span', { style: { color: 'var(--ink2)' } }, t('没找到全称', 'No full form found')), ' ', h('small', `×${a.n}`), a.late && tag(t('全称写在第一次使用之后', 'Defined after first use'), 'warn'), a.twice && tag(t('定义了不止一次', 'Defined more than once'), 'info'), !a.def && tag(t('没有定义', 'Not defined'), 'warn')), btn(t('第一次', 'First use'), () => jump(a.first, a.first + a.abbr.length), 'link')))) : h('p.note', t('没有找到缩写', 'No abbreviations found')),
    h('h3', t('术语统一', 'Consistent terms')), row(btn(t('让 AI 找说法不一致的', 'Find inconsistent terms'), find, 'main'), btn(t('自己加一条', 'Add one'), () => { T.push({ id: uid(), pref: '', avoid: [], why: '' }); touch(); redraw(); })),
    T.length ? h('div.cards', T.map((x, i) => { const hits = x.avoid.flatMap((a) => count(a).map((p) => [p, a])); return h('article.card', h('header', x.ai ? aiTag() : null, h('input', { type: 'text', value: x.pref, placeholder: t('统一用', 'Use'), 'aria-label': t('统一用', 'Preferred'), oninput: (e) => { x.pref = e.target.value; x.ai = false; touch(); } }), h('span', t('不用', 'instead of')), h('input', { type: 'text', value: x.avoid.join(', '), placeholder: t('别的写法，逗号分开', 'Other forms, comma separated'), style: { flex: '1' }, onchange: (e) => { x.avoid = e.target.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean); touch(); redraw(); } }), btn('×', () => { T.splice(i, 1); touch(); redraw(); }, 'icon', { 'aria-label': t('删掉', 'Remove') })), x.why && h('small', x.why), hits.length ? h('div.row', h('small', t(`还有 ${hits.length} 处：`, `${hits.length} left:`)), hits.slice(0, 20).map(([p, a], k) => btn(`${k + 1}`, () => jump(p, p + a.length), 'link', { title: a }))) : h('small', { style: { color: 'var(--green)' } }, t('已经统一了', 'Consistent'))); })) : h('p.note', t('还没有术语条目', 'No terms yet')),
    w.glossary?.length ? [h('h3', t('从文献里学到的术语', 'Terms learned from papers')), h('p.note', t('在论文库里点“用到”放过来的。写的时候照着用，译名统一。', 'Added from papers in your library. Use them consistently when you write.')), h('div.scroll', h('table', h('thead', h('tr', [t('术语', 'Term'), t('中文', 'Chinese'), t('含义', 'Meaning'), t('出处', 'Source'), ''].map((x) => h('th', x)))), h('tbody', w.glossary.map((g, i) => h('tr', h('td', h('strong', g.term)), h('td', h('input', { type: 'text', value: g.zh || '', 'aria-label': t('中文', 'Chinese'), style: { 'min-width': '100px' }, oninput: (e) => { g.zh = e.target.value; touch(); } })), h('td', h('small', g.meaning)), h('td', fromPaper({ ...g, tab: 'terms' })), h('td', btn('×', () => { w.glossary.splice(i, 1); touch(); redraw(); }, 'icon', { 'aria-label': t('删掉', 'Remove') })))))))] : null];
}
function zhPart() {
  const d = doc(); if (!d.paras.some((p) => isMostlyCJK(p.plain))) return [empty(t('稿件里没有中文段落', 'The manuscript has no Chinese paragraphs'))];
  const rs = zhChecks(d); const LV = { bad: [t('要改', 'Fix'), 'bad'], warn: [t('看一眼', 'Look'), 'warn'], info: [t('供参考', 'Info'), ''] };
  return [h('p.note', rs.length ? t(`${rs.reduce((a, r) => a + r.hits.length, 0)} 处可能不合规范。公式、引用、标签里面的不算。`, `${rs.reduce((a, r) => a + r.hits.length, 0)} possible issues. Math, citations and labels are skipped.`) : t('没有发现问题', 'No problems found')),
    h('div.cards', rs.map((r) => h('article.card', h('header', tag(...LV[r.level])), h('p', r.text), h('div.row', r.hits.slice(0, 30).map(([a, b, l]) => btn(l || t('看原处', 'Show'), () => jump(a, b))), r.hits.length > 30 && h('small', t(`还有 ${r.hits.length - 30} 处`, `${r.hits.length - 30} more`))))))];
}

// ---------- 41 中英对照 ----------
export async function bilingual(el) {
  if (!S.p) { noPaper(el); return; } const w = W(); const tk = task('write/bi'); const zhPaper = paperLang() === 'Chinese'; const k = w.biSec || ''; const s = secKey(k); const rows = s ? (w.bi[k] ||= []) : [];
  const tr = async (r, dir, signal) => { const src = dir === 'en' ? r.zh : r.en; if (!src.trim()) return; const out = await chat({ task: dir === 'en' ? t('中英对照：译成英文', 'Bilingual: to English') : t('中英对照：译成中文', 'Bilingual: to Chinese'), signal, system: dir === 'en' ? `Task: turn the author's Chinese paragraph into polished English academic prose for this paper. Follow the content and order of ideas; do not add facts, numbers or citations; write [TO ADD: ...] where something is unclear. Keep all LaTeX commands, math, labels and \\cite keys exactly. Reuse the paper's own terms.\nReturn: <text>the English paragraph</text>` : 'Task: translate this English paragraph into Simplified Chinese so the author can check its meaning. Be faithful rather than elegant. Keep LaTeX commands, math and citations as they are.\nReturn: <text>the Chinese paragraph</text>', user: `${brief()}\n\nParagraph:\n${src}` }); r[dir] = one(out, 'text')?.text || out; touch(); };
  const run = (dir) => tk.run(dir === 'en' ? t('正在译成英文…', 'Translating to English…') : t('正在译成中文…', 'Translating to Chinese…'), async ({ signal, say }) => { const xs = rows.filter((r) => (dir === 'en' ? r.zh.trim() && !r.en.trim() : r.en.trim() && !r.zh.trim())); if (!xs.length) throw new Error(t('没有空着要翻的段落', 'No empty paragraphs to translate')); let n = 0; await pool(xs, 2, async (r) => { await tr(r, dir, signal); say(`${++n} / ${xs.length}`); }); draw(); });
  const load = () => { if (!s) { toast(t('先选一节', 'Choose a section first'), 'bad'); return; } rows.splice(0, rows.length, ...sectionParas(doc(), s, false).map((p) => { const x = stripComments(p.text).trim(); return { id: uid(), zh: zhPaper ? x : '', en: zhPaper ? '' : x, orig: p.text }; })); touch(); draw(); };
  const commit = () => { const side = zhPaper ? 'zh' : 'en'; let n = 0; const es = []; for (const r of rows) { if (r.orig && r[side].trim() && r[side].trim() !== stripComments(r.orig).trim()) es.push(...queue([{ old: r.orig, new: r[side], task: t('中英对照', 'Bilingual'), why: t('来自中英对照', 'From the bilingual view') }])); } const fresh = rows.filter((r) => !r.orig && r[side].trim()); if (fresh.length) es.push(...insertInto(s, fresh.map((r) => r[side].trim()).join('\n\n'), { task: t('中英对照', 'Bilingual'), extra: fresh.map((r) => r.zh + r.en).join('\n') })); n = es.length; fill(res, n ? editList(es) : h('p.note', t('稿件这一侧没有变化', 'Nothing changed on the manuscript side'))); };
  const res = h('div'); const grid = h('div.bi');
  const draw = () => fill(grid, rows.length ? rows.map((r, i) => { const st = task(`write/bi/${r.id}`); return h('div.bi-row', h('div', h('small', `${i + 1} · 中文`), area(r.zh, (v) => { r.zh = v; touch(); }, { rows: Math.max(3, Math.ceil(r.zh.length / 60)), 'aria-label': t(`第 ${i + 1} 段中文`, `Paragraph ${i + 1} Chinese`) })), h('div.bi-mid', btn('→', () => st.run(t('译成英文…', 'To English…'), async ({ signal }) => { await tr(r, 'en', signal); draw(); }), 'icon', { title: t('译成英文', 'Translate to English'), 'aria-label': t('译成英文', 'Translate to English') }), btn('←', () => st.run(t('译成中文…', 'To Chinese…'), async ({ signal }) => { await tr(r, 'zh', signal); draw(); }), 'icon', { title: t('译成中文', 'Translate to Chinese'), 'aria-label': t('译成中文', 'Translate to Chinese') }), btn('×', () => { rows.splice(i, 1); touch(); draw(); }, 'icon', { 'aria-label': t('删掉这一段', 'Remove this paragraph') })), h('div', h('small', 'English'), area(r.en, (v) => { r.en = v; touch(); }, { rows: Math.max(3, Math.ceil(r.en.length / 90)), 'aria-label': t(`第 ${i + 1} 段英文`, `Paragraph ${i + 1} English`), class: 'paper' })), st.el); }) : empty(t('选一节，从稿件读入，或者自己一段段加。左边写中文，右边是英文，一段对一段。', 'Choose a section, load it from the manuscript, or add paragraphs yourself. Chinese on the left, English on the right, paragraph by paragraph.')));
  fill(el, head(t('中英对照', 'Bilingual drafting'), t('先用中文把意思写清楚，再一段段变成英文；也能把英文稿翻回中文核对意思。写进稿件前都会先进修改队列。', 'Write the meaning in Chinese, then turn each paragraph into English; or translate English back to check the meaning. Changes go through the edit queue.')),
    row(h('label.check', t('哪一节', 'Section'), secSelect(k, (v) => { w.biSec = v; touch(); refresh(); })), btn(t('从稿件读入这一节', 'Load this section'), load), btn(t('加一段', 'Add a paragraph'), () => { if (!s) { toast(t('先选一节', 'Choose a section first'), 'bad'); return; } rows.push({ id: uid(), zh: '', en: '', orig: '' }); touch(); draw(); })),
    row(btn(t('空着的英文都翻出来', 'Fill all empty English'), () => run('en'), 'main'), btn(t('空着的中文都翻出来', 'Fill all empty Chinese'), () => run('zh')), btn(t(`把${zhPaper ? '中文' : '英文'}一侧写进稿件`, `Write the ${zhPaper ? 'Chinese' : 'English'} side into the manuscript`), commit)), tk.el, grid, res);
  draw();
}
