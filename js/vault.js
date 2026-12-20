// 读取“科研工作台”的 Obsidian 库（只读）/ Read a research-workbench Obsidian vault (read only)
import { extName, baseName } from './core.js';
import * as db from './db.js';
import { walkDir } from './store.js';

export function frontmatter(s) {
  const m = s.replace(/^\ufeff/, '').match(/^---\r?\n([\s\S]*?)\r?\n---/); const o = {}; if (!m) return { data: o, body: s };
  let key = '';
  for (const l of m[1].split(/\r?\n/)) { const kv = l.match(/^([\w-]+):\s*(.*)$/); if (kv) { key = kv[1]; o[key] = kv[2].replace(/^["']|["']$/g, '').trim(); } else if (/^\s+-\s+/.test(l) && key) o[key] = [].concat(o[key] || [], l.replace(/^\s+-\s+/, '').trim()).filter(Boolean); }
  return { data: o, body: s.slice(m[0].length).trim() };
}
const sub = async (d, ...names) => { for (const n of names) { try { d = await d.getDirectoryHandle(n); } catch { return null; } } return d; };
const read = async (d, name) => { try { return await (await (await d.getFileHandle(name)).getFile()).text(); } catch { return null; } };

export async function savedVault() { return db.get('kv', 'vault'); }
export async function pickVault() { let d; try { d = await window.showDirectoryPicker({ id: 'vault', mode: 'read' }); } catch { return null; } await db.put('kv', 'vault', d); return d; }
export async function allow(d) { try { return (await d.queryPermission({ mode: 'read' })) === 'granted' || (await d.requestPermission({ mode: 'read' })) === 'granted'; } catch { return false; } }
/** 列出 科研/项目/<项目名>/ */
export async function projects(root) {
  const dir = (await sub(root, '科研', '项目')) || (await sub(root, '项目')) || root; const out = [];
  for await (const [name, hd] of dir.entries()) {
    if (hd.kind !== 'directory' || name.startsWith('.')) continue; const main = await read(hd, name + '.md'); if (main === null && dir === root) continue;
    const { data } = frontmatter(main || ''); out.push({ name, dir: hd, kind: data.kind || '论文', stage: data.stage || '', status: data.status || '', next: data.next || '' });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'zh'));
}
/** 一个项目里有哪些稿件、文献笔记和 PDF */
export async function contents(p) {
  const files = await walkDir(p.dir, p.name); const r = { drafts: [], notes: [], pdfs: [] };
  for (const f of files) {
    const e = extName(f.path); const inLit = /(^|\/)文献\//.test(f.path);
    if (e === 'tex') { const s = await (await f.handle.getFile()).text(); if (/^[^%\n]*\\documentclass/m.test(s)) r.drafts.push({ path: f.path, time: (await f.handle.getFile()).lastModified }); } else if (e === 'md') { const s = await (await f.handle.getFile()).text(); const { data, body } = frontmatter(s); if (data.type === 'literature') r.notes.push({ name: baseName(f.path), title: (body.match(/^#\s+(.+)$/m) || [])[1] || baseName(f.path).replace(/\.md$/, ''), doi: data.doi || '', citekey: data.citekey || '', authors: data.authors || '', year: data.year || '', status: data.status || '', text: body }); } else if (e === 'pdf' && inLit && !/\/(figures?|图片|images?)\//i.test(f.path)) r.pdfs.push({ name: baseName(f.path), path: f.path, handle: f.handle });
  }
  r.drafts.sort((a, b) => b.time - a.time); return r;
}
export async function folderOf(p, path) { const parts = path.split('/').slice(1, -1); return sub(p.dir, ...parts); }
