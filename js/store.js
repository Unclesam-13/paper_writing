// 项目：打开稿件、保存进度、另存新副本
// Project: open a manuscript, keep progress, save new copies (originals are never overwritten)

import { h, t, emit, uid, today, stamp, debounce, baseName, dirName, extName, toast, modal, download, prefs } from './core.js';
import * as db from './db.js';
import { flatten, parse, findComments, toFile, toDoc, maskComments } from './latex.js';
import { parseBib } from './bib.js';
import { makeZip } from './zip.js';

export const S = { p: null };

const TEXT = new Set(['tex', 'bib', 'md', 'txt', 'sty', 'cls', 'bst', 'bbl', 'cfg', 'def']);
const BIN = new Set(['png', 'jpg', 'jpeg', 'pdf', 'eps', 'svg', 'gif', 'tif', 'tiff']);
const SKIP_DIR = new Set(['.git', '.obsidian', '.trash', 'node_modules', '__pycache__', '.vscode', '.claude']);
const SKIP_FILE = /\.(aux|log|out|toc|lof|lot|blg|fls|fdb_latexmk|synctex\.gz)$/i;
const MAX_FILES = 800; const MAX_BYTES = 200 * 1024 * 1024;

export const canPickFolder = () => 'showDirectoryPicker' in window;

