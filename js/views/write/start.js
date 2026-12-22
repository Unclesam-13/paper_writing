// 起草 · 新建 和 素材
import { h, t, fill, uid, toast, clip, prefs, extName, modal, today } from '../../core.js';
import { S, createProject, pickInput, touch, canPickFolder } from '../../store.js';
import { TEMPLATES, KINDS, defaultSecs, makePaper } from '../../templates.js';
import { head, btn, row, tag, task, field, check, empty, area, go } from '../../ui.js';
import { savedVault, pickVault, allow, projects, materials } from '../../vault.js';
import { docxText } from '../../readers.js';
import { readPdf } from '../../pdf.js';
import { fromPaper } from './use.js';
import { W, noPaper, MAT_KINDS, aiTag, srcLink } from './common.js';

// ---------- 新建 ----------
export async function newPaper(el) {
  const f = { title: '', authors: '', tpl: prefs.get('newTpl', 'ieee-j'), kind: 'article', md: false, target: '', keywords: '', vault: null };
  const prev = h('ol.secs'); const tplOf = () => TEMPLATES().find((x) => x.id === f.tpl) || TEMPLATES()[0];
  const drawPrev = () => fill(prev, defaultSecs(f.kind, tplOf().lang).map((s) => h('li', s)));
  const title = h('input', { type: 'text', placeholder: t('暂定题目，之后随时能改', 'Working title; you can change it later'), oninput: (e) => { f.title = e.target.value; } });
  const from = h('p.note');
  const create = async () => {
    if (!f.title.trim()) { toast(t('先写一个暂定题目', 'Enter a working title first'), 'bad'); title.focus(); return; }
    const tpl = tplOf(); const secs = defaultSecs(f.kind, tpl.lang).map((x) => ({ title: x, level: 1, points: [] })); prefs.set('newTpl', f.tpl);
    const files = makePaper({ tplId: f.tpl, title: f.title.trim(), authors: f.authors.split(/[\n;；]/).map((x) => x.trim()).filter(Boolean), secs, md: f.md, keywords: f.keywords });
    await createProject(f.title.trim(), files, { target: f.target.trim(), w: { tpl: f.tpl, kind: f.kind, lang: tpl.lang, md: f.md, mats: f.vault?.mats || [], vault: f.vault?.name || '' } });
    toast(t('已新建。先在“构思”里把要说的话想清楚。', 'Created. Start by thinking it through under Idea.'), 'good'); go('write/idea');
  };
  const fromVault = () => vaultPicker(async (p) => { const mats = (await materials(p)).map((m) => ({ id: uid(), ...m, from: `${p.name}/${m.name}` })); f.vault = { name: p.name, mats }; if (!f.title) { f.title = p.name; title.value = p.name; } fill(from, t(`将带上“${p.name}”里的 ${mats.length} 份素材（灵感、实验、数据、会议笔记）。`, `${mats.length} materials from “${p.name}” will be included.`)); });
  fill(el, head(t('新建论文', 'New paper'), t('从一个骨架开始：选模板和论文类型，章节会先按惯例排好，之后在“大纲”里调整。稿件先存在这个浏览器里，第一次“存成新副本”时再选文件夹。', 'Start from a skeleton. Pick a template and paper type; sections follow the usual order and can be changed under Outline. The paper lives in this browser until you first save it to a folder.')),
    S.p && h('p.note', t(`当前打开的是“${S.p.name}”。新建后会切换过去，原来那份还在“稿件 → 最近打开”里。`, `“${S.p.name}” is open now. Creating a new paper switches to it; the old one stays under Manuscript → Recent.`)),
    h('div.two', field(t('题目', 'Title'), title), field(t('作者（一行一个）', 'Authors (one per line)'), h('textarea', { rows: 2, oninput: (e) => { f.authors = e.target.value; } })),
      field(t('模板', 'Template'), h('select', { value: f.tpl, onchange: (e) => { f.tpl = e.target.value; drawPrev(); } }, TEMPLATES().map((x) => h('option', { value: x.id }, x.name)))),
      field(t('论文类型', 'Paper type'), h('select', { value: f.kind, onchange: (e) => { f.kind = e.target.value; drawPrev(); } }, KINDS().map(([v, n]) => h('option', { value: v }, n)))),
      field(t('目标期刊或会议（可以先空着）', 'Target venue (optional)'), h('input', { type: 'text', placeholder: 'IEEE Transactions on Signal Processing', oninput: (e) => { f.target = e.target.value; } })),
      field(t('关键词（逗号分开）', 'Keywords (comma separated)'), h('input', { type: 'text', oninput: (e) => { f.keywords = e.target.value; } }))),
    check(t('先用 Markdown 写，不碰 LaTeX（写完在“进度 → 导出”里转成 LaTeX）', 'Draft in Markdown instead of LaTeX (convert under Progress → Export)'), false, (v) => { f.md = v; }),
    h('div.field', h('span', t('先排好的章节', 'Sections to start with')), prev, h('small', t('只是起点。“大纲”里可以按目标期刊的范文重新生成。', 'Only a starting point. Under Outline you can regenerate it from model papers.'))),
    row(btn(t('新建', 'Create'), create, 'main'), canPickFolder() && btn(t('从科研工作台的项目开始', 'Start from an Obsidian project'), fromVault)), from,
    h('p.note', t('模板只用 TeX Live 自带的文档类（IEEEtran、elsarticle、acmart、ctex），Overleaf 上能直接编译。投稿前请换成期刊官网的官方模板。', 'Templates use standard TeX Live classes (IEEEtran, elsarticle, acmart, ctex) and compile on Overleaf. Switch to the journal’s official template before submitting.')));
  drawPrev();
}
/** 选科研工作台里的一个项目 */
export function vaultPicker(onPick) {
  return modal(t('选一个科研工作台项目', 'Choose an Obsidian project'), (close) => {
    const box = h('div.pick'); const tk = task();
    const list = (root) => tk.run(t('正在读取项目…', 'Reading projects…'), async () => { if (!(await allow(root))) throw new Error(t('没有得到读取文件夹的许可', 'Folder access was not granted')); const ps = await projects(root); fill(box, ps.length ? ps.map((p) => h('button', { type: 'button', onclick: async () => { close(); await onPick(p, root); } }, h('strong', p.name), h('small', [p.kind, p.stage].filter(Boolean).join(' · ')))) : h('p.note', t('没找到项目', 'No projects found'))); });
    (async () => { const root = await savedVault(); if (root) list(root); else fill(box, btn(t('选择库文件夹', 'Choose the vault folder'), async () => { const d = await pickVault(); if (d) list(d); }, 'main')); })();
    return [h('p.note', t('只读取，不改库里的文件。', 'Read only; nothing in the vault is changed.')), tk.el, box, row(btn(t('换一个库', 'Choose another vault'), async () => { const d = await pickVault(); if (d) list(d); }, 'quiet'))];
  }, { wide: true });
}

