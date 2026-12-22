// 各页面共用的小部件 / Shared widgets
import { h, t, emit } from './core.js';
export { task } from './jobs.js';

export const head = (title, desc, ...more) => { const side = more.filter(Boolean); return h('div.head', h('div', h('h2', title), desc && h('p', desc)), side.length ? h('div.row', side) : null); };
export const btn = (label, onclick, cls = '', more = {}) => h('button', { type: 'button', class: cls, onclick, ...more }, label);
export const field = (label, input, hint) => h('label.field', h('span', label), input, hint && h('small', hint));
export const row = (...k) => h('div.row', k);
export const empty = (msg, ...acts) => h('div.empty', h('p', msg), acts.length ? h('div.row', acts) : null);
export const tag = (s, kind = '') => h('span.tag', { class: kind }, s);
export function seg(options, value, onchange, label) {
  const el = h('div.seg', { role: 'group', 'aria-label': label }, options.map(([v, n]) => h('button', { type: 'button', 'aria-pressed': String(v === value), onclick: () => { for (const b of el.children) b.setAttribute('aria-pressed', String(b.dataset.v === String(v))); onchange(v); }, dataset: { v } }, n)));
  return el;
}
export const check = (label, checked, onchange) => h('label.check', h('input', { type: 'checkbox', checked, onchange: (e) => onchange(e.target.checked) }), h('span', label));
export const go = (route) => { location.hash = '#/' + route; };
export const goBtn = (label, route, cls = '') => btn(label, () => go(route), cls);
export const refresh = () => emit('render');
/** 页面里的小标签写进网址：别处能直接链到它，刷新也不会跳回第一个。不产生新的历史记录 */
export const subOf = (rest, ids, cur) => (ids.includes(rest?.[0]) ? rest[0] : cur);
export const setSub = (path) => history.replaceState(null, '', '#/' + path);
export function area(value, oninput, props = {}) { return h('textarea', { rows: 3, ...props, value: value || '', oninput: (e) => oninput(e.target.value) }); }
