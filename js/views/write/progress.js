// 起草 · 进度：每节状态看板和分工、每日字数和专注计时、快照、同步到科研工作台、导出 Word 和 LaTeX
import { h, t, fill, toast, today, clip, download, ask } from '../../core.js';
import { S, doc, touch, secName, bib, addTextFile, file, setMain, exportZip } from '../../store.js';
import { hunks, renderDiff } from '../../diff.js';
import { findGaps, parse, flatten, readBraces, detex } from '../../latex.js';
import { similar } from '../../bib.js';
import { pending } from '../../edits.js';
import { head, btn, row, tag, task, seg, empty } from '../../ui.js';
import { paperIsCJK } from '../../context.js';
import { snapshot, snapFiles, dropSnap, restore, todayWords } from '../../track.js';
import { savedVault, allow, projects, writeNote } from '../../vault.js';
import { makeDocx } from '../../docx.js';
import { mdToTex } from '../../mdtex.js';
import { floatImage } from '../submit.js';
import { vaultPicker } from './start.js';
import { W, noPaper, isMd, bodySecs, secWords, STATUS, ZH_STATUS } from './common.js';

let part = 'board';
export async function progress(el) {
  if (!S.p) { noPaper(el); return; } const w = W(); const tk = task('write/progress'); const box = h('div');
  const tabs = seg([['board', t('看板和分工', 'Board')], ['words', t('字数和专注', 'Words and focus')], ['snaps', t('快照', 'Snapshots')], ['vault', t('同步到科研工作台', 'Sync to Obsidian')], ['export', t('导出', 'Export')]], part, (v) => { part = v; draw(); }, t('进度', 'Progress'));
  const draw = () => fill(box, { board: boardPart, words: wordsPart, snaps: snapsPart, vault: vaultPart, export: exportPart }[part](w, tk, draw));
  fill(el, head(t('进度', 'Progress'), t('每节写到哪一步、谁负责、什么时候交；每天写了多少；随时能退回的快照。', 'Where each section stands, who owns it and when it is due; words per day; snapshots you can go back to.')), tabs, tk.el, box); draw();
}
const tops = () => { const xs = bodySecs(); const lv = Math.min(...xs.map((s) => s.level)); return xs.filter((s) => s.level === lv); };
function budgetOf(w, s) { const B = w.budget || {}; const it = w.outline?.items.find((x) => similar(x.title, s.title) >= 0.8); const sh = Number(B.share?.[it?.id] ?? it?.share ?? 0); return B.total && sh ? Math.round((B.total * sh) / 100) : 0; }

// ---------- 33 看板 + 36 分工 ----------
function boardPart(w, tk, redraw) {
  const secs = tops(); if (!secs.length) return [empty(t('稿件里还没有章节', 'The manuscript has no sections yet'))]; let drag = null;
  const st = (s) => (w.sec[s.key] ||= {}); const late = (s) => st(s).due && st(s).due < today() && st(s).status !== 'final';
  const card = (s) => { const x = st(s); const b = budgetOf(w, s); return h('article.card.kb-card', { draggable: 'true', ondragstart: (e) => { if (/^(INPUT|SELECT)$/.test(e.target.tagName)) { e.preventDefault(); return; } drag = s.key; e.dataTransfer.effectAllowed = 'move'; } },
    h('header', h('strong', secName(s)), late(s) && tag(t('过期了', 'Overdue'), 'bad')), h('small', b ? t(`${secWords(s)} / ${b} 词`, `${secWords(s)} / ${b} words`) : t(`${secWords(s)} 词`, `${secWords(s)} words`)),
    x.todo ? h('small', { style: { color: 'var(--amber)' } }, t('还缺：', 'Missing: ') + x.todo) : null,
    h('input', { type: 'text', value: x.owner || '', placeholder: t('负责人', 'Owner'), 'aria-label': t('负责人', 'Owner'), oninput: (e) => { x.owner = e.target.value; touch(); } }), h('input', { type: 'date', value: x.due || '', 'aria-label': t('截止日期', 'Due date'), onchange: (e) => { x.due = e.target.value; touch(); redraw(); } }),
    h('select', { value: x.status || 'outline', 'aria-label': t('状态', 'Status'), onchange: (e) => { x.status = e.target.value; touch(); redraw(); } }, STATUS().map(([v, n]) => h('option', { value: v }, n)))); };
  const n = (v) => secs.filter((s) => (st(s).status || 'outline') === v).length;
  return [h('p.note', t(`共 ${secs.length} 节：${STATUS().map(([v, nm]) => `${nm} ${n(v)}`).join('，')}。可以把卡片拖到别的列。`, `${secs.length} sections: ${STATUS().map(([v, nm]) => `${nm} ${n(v)}`).join(', ')}. Drag cards between columns.`)),
    h('div.kanban', STATUS().map(([v, nm]) => h('section.kb-col', { ondragover: (e) => { if (drag) e.preventDefault(); }, ondrop: (e) => { e.preventDefault(); const s = secs.find((x) => x.key === drag); if (s) { st(s).status = v; touch(); redraw(); } drag = null; } }, h('h4', `${nm} · ${n(v)}`), secs.filter((s) => (st(s).status || 'outline') === v).map(card))))];
}