// ---------- 素材 ----------
const guessKind = (name, text) => { const e = extName(name); if (['csv', 'tsv', 'xlsx'].includes(e)) return 'data'; if (/实验|experiment|run|setup|参数/i.test(name + text.slice(0, 200))) return 'exp'; if (/组会|会议|meeting/i.test(name)) return 'meeting'; if (/灵感|idea/i.test(name)) return 'idea'; return ['docx', 'pdf', 'tex'].includes(e) ? 'doc' : 'note'; };
export async function material(el) {
  if (!S.p) { noPaper(el); return; } const w = W(); const tk = task('write/material'); const list = h('div.cards');
  const add = (m) => { w.mats.push({ id: uid(), kind: 'note', title: '', text: '', date: today(), ...m }); touch(); };
  const draw = () => fill(list, w.mats.length ? w.mats.map((m, i) => h('article.card', h('header', h('strong', `M${i + 1}`), h('input', { type: 'text', value: m.title, 'aria-label': t('标题', 'Title'), style: { flex: '1', 'min-width': '160px' }, oninput: (e) => { m.title = e.target.value; touch(); } }), h('select', { value: m.kind, 'aria-label': t('类型', 'Kind'), onchange: (e) => { m.kind = e.target.value; touch(); } }, Object.entries(MAT_KINDS()).map(([k, n]) => h('option', { value: k }, n))), m.from && fromPaper(m), m.ai && aiTag(), m.src && srcLink(m.src), btn(t('删掉', 'Remove'), () => { w.mats.splice(i, 1); touch(); draw(); }, 'quiet')),
    h('details', h('summary', clip(m.text.replace(/\s+/g, ' '), 140) || t('（空）', '(empty)')), area(m.text, (v) => { m.text = v; m.ai = false; touch(); }, { rows: 10, 'aria-label': t('内容', 'Content') })))) : empty(t('还没有素材。把实验记录、数据表、组会纪要、零散的想法都放进来，之后起草方法、结果和引言时，AI 只用这里的事实。', 'No materials yet. Add experiment records, data tables, meeting notes and loose ideas. When drafting, the AI uses only the facts given here.')));
  const files = (fs) => tk.run(t('正在读文件…', 'Reading files…'), async ({ say }) => {
    let n = 0; for (const f of fs) { say(t(`正在读 ${f.name}`, `Reading ${f.name}`)); const e = extName(f.name); let text = '';
      try { if (e === 'docx') text = await docxText(f); else if (e === 'pdf') text = (await readPdf(await f.arrayBuffer())).pages.map((p, k) => `[page ${k + 1}]\n${p}`).join('\n\n'); else if (['md', 'txt', 'tex', 'csv', 'tsv', 'json'].includes(e)) text = (await f.text()).replace(/^\ufeff/, ''); else { toast(t(`${f.name}：不支持这种格式`, `${f.name}: unsupported format`), 'bad'); continue; } } catch (err) { toast(`${f.name}: ${err.message}`, 'bad'); continue; }
      if (text.length > 400000) { text = text.slice(0, 400000); toast(t(`${f.name} 太长，只保留了前面一部分`, `${f.name} is long; only the first part was kept`)); }
      add({ title: f.name.replace(/\.[^.]+$/, ''), kind: guessKind(f.name, text), text, from: f.name }); n++; }
    draw(); toast(t(`加入 ${n} 份素材`, `${n} materials added`), 'good');
  });
  const paste = () => modal(t('粘贴一段素材', 'Paste material'), (close) => { const m = { title: '', kind: 'note', text: '' }; return [h('div.two', field(t('标题', 'Title'), h('input', { type: 'text', oninput: (e) => { m.title = e.target.value; } })), field(t('类型', 'Kind'), h('select', { onchange: (e) => { m.kind = e.target.value; } }, Object.entries(MAT_KINDS()).map(([k, n]) => h('option', { value: k }, n))))), area('', (v) => { m.text = v; }, { rows: 12, 'aria-label': t('内容', 'Content') }), h('div.row.end', btn(t('加入', 'Add'), () => { if (!m.text.trim()) { toast(t('先粘贴内容', 'Paste something first'), 'bad'); return; } add({ ...m, title: m.title || clip(m.text.trim().split('\n')[0], 40) }); close(); draw(); }, 'main'))]; }, { wide: true });
  const vault = () => vaultPicker(async (p) => {
    const xs = await materials(p); if (!xs.length) { toast(t('这个项目里没有灵感、实验、数据或会议笔记', 'No idea, experiment, data or meeting notes in this project'), 'bad'); return; } const on = new Set(xs.map((_, i) => i));
    await modal(t(`“${p.name}”里的笔记`, `Notes in “${p.name}”`), (close) => [h('div.checks', { style: { 'flex-direction': 'column' } }, xs.map((x, i) => h('label.check', h('input', { type: 'checkbox', checked: true, onchange: (e) => { if (e.target.checked) on.add(i); else on.delete(i); } }), h('span', `${x.title} · ${MAT_KINDS()[x.kind]}${x.date ? ' · ' + x.date : ''}`)))), h('div.row.end', btn(t('加入勾选的', 'Add the ticked ones'), () => { let n = 0; for (const i of on) { const x = xs[i]; if (w.mats.some((m) => m.from === `${p.name}/${x.name}`)) continue; add({ ...x, from: `${p.name}/${x.name}` }); n++; } w.vault ||= p.name; touch(); close(); draw(); toast(t(`加入 ${n} 份素材`, `${n} materials added`), 'good'); }, 'main'))], { wide: true });
  });
  fill(el, head(t('素材', 'Materials'), t('起草用的原料。AI 写方法、结果、引言时只用这里和稿件里的事实，缺的会标成 [TO ADD]。', 'Raw material for drafting. When the AI drafts, it uses only facts from here and the manuscript, and marks anything missing as [TO ADD].')),
    row(btn(t('导入文件', 'Import files'), () => pickInput({ accept: '.docx,.md,.txt,.pdf,.csv,.tsv,.tex,.json', onFiles: files }), 'main'), btn(t('粘贴一段', 'Paste'), paste), canPickFolder() && btn(t('从科研工作台读', 'From the Obsidian vault'), vault)), h('small', t('支持 Word（.docx）、Markdown、纯文本、PDF、CSV。Excel 请先另存为 CSV。', 'Word (.docx), Markdown, text, PDF and CSV. Save Excel sheets as CSV first.')), tk.el, list);
  draw();
}
