// 整库备份和恢复，以及请浏览器别自动清理数据
// Whole-library backup and restore, plus asking the browser not to evict the data

import { t, uid, today, prefs } from './core.js';
import * as db from './db.js';
import { S, flush } from './store.js';
import { getKey } from './ai.js';
import { zipWriter, openZip, crc32 } from './zip.js';

const FORMAT = 'paper-writing-backup'; const VERSION = 1; const MANIFEST = 'manifest.json';
const stop = (signal) => { if (signal?.aborted) throw new DOMException('Stopped', 'AbortError'); };

// ---------- 持久存储 ----------
let asked = false;
/** 有稿件时申请一次，每次打开网页最多问一次。没获准也不影响使用，下次打开再申请 */
export async function keepData() {
  if (asked || !navigator.storage?.persist) return; asked = true;
  try { if (!S.p && !(await db.keys('projects')).length) { asked = false; return; } if (!(await navigator.storage.persisted())) await navigator.storage.persist(); } catch (e) { console.warn(e); }
}
export const askPersist = async () => { try { return await navigator.storage.persist(); } catch { return false; } };
/** kept 是 null 表示这个浏览器不支持；used、quota 查不到时是 null */
export async function storageInfo() {
  const o = { kept: null, used: null, quota: null }; const s = navigator.storage;
  try { if (s?.persisted && s.persist) o.kept = await s.persisted(); } catch { /* 不支持 */ }
  try { const x = await s.estimate(); o.used = x.usage ?? null; o.quota = x.quota ?? null; } catch { /* 不支持 */ }
  return o;
}

// ---------- 备份 ----------
// 只收 projects 和 blobs。密钥在 localStorage / sessionStorage 里，kv 里是没法写进文件的文件夹句柄，都不碰。
/** 万一有人把密钥贴进了稿件或对话，也去掉。太短的（本地服务随便填的，比如 ollama）不管，免得误伤正文 */
function scrubber() {
  const keys = [getKey(), prefs.get('oaKey', '')].filter((k) => typeof k === 'string' && k.length >= 16).map((k) => JSON.stringify(k).slice(1, -1)); const f = (json) => { let s = json; for (const k of keys) { const xs = s.split(k); f.hits += xs.length - 1; s = xs.join('[key removed]'); } return s; };
  f.hits = 0; return f;
}
/** 二进制值 → [种类, 字节, MIME]；其他值（PDF 文字、快照）存成 JSON */
async function pack(v, scrub) {
  if (v instanceof Blob) return ['blob', new Uint8Array(await v.arrayBuffer()), v.type];
  if (v instanceof ArrayBuffer) return ['buffer', new Uint8Array(v)];
  if (v instanceof Uint8Array) return ['bytes', v];
  return ['json', new TextEncoder().encode(scrub(JSON.stringify(v)))];
}
function unpack(b, u) {
  if (b.kind === 'blob') return new Blob([u], { type: b.type || '' });
  if (b.kind === 'buffer') return u.buffer;
  if (b.kind === 'bytes') return u;
  if (b.kind === 'json') return JSON.parse(new TextDecoder().decode(u));
  throw new Error('unknown kind ' + b.kind);
}
/** 返回 {blob, count, removed}；removed 是从文字里去掉的密钥处数 */
export async function makeBackup({ say, signal } = {}) {
  await flush(); const z = zipWriter(); const scrub = scrubber(); const list = []; const ids = await db.keys('projects'); const keys = await db.keys('blobs');
  for (const [i, id] of ids.entries()) {
    const raw = await db.get('projects', id); if (!raw) continue; const json = scrub(JSON.stringify(raw)); const p = JSON.parse(json);
    say?.(t(`正在打包 ${i + 1}/${ids.length}：${p.name}`, `Packing ${i + 1}/${ids.length}: ${p.name}`));
    const file = `projects/${id}.json`; z.add(file, json); const blobs = [];
    for (const k of keys.filter((x) => x.startsWith(id + '/'))) {
      stop(signal); const v = await db.get('blobs', k); if (v === undefined) continue; // 打包途中被删掉了
      const [kind, data, type] = await pack(v, scrub); const f = 'blobs/' + k; z.add(f, data); blobs.push({ key: k.slice(id.length + 1), file: f, kind, ...(type ? { type } : {}) });
    }
    list.push({ id, name: p.name, main: p.main, updatedAt: p.updatedAt, file, blobs });
  }
  z.add(MANIFEST, JSON.stringify({ format: FORMAT, version: VERSION, createdAt: Date.now(), projects: list }, null, 1));
  return { blob: z.finish(), count: list.length, removed: scrub.hits };
}

