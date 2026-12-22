// 核心逻辑测试：运行 tools\serve.ps1，再打开 http://localhost:8765/tests/
import * as L from '../js/latex.js';
import * as B from '../js/bib.js';
import * as D from '../js/diff.js';
import { makeZip, crc32 } from '../js/zip.js';
import { parseItems } from '../js/ai.js';
import { locate } from '../js/edits.js';
import { chunk, verifyQuote } from '../js/pdf.js';
import { splitLetter } from '../js/views/revise.js';
import { citeInto } from '../js/views/refs.js';
import { styleStats } from '../js/views/language.js';

const out = document.getElementById('out'); let pass = 0; let fail = 0;
const eq = (a, b) => { const x = JSON.stringify(a); const y = JSON.stringify(b); if (x !== y) throw new Error(`got  ${x}\nwant ${y}`); };
const yes = (v, m) => { if (!v) throw new Error(m || 'expected true'); };
const test = async (name, fn) => { const p = document.createElement('div'); try { await fn(); pass++; p.className = 'ok'; p.textContent = '✓ ' + name; } catch (e) { fail++; p.className = 'no'; p.textContent = `✗ ${name}\n${e.message}`; } out.append(p); };
const P = (files, main = 'main.tex') => L.parse(L.flatten(new Map(Object.entries(files)), main));

await test('注释屏蔽后位置不变，\\% 不算注释', () => { const s = 'a 5\\% b % note\nc'; const m = L.maskComments(s); eq(m.length, s.length); eq(m, 'a 5\\% b       \nc'); });
await test('\\input 展开，位置能换算回原文件', () => {
  const f = { 'main.tex': 'A\n\\input{sec/one}\nB\n%\\input{sec/two}\n', 'sec/one.tex': 'ONE\n\\input{sec/two}', 'sec/two.tex': 'TWO' }; const x = L.flatten(new Map(Object.entries(f)), 'main.tex');
  eq(x.text, 'A\nONE\nTWO\nB\n%\\input{sec/two}\n'); eq(L.toFile(x, x.text.indexOf('TWO') + 1), { file: 'sec/two.tex', pos: 1 }); const b = L.toFile(x, x.text.indexOf('B')); eq(f[b.file][b.pos], 'B'); eq(L.toDoc(x, 'sec/one.tex', 0), x.text.indexOf('ONE'));
});
await test('循环 \\input 不会卡死，缺文件会报告', () => { const x = L.flatten(new Map([['a.tex', 'x\\input{b}'], ['b.tex', 'y\\input{a}\\input{nope}']]), 'a.tex'); yes(x.text.startsWith('xy')); eq(x.missing, ['nope']); });
await test('章节编号、层级和段落', () => {
  const d = P({ 'main.tex': '\\documentclass{article}\\title{T \\thanks{x} Y}\\begin{document}\\begin{abstract}\nThis is the abstract text here.\n\\end{abstract}\n\\section{One}\nFirst paragraph is long enough.\n% a comment line\nstill the same paragraph here.\n\n\\begin{figure}\nignored words in the figure\n\\end{figure}\nSecond paragraph is also long enough.\n\\subsection{Sub $x$}\nThird paragraph is long enough too.\n\\section*{Thanks}\nNobody in particular, thank you all.\n\\end{document}' });
  eq(d.title, 'T Y'); eq(d.sections.map((s) => [s.num, s.title]), [['', 'Abstract'], ['1', 'One'], ['1.1', 'Sub x'], ['', 'Thanks']]); eq(d.paras.length, 5); yes(d.paras[1].text.includes('still the same')); eq(L.sectionParas(d, d.sections[1]).length, 3); eq(L.sectionParas(d, d.sections[1], false).length, 2);
});
await test('引用、标签、图表', () => { const d = P({ 'main.tex': '\\begin{document}See~\\cite{a, b} and \\citep[p.~3]{c}, Fig.~\\ref{fig:x}.\n\\begin{figure*}\\includegraphics[width=1cm]{f/x.pdf}\\caption{A {nested} cap}\\label{fig:x}\\end{figure*}\\end{document}' }); eq(d.cites.flatMap((c) => c.keys), ['a', 'b', 'c']); eq(d.refs.map((r) => r.key), ['fig:x']); eq([d.floats[0].caption, d.floats[0].label, d.floats[0].images[0]], ['A nested cap', 'fig:x', 'f/x.pdf']); });
await test('读出各种写法的批注', () => {
  const s = ['\\newcommand{\\ab}[1]{{\\color{cyan}[\\bf Ann: #1]}}', '% {\\color{red} Bob: Please expand this ``part".}', '% {\\color{blue}[Symbol not defined!! Define it in II-A.]}', '%{\\color{red} Bob: Unclosed brace comment, e.g., with more', '% ', '% a second line of the same comment', 'Text. \\ab{check this number}', '% \\renewcommand{\\x}{0.95}', '% \\begin{figure}[t]', '% Lee: define it first', '% just an ordinary remark', 'Sentence here. % {\\color{red} Kim: cite something}'].join('\n');
  const c = L.findComments(s); eq(c.map((x) => x.who), ['Bob', '', 'Bob', 'Ann', 'Lee', 'Kim']); eq(c[0].text, 'Please expand this "part".'); eq(c[1].text, 'Symbol not defined!! Define it in II-A.'); yes(c[2].text.endsWith('a second line of the same comment'), c[2].text); eq(c[3].text, 'check this number');
});
await test('跨多行的 TODO，\\ref 保持原样', () => { const c = L.findComments('x\n% TODO(author): confirm that (i) the\n%   update in Sec.~\\ref{sec:a} is\n%   final.\n% TODO: next one here\n\\section{A}'); eq(c.map((x) => [x.who, x.text]), [['TODO', 'confirm that (i) the update in Sec.~\\ref{sec:a} is final.'], ['TODO', 'next one here']]); });
await test('断句不会被 e.g.、Fig.、小数和公式骗到', () => { const s = 'We use MUSIC, e.g., in Fig. 3 at 3.5 dB. It works ($a. B$ holds). See Smith et al. for more! 中文一句。再来一句。'; eq(L.sentences(s).map((x) => x.text), ['We use MUSIC, e.g., in Fig. 3 at 3.5 dB.', 'It works ($a. B$ holds).', 'See Smith et al. for more!', '中文一句。', '再来一句。']); for (const x of L.sentences(s)) eq(s.slice(x.from, x.to), x.text); });
await test('去掉 LaTeX 命令', () => eq(L.detex('The \\textbf{gain} is $3$~dB~\\cite{a}, see Eq.~\\eqref{e}, 5\\% more.'), 'The gain is x dB, see Eq. 1, 5% more.'));
await test('BibTeX：大小写、嵌套花括号、引号、重音', () => {
  const b = B.parseBib('% c\n@Article{K1, title={A {DOA} Study}, DOI={10.1/ABC}, author={M{\\"u}ller, J. and Li Chen}, year=2020, pages = "1--9" }\n@comment{x}\n@misc{K2,\n title = "Two, {T}hree",\n year = {2021}\n}'); eq(b.map((x) => x.key), ['K1', 'K2']); eq([b[0].title, b[0].doi, b[0].pages, b[0].authors], ['A DOA Study', '', '1–9', [{ family: 'Müller', given: 'J.' }, { family: 'Chen', given: 'Li' }]]); eq(b[1].title, 'Two, Three');
  const x = B.parseBib('@article{a,doi={https://doi.org/10.1109/TAP.1986.1143830},title={t}}')[0]; eq(x.doi, '10.1109/tap.1986.1143830');
});
await test('写出的 BibTeX 能再读回来', () => { const x = { type: 'journal-article', title: 'A & B: 50% off', authors: [{ family: 'Roy', given: 'R.' }], venue: 'IEEE T', volume: '3', number: '', pages: '1-9', year: '1990', doi: '10.1109/29.32276' }; const k = B.makeKey(x, new Set(['roy1990'])); const b = B.parseBib(B.toBibtex(x, k))[0]; eq([b.key, b.title, b.year, b.doi, b.pages], [k, 'A & B: 50% off', '1990', '10.1109/29.32276', '1–9']); });
await test('标题相似度', () => { yes(B.similar('Multiple emitter location and signal parameter estimation', 'Multiple Emitter Location and Signal Parameter Estimation.') > 0.98); yes(B.similar('Deep DOA estimation', 'A survey of graph databases') < 0.4); });
await test('词级对比能还原两边', () => { for (const [a, b] of [['the quick brown fox', 'the slow brown fox jumps'], ['', 'x'], ['abc def', ''], ['Use $T$ sample', 'Use a sample of $T$ points'], ['中文句子一', '中文的句子二']]) { const o = D.diffWords(a, b); eq(o.filter((x) => x[0] <= 0).map((x) => x[1]).join(''), a); eq(o.filter((x) => x[0] >= 0).map((x) => x[1]).join(''), b); } });
await test('随机改动 200 次：“找到 / 改成”清单演算后都等于新稿', () => {
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; }; const W = 'the array signal noise model error we show that results improve with data and training $x$ \\cite{a}'.split(' '); const line = () => Array.from({ length: 5 + rnd(60) }, () => W[rnd(W.length)]).join(' ') + '.';
  for (let i = 0; i < 200; i++) { const a = Array.from({ length: 3 + rnd(20) }, () => (rnd(4) ? line() : '')); const b = a.slice(); for (let k = 0; k < 1 + rnd(5); k++) { const j = rnd(b.length || 1); const op = rnd(4); if (op === 0) b.splice(j, 0, line()); else if (op === 1 && b.length > 1) b.splice(j, 1); else if (b[j]) { const w = b[j].split(' '); w[rnd(w.length)] = 'CHANGED' + k; if (op === 3) w.splice(rnd(w.length), 2); b[j] = w.join(' '); } } const r = D.editSteps(a.join('\n'), b.join('\n')); yes(r.ok, `case ${i}`); }
});
await test('ZIP 结构和校验值', async () => { eq(crc32(new TextEncoder().encode('123456789')), 0xcbf43926); const z = makeZip([{ name: '图/a.txt', data: 'hello' }, { name: 'b.bin', data: new Uint8Array([1, 2, 3]) }]); const u = new DataView(await z.arrayBuffer()); eq(u.getUint32(0, true), 0x04034b50); eq(u.getUint32(u.byteLength - 22, true), 0x06054b50); eq(u.getUint16(u.byteLength - 12, true), 2); const at = u.getUint32(u.byteLength - 6, true); eq(u.getUint32(at, true), 0x02014b50); });
await test('解析 AI 回答：LaTeX 反斜杠原样保留，没写完的丢掉', () => { const x = parseItems('hi <edit p="P12" cat="a"><old>\\frac{a}{b} < \\nu \\cite{x}</old><new>\\beta &  y</new><why>w</why></edit>\n<edit p="13"><old>cut', 'edit'); eq(x, [{ p: 'P12', cat: 'a', old: '\\frac{a}{b} < \\nu \\cite{x}', new: '\\beta &  y', why: 'w' }]); eq(parseItems('<s><b>1</b><b>2</b></s>', 's'), [{ b: ['1', '2'] }]); });
await test('定位原句：换行不同也能找到，多处取最近的', () => { eq(locate('a b\n c d. a b c d.', 'a b c d.', 99), { from: 10, to: 18, count: 1 }); eq(locate('x a\n  b y', 'a b').from, 2); eq(locate('foo bar foo', 'foo', 9).from, 8); eq(locate('abc', 'zzz'), null); eq(locate('one two\n% note\nthree four', 'one two three'), { from: 0, to: 20, count: 1, masked: true }); });
await test('PDF 分块带页码，引文核对能纠正页码、识破编造', () => { const pages = ['Intro text about arrays. '.repeat(80), 'The error drops to 0.8 degrees at 0 dB. '.repeat(3)]; const c = chunk(pages); yes(c.length > 1); eq(c.at(-1).page, 2); eq(verifyQuote('error drops to 0.8 degrees', pages, 1), 2); eq(verifyQuote('error rises to 9 degrees overall', pages, 1), null); });
await test('拆分审稿信', () => { const x = splitLetter('Dear authors,\n\nReviewer 1\n1. The novelty is not clear to me.\ncontinued here\n2. Figure 3 is unreadable, fix it.\n\nReviewer #2:\n- Please add a comparison with X.'); eq(x.map((y) => y.who), ['Reviewer 1', 'Reviewer 1', 'Reviewer #2']); yes(x[0].text.endsWith('continued here')); });
await test('插入引用的位置', () => { eq(citeInto('It is known.', 'k'), 'It is known~\\cite{k}.'); eq(citeInto('It is known~\\cite{a}.', 'k'), 'It is known~\\cite{a,k}.'); eq(citeInto('It is known~\\cite{k}.', 'k'), 'It is known~\\cite{k}.'); eq(citeInto('众所周知。', 'k'), '众所周知~\\cite{k}。'); });
await test('文风统计', () => { const s = styleStats('We show that the error is reduced by our method. The array was calibrated before each run.'); eq(s.avg, 9); yes(s.passive > 0 && s.we > 0); });

