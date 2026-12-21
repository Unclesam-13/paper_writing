import { h, t, fill, on, toast, ask, baseName, stamp, emit } from '../core.js';
import { S, doc, bib, listProjects, openProject, removeProject, openFolder, pickInput, openDemo, importFiles, importDir, changed, pullComments, setMain, canPickFolder, texFiles, setText, flush } from '../store.js';
import * as db from '../db.js';
import { findGaps } from '../latex.js';
import { pending } from '../edits.js';
import { aiReady } from '../ai.js';
import { head, btn, goBtn, row, tag, task, refresh, empty } from '../ui.js';
import { savedVault, pickVault, allow, projects, contents, folderOf } from '../vault.js';
import { addPdf, addNote } from '../pdf.js';

const openSingle = () => pickInput({ accept: '.tex,.bib,.md,.txt,.png,.jpg,.jpeg,.pdf,.eps,.cls,.sty,.bst' });
on('drop', async (dt) => {
  const items = [...(dt.items || [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean); const out = []; const walk = async (e, pre) => {
    if (e.isFile) out.push({ path: pre + e.name, blob: await new Promise((r, j) => e.file(r, j)) }); else { const rd = e.createReader(); for (;;) { const xs = await new Promise((r, j) => rd.readEntries(r, j)); if (!xs.length) break; for (const x of xs) await walk(x, pre + e.name + '/'); } }
  };
  for (const e of items) await walk(e, ''); if (!out.length) return;
  if (S.p && out.every((x) => /\.pdf$/i.test(x.path))) { location.hash = '#/refs/library'; for (const x of out) { try { await addPdf(new File([x.blob], baseName(x.path))); } catch (err) { toast(err.message, 'bad'); } } refresh(); return; }
  await importFiles(out);
});

async function recent(el) {
  const ps = (await listProjects()).filter((p) => p.id !== S.p?.id); if (!ps.length) return;
  el.append(h('h3', t('最近打开', 'Recent')), h('ul.list', ps.slice(0, 12).map((p) => h('li', h('div.fill', btn(p.name, () => openProject(p.id), 'link'), h('div', h('small', `${p.main} · ${stamp(new Date(p.updatedAt))}`))),
    btn(t('移除', 'Remove'), async () => { if (await ask(t('移除这份稿件？', 'Remove this manuscript?'), t('会删掉浏览器里保存的进度、意见和修改记录。电脑上的原文件不受影响。', 'This deletes the progress, comments and edits saved in this browser. Files on your computer are not touched.'), t('移除', 'Remove'))) { await removeProject(p.id); refresh(); } }, 'quiet')))));
}

async function overview(el) {
  if (!S.p) {
    el.classList.add('landing');
    add(el, h('h1', t('AI 提修改，你来定稿', 'AI proposes. You decide.')), h('p.lead', t('从构思、大纲、读文献一路写到初稿；或者打开已有的 LaTeX 稿件，把导师意见、AI 改法、参考文献核对和投稿前检查放在一处。每处改动都要你点“接受”才会写进去，原稿始终不动。', 'Go from idea, outline and reading to a first draft, or open an existing LaTeX manuscript and handle comments, AI edits, reference checks and pre-submission checks in one place. No change goes in until you accept it, and your original files are never touched.')),
      h('p.proof', { 'aria-hidden': 'true' }, 'The proposed method ', h('del', 'clearly outperforms all existing methods'), ' ', h('ins', 'outperforms the three baselines in Table 2'), ', and the gap narrows as more training data become available.'),
      row(btn(t('打开稿件文件夹', 'Open a manuscript folder'), openFolder, 'main big'), goBtn(t('从头写一篇', 'Start a new paper'), 'write/new', 'big'), btn(t('只选几个文件', 'Pick files'), openSingle), btn(t('看示例稿件', 'Try the sample'), openDemo), goBtn(t('从科研工作台导入', 'Import from Obsidian vault'), 'home/vault')),
      !canPickFolder() && h('p.note', t('这个浏览器不能直接读写文件夹，保存时会改成下载压缩包。用 Edge 或 Chrome 体验最完整。', 'This browser cannot read and write folders directly, so saving downloads a ZIP instead. Edge or Chrome works best.')), !aiReady() && h('p.note', t('AI 功能要先在“设置”里填接口和密钥。不填也能用对比、规则检查、文献核对这些功能。', 'AI tools need an address and key in Settings. Comparison, rule checks and reference checks work without AI.')));
    await recent(el); return;
  }
  const d = doc(); const p = S.p; const todo = p.comments.filter((c) => c.status === 'todo').length; const pe = pending().length; const gaps = findGaps(d).length;
  add(el, head(d.title || p.name, `${p.main}${d.flat.pieces.length > 1 ? t(`（由 ${new Set(d.flat.pieces.map((x) => x.file)).size} 个文件拼成）`, ` (assembled from ${new Set(d.flat.pieces.map((x) => x.file)).size} files)`) : ''}`),
    h('div.stats', [[d.words.toLocaleString(), t('正文词数', 'words')], [d.sections.filter((s) => s.level === 1 && !s.abstract).length, t('一级章节', 'sections')], [d.floats.length, t('图表和算法', 'floats')], [bib().length, t('参考文献', 'references')]].map(([a, b]) => h('div', h('b', a), h('span', b)))));
  const next = [];
  if (todo) next.push([t(`${todo} 条意见还没处理`, `${todo} comment${todo > 1 ? 's' : ''} to handle`), 'revise/comments', t('去处理', 'Open')]);
  if (pe) next.push([t(`${pe} 处修改等你决定`, `${pe} edit${pe > 1 ? 's' : ''} waiting for you`), 'revise/edits', t('去决定', 'Review')]);
  if (gaps) next.push([t(`${gaps} 处“待补”还空着`, `${gaps} placeholder${gaps > 1 ? 's' : ''} to fill`), 'argue/gaps', t('去看看', 'Open')]);
  next.push([t('投稿前的规则检查不用 AI，几秒就有结果', 'The rule check needs no AI and takes seconds'), 'submit/rules', t('检查', 'Check')], [t('核对参考文献是否真实存在', 'Check that every reference exists'), 'refs/check', t('核对', 'Check')]);
  add(el, h('h3', t('接下来', 'Next')), h('ul.list', next.map(([a, r, b]) => h('li', h('span.fill', a), goBtn(b, r)))));
  if (d.flat.missing.length) add(el, h('p.note.bad', t('这些 \\input 文件没找到：', 'These \\input files were not found: ') + d.flat.missing.join('、')));
  const mains = texFiles().filter((f) => /\\documentclass/.test(f.text));
  add(el, h('h3', t('这份稿件', 'This manuscript')), row(btn(t('重新读取批注', 'Re-read comments'), () => { const n = pullComments(); emit('comments'); toast(n ? t(`新读到 ${n} 条批注`, `${n} new comments found`) : t('没有新的批注', 'No new comments')); refresh(); }), btn(t('重新从文件夹读取', 'Reload from folder'), reload), btn(t('打开另一份', 'Open another'), openFolder), btn(t('关闭稿件', 'Close'), async () => { await flush(); S.p = null; localStorage.removeItem('pw.last'); emit('project'); }, 'quiet'),
    mains.length > 1 && h('label.check', t('主稿件', 'Main file'), h('select', { value: p.main, onchange: (e) => setMain(e.target.value) }, mains.map((f) => h('option', { value: f.path }, f.path))))));
  await recent(el);
}
const add = (el, ...k) => { for (const x of k.flat()) if (x) el.append(x); };
async function reload() {
  const dir = S.p.hasDir ? await db.get('kv', 'dir:' + S.p.id) : null; if (!dir) { toast(t('这份稿件不是用文件夹打开的，请重新选择文件', 'This manuscript was not opened from a folder. Pick the files again.'), 'bad'); return; }
  if (changed().length && !(await ask(t('放弃网页里的改动？', 'Discard changes made here?'), t('重新读取会用文件夹里的内容替换当前文字。意见和记录会保留。', 'Reloading replaces the current text with the files in the folder. Comments and records are kept.'), t('重新读取', 'Reload')))) return;
  if (!(await allow(dir))) { toast(t('没有得到读取文件夹的许可', 'Folder access was not granted'), 'bad'); return; }
  for (const f of S.p.files.filter((x) => x.kind === 'text')) { try { let d = dir; const parts = f.path.split('/'); for (const x of parts.slice(0, -1)) d = await d.getDirectoryHandle(x); let s = await (await (await d.getFileHandle(parts.at(-1))).getFile()).text(); s = s.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n'); f.orig = s; setText(f.path, s, { from: 'reload' }); } catch { /* 文件已删除，保留旧内容 */ } }
  pullComments(); emit('project'); toast(t('已重新读取', 'Reloaded'), 'good');
}

async function vault(el) {
  add(el, head(t('从科研工作台导入', 'Import from an Obsidian vault'), t('选择 Obsidian 库文件夹，会列出“科研/项目”下的项目。这里只读取，不改库里的任何文件。', 'Choose the vault folder to list the projects under 科研/项目. This only reads; nothing in the vault is changed.')));
  if (!canPickFolder()) { add(el, empty(t('这个浏览器不支持读取文件夹，请换 Edge 或 Chrome。', 'This browser cannot read folders. Use Edge or Chrome.'))); return; }
  const box = h('div.cards'); const tk = task('home/vault'); let root = await savedVault();
  const list = () => tk.run(t('正在读取项目…', 'Reading projects…'), async () => {
    if (!(await allow(root))) throw new Error(t('没有得到读取文件夹的许可', 'Folder access was not granted')); const ps = await projects(root);
    fill(box, ps.length ? ps.map((p) => card(p)) : h('p.empty', t('没找到项目。请选库的根文件夹，或里面的“项目”文件夹。', 'No projects found. Choose the vault root or its 项目 folder.')));
  });
  const card = (p) => { const more = h('div.cards'); const st = task(); return h('article.card', h('header', h('strong', p.name), tag(p.kind), p.stage && tag(p.stage, 'info'), h('span.grow'), btn(t('看内容', 'Open'), () => st.run(t('正在读取…', 'Reading…'), async () => fill(more, body(p, await contents(p))))), ), p.next && h('p.why', t('下一步：', 'Next: ') + p.next), st.el, more); };
  const body = (p, c) => [
    h('h4', t(`稿件（${c.drafts.length}）`, `Manuscripts (${c.drafts.length})`)), c.drafts.length ? h('div.pick', c.drafts.map((x) => btn(x.path.slice(p.name.length + 1), async () => { const dir = await folderOf(p, x.path); await importDir(dir, baseName(x.path)); location.hash = '#/home/overview'; }))) : h('p.note', t('没有能单独编译的 .tex', 'No standalone .tex files')),
    h('h4', t(`文献（笔记 ${c.notes.length}，PDF ${c.pdfs.length}）`, `Literature (${c.notes.length} notes, ${c.pdfs.length} PDFs)`)), c.notes.length + c.pdfs.length ? litImport(c) : h('p.note', t('没有文献', 'None')),
  ];
  const litImport = (c) => { const st = task(); return h('div', S.p ? btn(t('导入到当前稿件的资料库', 'Add to this manuscript’s library'), () => st.run(t('正在导入…', 'Importing…'), async ({ say, signal }) => {
    let n = 0; for (const x of c.notes) if (x.text.length > 60) { await addNote(x); n++; } for (const x of c.pdfs) { if (signal.aborted) break; say(t(`正在读 ${x.name}`, `Reading ${x.name}`)); try { await addPdf(await x.handle.getFile()); n++; } catch (e) { toast(`${x.name}: ${e.message}`, 'bad'); } } toast(t(`已导入 ${n} 份`, `${n} items added`), 'good');
  })) : h('p.note', t('先打开一份稿件，才能导入文献。', 'Open a manuscript before importing literature.')), st.el); };
  add(el, row(btn(root ? t('换一个库', 'Choose another vault') : t('选择库文件夹', 'Choose the vault folder'), async () => { const d = await pickVault(); if (d) { root = d; list(); } }, root ? '' : 'main'), root && btn(t(`读取 ${root.name}`, `Read ${root.name}`), list, 'main')), tk.el, box);
  if (root) { try { if ((await root.queryPermission({ mode: 'read' })) === 'granted') list(); } catch { /* 等用户点 */ } }
}

export default { id: 'home', name: () => t('稿件', 'Manuscript'), tabs: [{ id: 'overview', name: () => t('概览', 'Overview'), render: overview }, { id: 'vault', name: () => t('科研工作台', 'Obsidian vault'), render: vault }] };