// ---------- 34 字数和专注 ----------
let timer = null;
function focusBar() {
  let bar = document.getElementById('focusbar'); if (!timer) { bar?.remove(); document.body.classList.remove('focus'); return; }
  if (!bar) { bar = h('div', { id: 'focusbar', role: 'timer' }); document.body.append(bar); }
  const left = Math.max(0, timer.end - Date.now()); const mm = Math.floor(left / 60000); const ss = Math.floor((left % 60000) / 1000);
  fill(bar, h('span', t('专注中 ', 'Focus ') + `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`), h('small', t(`今天 ${todayWords()} 词`, `${todayWords()} words today`)), h('button', { type: 'button', onclick: () => stopFocus(false) }, t('结束', 'End')));
}
function stopFocus(done) { if (!timer) return; clearInterval(timer.id); const min = Math.round((Date.now() - timer.start) / 60000); if (S.p && min > 0) { const w = W(); (w.sessions ||= []).push({ at: today(), min, words: doc().words - timer.words }); touch(); } timer = null; focusBar(); if (done) toast(t('这一段专注结束了，起来活动一下', 'Focus session done. Take a break.'), 'good', 8000); }
function startFocus(min) { stopFocus(false); timer = { start: Date.now(), end: Date.now() + min * 60000, words: doc().words, id: setInterval(() => { if (Date.now() >= timer.end) stopFocus(true); else focusBar(); }, 1000) }; document.body.classList.add('focus'); focusBar(); }
function wordsPart(w, tk, redraw) {
  const goal = Number(w.goal) || 500; const done = todayWords(); const days = Object.entries(w.days).sort((a, b) => a[0].localeCompare(b[0])).slice(-14); const max = Math.max(goal, ...days.map(([, x]) => Math.abs(x.end - x.start)), 1);
  const ses = (w.sessions || []).filter((x) => x.at === today());
  return [h('div.stats', [[doc().words.toLocaleString(), t('全文词数', 'total words')], [done, t('今天净增', 'net today')], [goal, t('每日目标', 'daily goal')], [ses.reduce((a, x) => a + x.min, 0), t('今天专注（分钟）', 'focus minutes today')]].map(([a, b]) => h('div', h('b', a), h('span', b)))),
    h('div.bar', { title: `${done} / ${goal}` }, h('i', { style: { width: `${Math.min(100, Math.max(0, (done / goal) * 100))}%`, background: done >= goal ? 'var(--green)' : 'var(--blue)' } })),
    row(h('label.check', t('每日目标（词）', 'Daily goal (words)'), h('input', { type: 'number', min: 50, step: 50, value: goal, style: { width: '90px' }, onchange: (e) => { w.goal = Number(e.target.value) || 500; touch(); redraw(); } })), h('span.grow'), timer ? btn(t('结束专注', 'End focus'), () => { stopFocus(false); redraw(); }) : [btn(t('专注 25 分钟', 'Focus 25 min'), () => { startFocus(25); redraw(); }, 'main'), btn(t('专注 50 分钟', 'Focus 50 min'), () => { startFocus(50); redraw(); })]),
    h('small', t('专注时会收起左边的导航，只留编辑器和计时。', 'Focus mode hides the navigation and keeps the editor and the timer.')),
    h('h3', t('最近两周', 'Last two weeks')), days.length ? h('div.days', days.map(([d, x]) => { const v = x.end - x.start; return h('div.day', { title: `${d}: ${v}` }, h('i', { style: { height: `${Math.round((Math.abs(v) / max) * 100)}%`, background: v < 0 ? 'var(--red)' : v >= goal ? 'var(--green)' : 'var(--blue)' } }), h('small', d.slice(5))); })) : h('p.note', t('还没有记录', 'No records yet')),
    h('p.note', t('按正文词数算（中文按字）。删改多的那天可能是负数，这很正常。', 'Counts body words (Chinese characters count one each). Days with heavy cutting can be negative; that is normal.'))];
}