// ---------- 当前稿件的解析结果（有改动才重算） ----------
let cache = null; let rev = 0;
export const revision = () => rev;
export function doc() {
  if (!S.p) return null;
  if (cache && cache.rev === rev && cache.id === S.p.id) return cache.d;
  const d = build('text'); cache = { rev, id: S.p.id, d };
  return d;
}
/** which: 'text' 当前稿，'orig' 打开时的原稿 */
export function build(which) {
  const map = new Map(S.p.files.filter((f) => f.kind === 'text').map((f) => [f.path, f[which] ?? '']));
  return parse(flatten(map, S.p.main), { markdown: extName(S.p.main) === 'md' });
}
export const file = (path) => S.p?.files.find((f) => f.path === path);
export const texFiles = () => S.p.files.filter((f) => f.kind === 'text' && ['tex', 'md', 'txt'].includes(extName(f.path)));
export const bibFiles = () => {
  const all = S.p.files.filter((f) => extName(f.path) === 'bib'); const want = doc().bibFiles.map((x) => baseName(x).replace(/\.bib$/, ''));
  const hit = all.filter((f) => want.includes(baseName(f.path).replace(/\.bib$/, ''))); return hit.length ? hit : all;
};
let bibCache = null;
export function bib() {
  if (!S.p) return [];
  if (bibCache && bibCache.rev === rev && bibCache.id === S.p.id) return bibCache.v;
  const v = bibFiles().flatMap((f) => parseBib(f.text, f.path));
  if (!v.length) for (const b of doc().bibitems) v.push({ key: b.key, type: 'bibitem', fields: {}, raw: b.text, title: guessTitle(b.text), year: (b.text.match(/\b(19|20)\d{2}\b/g) || []).pop() || '', authors: [], venue: '', doi: (b.text.match(/10\.\d{4,9}\/[^\s,]+/) || [''])[0].replace(/[.,;]$/, '') });
  bibCache = { rev, id: S.p.id, v };
  return v;
}
const guessTitle = (s) => (s.match(/["“]([^"”]{10,})["”]/) || [])[1]?.replace(/[,.]$/, '') || s.split(/[.。]\s/).sort((a, b) => b.length - a.length)[0] || s;

export function setText(path, text, { quiet = false, from = '' } = {}) {
  const f = file(path); if (!f || f.text === text) return false;
  f.text = text; rev++; touch(); emit('text', { path, quiet, from });
  return true;
}
/** 改动了项目数据（意见、论断等）后调用 */
export function touch() { if (S.p) { S.p.updatedAt = Date.now(); save(); } }
const save = debounce(async () => {
  if (!S.p) return;
  try { await db.put('projects', S.p.id, JSON.parse(JSON.stringify(S.p))); emit('saved'); } catch (e) { toast(t('进度没能存进浏览器：', 'Could not save progress: ') + e.message, 'bad'); }
}, 500);
export async function flush() { if (S.p) await db.put('projects', S.p.id, JSON.parse(JSON.stringify(S.p))); }

/** 追加一条 AI 使用记录 */
export function log(x) { S.p?.log.push({ at: stamp(), ...x }); touch(); }

// ---------- 建项目 ----------
const blank = (name) => ({
  id: uid(), name, main: '', createdAt: Date.now(), updatedAt: Date.now(), files: [],
  comments: [], edits: [], roadmap: null, outline: null, claims: [], goals: {}, interview: [], plan: null, angles: [],
  refs: {}, gaps: [], lib: [], support: [], clash: null, reviews: [], language: {}, checklist: null, journals: null, slides: null,
  letter: null, chat: [], log: [], target: '', w: {},
});

/** list: [{path, blob}] */
export async function importFiles(list, { name, handleKey = null, main = '' } = {}) {
  const roots = new Set(list.map((x) => x.path.split('/')[0]));
  const strip = roots.size === 1 && list.every((x) => x.path.includes('/'));
  const p = blank(name || (strip ? [...roots][0] : t('未命名稿件', 'Untitled paper'))); p.handleKey = handleKey;
  let bytes = 0; let left = 0;
  for (const { path, blob } of list) {
    const rel = strip ? path.slice(path.indexOf('/') + 1) : path; const ext = extName(rel);
    if (SKIP_FILE.test(rel) || rel.split('/').some((x) => SKIP_DIR.has(x))) continue;
    if (!TEXT.has(ext) && !BIN.has(ext)) continue;
    if (p.files.length >= MAX_FILES || bytes + blob.size > MAX_BYTES) { left++; continue; }
    bytes += blob.size;
    if (TEXT.has(ext)) {
      let s = await blob.text(); if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
      const eol = s.includes('\r\n') ? '\r\n' : '\n'; s = s.replace(/\r\n?/g, '\n');
      p.files.push({ path: rel, kind: 'text', text: s, orig: s, eol, size: blob.size });
    } else { await db.put('blobs', `${p.id}/${rel}`, blob.slice(0, blob.size, blob.type)); p.files.push({ path: rel, kind: 'bin', size: blob.size }); }
  }
  if (left) toast(t(`文件太多，有 ${left} 个没读进来`, `Too many files: ${left} were skipped`), 'bad');
  const cands = p.files.filter((f) => ext(f, 'tex') && /\\documentclass/.test(maskComments(f.text)));
  const pool = cands.length ? cands : p.files.filter((f) => f.kind === 'text' && ['tex', 'md', 'txt'].includes(extName(f.path)));
  if (!pool.length) { await db.delPrefix('blobs', p.id + '/'); toast(t('没有找到 .tex 稿件', 'No .tex manuscript found'), 'bad'); return null; }
  if (main && pool.some((f) => f.path === main)) p.main = main;
  else if (pool.length === 1) p.main = pool[0].path;
  else {
    p.main = await modal(t('哪个是主稿件？', 'Which file is the main manuscript?'), (close) => [
      h('p', t('这个文件夹里有几份能单独编译的稿件。', 'This folder has several files that compile on their own.')),
      h('div.pick', pool.map((f) => h('button', { type: 'button', onclick: () => close(f.path) }, h('strong', f.path), h('small', `${Math.round(f.size / 1024)} KB`)))),
    ]);
    if (!p.main) { await db.delPrefix('blobs', p.id + '/'); return null; }
  }
  await activate(p); if (pullComments()) emit('project'); return S.p;
}
const ext = (f, e) => extName(f.path) === e;

async function activate(p) {
  S.p = Object.assign(blank(p.name), p); rev++; cache = null; prefs.set('last', p.id);
  await flush(); emit('project');
}
export async function openProject(id) { const p = await db.get('projects', id); if (!p) return false; await activate(p); return true; }
export async function removeProject(id) { await db.del('projects', id); await db.delPrefix('blobs', id + '/'); await db.del('kv', 'dir:' + id); if (S.p?.id === id) { S.p = null; prefs.del('last'); emit('project'); } }
export const listProjects = async () => (await db.all('projects')).map(({ id, name, main, updatedAt }) => ({ id, name, main, updatedAt })).sort((a, b) => b.updatedAt - a.updatedAt);
export function setMain(path) { S.p.main = path; rev++; touch(); pullComments(); emit('project'); }

/** 读出 .tex 里的批注，已有的不重复加 */
export function pullComments() {
  const p = S.p; let n = 0; const used = new Set(doc().flat.pieces.map((x) => x.file));
  for (const path of used) {
    const f = file(path);
    for (const c of findComments(f.text)) {
      const near = nearestPara(path, c.from);
      const old = p.comments.find((x) => x.src === 'tex' && x.text === c.text && x.file === path);
      if (old) { old.pos = c.from; old.sec = near.sec; continue; }
      p.comments.push({ id: uid(), no: p.comments.length + 1, who: c.who || t('批注', 'Note'), text: c.text, src: 'tex', file: path, pos: c.from, sec: near.sec, quote: near.quote, color: c.color, status: 'todo', strategy: '', plan: '', reply: '' }); n++;
    }
  }
  if (n) touch();
  return n;
}
function nearestPara(path, pos) {
  const d = doc(); const at = toDoc(d.flat, path, pos); if (at < 0) return { sec: '', quote: '' };
  const pa = d.paras.findLast((x) => x.from <= at) || d.paras[0]; const s = d.sections.findLast((x) => x.from <= at);
  return { sec: s ? s.key : '', quote: pa ? pa.plain.slice(0, 120) : '' };
}

// ---------- 打开文件夹 ----------
export async function walkDir(dir, prefix = dir.name, out = [], depth = 0, accept = null) {
  for await (const [name, hd] of dir.entries()) {
    if (out.length > MAX_FILES * 2) return out;
    if (hd.kind === 'directory') { if (!SKIP_DIR.has(name) && depth < 6) await walkDir(hd, `${prefix}/${name}`, out, depth + 1, accept); } else {
      const e = extName(name); if (SKIP_FILE.test(name) || !(TEXT.has(e) || BIN.has(e)) || (accept && !accept(name, prefix))) continue;
      out.push({ path: `${prefix}/${name}`, handle: hd });
    }
  }
  return out;
}
export async function openFolder() {
  if (!canPickFolder()) { pickInput({ webkitdirectory: true }); return; }
  let dir; try { dir = await window.showDirectoryPicker({ id: 'paper', mode: 'read' }); } catch { return; }
  await importDir(dir);
}
export async function importDir(dir, main = '') {
  const found = await walkDir(dir); const list = [];
  for (const x of found.slice(0, MAX_FILES + 50)) list.push({ path: x.path, blob: await x.handle.getFile() });
  const p = await importFiles(list, { name: dir.name, main }); if (p) { p.hasDir = true; await db.put('kv', 'dir:' + p.id, dir); touch(); }
  return p;
}
export function pickInput({ webkitdirectory = false, accept = '', multiple = true, onFiles } = {}) {
  const inp = h('input', { type: 'file', multiple, accept: accept || null, style: { display: 'none' } }); if (webkitdirectory) inp.webkitdirectory = true;
  inp.addEventListener('change', () => { const fs = [...inp.files]; inp.remove(); if (onFiles) onFiles(fs); else importFiles(fs.map((f) => ({ path: f.webkitRelativePath || f.name, blob: f }))); });
  document.body.append(inp); inp.click();
}
/** 在浏览器里新建一篇稿件，不需要先选文件夹。files: [{path, text}] */
export async function createProject(name, files, extra = {}) {
  const p = blank(name); Object.assign(p, extra, { owned: true });
  for (const f of files) p.files.push({ path: f.path, kind: 'text', text: f.text, orig: '', eol: '\n', size: f.text.length });
  p.main = extra.main || files[0].path; await activate(p); return S.p;
}
/** 往稿件里加一个新文件（比如 Markdown 转出的 main.tex），已有就更新文字 */
export function addTextFile(path, text) { const f = file(path); if (f) return setText(path, text, { from: 'gen' }); S.p.files.push({ path, kind: 'text', text, orig: '', eol: '\n', size: text.length }); rev++; touch(); emit('project'); return true; }
/** 新建的稿件第一次存盘：在选的文件夹里新建一个子文件夹，之后都存到这里 */
export async function saveToNewFolder() {
  let dir; try { dir = await window.showDirectoryPicker({ id: 'paper-new', mode: 'readwrite' }); } catch { return false; }
  const stem = S.p.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'paper'; let name = stem; for (let i = 2; await exists(dir, name); i++) name = `${stem}_${i}`;
  const root = await dir.getDirectoryHandle(name, { create: true });
  for (const f of S.p.files) { let d = root; for (const part of dirName(f.path).split('/').filter(Boolean)) d = await d.getDirectoryHandle(part, { create: true }); await writeTo(d, baseName(f.path), f.kind === 'text' ? out(f) : await db.get('blobs', `${S.p.id}/${f.path}`)); if (f.kind === 'text') f.orig = f.text; }
  S.p.hasDir = true; await db.put('kv', 'dir:' + S.p.id, root); touch(); emit('text', { path: '', from: 'save' }); toast(t(`已存到新文件夹 ${name}`, `Saved to a new folder: ${name}`), 'good'); return true;
}
/** 自己新建的稿件：磁盘上的文件和上次存的一样才覆盖，别处改过就另存一份 */
async function saveOwned(dir) {
  let n = 0; const kept = [];
  for (const f of changed()) {
    let d = dir; for (const part of dirName(f.path).split('/').filter(Boolean)) d = await d.getDirectoryHandle(part, { create: true });
    let disk = null; try { disk = (await (await (await d.getFileHandle(baseName(f.path))).getFile()).text()).replace(/\r\n?/g, '\n'); } catch { /* 新文件 */ }
    if (disk === null || disk === f.orig) { await writeTo(d, baseName(f.path), out(f)); f.orig = f.text; n++; continue; }
    const e = extName(f.path); const stem = baseName(f.path).slice(0, -(e.length + 1)); let name = `${stem}_改_${today()}.${e}`; for (let i = 2; await exists(d, name); i++) name = `${stem}_改_${today()}_${i}.${e}`;
    await writeTo(d, name, out(f)); kept.push(`${f.path} → ${name}`);
  }
  touch(); emit('text', { path: '', from: 'save' });
  if (kept.length) toast(t(`这些文件在别处改过，没有覆盖，另存成了：${kept.join('；')}`, `These files were changed elsewhere, so they were saved as new copies: ${kept.join('; ')}`), 'bad', 12000); else toast(t(`已保存 ${n} 个文件`, `${n} file(s) saved`), 'good');
}

export async function openDemo() {
  const list = [];
  for (const f of ['main.tex', 'sections/method.tex', 'references.bib']) list.push({ path: 'demo/' + f, blob: await (await fetch('demo/' + f)).blob() });
  return importFiles(list, { name: t('示例稿件', 'Sample manuscript') });
}

// ---------- 保存：只写新副本 ----------
export const changed = () => (S.p ? S.p.files.filter((f) => f.kind === 'text' && f.text !== f.orig) : []);
const out = (f) => (f.eol === '\r\n' ? f.text.replace(/\n/g, '\r\n') : f.text);
async function exists(dir, name) { try { await dir.getFileHandle(name); return true; } catch { try { await dir.getDirectoryHandle(name); return true; } catch { return false; } } }
async function writeTo(dir, name, data) { const fh = await dir.getFileHandle(name, { create: true }); const w = await fh.createWritable(); await w.write(data); await w.close(); }

export async function saveCopy() {
  const ch = changed(); if (!ch.length) { toast(t('还没有改动', 'Nothing has changed yet')); return; }
  if (S.p.owned && !S.p.hasDir && canPickFolder()) { if (await saveToNewFolder()) return; await exportZip(); return; }
  const dir = S.p.hasDir ? await db.get('kv', 'dir:' + S.p.id) : null;
  let ok = false; if (dir) { try { ok = (await dir.requestPermission({ mode: 'readwrite' })) === 'granted'; } catch { ok = false; } }
  if (!ok) { await exportZip(); return; }
  if (S.p.owned) { try { await saveOwned(dir); } catch (e) { toast(t('没能写入文件夹：', 'Could not write to the folder: ') + e.message, 'bad'); } return; }
  try {
    if (ch.length === 1) {
      const f = ch[0]; let d = dir; for (const part of dirName(f.path).split('/').filter(Boolean)) d = await d.getDirectoryHandle(part);
      const e = extName(f.path); const stem = baseName(f.path).slice(0, -(e.length + 1)).replace(/_改_\d{4}-\d\d-\d\d(_\d+)?$/, '');
      let name = `${stem}_改_${today()}.${e}`; for (let i = 2; await exists(d, name); i++) name = `${stem}_改_${today()}_${i}.${e}`;
      await writeTo(d, name, out(f)); toast(t(`已存成新文件 ${name}`, `Saved as a new file: ${name}`), 'good');
    } else {
      let name = `改稿_${today()}`; for (let i = 2; await exists(dir, name); i++) name = `改稿_${today()}_${i}`;
      const root = await dir.getDirectoryHandle(name, { create: true });
      for (const f of S.p.files) {
        let d = root; for (const part of dirName(f.path).split('/').filter(Boolean)) d = await d.getDirectoryHandle(part, { create: true });
        await writeTo(d, baseName(f.path), f.kind === 'text' ? out(f) : await db.get('blobs', `${S.p.id}/${f.path}`));
      }
      toast(t(`已存到新文件夹 ${name}`, `Saved to a new folder: ${name}`), 'good');
    }
  } catch (e) { toast(t('没能写入文件夹：', 'Could not write to the folder: ') + e.message, 'bad'); }
}
export async function zipBlob() {
  const list = [];
  for (const f of S.p.files) list.push({ name: f.path, data: f.kind === 'text' ? new TextEncoder().encode(out(f)) : new Uint8Array(await (await db.get('blobs', `${S.p.id}/${f.path}`)).arrayBuffer()) });
  return makeZip(list);
}
export async function exportZip() { download(`${S.p.name}_${today()}.zip`, await zipBlob()); toast(t('已导出压缩包，可以直接上传到 Overleaf', 'ZIP exported. You can upload it to Overleaf as is.'), 'good'); }
export const getBlob = (path) => db.get('blobs', `${S.p.id}/${path}`);

// ---------- 位置换算 ----------
export function where(docPos) { const x = toFile(doc().flat, docPos); if (!x) return ''; const s = doc().sections.findLast((y) => y.from <= docPos); return s ? secName(s) : baseName(x.file); }
export const secName = (s) => `${s.num ? s.num + ' ' : ''}${s.title}`;
export const secByKey = (k) => doc().sections.find((s) => s.key === k);
/** 在稿件窗格里跳到并选中一段 */
export function jump(docFrom, docTo = docFrom) { const a = toFile(doc().flat, docFrom); if (a) emit('jump', { file: a.file, from: a.pos, to: a.pos + (docTo - docFrom) }); }
export const jumpFile = (path, from, to = from) => emit('jump', { file: path, from, to });