// ---------- 恢复 ----------
/** 先只看清单，不写任何东西 */
export async function readBackup(file) {
  const bad = () => new Error(t('这不是本应用的备份文件，或者文件没下载完整。', 'This is not a backup made by this app, or the file is incomplete.'));
  let zip; let m; try { zip = await openZip(file); m = JSON.parse(new TextDecoder().decode(await load(zip, MANIFEST))); } catch { throw bad(); }
  if (m.format !== FORMAT || !Array.isArray(m.projects) || m.projects.some((p) => !/^[\w-]+$/.test(p.id) || !Array.isArray(p.blobs))) throw bad();
  if (m.version > VERSION) throw new Error(t('这个备份来自更新的版本，请先刷新网页更新应用。', 'This backup was made by a newer version. Reload the page to update the app first.'));
  return { zip, createdAt: m.createdAt, projects: m.projects };
}
async function load(zip, name) { const f = zip.get(name); if (!f) throw new Error(name + ' missing'); const u = await f.read(); if (crc32(u) !== f.crc) throw new Error(name + ' damaged'); return u; }

/**
 * onClash([{id, name, theirs, mine}]) 返回 {id: 'both' | 'skip'}，没写的按 'both'；返回 null 就全部取消。
 * 已有的稿件从不覆盖：'both' 会用新的编号另存一份。
 * 返回 {done: [{id, name, lost}], failed: [{name, why}]}，取消时返回 null。
 */
export async function restoreBackup(bk, { onClash, say, signal } = {}) {
  await flush(); const have = new Set(await db.keys('projects')); const clash = [];
  for (const m of bk.projects) if (have.has(m.id)) { const p = await db.get('projects', m.id); clash.push({ id: m.id, name: p.name, theirs: m.updatedAt, mine: p.updatedAt }); }
  const pick = clash.length && onClash ? await onClash(clash) : {}; if (!pick) return null;
  const done = []; const failed = [];
  for (const [i, m] of bk.projects.entries()) {
    if (signal?.aborted) break; if (have.has(m.id) && pick[m.id] === 'skip') continue;
    say?.(t(`正在恢复 ${i + 1}/${bk.projects.length}：${m.name}`, `Restoring ${i + 1}/${bk.projects.length}: ${m.name}`));
    try { done.push(await restoreOne(bk.zip, m, signal)); } catch (e) { if (e.name === 'AbortError') break; failed.push({ name: m.name, why: e.message || e.name }); }
  }
  return { done, failed };
}
async function restoreOne(zip, m, signal) {
  const p = JSON.parse(new TextDecoder().decode(await load(zip, m.file))); if (p.id !== m.id || !Array.isArray(p.files)) throw new Error(m.file + ' damaged');
  if (await db.get('projects', p.id)) { p.id = uid(); p.name = p.name.replace(/（恢复于 [\d-]+）$| \(restored [\d-]+\)$/, ''); p.name = t(`${p.name}（恢复于 ${today()}）`, `${p.name} (restored ${today()})`); }
  if (p.hasDir) p.hasDir = false; // 文件夹的读写许可带不过来，保存时会重新选
  const pre = p.id + '/'; const lost = [];
  try {
    for (const b of m.blobs) {
      stop(signal); let v; try { v = unpack(b, await load(zip, b.file)); } catch (e) { console.warn(e); lost.push(b.key); continue; } // 坏了一个附件，不连累正文
      await db.put('blobs', pre + b.key, v);
    }
    p.files = p.files.filter((f) => f.kind !== 'bin' || !lost.includes(f.path));
    await db.put('projects', p.id, p); // 最后才写稿件：中途失败不会留下半份
  } catch (e) { await db.delPrefix('blobs', pre).catch(() => {}); throw e; }
  return { id: p.id, name: p.name, lost };
}
