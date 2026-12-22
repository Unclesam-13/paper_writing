// 外壳：顶栏、导航、标签页、分栏
// Shell: top bar, navigation, tabs, split panes

import { h, t, fill, on, emit, setLang, getLang, prefs, toast, modal } from './core.js';
import { S, openProject, openFolder, saveCopy, exportZip, changed, flush } from './store.js';
import { mountSheet, sheetHidden } from './sheet.js';
import { pending } from './edits.js';
import { aiReady } from './ai.js';
import { running, jobList } from './jobs.js';
import { keepData } from './backup.js';
import './track.js';
import home from './views/home.js';
import write from './views/write.js';
import revise from './views/revise.js';
import argue from './views/argue.js';
import refs from './views/refs.js';
import review from './views/review.js';
import language from './views/language.js';
import submit from './views/submit.js';
import chat from './views/chat.js';
import settings from './views/settings.js';

const VIEWS = [home, write, revise, argue, refs, review, language, submit, chat, settings];
const FREE = new Set(['home', 'settings', 'write']); // 没打开稿件也能看的页面

const app = document.getElementById('app');
const top = h('header.top'); const nav = h('nav.rail'); const tabs = h('div.tabs', { role: 'tablist' }); const pane = h('main.pane', { id: 'pane', tabindex: '-1' }); const sheet = h('section.sheet'); const grip = h('div.grip', { role: 'separator', 'aria-orientation': 'vertical', tabindex: '0' });
app.append(top, nav, h('div.work', tabs, pane), grip, sheet);

