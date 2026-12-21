// 写作进度：每天写了多少字、自动快照（每天第一次打开时存一份）
// Writing progress: words per day and automatic snapshots (one at the first open of each day)

import { t, today, stamp, uid, on, debounce } from './core.js';
import * as db from './db.js';
import { S, doc, touch, setText } from './store.js';

const key = (id) => `${S.p.id}/snap/${id}`;
const textFiles = () => S.p.files.filter((f) => f.kind === 'text').map((f) => ({ path: f.path, text: f.text }));
/** 存一份快照。内容和上一份完全一样、又没写说明时不重复存 */
export async function snapshot(note = '') {
  if (!S.p) return null; const w = (S.p.w ||= {}); w.snaps ||= []; const files = textFiles();
  const last = w.snaps.at(-1); if (last && !note) { const prev = await db.get('blobs', key(last.id)); if (prev && JSON.stringify(prev) === JSON.stringify(files)) return null; }
  const s = { id: uid(), at: stamp(), words: doc().words, note }; await db.put('blobs', key(s.id), files); w.snaps.push(s);
  while (w.snaps.length > 80) { const old = w.snaps.shift(); await db.del('blobs', key(old.id)); }
  touch(); return s;
}
export const snapFiles = async (s) => (await db.get('blobs', key(s.id))) || [];
export async function dropSnap(s) { const w = S.p.w; w.snaps = w.snaps.filter((x) => x.id !== s.id); await db.del('blobs', key(s.id)); touch(); }
/** 退回到某个快照：先把现在的样子也存一份，所以随时能再回来 */
export async function restore(s) { await snapshot(t('退回之前自动存的', 'Saved automatically before going back')); for (const f of await snapFiles(s)) if (S.p.files.some((x) => x.path === f.path)) setText(f.path, f.text, { from: 'restore' }); }

function day() { if (!S.p) return; const w = (S.p.w ||= {}); w.days ||= {}; const d = today(); const n = doc().words; if (!w.days[d]) w.days[d] = { start: n, end: n }; else w.days[d].end = n; }
export const todayWords = () => { const x = S.p?.w?.days?.[today()]; return x ? x.end - x.start : 0; };
let opened = '';
on('project', async () => { if (!S.p) return; day(); if (opened === S.p.id + today()) return; opened = S.p.id + today(); const last = S.p.w.snaps?.at(-1); if (!last || !last.at.startsWith(today())) await snapshot(); touch(); });
on('text', debounce(() => { if (S.p) { day(); touch(); } }, 1500));