// ---------- 集成：导入 → 排队 → 接受 → 退回 → 打包 ----------
import * as ST from '../js/store.js';
import * as E from '../js/edits.js';
import { runRules } from '../js/rules.js';
import { makePptx } from '../js/pptx.js';
import { letterIssues } from '../js/views/revise.js';
import { disclosure } from '../js/views/submit.js';
const blob = (s) => new Blob([s]); const keep = localStorage.getItem('pw.last');
const MAIN = '\\documentclass{article}\r\n\\newcommand{\\lee}[1]{{\\color{red}[Lee: #1]}}\r\n\\begin{document}\r\n\\section{One}\r\nThe gain is $3$~dB at low SNR~\\cite{a}. We like it very much indeed.\r\n% {\\color{red} Lee: say more here}\r\nAnother sentence follows the note.\r\n\\input{two}\r\n\\bibliography{r}\r\n\\end{document}\r\n';
const mk = () => ST.importFiles([{ path: 'p/main.tex', blob: blob(MAIN) }, { path: 'p/two.tex', blob: blob('\\section{Two}\nThe the method works on all arrays, see Fig.~\\ref{nope}.\n') }, { path: 'p/r.bib', blob: blob('@article{a, title={Alpha beta gamma}, author={X, Y}, journal={J}, year={2020}}\n@article{z, title={Never cited work}, author={X, Y}, journal={J}, year={2020}}') }, { path: 'p/main.aux', blob: blob('x') }, { path: 'p/fig/x.png', blob: blob('png') }], { name: 'test' });
await test('导入：认出主稿件、批注、子文件，忽略编译垃圾', async () => { const p = await mk(); eq(p.main, 'main.tex'); eq(p.files.map((f) => f.path), ['main.tex', 'two.tex', 'r.bib', 'fig/x.png']); eq(p.comments.map((c) => [c.who, c.text, c.sec]), [['Lee', 'say more here', 'one']]); eq(ST.doc().sections.map((s) => s.title), ['One', 'Two']); eq(ST.bib().length, 2); eq(ST.pullComments(), 0); });
await test('接受 → 写进工作稿并记账；退回 → 完全还原；原稿始终不变', () => {
  const p = ST.S.p; const f = ST.file('main.tex'); const before = f.text; const [e] = E.queue([{ old: 'We like it very much indeed.', new: 'It is stable.', task: '润色', why: 'w' }]); eq(E.pending().length, 1); yes(E.accept(e)); eq(e.state, 'accepted'); eq(E.pending().length, 0); yes(f.text.includes('It is stable.') && !f.text.includes('very much')); eq(p.log.filter((l) => l.kind === 'accept').length, 1); eq(f.orig, before); E.undo(e); eq(f.text, before); eq(e.state, 'todo'); eq(p.log.filter((l) => l.kind === 'accept').length, 0); E.reject(e);
});
await test('改动跨子文件时写回正确的文件', () => { const [e] = E.queue([{ old: 'The the method works on all arrays,', new: 'The method works on the arrays we tested,' }]); eq(e.file, 'two.tex'); E.accept(e); yes(ST.file('two.tex').text.includes('we tested, see Fig.')); eq(ST.changed().map((x) => x.path), ['two.tex']); E.undo(e); E.reject(e); });
await test('句子中间夹着批注：能改，批注不丢', () => { const f = ST.file('main.tex'); const b = f.text; const [e] = E.queue([{ old: 'We like it very much indeed. Another sentence follows the note.', new: 'One sentence now.' }]); eq(e.state, 'todo'); E.accept(e); yes(f.text.includes('One sentence now.\n% {\\color{red} Lee: say more here}\n'), f.text); E.undo(e); eq(f.text, b); E.reject(e); });
await test('把关：假数字、假引用、丢引用、丢标签、花括号', () => { const o = 'The gain is $3$~dB at low SNR~\\cite{a} \\label{q}.'; eq(E.guard(o, o).length, 0); eq(E.guard(o, 'The gain is $47$~dB at low SNR~\\cite{a} \\label{q}.').length, 1); eq(E.guard(o, 'The gain is $3$~dB at low SNR~\\cite{a,ghost} \\label{q}.').length, 1); eq(E.guard(o, 'The gain is $3$~dB.').length, 2); eq(E.guard(o, o + '}').length, 1); });
await test('原文里没有的句子不会被乱改', () => { const [e] = E.queue([{ old: 'This was never in the paper.', new: 'x' }]); eq(e.state, 'lost'); });
await test('规则体检抓到已知问题', () => { const s = runRules().map((x) => x.text + x.hits.map((y) => y[2]).join()).join('\n'); for (const k of ['nope', 'z', 'The the']) yes(s.includes(k), k + '\n' + s); });
await test('打包：换行符还原，图片也在', async () => { const u = new TextDecoder().decode(await (await ST.zipBlob()).arrayBuffer()); yes(u.includes(MAIN)); yes(u.includes('fig/x.png')); });
await test('回复信：没改却说改了会被指出来', () => { const c = { reply: 'We have revised the section accordingly.', status: 'done' }; eq(letterIssues(c, []).length, 1); eq(letterIssues(c, [{}]).length, 0); });
await test('披露声明如实写数量', () => { yes(disclosure({ log: [], edits: [] }, false).startsWith('No generative AI')); const s = disclosure({ log: [{ kind: 'run', model: 'm1', task: '润色' }], edits: [{ state: 'accepted', task: '润色', sec: '1 One' }, { state: 'rejected', task: '润色' }] }, false); yes(s.includes('proposed 2 edits') && s.includes('accepted 1') && s.includes('language editing'), s); });
await test('pptx 各部分都是合法 XML', async () => { const b = makePptx([{ title: 'A & <B>', bullets: ['x'], notes: 'n' }, { title: '二', bullets: ['0.8° & "q"'], notes: 'a\nb' }]); const s = new TextDecoder().decode(await b.arrayBuffer()); const xs = s.match(/<\?xml[\s\S]*?(?=PK\x03\x04|PK\x01\x02)/g); yes(xs.length > 15); for (const x of xs) yes(!new DOMParser().parseFromString(x, 'application/xml').querySelector('parsererror'), x.slice(0, 200)); });
await ST.removeProject(ST.S.p.id); if (keep) localStorage.setItem('pw.last', keep);

