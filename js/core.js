// 基础工具：偏好设置、双语、DOM、事件、提示框
// Basics: preferences, bilingual text, DOM helpers, events, dialogs

const NS = 'pw.';

export const prefs = {
  get(k, d) {
    try { const v = localStorage.getItem(NS + k); return v === null ? d : JSON.parse(v); } catch { return d; }
  },
  set(k, v) { try { localStorage.setItem(NS + k, JSON.stringify(v)); } catch { /* 隐私模式下忽略 */ } },
  del(k) { try { localStorage.removeItem(NS + k); } catch { /* ignore */ } },
};

// ---------- 双语 ----------
let lang = prefs.get('lang', (navigator.language || 'zh').toLowerCase().startsWith('zh') ? 'zh' : 'en');
export const getLang = () => lang;
export function setLang(l) {
  lang = l; prefs.set('lang', l);
  document.documentElement.lang = l === 'zh' ? 'zh-CN' : 'en';
  emit('lang');
}
export const t = (zh, en) => (lang === 'zh' ? zh : en);
/** 让 AI 用界面语言写说明 */
export const explainIn = () => (lang === 'zh' ? 'Simplified Chinese (简体中文)' : 'English');

// ---------- 事件 ----------
const subs = new Map();
export function on(ev, fn) {
  if (!subs.has(ev)) subs.set(ev, new Set());
  subs.get(ev).add(fn);
  return () => subs.get(ev).delete(fn);
}
export function emit(ev, data) { for (const fn of [...(subs.get(ev) || [])]) fn(data); }

// ---------- DOM ----------
const PROPS = new Set(['value', 'checked', 'disabled', 'selected', 'indeterminate', 'open', 'hidden', 'readOnly']);
export function h(spec, props, ...kids) {
  const [name, ...cls] = spec.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (props && (props instanceof Node || typeof props !== 'object' || Array.isArray(props))) { kids.unshift(props); props = null; }
  let late = null;
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = [el.className, v].filter(Boolean).join(' ');
    else if (k === 'style' && typeof v === 'object') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'value') late = v;
    else if (PROPS.has(k)) el[k] = v;
    else if (v !== false) el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  if (late !== null) el.value = late; // select 要等选项加完再设值
  return el;
}
export function add(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k === null || k === undefined || k === false) continue;
    el.append(k instanceof Node ? k : String(k));
  }
  return el;
}
export function fill(el, ...kids) { el.replaceChildren(); return add(el, kids); }

export const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
export const pad2 = (n) => String(n).padStart(2, '0');
export function today(d = new Date()) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
export function stamp(d = new Date()) { return `${today(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; }
export function debounce(fn, ms) { let id; return (...a) => { clearTimeout(id); id = setTimeout(() => fn(...a), ms); }; }
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const clip = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
export const baseName = (p) => p.slice(p.lastIndexOf('/') + 1);
export const dirName = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
export const extName = (p) => { const b = baseName(p); const i = b.lastIndexOf('.'); return i < 0 ? '' : b.slice(i + 1).toLowerCase(); };

export function download(name, data, type = 'text/plain;charset=utf-8') {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 20000);
}
export async function copyText(s) {
  try { await navigator.clipboard.writeText(s); } catch {
    const ta = h('textarea', { value: s, style: { position: 'fixed', opacity: '0' } });
    document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
  }
  toast(t('已复制', 'Copied'));
}

// ---------- 轻提示 ----------
export function toast(msg, kind = '', ms = 0) {
  let box = document.getElementById('toasts');
  if (!box) { box = h('div', { id: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(box); }
  const el = h('div.toast', { class: kind }, msg);
  box.append(el); el.addEventListener('click', (e) => { if (e.target.tagName === 'A') el.remove(); });
  setTimeout(() => el.remove(), ms || (kind === 'bad' ? 8000 : 3600));
}

// ---------- 对话框 ----------
/** build(close) 返回内容；close(value) 关闭并返回结果 */
export function modal(title, build, { wide = false } = {}) {
  return new Promise((resolve) => {
    let result;
    const dlg = h('dialog', { class: wide ? 'wide' : '', 'aria-label': title });
    const close = (v) => { result = v; dlg.close(); };
    dlg.append(
      h('header', h('h2', title), h('button.icon', { type: 'button', 'aria-label': t('关闭', 'Close'), onclick: () => close() }, '×')),
      h('div.dlg-body', build(close)),
    );
    dlg.addEventListener('close', () => { dlg.remove(); resolve(result); });
    document.body.append(dlg);
    dlg.showModal();
  });
}
export function ask(title, text, yes = t('继续', 'Continue')) {
  return modal(title, (close) => [
    h('p', text),
    h('div.row.end', h('button', { type: 'button', onclick: () => close(false) }, t('取消', 'Cancel')),
      h('button.main', { type: 'button', onclick: () => close(true) }, yes)),
  ]);
}

// ---------- 安全的简易 Markdown ----------
function inline(s) {
  const out = []; const re = /(\*\*[^*]+\*\*|`[^`]+`)/g; let last = 0; let m;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index));
    out.push(m[0][0] === '`' ? h('code', m[0].slice(1, -1)) : h('strong', m[0].slice(2, -2)));
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}
export function md(text) {
  const root = h('div.md'); let list = null; let para = []; let code = null;
  const flush = () => { if (para.length) { root.append(h('p', para.flatMap((l, i) => (i ? [h('br'), ...inline(l)] : inline(l))))); para = []; } };
  for (const line of String(text || '').split('\n')) {
    if (/^\s*```/.test(line)) { flush(); list = null; if (code) { root.append(h('pre', code.join('\n'))); code = null; } else code = []; continue; }
    if (code) { code.push(line); continue; }
    const li = line.match(/^\s*(?:[-*•]|(\d+)[.)、])\s+(.*)$/);
    const hd = line.match(/^\s*#{1,6}\s+(.*)$/);
    if (li) {
      flush(); const tag = li[1] ? 'ol' : 'ul';
      if (!list || list.tagName.toLowerCase() !== tag) { list = h(tag, li[1] ? { start: li[1] } : null); root.append(list); }
      list.append(h('li', inline(li[2])));
    } else if (hd) { flush(); list = null; root.append(h('h4', inline(hd[1]))); }
    else if (!line.trim()) { flush(); list = null; }
    else { list = null; para.push(line); }
  }
  if (code) root.append(h('pre', code.join('\n')));
  flush();
  return root;
}
