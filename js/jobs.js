// 后台任务：切换页面时 AI 任务照常运行；回到原页面能看到进度，跑完能找回结果
// Background jobs: AI tasks keep running when you switch pages; come back to see progress and results

import { h, t, fill, emit, on, toast, uid } from './core.js';
import { S } from './store.js';
import { AiError } from './ai.js';

const jobs = new Map(); // key -> job
const views = new Map(); // key -> Set(paint)，每个页面上的状态条
/** 当前页面，形如 revise/comments */
export const current = () => document.getElementById('pane')?.dataset.at || '';
export const running = () => [...jobs.values()].filter((j) => j.state === 'run');
export const jobOf = (name) => jobs.get(`${S.p?.id || ''}:${name}`) || null;
const short = (s) => String(s || '').replace(/^(?:AI\s*)?正在/, '').replace(/^The AI is /i, '').replace(/[….]+$/, '');

let tick = 0; const ping = () => { if (tick) return; tick = requestAnimationFrame(() => { tick = 0; emit('jobs'); }); };
function paintAll(key) { for (const f of views.get(key) || []) f(); ping(); }

/** 页面上的任务状态条。name 相同的任务在不同次渲染之间共用同一个后台任务 */
export function task(name) {
  const el = h('div.task', { 'aria-live': 'polite' }); const key = name ? `${S.p?.id || ''}:${name}` : uid();
  const paint = () => {
    const j = jobs.get(key); if (!j || j.state === 'done') { el.replaceChildren(); el.removeAttribute('aria-busy'); return; }
    if (j.state === 'run') { el.setAttribute('aria-busy', 'true'); fill(el, h('div.working', h('span.spin', { 'aria-hidden': 'true' }), h('span', j.say), h('button', { type: 'button', onclick: () => j.ctl.abort() }, t('停止', 'Stop')))); return; }
    el.removeAttribute('aria-busy'); fill(el, h('div.row', j.state === 'stopped' ? h('p.note', t('已停止', 'Stopped')) : h('p.note.bad', { role: 'alert' }, j.msg), h('button.icon', { type: 'button', 'aria-label': t('知道了', 'Dismiss'), onclick: () => { jobs.delete(key); paintAll(key); } }, '×')));
  };
  paint.el = el; if (!views.has(key)) views.set(key, new Set()); views.get(key).add(paint); paint();
  return {
    el, key, run: (label, fn) => start(key, label, fn, el), stop: () => jobs.get(key)?.ctl.abort(), get busy() { return jobs.get(key)?.state === 'run'; },
    /** 跟着任务更新的其他元素，比如流式回答 */
    watch(fn) { const f = () => fn(jobs.get(key) || null); f.el = el; views.get(key).add(f); f(); },
  };
}

async function start(key, label, fn, el) {
  if (jobs.get(key)?.state === 'run') { toast(t('这一项还在运行。可以点顶栏的“AI 运行中”查看。', 'This is still running. See “Running” in the top bar.')); return undefined; }
  const j = { key, label, say: label, route: current(), pid: S.p?.id || '', state: 'run', ctl: new AbortController(), el, live: '' };
  jobs.set(key, j); paintAll(key); let v;
  try {
    v = await fn({ signal: j.ctl.signal, say: (s) => { j.say = s; paintAll(key); back(j); }, live: (s) => { j.live = s; paintAll(key); }, here: () => current() === j.route });
    j.state = 'done';
  } catch (e) { j.state = e.name === 'AbortError' ? 'stopped' : 'error'; j.msg = e.message || String(e); if (!(e instanceof AiError) && e.name !== 'AbortError' && e.constructor !== Error) console.error(e); v = undefined; }
  finish(j); return v;
}
/** 用户离开后又回到这一页：定时重画一次，让中途的结果也显示出来 */
let lastBack = 0;
function back(j) {
  if (j.el.isConnected || current() !== j.route || Date.now() - lastBack < 2000) return;
  const a = document.activeElement; if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && document.getElementById('pane')?.contains(a)) return;
  lastBack = Date.now(); emit('render');
}
function finish(j) {
  const set = views.get(j.key); if (set) for (const f of [...set]) if (!f.el.isConnected) set.delete(f);
  if (j.state === 'done') jobs.delete(j.key); paintAll(j.key);
  if (j.pid !== (S.p?.id || '') || j.el.isConnected) return; // 一直在这页：结果已经画上了
  if (current() === j.route) { emit('render'); return; }
  if (j.state === 'stopped') return;
  const ok = j.state === 'done';
  toast(h('span', ok ? t(`“${short(j.label)}”完成了。`, `“${short(j.label)}” finished.`) : t(`“${short(j.label)}”没有完成：${j.msg}`, `“${short(j.label)}” failed: ${j.msg}`), ' ', h('a', { href: '#/' + j.route }, t('去看看', 'Open'))), ok ? 'good' : 'bad', 10000);
}

/** 顶栏上的“AI 运行中”列表 */
export function jobList() {
  const rs = running(); if (!rs.length) return h('p.note', t('没有正在运行的任务', 'Nothing is running'));
  return h('ul.list', rs.map((j) => h('li', h('div.fill', h('strong', short(j.label)), h('div', h('small', j.say))), h('a.btn', { href: '#/' + j.route }, t('去看看', 'Open')), h('button', { type: 'button', onclick: (e) => { j.ctl.abort(); e.target.disabled = true; } }, t('停止', 'Stop')))));
}

// 换了稿件，旧稿件的任务就停下（结果没有地方存）
on('project', () => { const old = running().filter((j) => j.pid && j.pid !== (S.p?.id || '')); for (const j of old) j.ctl.abort(); if (old.length) toast(t(`换了稿件，${old.length} 个任务已停止`, `Switched manuscripts, so ${old.length} task(s) were stopped`)); });