// ---------- 起草：模板、Markdown、Word、数据表、文献导入、后台任务 ----------
import * as MD from '../js/mdtex.js';
import { makePaper, TEMPLATES } from '../js/templates.js';
import * as RD from '../js/readers.js';
import { makeDocx, mathText } from '../js/docx.js';
import { task as jobTask, running } from '../js/jobs.js';
import { W, insertInto, pointLines, paraKey, rewritePara, freshKey } from '../js/views/write/common.js';
import { refsAt, parseAuthors, sameTitle, pageChunks } from '../js/views/write/take.js';
import { chat } from '../js/ai.js';
import { extractPdf, toLines } from '../js/figx.js';
import { tabularRows, srcAssets, assetIssues } from '../js/views/write/assets.js';
import { makeTestPdf, makeBelowPdf, makeLongPdf } from './pdfgen.js';
import { symbolsOf, abbrevsOf, zhChecks } from '../js/views/write/norms.js';
import { parseRefs, planRefs } from '../js/views/write/read.js';
import { vaultNote } from '../js/views/write/progress.js';
import { snapshot, restore } from '../js/track.js';
const PT = (s, m = 'm.tex', o) => L.parse(L.flatten(new Map([[m, s]]), m), o);
await test('Markdown 行内：引用、强调、公式、转义', () => { eq(MD.inlineTex('The **gain** is $a_1$ and 50% [@k1; @k2], see @fig:x and `x_y`.'), 'The \\textbf{gain} is $a_1$ and 50\\% \\cite{k1,k2}, see \\ref{fig:x} and \\texttt{x\\_y}.'); eq(MD.inlineTex('Keep \\cite{a} and *it*'), 'Keep \\cite{a} and \\emph{it}'); });
await test('Markdown 整篇转 LaTeX：标题、摘要、章节、要点注释、列表、表、图、公式', () => {
  const tex = MD.mdToTex('# A Title\n\n## Abstract\n\nShort abstract here.\n\n## Introduction {#sec:intro}\n\n<!-- · point one -->\nText with $x$.\n\n- one\n- two\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\nTable: Results {#tab:r}\n\n![A cap](fig.png){#fig:a}\n\n$$\ny = x\n$$ {#eq:y}\n', { tplId: 'article' });
  for (const k of ['\\title{A Title}', '\\begin{abstract}\nShort abstract here.\n\\end{abstract}', '\\section{Introduction}\\label{sec:intro}', '% · point one', '\\item one', '1 & 2 \\\\', '\\caption{Results}', '\\label{tab:r}', '\\includegraphics[width=\\linewidth]{fig.png}', '\\label{fig:a}', '\\begin{equation}\ny = x\n\\label{eq:y}\n\\end{equation}']) yes(tex.includes(k), k + '\n---\n' + tex);
  const d = PT(tex); eq(d.sections.map((s) => s.title), ['Abstract', 'Introduction']); eq(L.findComments(tex).length, 0); yes(tex.indexOf('\\section{Introduction}') < tex.indexOf('\\bibliographystyle'));
});
await test('新论文骨架：每个模板都能解析出章节，要点注释不会被当成批注', () => {
  for (const tp of TEMPLATES()) for (const md of [false, true]) { const [f] = makePaper({ tplId: tp.id, title: 'T & U', authors: ['Ann Lee', 'Bo Li'], secs: [{ title: 'Introduction', level: 1, points: ['why it matters'] }, { title: 'Method', level: 1, points: [] }, { title: 'Setup', level: 2, points: ['data'] }], md, keywords: 'a, b' });
    const d = PT(f.text, f.path, { markdown: md }); const xs = d.sections.filter((s) => !s.abstract && !/摘要|abstract/i.test(s.title)).map((s) => s.title); yes(JSON.stringify(xs) === '["Introduction","Method","Setup"]', `${tp.id} ${md}: ${JSON.stringify(xs)}`); eq(L.findComments(f.text).length, 0); if (!md) yes(f.text.includes('\\bibliography{references}') && f.text.includes('T \\& U'), tp.id); }
});
await test('Markdown 稿件：摘要、[@key] 引用、图、注释都能读出', () => { const d = PT('# T\n\n## 摘要\n\n这是一段足够长的中文摘要内容用于测试。\n\n## Method\n\n<!-- · a point that is long enough to count -->\nWe follow [@roy1989; @li2021] closely here.\n\n![Cap](f.png){#fig:a}\n', 'p.md', { markdown: true }); eq(d.title, 'T'); eq(d.sections.map((s) => [s.title, !!s.abstract]), [['摘要', true], ['Method', false]]); eq(d.paras.length, 2); eq(d.cites[0].keys, ['roy1989', 'li2021']); eq(d.floats[0].label, 'fig:a'); });
await test('CSV：引号、分号、加粗最好值；结果描述里对不上的数字会被找出来', () => {
  const rows = RD.parseCsv('Method;RMSE;Time\n"Ours, v2";0.82;1.3\nMUSIC;1.91;4.0\n'); eq(rows, [['Method', 'RMSE', 'Time'], ['Ours, v2', '0.82', '1.3'], ['MUSIC', '1.91', '4.0']]);
  const tex = RD.csvTable(rows, { caption: 'R', label: 'tab:r', digits: 2, best: 'min' }); yes(tex.includes('Ours, v2 & \\textbf{0.82} & \\textbf{1.30} \\\\') && tex.includes('MUSIC & 1.91 & 4.00'), tex);
  eq(RD.strayNumbers('Ours reaches 0.82 vs 1.91, a gain of 1.09 (57%), in 37.5 ms.', RD.tableNumbers(rows)), ['37.5']);
});
await test('RIS 和 CSL JSON；导入时去重、给冲突的 key 改名', () => {
  const ris = 'TY  - JOUR\nAU  - Roy, Richard\nAU  - Kailath, T.\nTI  - ESPRIT estimation\nPY  - 1989///\nJO  - IEEE Trans\nVL  - 37\nSP  - 984\nEP  - 995\nDO  - 10.1109/29.32276\nER  - \n';
  const x = RD.parseRis(ris)[0]; eq([x.title, x.year, x.pages, x.doi, x.authors[0].family], ['ESPRIT estimation', '1989', '984-995', '10.1109/29.32276', 'Roy']);
  const csl = JSON.stringify([{ type: 'paper-conference', title: 'Deep DOA', author: [{ family: 'Li', given: 'X' }], issued: { 'date-parts': [[2021]] }, 'citation-key': 'li2021' }]); const c = RD.parseCsl(csl)[0]; eq([c.type, c.year, c.key], ['proceedings-article', '2021', 'li2021']);
  const r = planRefs([...parseRefs('a.ris', ris), ...parseRefs('b.json', csl), ...parseRefs('c.bib', '@article{li2021, title={Deep DOA}}')], [{ key: 'li2021', title: 'Something else', doi: '' }, { key: 'old', title: 'ESPRIT estimation', doi: '' }]);
  eq(r.dup, 2); eq(r.out.length, 1); yes(r.out[0].key !== 'li2021' && r.out[0].text.startsWith(`@inproceedings{${r.out[0].key},`), JSON.stringify(r.out));
});
await test('公式转成可读文字；zip 能解开；Word 各部分是合法 XML，编号、引用、参考文献都在', async () => {
  eq(mathText('\\hat{\\theta}_k = \\frac{1}{K}\\sum x_k^2 \\leq \\alpha'), 'θₖ = 1/K∑ xₖ² ≤ α'); eq(mathText('\\mathbf{x}(t)\\in\\mathbb{C}^{M}'), 'x(t)∈C^(M)'); eq(mathText('\\lambda\\mathcal{L}_{\\text{con}} + \\mathbf{R}^{\\mathrm{H}}'), 'λL_(con) + Rᴴ'); eq(new TextDecoder().decode((await RD.unzip(makeZip([{ name: 'a/b.txt', data: 'hello' }]))).get('a/b.txt')), 'hello');
  const d = PT('\\documentclass{article}\\title{My Paper}\\begin{document}\\begin{abstract}An abstract with \\textbf{bold}.\\end{abstract}\n\\section{Intro}\\label{sec:i}\nWe cite~\\cite{a,b} and see Fig.~\\ref{fig:x}, Table~\\ref{tab:t} and \\eqref{eq:e}. Unit \\SI{3}{\\decibel}.\n\\begin{equation}\\theta = \\frac{1}{2}\\label{eq:e}\\end{equation}\n\\begin{itemize}\\item one \\item two\\end{itemize}\n\\begin{figure}\\includegraphics{x.png}\\caption{A fig}\\label{fig:x}\\end{figure}\n\\begin{table}\\caption{A tab}\\label{tab:t}\\begin{tabular}{ll}\\toprule A & B \\\\ \\midrule 1 & 2 \\\\ \\bottomrule\\end{tabular}\\end{table}\n\\end{document}');
  const blob = await makeDocx({ d, bibs: [{ key: 'a', authors: [{ family: 'Roy', given: 'R.' }], title: 'ESPRIT', venue: 'IEEE T', year: '1989' }], image: async () => null, authors: 'Ann' });
  const parts = await RD.unzip(blob); yes(parts.has('word/document.xml') && parts.has('[Content_Types].xml')); for (const [n, u] of parts) if (/\.(xml|rels)$/.test(n)) yes(!new DOMParser().parseFromString(new TextDecoder().decode(u), 'application/xml').querySelector('parsererror'), n);
  const txt = await RD.docxText(blob); for (const k of ['# My Paper', 'Abstract', '1 Intro', '[1, 2]', 'Fig.\u00a01', 'Table\u00a01', '(1)', '3 dB', 'θ = 1/2', '• one', 'A tab', 'A | B', 'References', 'R. Roy, “ESPRIT,” IEEE T, 1989.', 'b (not in the .bib)']) yes(txt.includes(k), k + '\n---\n' + txt);
});
await test('后台任务：页面换掉以后照样跑完，回来能看到进度和错误', async () => {
  let go; const gate = new Promise((r) => { go = r; }); const t1 = jobTask('t/x'); document.body.append(t1.el); const p = t1.run('Testing…', async ({ say }) => { say('halfway'); await gate; return 42; });
  t1.el.remove(); const t2 = jobTask('t/x'); document.body.append(t2.el); yes(t2.el.textContent.includes('halfway'), t2.el.textContent); eq(running().length, 1); eq(await t2.run('again', async () => 1), undefined);
  go(); eq(await p, 42); eq(running().length, 0); eq(t2.el.textContent, ''); t2.el.remove();
  const t3 = jobTask('t/y'); document.body.append(t3.el); eq(await t3.run('x', async () => { throw new Error('boom'); }), undefined); yes(t3.el.textContent.includes('boom'), t3.el.textContent); t3.el.remove();
});
await test('符号、缩写、中文规范的本地检查', () => {
  const d = PT('\\documentclass{article}\\begin{document}\\section{A}\nLet $\\theta_k$ denote the angle and $\\mathbf{x}$ the signal. Then $y = \\theta_k + z$ holds.\nWe use direction of arrival (DOA) estimation; the MUSIC method and DOA again.\n\n\\section{B}\n本文的采样率为10Hz,误差很小。。我们用了这些方法得到结论。\n\\end{document}');
  const s = symbolsOf(d); eq(s.map((x) => [x.sym, x.n, x.def]), [['\\theta_k', 2, true], ['\\mathbf{x}', 1, true], ['y', 1, false], ['z', 1, false]]);
  const a = abbrevsOf(d); eq(a.map((x) => [x.abbr, x.n, x.def?.full || '']), [['DOA', 2, 'direction of arrival'], ['MUSIC', 1, '']]);
  eq(zhChecks(d).map((x) => x.hits.length), [1, 1, 1]);
});
await test('起草：段落插在对应要点下面并保持顺序；没有要点时插在本节末尾、参考文献之前', async () => {
  await ST.createProject('draft-test', [{ path: 'main.tex', text: '\\documentclass{article}\n\\begin{document}\n\\section{Method}\n% · first point\n% · second point\n\\section{Results}\nOld text of the results is here.\n\\bibliography{r}\n\\end{document}\n' }]);
  const m = ST.doc().sections[0]; eq(pointLines(m).map((x) => x.text), ['first point', 'second point']);
  const [a] = insertInto(m, 'Para one.', { after: '% · first point' }); const [b] = insertInto(ST.doc().sections[0], 'Para two.', { after: '% · second point' }); E.accept(b); E.accept(a);
  const [c] = insertInto(ST.doc().sections[1], 'New results para.'); E.accept(c);
  eq(ST.file('main.tex').text, '\\documentclass{article}\n\\begin{document}\n\\section{Method}\n% · first point\nPara one.\n\n% · second point\nPara two.\n\n\\section{Results}\nOld text of the results is here.\n\nNew results para.\n\\bibliography{r}\n\\end{document}\n');
  W().vault = '测向'; W().sec.method = { status: 'draft', owner: 'Ann', due: '2027-01-05' }; const note = vaultNote(W()); for (const k of ['type: draft', 'project: "[[测向]]"', 'status: 大纲', 'generator: paper-writing', '- [ ] 修改：「1 Method」（Ann） 📅 2027-01-05', '- [ ] 写完初稿：「2 Results」']) yes(note.includes(k), k + '\n' + note);
  await new Promise((r) => setTimeout(r, 80)); const n0 = W().snaps.length; const s1 = await snapshot('a'); const keepText = ST.file('main.tex').text; ST.setText('main.tex', keepText + '% x\n'); await restore(s1); eq(ST.file('main.tex').text, keepText); eq(W().snaps.length, n0 + 2);
  await ST.removeProject(ST.S.p.id);
});
await test('拆文章：找参考文献开头、拆作者名', () => {
  const s = `[page 1]\nIntroduction\nWe cite references here and there in the text. ${'Body text. '.repeat(60)}\n\n[page 9]\nREFERENCES\n[1] H. Krim and M. Viberg, Two decades...`; const at = refsAt(s); yes(at > 0 && s.slice(at).trim().startsWith('REFERENCES'), String(at)); eq(refsAt('References\n[1] too early in the text'), -1);
  yes(sameTitle('Two decades of array signal processing research: the parametric approach', 'Two decades of array signal processing research')); yes(!sameTitle('Deep learning', 'Deep learning for DOA estimation')); yes(!sameTitle('Array processing with sparse priors', 'Array processing with sparse priors and missing data revisited for radar'));
  eq(parseAuthors('Krim, H.; Viberg, M.'), [{ family: 'Krim', given: 'H.' }, { family: 'Viberg', given: 'M.' }]); eq(parseAuthors('Hamid Krim and Mats Viberg'), [{ family: 'Krim', given: 'Hamid' }, { family: 'Viberg', given: 'Mats' }]);
});
await test('拆文章：按新要点改写一段，段中批注不丢；接受以后这段的指纹跟着更新', async () => {
  await ST.createProject('split-test', [{ path: 'main.tex', text: '\\documentclass{article}\n\\begin{document}\n\\section{Intro}\nArrays are used widely in radar~\\cite{a}.\n% {\\color{red} Ann: shorten}\nThey need many snapshots.\n\n\\section{Method}\nWe estimate angles with a small network trained on few labels.\n\\end{document}\n' }]);
  const p = ST.doc().paras.find((x) => x.plain.includes('Arrays')); const key = paraKey(p); yes(key.startsWith('Arrays are used'), key);
  const oldFetch = window.fetch; const oldAi = localStorage.getItem('pw.ai'); let sent = '';
  localStorage.setItem('pw.ai', JSON.stringify({ provider: 'local', base: 'http://localhost:1/v1', model: 'mock' }));
  window.fetch = async (url, opt) => { sent = JSON.parse(opt.body).messages[1].content; const text = '<para>Arrays matter in radar~\\cite{a}, but they need many snapshots.</para><why>合成一句。</why>'; return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } }); };
  try {
    const [e] = await rewritePara(key, 'Say it in one sentence'); yes(!sent.includes('Ann: shorten'), sent); eq(e.old, 'Arrays are used widely in radar~\\cite{a}.\nThey need many snapshots.'); eq(e.flags, []); yes(E.accept(e));
    eq(ST.file('main.tex').text, '\\documentclass{article}\n\\begin{document}\n\\section{Intro}\nArrays matter in radar~\\cite{a}, but they need many snapshots.\n% {\\color{red} Ann: shorten}\n\n\\section{Method}\nWe estimate angles with a small network trained on few labels.\n\\end{document}\n');
    const x = { src: key, point: 'new point', orig: 'old point', edit: e.id }; freshKey(x); eq([x.orig, x.edit], ['new point', undefined]); yes(!!E.findQuote(x.src));
  } finally { window.fetch = oldFetch; if (oldAi === null) localStorage.removeItem('pw.ai'); else localStorage.setItem('pw.ai', oldAi); await ST.removeProject(ST.S.p.id); }
});
await test('AI 回空：说清是思考用完了输出长度还是中途断了；断了先自动重试一次', async () => {
  const oldFetch = window.fetch; const oldAi = localStorage.getItem('pw.ai'); localStorage.setItem('pw.ai', JSON.stringify({ provider: 'local', base: 'http://localhost:1/v1', model: 'mock' }));
  const sse = (...xs) => new Response(xs.map((x) => `data: ${typeof x === 'string' ? x : JSON.stringify(x)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } }); let n = 0;
  const err = async () => { try { await chat({ task: 'x', user: 'y', record: false }); return ''; } catch (e) { return e.message; } };
  try {
    window.fetch = async () => { n++; return sse({ choices: [{ delta: { reasoning_content: 'thinking…' } }] }, { choices: [{ delta: {}, finish_reason: 'length' }] }, '[DONE]'); };
    const m1 = await err(); yes(/最长输出|Max output/.test(m1) && /思考|thinking/.test(m1), m1); eq(n, 1);
    n = 0; window.fetch = async () => (++n === 1 ? sse({ choices: [{ delta: { reasoning_content: 'a' } }] }) : sse({ choices: [{ delta: { content: '<a>ok</a>' } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }] }));
    eq(await chat({ task: 'x', user: 'y', record: false }), '<a>ok</a>'); eq(n, 2);
    n = 0; window.fetch = async () => { n++; return sse({ choices: [{ delta: { content: '<think>never closed' } }] }); }; const m3 = await err(); yes(/中途断了|broke off/.test(m3), m3); eq(n, 2);
    window.fetch = async () => new Response(JSON.stringify({ error: { message: 'context too long' } }), { headers: { 'content-type': 'application/json' } }); eq(await err(), 'context too long');
  } finally { window.fetch = oldFetch; if (oldAi === null) localStorage.removeItem('pw.ai'); else localStorage.setItem('pw.ai', oldAi); }
  const cs = pageChunks(`[page 1]\n${'a'.repeat(7000)}\n\n[page 2]\n${'b'.repeat(7000)}\n\n[page 3]\nshort`, 12000); eq(cs.map((c) => [c.from, c.to]), [[1, 1], [2, 3]]);
});
await test('图表公式：按图注定位矢量图、三线表拆成单元格、按编号找公式、“Fig. 1 shows”不当图注', async () => {
  const { assets } = await extractPdf(makeTestPdf()); const F = assets.filter((a) => a.k === 'fig'); const T = assets.filter((a) => a.k === 'tab'); const Q = assets.filter((a) => a.k === 'eq');
  eq(F.map((a) => [a.label, a.page]), [['Fig. 1', 1], ['Fig. 2', 2]]); eq(F[0].title, 'RMSE versus SNR for the proposed estimator and the MUSIC baseline.');
  const b = F[0].box; yes(b.x0 <= 60 && b.x1 >= 284 && b.x1 < 300 && b.y0 > 190 && b.y0 <= 206 && b.y1 >= 350 && b.y1 < 362, JSON.stringify(b)); const b2 = F[1].box; yes(b2.x0 < 100 && b2.x1 > 505 && b2.y0 < 120 && b2.y1 < 278, JSON.stringify(b2));
  eq(T.map((a) => [a.label, a.title, a.head]), [['TABLE I', 'SIMULATION PARAMETERS', 1]]); eq(T[0].rows, [['Parameter', 'Value', 'Unit'], ['Elements', '8', '-'], ['Snapshots', '200', '-'], ['Spacing', '0.5', 'lambda']]);
  eq(Q.map((a) => a.no), ['1', '2']); eq(Q[0].hint, 'y(t) = A x(t) + n(t)'); eq(Q[1].hint.split('\n'), ['P', 'SNR =', 'N + 1']); yes(/modelled/.test(Q[0].ctx), Q[0].ctx);
  for (const a of assets) yes(a.blob instanceof Blob && a.blob.size > 200, a.label);
  const z = toLines([{ s: '图 3 中的曲线表明误差随着信噪比升高而下降，而且我们的方法在每个信噪比下都更低', x0: 50, x1: 300, y0: 92, y1: 102, base: 100, size: 10 }]); yes(!/^图 3 .*/.test('') && z.length === 1);
});
await test('图表：表题在表下面时不会配错表；一栏全是图也能截；断了的编号列出来', async () => {
  const { assets, missing } = await extractPdf(makeBelowPdf()); const T = assets.filter((a) => a.k === 'tab');
  eq(T.map((a) => [a.no, a.rows]), [['1', [['Room', 'Size'], ['Office', '140'], ['Hall', '600']]], ['2', [['Method', 'Score'], ['Ours', '98.2'], ['CNN', '94.3']]], ['3', [['Part', 'Time'], ['Train', '6.1'], ['Test', '0.2']]]]);
  const F = assets.filter((a) => a.k === 'fig'); eq(F.map((a) => [a.no, a.page, !!a.guess]), [['1', 2, false], ['2', 2, false], ['4', 2, false]]); for (const a of F) yes(a.box.x0 < 75 && a.box.x1 < 300 && a.box.y1 - a.box.y0 > 120 && a.box.y1 - a.box.y0 < 145, JSON.stringify(a.box));
  eq(missing.map((m) => [m.k, m.no]), [['fig', '3']]);
});
await test('表格跨页：“Continued”并进同一张表，重复的表头只留一次，截图拼在一起', async () => {
  const { assets, missing } = await extractPdf(makeLongPdf()); eq(assets.map((a) => [a.k, a.no, a.title, a.parts?.map((p) => p.page)]), [['tab', '1', 'Summary of the earlier studies.', [1, 2]]]); const a = assets[0];
  eq([a.rows.length, a.rows[0], a.rows[1][0], a.rows.at(-1)[0]], [31, ['Work', 'Year', 'Task'], 'Study 1', 'Study 30']); yes(a.px[1] > a.parts.reduce((n, p) => n + (p.box.y1 - p.box.y0) * 3, 0), String(a.px)); eq(missing, []);
});
await test('页面在后台、屏幕不刷新时，截图照样能做完', async () => {
  const raf = window.requestAnimationFrame; window.requestAnimationFrame = () => 0;
  try { const r = await Promise.race([extractPdf(makeTestPdf()), new Promise((ok) => setTimeout(() => ok(null), 15000))]); yes(r && r.assets.every((a) => a.blob), 'stuck'); } finally { window.requestAnimationFrame = raf; }
});
await test('稿件里的图、表、公式：表格拆格、公式按环境编号、没引用的标出来', () => {
  eq(tabularRows('\\begin{table}\\caption{X}\\begin{tabular}{l|cc}\\toprule\nMethod & RMSE & Time \\\\\\midrule\nOurs & \\textbf{0.8} & 1.3 \\\\\n\\multicolumn{2}{c}{MUSIC} & 4.0 \\\\ % note\n\\bottomrule\\end{tabular}\\end{table}'), [['Method', 'RMSE', 'Time'], ['Ours', '0.8', '1.3'], ['MUSIC', '', '4.0']]);
  const d = PT('\\documentclass{article}\\begin{document}\\section{A}\nSee Fig.~\\ref{fig:a} and (\\ref{eq:b}).\n\\begin{figure}\\includegraphics{x.png}\\caption{Cap}\\label{fig:a}\\end{figure}\n\\begin{equation}\\label{eq:a} y = x \\end{equation}\n\\begin{align} a &= b \\\\ c &= d \\nonumber \\\\ e &= f \\label{eq:b} \\end{align}\n\\[ z = 1 \\]\n\\begin{table}\\begin{tabular}{cc}1&2\\end{tabular}\\end{table}\n\\end{document}');
  const A = srcAssets(d); eq(A.map((a) => [a.k, a.no, a.key, a.refd]), [['fig', '1', 'fig:a', true], ['tab', '1', '', false], ['eq', '1', 'eq:a', false], ['eq', '2–3', 'eq:b', true], ['eq', '', '', false]]);
  yes(A[3].tex.startsWith('\\begin{aligned}') && !A[3].tex.includes('\\label'), A[3].tex); eq(assetIssues(A).map((x) => x.text.replace(/\s/g, '')), ['表1没有标题（\\caption）', '表1没有\\label，正文没法引用它'].map((s) => s.replace(/\s/g, '')));
});
if (keep) localStorage.setItem('pw.last', keep);

// ---------- 文件夹读写：用浏览器的私有文件系统代替真实文件夹 ----------
import { projects, contents, frontmatter, writeNote } from '../js/vault.js';
import * as DB from '../js/db.js';
import { today } from '../js/core.js';
const opfs = await navigator.storage.getDirectory(); try { await opfs.removeEntry('pwtest', { recursive: true }); } catch { /* 没有就算了 */ }
const base = await opfs.getDirectoryHandle('pwtest', { create: true }); if (!FileSystemHandle.prototype.requestPermission) FileSystemHandle.prototype.requestPermission = async () => 'granted'; if (!FileSystemHandle.prototype.queryPermission) FileSystemHandle.prototype.queryPermission = async () => 'granted';
const put = async (path, s) => { let d = base; const ps = path.split('/'); for (const x of ps.slice(0, -1)) d = await d.getDirectoryHandle(x, { create: true }); const w = await (await d.getFileHandle(ps.at(-1), { create: true })).createWritable(); await w.write(s); await w.close(); };
const list = async (d, pre = '') => { const o = []; for await (const [n, hd] of d.entries()) { if (hd.kind === 'file') o.push(pre + n); else o.push(...await list(hd, pre + n + '/')); } return o.sort(); };
const cat = async (d, n) => (await (await d.getFileHandle(n)).getFile()).text();
await put('paper/main.tex', MAIN); await put('paper/two.tex', '\\section{Two}\nSome words in the second file here.\n'); await put('paper/r.bib', ''); await put('paper/fig/x.png', 'png');
await test('从文件夹打开，单文件改动存成“_改_日期”，重名自动编号，原稿不动', async () => {
  const dir = await base.getDirectoryHandle('paper'); await ST.importDir(dir); eq(ST.S.p.hasDir, true); ST.setText('main.tex', ST.file('main.tex').text.replace('We like', 'We love')); await ST.saveCopy(); await ST.saveCopy(); const n = `main_改_${today()}`; const fs = await list(dir); yes(fs.includes(n + '.tex') && fs.includes(n + '_2.tex'), fs.join()); eq(await cat(dir, 'main.tex'), MAIN); eq(await cat(dir, n + '.tex'), MAIN.replace('We like', 'We love'));
});
await test('改了多个文件就存成新文件夹，图片一起带上', async () => { const dir = await base.getDirectoryHandle('paper'); ST.setText('two.tex', '\\section{Two}\nChanged.\n'); await ST.saveCopy(); const d = await dir.getDirectoryHandle(`改稿_${today()}`); eq(await list(d), ['fig/x.png', 'main.tex', 'r.bib', 'two.tex']); eq(await cat(d, 'two.tex'), '\\section{Two}\nChanged.\n'); eq(await cat(dir, 'two.tex'), '\\section{Two}\nSome words in the second file here.\n'); });
await ST.removeProject(ST.S.p.id);
await test('读科研工作台的库：项目、稿件、文献笔记、PDF', async () => {
  await put('vault/科研/项目/测向/测向.md', '---\ntype: project\nkind: 论文\nstage: 论文写作\nstatus: 进行中\nnext: "改引言"\n---\n# 测向'); await put('vault/科研/项目/测向/写作/v1/main.tex', MAIN); await put('vault/科研/项目/测向/写作/v1/two.tex', 'no class here'); await put('vault/科研/项目/测向/文献/A 2020.md', '---\ntype: literature\ndoi: 10.1109/29.32276\ncitekey: roy1989\ntags:\n  - a\n  - b\n---\n# ESPRIT paper\n\n正文'); await put('vault/科研/项目/测向/文献/A 2020.pdf', 'x'); await put('vault/科研/项目/测向/图片/f.pdf', 'x');
  const ps = await projects(await base.getDirectoryHandle('vault')); eq(ps.map((p) => [p.name, p.stage, p.next]), [['测向', '论文写作', '改引言']]); const c = await contents(ps[0]); eq(c.drafts.map((x) => x.path), ['测向/写作/v1/main.tex']); eq(c.notes.map((x) => [x.title, x.citekey, x.text]), [['ESPRIT paper', 'roy1989', '# ESPRIT paper\n\n正文']]); eq(c.pdfs.map((x) => x.name), ['A 2020.pdf']); eq(frontmatter('---\ntags:\n  - a\n  - b\n---\nx').data.tags, ['a', 'b']);
});
await test('新建的稿件：磁盘上的文件没被别处改过就直接覆盖，改过就另存一份', async () => {
  const p = await ST.createProject('Owned', [{ path: 'main.tex', text: 'A' }, { path: 'references.bib', text: '' }]); const dir = await base.getDirectoryHandle('owned', { create: true }); await DB.put('kv', 'dir:' + p.id, dir); p.hasDir = true;
  await ST.saveCopy(); eq(await cat(dir, 'main.tex'), 'A'); ST.setText('main.tex', 'B'); await ST.saveCopy(); eq(await cat(dir, 'main.tex'), 'B');
  await put('owned/main.tex', 'EXTERNAL'); ST.setText('main.tex', 'C'); await ST.saveCopy(); eq(await cat(dir, 'main.tex'), 'EXTERNAL'); eq(await cat(dir, `main_改_${today()}.tex`), 'C'); await ST.removeProject(p.id);
});
await test('写回科研工作台：新建笔记；更新自己写的那份；不覆盖用户的同名笔记', async () => {
  const root = await base.getDirectoryHandle('vault'); const [p] = await projects(root); const v1 = '---\ngenerator: paper-writing\n---\nv1';
  const a = await writeNote(root, p, '写作', 'X 写作进度', v1); eq(a, '写作/X 写作进度.md'); eq(await writeNote(root, p, '写作', 'X 写作进度', v1.replace('v1', 'v2')), a); const wd = await p.dir.getDirectoryHandle('写作'); eq(await cat(wd, 'X 写作进度.md'), v1.replace('v1', 'v2'));
  await put('vault/科研/项目/测向/写作/Y 写作进度.md', '# mine'); eq(await writeNote(root, p, '写作', 'Y 写作进度', 'new'), '写作/Y 写作进度 (2).md'); eq(await cat(wd, 'Y 写作进度.md'), '# mine');
});
await opfs.removeEntry('pwtest', { recursive: true }); if (keep) localStorage.setItem('pw.last', keep);

// ---------- 整库备份和恢复 ----------
import * as BK from '../js/backup.js';
import { sleep } from '../js/core.js';
{
  const KEY = ['sk', 'fake', 'x'.repeat(24), '01'].join('-'); const OA = 'oa' + 'y'.repeat(20); const old = [localStorage.getItem('pw.key'), localStorage.getItem('pw.oaKey'), sessionStorage.getItem('pw.key')];
  const back = (s, k, v) => (v === null ? s.removeItem(k) : s.setItem(k, v)); localStorage.setItem('pw.oaKey', JSON.stringify(OA));
  const rnd = (n) => { const u = new Uint8Array(n); for (let i = 0; i < n; i += 65536) crypto.getRandomValues(u.subarray(i, Math.min(n, i + 65536))); return u; };
  const bytes = async (v) => new Uint8Array(v instanceof Blob ? await v.arrayBuffer() : v); const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const only = (...ids) => (xs) => Object.fromEntries(xs.filter((x) => !ids.includes(x.id)).map((x) => [x.id, 'skip'])); // 不碰这个浏览器里原有的稿件
  const png = rnd(70001); const pdf = rnd(200003); const tiny = rnd(5); const pages = ['第一页 “引号” \ud835 half', '', 'p3\u2028\u0000']; let id; let want; let file; let kk;
  const keysOf = async (pid) => (await DB.keys('blobs')).filter((k) => k.startsWith(pid + '/')).map((k) => k.slice(pid.length + 1));
  const make = async () => {
    const p = await ST.createProject('备份测试', [{ path: 'main.tex', text: '\\documentclass{article}\n正文 😀\ttab' }, { path: 'refs.bib', text: '' }], { hasDir: true }); for (let i = 0; i < 100 && !p.w.snaps?.length; i++) await sleep(20); // 等应用自动存好第一份快照
    p.files.push({ path: 'fig/图 1.png', kind: 'bin', size: png.length }); p.chat.push({ role: 'user', text: `oops ${KEY} pasted` }); await ST.flush();
    await DB.put('blobs', `${p.id}/fig/图 1.png`, new Blob([png], { type: 'image/png' })); await DB.put('blobs', `${p.id}/libpdf/a1`, pdf.buffer.slice(0)); await DB.put('blobs', `${p.id}/lib/a1`, pages); await DB.put('blobs', `${p.id}/snap/s1`, [{ path: 'main.tex', text: 'old\r\n' }]); await DB.put('blobs', `${p.id}/asset/a1/x`, new Blob([tiny], { type: 'image/png' }));
    await DB.put('kv', 'dir:' + p.id, await navigator.storage.getDirectory()); kk = await keysOf(p.id); eq(kk.length, 6); return p.id;
  };
  const checkBlobs = async (pid) => {
    eq(await keysOf(pid), kk);
    const a = await DB.get('blobs', `${pid}/fig/图 1.png`); yes(a instanceof Blob && a.type === 'image/png' && same(await bytes(a), png), 'png'); const b = await DB.get('blobs', `${pid}/libpdf/a1`); yes(b instanceof ArrayBuffer && same(await bytes(b), pdf), 'pdf'); yes(same(await bytes(await DB.get('blobs', `${pid}/asset/a1/x`)), tiny), 'asset');
    yes((await DB.get('blobs', `${pid}/lib/a1`)).every((s, i) => s === pages[i]), 'pages'); eq(await DB.get('blobs', `${pid}/snap/s1`), [{ path: 'main.tex', text: 'old\r\n' }]);
  };
  await test('备份里没有密钥，也没有文件夹句柄和设置', async () => {
    for (const [ls, ss] of [[KEY, null], [null, KEY]]) { // 记住的密钥、只在本次打开有效的密钥
      back(localStorage, 'pw.key', ls && JSON.stringify(ls)); back(sessionStorage, 'pw.key', ss); if (!id) id = await make(); const r = await BK.makeBackup(); file = r.blob; yes(r.removed >= 1);
      const raw = await file.arrayBuffer(); const s = new TextDecoder('latin1').decode(raw); for (const k of [KEY, OA, 'pw.key', 'dir:']) yes(!s.includes(k), 'found ' + k.slice(0, 6));
      const names = [...(await RD.unzip(file)).keys()]; yes(names.every((n) => /^(manifest\.json$|projects\/|blobs\/)/.test(n)), names.join());
    }
    want = JSON.stringify(await DB.get('projects', id)).replace(KEY, '[key removed]').replace('"hasDir":true', '"hasDir":false');
  });
  await test('备份 → 删除 → 恢复：稿件和附件逐字节一致', async () => {
    await ST.removeProject(id); eq((await DB.keys('blobs')).filter((k) => k.startsWith(id)).length, 0); const r = await BK.restoreBackup(await BK.readBackup(file), { onClash: only(id) });
    eq(r, { done: [{ id, name: '备份测试', lost: [] }], failed: [] }); eq(JSON.stringify(await DB.get('projects', id)), want); await checkBlobs(id); yes(await ST.openProject(id)); eq(ST.file('main.tex').text, '\\documentclass{article}\n正文 😀\ttab');
  });
  await test('恢复时已有同一份：先问，默认保留两份，原来那份一个字不变', async () => {
    ST.setText('main.tex', '\\documentclass{article}\nnewer'); await ST.flush(); const now = JSON.stringify(await DB.get('projects', id)); const bk = await BK.readBackup(file); const n = (await DB.keys('projects')).length; let asked;
    eq(await BK.restoreBackup(bk, { onClash: async (xs) => { asked = xs; return null; } }), null); yes(asked.some((x) => x.id === id && x.name === '备份测试')); eq((await DB.keys('projects')).length, n);
    eq((await BK.restoreBackup(bk, { onClash: (xs) => Object.fromEntries(xs.map((x) => [x.id, 'skip'])) })).done, []); eq((await DB.keys('projects')).length, n);
    const { done: [c], failed } = await BK.restoreBackup(bk, { onClash: only(id) }); eq(failed, []); yes(c.id !== id && c.name !== '备份测试' && c.name.startsWith('备份测试'), c.name); eq((await DB.keys('projects')).length, n + 1);
    eq(JSON.stringify(await DB.get('projects', id)), now); await checkBlobs(id); await checkBlobs(c.id); eq((await DB.get('projects', c.id)).files[0].text, '\\documentclass{article}\n正文 😀\ttab'); await ST.removeProject(c.id); await checkBlobs(id);
  });
  await test('坏掉的备份：附件损坏会指出来，正文照常恢复；不是备份的文件不写入任何东西', async () => {
    await ST.removeProject(id); const u = await bytes(file); const at = u.findIndex((x, i) => x === png[0] && png.subarray(0, 40).every((y, k) => u[i + k] === y)); u[at + 9] ^= 1;
    const r = await BK.restoreBackup(await BK.readBackup(new Blob([u])), { onClash: only(id) }); eq(r.done, [{ id, name: '备份测试', lost: ['fig/图 1.png'] }]); eq((await DB.get('projects', id)).files.map((f) => f.path), ['main.tex', 'refs.bib']); await ST.removeProject(id);
    for (const b of [file.slice(0, file.size - 400), makeZip([{ name: 'main.tex', data: 'x' }]), blob('hello')]) { let e = null; try { await BK.readBackup(b); } catch (x) { e = x; } yes(e, 'accepted a bad file'); }
  });
  await test('申请长期保存：有稿件才申请，每次打开只申请一次', async () => {
    const st = navigator.storage; let n = 0; st.persisted = async () => n > 0; st.persist = async () => { n++; return true; };
    try { const p = await ST.createProject('P', [{ path: 'main.tex', text: 'x' }]); await BK.keepData(); await BK.keepData(); eq(n, 1); const x = await BK.storageInfo(); eq(x.kept, true); yes(x.used >= 0 && x.quota > 0); await ST.removeProject(p.id); } finally { delete st.persisted; delete st.persist; }
  });
  await test('读压缩过的 ZIP', async () => {
    const z = new Uint8Array(await new Response(blob('正文'.repeat(500)).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()); const u = await bytes(makeZip([{ name: 'a.txt', data: z }, { name: 'b.txt', data: 'plain' }])); u[8] = 8; const c = u.findIndex((x, i) => x === 0x50 && u[i + 1] === 0x4b && u[i + 2] === 1 && u[i + 3] === 2); u[c + 10] = 8;
    const m = await RD.unzip(new Blob([u])); eq(new TextDecoder().decode(m.get('a.txt')), '正文'.repeat(500)); eq(new TextDecoder().decode(m.get('b.txt')), 'plain');
  });
  back(localStorage, 'pw.key', old[0]); back(localStorage, 'pw.oaKey', old[1]); back(sessionStorage, 'pw.key', old[2]); if (keep) localStorage.setItem('pw.last', keep);
}


// ---------- 起草 · 论文库：一篇论文一个页面 ----------
import { takeApart, partsOf, isModel, SETS, ALL } from '../js/views/write/take.js';
import { useBox, fromPaper } from '../js/views/write/use.js';
import { runMine, applyMine } from '../js/views/write/check.js';
import { assetMat } from '../js/views/write/assets.js';
import { addPdf, dropItem } from '../js/pdf.js';
import writeView from '../js/views/write.js';
{
  const oldFetch = window.fetch; const oldAi = localStorage.getItem('pw.ai'); const keep2 = localStorage.getItem('pw.last'); const mock = await import('./mock-ai.js'); const ctx = { signal: new AbortController().signal, say: () => {} };
  const pdf = (n, make) => new File([make()], n, { type: 'application/pdf' }); const press = async (el, txt) => { const b = [...el.querySelectorAll('button')].find((x) => x.textContent.includes(txt)); yes(b, `没有按钮 ${txt}：${el.textContent}`); b.click(); await new Promise((r) => setTimeout(r, 20)); };
  await ST.createProject('lib-test', [{ path: 'main.tex', text: '\\documentclass{article}\n\\begin{document}\n\\section{Intro}\nArrays are used widely in radar and sonar systems today.\n\n\\section{Method}\nWe estimate the angle $\\theta$ with a small network trained on few labels.\n\\end{document}\n' }]);
  const a = await addPdf(pdf('a.pdf', makeTestPdf)); const b = await addPdf(pdf('b.pdf', makeBelowPdf)); a.scanned = false; b.scanned = false;
  await test('论文库：以前只存一篇的结果会搬到那一篇名下，已有的新结果不会被旧的盖掉', () => {
    const p = ST.S.p; p.w.split = { mode: 'other', item: 'x1', res: { other: { mode: 'other', item: 'x1', name: 'Old', one: { text: 'old' }, sel: [1] }, mine: { mode: 'mine', sel: [] } } }; const w = W(); eq([w.takes.x1.one.text, w.split.res.other, !!w.split.res.mine], ['old', undefined, true]);
    w.takes.x1.one.text = 'new'; w.split.res.other = { item: 'x1', one: { text: 'older' } }; eq(W().takes.x1.one.text, 'new'); delete w.takes.x1; delete w.split;
  });
  await test('论文库：只拆图表公式不调用 AI；拆第二篇不影响第一篇', async () => {
    const w = W(); const n = mock.calls.length; await takeApart(w, a, SETS.figs, ctx, { local: true }); eq(mock.calls.length, n); const ids = w.takes[a.id].assets.map((x) => x.id); yes(ids.length >= 5, String(ids.length)); eq(partsOf(w, a), { overview: false, figs: true, how: false, terms: false, refs: false });
    await takeApart(w, b, SETS.figs, ctx, { local: true }); eq(w.takes[a.id].assets.map((x) => x.id), ids); yes(w.takes[b.id].assets.length > 0);
    await takeApart(w, a, SETS.figs, ctx, { local: true }); eq(w.takes[a.id].assets.map((x) => x.id), ids); for (const x of w.takes[a.id].assets) yes(await DB.get('blobs', `${ST.S.p.id}/asset/${a.id}/${x.id}`), x.label);
  });
  await test('论文库：笔记只填空着的格；自己写的、原话对不上的都不动；重拆也一样', async () => {
    const w = W(); w.notes[a.id] = { problem: '我自己写的', relation: '和我有关' }; await takeApart(w, a, ALL, ctx); const c = w.notes[a.id]; const R = w.takes[a.id];
    eq([c.one, c.problem, c.limit, c.relation], ['误差减半。', '我自己写的', undefined, '和我有关']); eq(R.card.limit.ok, false); eq(partsOf(w, a), { overview: true, figs: true, how: true, terms: true, refs: true }); eq(R.fails, []);
    c.one = '我改过的一句'; await takeApart(w, a, SETS.overview, ctx); eq(w.notes[a.id].one, '我改过的一句'); eq(w.notes[b.id], undefined); yes(R.struct.secs.length === 2 && R.assets.length >= 5);
  });
  await test('论文库：某一步没成，其他部分照样留下，重试只跑那一步', async () => {
    const w = W(); window.__mockFail = "list the entries of this paper's reference list"; try { await takeApart(w, b, ALL, ctx); } finally { window.__mockFail = null; } const R = w.takes[b.id]; eq(R.fails.map((x) => x.id), ['refs']); yes(R.one && R.struct && R.assets && !R.refs);
    const n = mock.calls.length; await takeApart(w, b, R.sel, ctx, { only: R.fails.map((x) => x.id) }); eq(mock.calls.length, n + 1); eq(R.fails, []); eq(R.refs.length, 2);
  });
  await test('用到我的稿子：只放点了的那一条，带来源，能撤回；重拆后标记还在；改过的撤回前先问', async () => {
    const w = W(); const R = w.takes[a.id]; eq(w.mats.length, 0); const tab = R.assets.find((x) => x.k === 'tab'); const u = { key: `${a.id}/a/${tab.id}`, item: a.id, name: R.name, tab: 'figs', page: tab.page, mat: () => assetMat(R, tab) };
    let el = useBox(w, u, ['mat']); await press(el, '用到：素材'); eq(w.mats.length, 1); eq([w.mats[0].kind, w.mats[0].item, w.mats[0].page], ['data', a.id, tab.page]); yes(el.textContent.includes('已用到：素材'), el.textContent); eq(fromPaper(w.mats[0]).getAttribute('href'), `#/write/lib/${a.id}/figs`);
    await takeApart(w, a, SETS.figs, ctx, { local: true }); yes(useBox(w, u, ['mat']).textContent.includes('已用到：素材')); eq(w.mats.length, 1);
    w.mats[0].text += ' 改过'; await press(el, '撤回'); eq(w.mats.length, 1); document.querySelector('dialog').close(); await new Promise((r) => setTimeout(r, 20)); eq(w.mats.length, 1); w.mats[0].text = assetMat(R, tab).text; await press(el, '撤回'); eq(w.mats.length, 0);
    const v = { key: `${a.id}/n/limit`, item: a.id, name: R.name, tab: 'overview', page: 1, mat: () => ({ kind: 'note', title: 't', text: '只做了仿真。\n\n（A，第 1 页）' }) }; w.idea.card.gap = '我写的缺口'; el = useBox(w, v, ['mat', 'intro']); await press(el, '用到我的稿子'); await press(el, '引言'); eq(w.intro.gap, '我写的缺口\n只做了仿真。（A，第 1 页）'); eq(w.idea.card.gap, '我写的缺口'); await press(el, '撤回'); eq(w.intro.gap, '我写的缺口');
    const m = { key: `${a.id}/how`, item: a.id, name: R.name, tab: 'how', take: R }; el = useBox(w, m, ['model', 'skel']); await press(el, '用到我的稿子'); await press(el, '范文'); yes(isModel(w, R)); await press(el, '大纲骨架'); eq([w.outline.from, w.outline.item, w.outline.items.length], ['skeleton', a.id, 2]);
  });
  await test('论文库：页面上的每个“用到”按钮点了都有效，空格子不给按钮，删空以后按钮也收起', async () => {
    const w = W(); w.mats = []; w.notes[a.id] = {}; await takeApart(w, a, SETS.overview, ctx); w.notes[a.id].method = ''; const lib = writeView.tabs.find((x) => x.id === 'lib'); const el = document.createElement('div'); document.body.append(el); await lib.render(el, [a.id, 'overview']);
    const bs = [...el.querySelectorAll('.use button')].filter((x) => x.textContent === '用到：素材'); yes(bs.length >= 4, String(bs.length)); for (const x of bs) x.click(); await new Promise((r) => setTimeout(r, 30)); eq(w.mats.length, bs.length); for (const m of w.mats) yes(m.title && m.text && m.item === a.id && fromPaper(m).href, JSON.stringify(m));
    const box = (n) => el.querySelector(`textarea[aria-label="${n}"]`); eq(box('方法').closest('article').querySelectorAll('.use button').length, 0); const g = box('方法'); g.value = '我补的'; g.dispatchEvent(new Event('input')); eq(g.closest('article').querySelector('.use button').textContent, '用到：素材'); g.closest('article').querySelector('.use button').click(); await new Promise((r) => setTimeout(r, 20)); eq([w.mats.at(-1).ai, w.mats[0].ai], [false, true]); el.remove(); w.mats = [];
  });
  await test('论文库：移除 PDF 以后，拆出来的文字和笔记还在', async () => { const w = W(); await dropItem(b); yes(w.takes[b.id].one && w.notes[b.id].one); eq((await DB.keys('blobs')).filter((k) => k.includes(b.id)), []); });
  await test('草稿体检：每一块单独放，没点的不会进别的栏目', async () => {
    const w = W(); w.mats = []; w.outlineOld = null; const before = w.outline; const R = await runMine(w, new Set([1, 2, 3, 4, 5, 6, 8, 9, 12, 13, 15]), ctx); const draw = () => {}; eq([w.idea.one, w.mats.length, w.outline === before], [undefined, 0, true]);
    await applyMine(w, R, [8], draw); eq([w.mats.length, w.idea.one, w.outline === before], [1, undefined, true]); yes(R.done[8] && !R.done[1]); await applyMine(w, R, [8], draw); eq(w.mats.length, 1); await applyMine(w, R, [1], draw); eq(w.idea.one, 'We estimate directions with half the labels.');
  });
  await test('左栏：每一页都归在三组里，旧地址还能打开，每页都画得出来', async () => {
    eq(writeView.tabs.map((x) => x.group || ''), ['', 'read', 'mine', 'mine', 'mine', 'mine', 'mine', 'check', 'check', 'check', 'check']); for (const k of ['split', 'reading']) yes(writeView.tabs.some((x) => x.id === writeView.alias[k]), k);
    for (const x of writeView.tabs) { const el = document.createElement('div'); await x.render(el, []); yes(el.querySelector('h2'), x.id); } const lib = writeView.tabs.find((x) => x.id === 'lib'); for (const k of [...Object.keys(SETS), 'nope']) for (const id of [a.id, b.id]) { const el = document.createElement('div'); await lib.render(el, [id, k]); yes(el.querySelector('.tabs.sub a[aria-selected=true]'), `${id} ${k}`); }
    for (const k of ['find', 'compare']) { const el = document.createElement('div'); await lib.render(el, [k]); yes(el.textContent.length > 60, k); }
  });
  window.fetch = oldFetch; if (oldAi === null) localStorage.removeItem('pw.ai'); else localStorage.setItem('pw.ai', oldAi); await ST.removeProject(ST.S.p.id); if (keep2) localStorage.setItem('pw.last', keep2);
}

document.getElementById('sum').textContent = `${pass} passed, ${fail} failed`; window.__tests = { pass, fail };