// ---------- 35 快照 ----------
function snapsPart(w, tk, redraw) {
  const out = h('div'); let note = '';
  const compare = (s) => tk.run(t('正在对比…', 'Comparing…'), async () => { const fs = await snapFiles(s); const ch = fs.map((f) => [f, file(f.path)]).filter(([f, now]) => now && now.text !== f.text); if (!ch.length) { fill(out, h('p.note', t('和现在完全一样', 'Identical to now'))); return; } fill(out, h('h3', t(`${s.at} 之后的改动`, `Changes since ${s.at}`)), ch.map(([f, now]) => { const hs = hunks(f.text, now.text).filter((x) => !x.same); return h('div.cards', h('h4', `${f.path} · ${t(`${hs.length} 处`, `${hs.length} changes`)}`), hs.slice(0, 60).map((x) => h('div.hunk', h('small', t(`第 ${x.newLine} 行`, `Line ${x.newLine}`)), h('p.paper', renderDiff(x.old.join('\n'), x.new.join('\n')))))); })); });
  const back = async (s) => { if (!(await ask(t('退回到这个快照？', 'Go back to this snapshot?'), t(`稿件文字会变回 ${s.at} 的样子。现在的样子会先自动存一个快照，所以还能再回来。意见、修改记录不受影响。`, `The text returns to how it was at ${s.at}. The current text is saved as a snapshot first, so you can come back. Comments and records are not affected.`), t('退回', 'Go back')))) return; await restore(s); toast(t('已退回', 'Restored'), 'good'); redraw(); };
  return [row(h('input', { type: 'text', placeholder: t('这个快照的说明，比如“发给导师前”', 'Note, for example “before sending to my supervisor”'), oninput: (e) => { note = e.target.value; } }), btn(t('现在存一个快照', 'Take a snapshot now'), async () => { const s = await snapshot(note || t('手动保存', 'Manual')); toast(s ? t('已存', 'Saved') : t('和上一个快照一样，没有重复存', 'Same as the last snapshot; nothing saved'), s ? 'good' : ''); redraw(); }, 'main')), h('small', t('每天第一次打开时自动存一份；写入大纲、退回之前也会自动存。快照只存在这个浏览器里。', 'One is taken automatically at the first open each day, and before writing the outline or going back. Snapshots live in this browser.')),
    w.snaps.length ? h('ul.list', w.snaps.slice().reverse().map((s) => h('li', h('div.fill', h('strong', s.at), ' ', h('small', t(`${s.words} 词`, `${s.words} words`)), s.note && h('div', h('small', s.note))), btn(t('和现在比', 'Compare'), () => compare(s)), btn(t('退回到这里', 'Go back'), () => back(s)), btn(t('删掉', 'Delete'), async () => { await dropSnap(s); redraw(); }, 'quiet')))) : h('p.note', t('还没有快照', 'No snapshots yet')), out];
}