const route = () => {
  const [v, tb, ...rest] = location.hash.replace(/^#\//, '').split('/'); const view = VIEWS.find((x) => x.id === v) || home; const by = (id) => view.tabs.find((x) => x.id === (view.alias?.[id] || id)); // alias：改过名字的旧地址
  return { view, tab: by(tb) || by(prefs.get('tab.' + view.id)) || view.tabs[0], rest };
};
const left = () => (S.p ? { revise: S.p.comments.filter((c) => c.status === 'todo').length + pending().length } : {});

function drawTop() {
  const n = changed().length;
  fill(top, h('a.brand', { href: '#/home' }, h('span.caret', { 'aria-hidden': 'true' }), h('span.word', 'Paper Writing')),
    S.p && h('span.name', { title: S.p.main }, S.p.name), h('span.grow'), running().length ? h('button.jobs', { type: 'button', onclick: () => modal(t('正在运行的任务', 'Running tasks'), () => [jobList(), h('p.note', t('切换页面不会打断它们；关掉或刷新这个网页会。', 'Switching pages does not interrupt them; closing or reloading this page does.'))]) }, h('span.spin', { 'aria-hidden': 'true' }), t(`AI 运行中 ${running().length}`, `${running().length} running`)) : null,
    S.p && h('button.toggle-sheet', { type: 'button', onclick: () => document.body.classList.toggle('show-sheet') }, t('稿件', 'Manuscript')),
    S.p && h('button', { type: 'button', class: n ? 'main' : '', onclick: saveCopy }, t('存成新副本', 'Save a new copy')), S.p && h('button.hide-s', { type: 'button', onclick: exportZip }, t('导出压缩包', 'Export ZIP')),
    h('button.lang', { type: 'button', onclick: () => setLang(getLang() === 'zh' ? 'en' : 'zh'), 'aria-label': getLang() === 'zh' ? 'Switch to English' : '切换到中文' }, getLang() === 'zh' ? 'EN' : '中文'));
}
// 左栏分两种：稿件（改已有的稿子）和 起草（从头写）。问 AI、设置两边都有，打开它们不换左栏
const SHARED = [chat, settings];
const modeOf = (view) => (view === write ? 'draft' : SHARED.includes(view) ? prefs.get('mode', 'paper') : 'paper');
function drawNav() {
  const { view, tab } = route(); const mode = modeOf(view); const c = left(); const runs = running();
  const dot = (test) => (runs.some((j) => test(j.route)) ? h('i.dot', { title: t('有任务在运行', 'A task is running') }) : null);
  const inDraft = (r) => r.split('/')[0] === write.id;
  const sw = h('div.mode', { role: 'group', 'aria-label': t('稿件或起草', 'Manuscript or drafting') },
    h('a', { href: '#/' + prefs.get('route.paper', 'home'), 'aria-current': mode === 'paper' ? 'true' : null }, t('稿件', 'Manuscript'), mode === 'paper' ? null : dot((r) => !inDraft(r))),
    h('a', { href: `#/${write.id}/${prefs.get('tab.write', S.p ? 'lib' : 'new')}`, 'aria-current': mode === 'draft' ? 'true' : null }, t('起草', 'Draft'), mode === 'draft' ? null : dot(inDraft)));
  const items = mode === 'draft'
    ? write.tabs.map((x, i) => [x.group && x.group !== write.tabs[i - 1]?.group ? h('small.grp', write.groups()[x.group]) : null, h('a', { href: `#/${write.id}/${x.id}`, 'aria-current': view === write && x === tab ? 'page' : null }, h('span', x.name()), dot((r) => r.split('/').slice(0, 2).join('/') === `${write.id}/${x.id}`))])
    : VIEWS.filter((v) => v !== write && !SHARED.includes(v)).map((v) => h('a', { href: '#/' + v.id, 'aria-current': v === view ? 'page' : null, class: !S.p && !FREE.has(v.id) ? 'off' : '' }, h('span', v === home ? t('概览', 'Overview') : v.name()), dot((r) => r.split('/')[0] === v.id), c[v.id] ? h('b', c[v.id]) : null));
  const tail = SHARED.map((v, i) => h('a', { href: '#/' + v.id, 'aria-current': v === view ? 'page' : null, class: (i ? '' : 'gap ') + (!S.p && !FREE.has(v.id) ? 'off' : '') }, h('span', v.name()), dot((r) => r.split('/')[0] === v.id), v === settings && !aiReady() ? h('b.warn', '!') : null));
  fill(nav, sw, items, tail);
}

let seq = 0;
async function render() {
  const my = ++seq; const { view, tab, rest } = route(); prefs.set('tab.' + view.id, tab.id); document.body.dataset.view = view.id; document.body.classList.toggle('has-paper', !!S.p); document.title = `${view === write ? tab.name() : view.name()} · Paper Writing`;
  const mode = modeOf(view); prefs.set('mode', mode); if (mode === 'paper' && !SHARED.includes(view)) prefs.set('route.paper', `${view.id}/${tab.id}`); // 记住每边最后在哪一页
  drawTop(); drawNav();
  const many = view !== write && view.tabs.length > 1 && (S.p || FREE.has(view.id)); tabs.hidden = !many; // 起草的各页在左栏，不再横着排
  fill(tabs, view.tabs.map((x) => h('a', { href: `#/${view.id}/${x.id}`, role: 'tab', 'aria-selected': String(x === tab) }, x.name())));
  if (!S.p && !FREE.has(view.id)) { fill(pane, h('div.empty', h('p', t('先打开一份稿件，再用这里的功能。', 'Open a manuscript first, then use the tools here.')), h('div.row', h('button.main', { type: 'button', onclick: openFolder }, t('打开稿件文件夹', 'Open a manuscript folder')), h('a.btn', { href: '#/home' }, t('其他打开方式', 'Other ways to open'))))); return; }
  const el = h('div.view'); try { await tab.render(el, rest); } catch (e) { console.error(e); fill(el, h('p.note.bad', t('这一页出错了：', 'This page hit an error: ') + e.message)); }
  if (my !== seq) return; const at = [view.id, tab.id, ...(tab.deep ? rest.slice(0, 1) : [])].join('/'); const path = [at, ...(tab.deep ? rest.slice(1) : [])].join('/'); // at 认后台任务是在哪一页开始的；path 认是不是同一屏，决定留不留滚动位置
  const y = pane.dataset.path === path ? pane.scrollTop : 0; fill(pane, el); Object.assign(pane.dataset, { at, path }); pane.scrollTop = y;
}

// ---------- 分栏宽度 ----------
const setW = (w) => { const v = Math.min(innerWidth - 560, Math.max(320, w)); document.body.style.setProperty('--sheet-w', v + 'px'); return v; };
if (prefs.get('sheetW')) setW(prefs.get('sheetW'));
grip.addEventListener('pointerdown', (e) => { grip.setPointerCapture(e.pointerId); const mv = (x) => prefs.set('sheetW', setW(innerWidth - x.clientX)); grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', () => grip.removeEventListener('pointermove', mv), { once: true }); });
grip.addEventListener('keydown', (e) => { const d = { ArrowLeft: 40, ArrowRight: -40 }[e.key]; if (d) { e.preventDefault(); prefs.set('sheetW', setW(sheet.offsetWidth + d)); } });

// ---------- 事件 ----------
addEventListener('hashchange', render);
on('lang', render); on('project', render); on('render', render); on('ai', drawNav);
on('edits', () => { drawTop(); drawNav(); }); on('comments', drawNav); on('text', drawTop);
on('show-sheet', () => { if (sheetHidden()) document.body.classList.add('show-sheet'); });
on('need-ai', () => modal(t('先接上 AI', 'Connect an AI first'), (close) => [h('p', t('这项功能要用 AI。填一次接口和密钥就行，密钥只存在你的浏览器里。', 'This tool uses AI. Add an address and key once. The key stays in your browser.')), h('div.row.end', h('button.main', { type: 'button', onclick: () => { close(); location.hash = '#/settings/ai'; } }, t('去设置', 'Open Settings')))]));
on('ask-selection', (s) => { S.sel = s; document.body.classList.remove('show-sheet'); if (location.hash === '#/chat') render(); else location.hash = '#/chat'; });
addEventListener('beforeunload', (e) => { flush(); if (running().length) { e.preventDefault(); e.returnValue = ''; } });
on('jobs', () => { drawTop(); drawNav(); });
on('suggest-cite', (s) => { S.citeSel = s; document.body.classList.remove('show-sheet'); if (location.hash.startsWith('#/write/draft')) render(); else location.hash = '#/write/draft'; });
addEventListener('dragover', (e) => e.preventDefault()); addEventListener('drop', (e) => { e.preventDefault(); emit('drop', e.dataTransfer); });

// ---------- 启动 ----------
document.documentElement.lang = getLang() === 'zh' ? 'zh-CN' : 'en';
const theme = prefs.get('theme', 'auto'); if (theme !== 'auto') document.documentElement.dataset.theme = theme;
const last = prefs.get('last'); if (last) { try { await openProject(last); } catch (e) { console.error(e); } }
mountSheet(sheet); await render();
on('project', keepData); keepData();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
let installEvt = null; addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; emit('installable'); });
export const install = async () => { if (!installEvt) { toast(t('请用浏览器地址栏右侧的“安装”按钮', 'Use the Install button at the right of the address bar')); return; } installEvt.prompt(); installEvt = null; };
on('install', install);