// ---------- 37 待办 + 38 状态 写回科研工作台 ----------
export function vaultNote(w) {
  const secs = tops(); const st = (s) => w.sec[s.key] || {}; const order = ['outline', 'draft', 'revise', 'final']; const low = secs.length ? order[Math.min(...secs.map((s) => order.indexOf(st(s).status || 'outline')))] : 'outline';
  const gaps = findGaps(doc()).length; const pe = pending().length; const nextOf = { outline: '写完初稿', draft: '修改', revise: '定稿' };
  const todos = [...secs.filter((s) => st(s).status !== 'final').map((s) => `- [ ] ${nextOf[st(s).status || 'outline']}：「${secName(s)}」${st(s).owner ? `（${st(s).owner}）` : ''}${st(s).due ? ` 📅 ${st(s).due}` : ''}`), gaps ? `- [ ] 补上稿件里 ${gaps} 处 [TO ADD] / TODO 占位` : null, pe ? `- [ ] 处理 ${pe} 处 AI 提出、还没决定的修改` : null].filter(Boolean);
  const yq = (s) => `"${String(s || '').replace(/"/g, '\\"')}"`;
  return `---\ntype: draft\nproject: "[[${w.vault}]]"\nstatus: ${ZH_STATUS[low]}\ndate: ${today()}\nsection: 全文\ntarget: ${yq(S.p.target)}\ngenerator: paper-writing\n---\n# ${S.p.name} · 写作进度\n\n> 由 Paper Writing 生成。再次同步时会更新这份笔记，自己的想法请写在别的笔记里。\n\n| 章节 | 状态 | 字数 | 负责人 | 截止 |\n|---|---|---|---|---|\n${secs.map((s) => `| ${secName(s).replace(/\|/g, '/')} | ${ZH_STATUS[st(s).status || 'outline']} | ${secWords(s)} | ${st(s).owner || ''} | ${st(s).due || ''} |`).join('\n')}\n\n全文 ${doc().words} 词。\n\n## 待办\n\n${todos.join('\n') || '- [x] 各节都已定稿'}\n`;
}
function vaultPart(w, tk, redraw) {
  const pick = () => vaultPicker((p) => { w.vault = p.name; touch(); redraw(); });
  const sync = () => tk.run(t('正在写进科研工作台…', 'Writing to the vault…'), async () => { const root = await savedVault(); if (!root || !(await allow(root))) throw new Error(t('没有得到读取库文件夹的许可', 'Vault access was not granted')); const p = (await projects(root)).find((x) => x.name === w.vault); if (!p) throw new Error(t(`库里没找到项目“${w.vault}”`, `Project “${w.vault}” not found in the vault`)); const path = await writeNote(root, p, '写作', `${S.p.name.replace(/[\\/:*?"<>|]+/g, ' ')} 写作进度`, vaultNote(w)); if (!path) throw new Error(t('没有得到写入库文件夹的许可', 'Write access to the vault was not granted')); w.synced = today(); touch(); toast(t(`已写入 ${path}`, `Written to ${path}`), 'good'); redraw(); });
  return [h('p.note', t('会在项目的“写作”文件夹里新建（或更新）一份“写作进度”笔记：各节状态、字数、负责人，以及按工作台格式写的待办（- [ ] 任务 📅 日期），工作台的“计划”页会自动汇总。只写这一份笔记，不改你别的文件。', 'Creates or updates one “writing progress” note in the project’s 写作 folder: section status, words, owners, and to-dos in the workbench format (- [ ] task 📅 date) that its Plan page collects. Only this note is written; nothing else in the vault changes.')),
    row(h('span', w.vault ? t(`对应项目：${w.vault}`, `Project: ${w.vault}`) : t('还没对应到工作台的项目', 'Not linked to a vault project yet')), btn(w.vault ? t('换一个', 'Change') : t('选项目', 'Choose a project'), pick), w.vault && btn(t('写进工作台', 'Write to the vault'), sync, 'main'), w.synced && h('small', t(`上次同步 ${w.synced}`, `Last synced ${w.synced}`))),
    w.vault ? h('details', h('summary', t('预览要写的笔记', 'Preview the note')), h('pre.mono.preview', vaultNote(w))) : null];
}

// ---------- 42 导出 Word + 5 Markdown 转 LaTeX ----------
function authorsOf(d) { const m = d.masked.match(/\\author\s*(?:\[[^\]]*\])?\s*\{/); if (m) return detex(readBraces(d.masked, m.index + m[0].length - 1)[0].replace(/\\and\b|\\\\/g, ', ')).replace(/\s*,\s*(,\s*)+/g, ', '); const md = d.raw.match(/<!--\s*(?:作者|Authors)\s*[:：]\s*([^>]*?)\s*-->/); return md ? md[1].replace(/;/g, ', ') : ''; }
function exportPart(w, tk) {
  const word = () => tk.run(t('正在生成 Word…', 'Building the Word file…'), async () => { let d = doc(); if (isMd()) { const tex = mdToTex(file(S.p.main).text, { tplId: w.tpl || 'article' }); d = parse(flatten(new Map([['main.tex', tex]]), 'main.tex')); } const blob = await makeDocx({ d, bibs: bib(), image: floatImage, zh: paperIsCJK(), authors: authorsOf(d) }); download(`${S.p.name}_${today()}.docx`, blob); toast(t('已导出 Word。公式是近似的文字形式，正式投稿请用 LaTeX 编译的 PDF。', 'Word file exported. Equations are approximate text; submit the PDF compiled from LaTeX.'), 'good', 8000); });
  const toTex = async () => { const tex = mdToTex(file(S.p.main).text, { tplId: w.tpl || 'article' }); const name = file('main.tex') && w.texGen !== 'main.tex' ? 'main_from_md.tex' : 'main.tex'; if (file(name) && !(await ask(t('更新 LaTeX 文件？', 'Update the LaTeX file?'), t(`${name} 会按现在的 Markdown 重新生成，之前直接改过它的地方会被覆盖。`, `${name} will be regenerated from the Markdown; direct edits to it will be overwritten.`), t('更新', 'Update')))) return; await snapshot(t('Markdown 转 LaTeX 之前', 'Before Markdown to LaTeX')); addTextFile(name, tex); w.texGen = name; touch(); toast(t(`已生成 ${name}，和 references.bib 一起导出压缩包就能在 Overleaf 编译`, `${name} generated. Export a ZIP with references.bib to compile on Overleaf.`), 'good', 8000); };
  return [h('h3', t('Word', 'Word')), h('p.note', t('给不用 LaTeX 的导师和合作者看：章节、图（PNG/JPG/PDF 图会转成图片）、表、带编号的公式、引用编号和参考文献列表都在。公式写成近似的文字形式。', 'For readers who do not use LaTeX: sections, figures (PNG/JPG/PDF become pictures), tables, numbered equations, citation numbers and the reference list. Equations become approximate text.')), row(btn(t('导出 Word（.docx）', 'Export Word (.docx)'), word, 'main')),
    h('h3', 'LaTeX'), isMd() ? [h('p.note', t('稿件是用 Markdown 写的。转成 LaTeX 时会套用新建时选的模板，[@key] 变成 \\cite{key}，图、表、公式都会转过去。', 'This paper is in Markdown. Conversion uses the template chosen at creation; [@key] becomes \\cite{key}, and figures, tables and equations are converted.')), row(btn(t('转成 LaTeX', 'Convert to LaTeX'), toTex, 'main'), w.texGen && file(w.texGen) && btn(t(`以后直接写 ${w.texGen}`, `Write in ${w.texGen} from now on`), async () => { if (await ask(t('换成 LaTeX 稿？', 'Switch to the LaTeX file?'), t('之后的检查和修改都针对 LaTeX 文件。Markdown 文件还在，可以随时换回来。', 'From now on all tools work on the LaTeX file. The Markdown file stays, and you can switch back.'), t('换', 'Switch'))) setMain(w.texGen); }))]
      : h('p.note', t('稿件本身就是 LaTeX。上传 Overleaf 请用顶栏的“导出压缩包”。', 'The paper is already LaTeX. To upload to Overleaf, use Export ZIP in the top bar.')), row(btn(t('导出压缩包', 'Export ZIP'), exportZip))];
}
