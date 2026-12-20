// 差异对比：先按行，再按词 / Diff by line first, then by word
import { h } from './core.js';

export const tokenize = (s) => s.match(/\\[A-Za-z]+|[A-Za-z0-9]+|\n|[^\S\n]+|[\u3400-\u9fff]|[^\sA-Za-z0-9]/g) || [];

/** Myers 算法。返回 [[kind, items]]，kind: 0 相同 / -1 删除 / 1 新增 */
export function diffSeq(a, b, maxD = 3000) {
  let s = 0; while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let e = 0; while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const A = a.slice(s, a.length - e); const B = b.slice(s, b.length - e);
  const ops = []; const push = (k, x) => { const l = ops[ops.length - 1]; if (l && l[0] === k) l[1].push(x); else ops.push([k, [x]]); };
  for (let i = 0; i < s; i++) push(0, a[i]);
  if (!A.length || !B.length) { A.forEach((x) => push(-1, x)); B.forEach((x) => push(1, x)); } else {
    const n = A.length; const m = B.length; const max = Math.min(n + m, maxD); const off = max + 1;
    let v = new Int32Array(2 * max + 3); const trace = []; let done = -1;
    outer: for (let d = 0; d <= max; d++) {
      trace.push(v.slice(off - d - 1, off + d + 2));
      for (let k = -d; k <= d; k += 2) {
        let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1; let y = x - k;
        while (x < n && y < m && A[x] === B[y]) { x++; y++; }
        v[off + k] = x; if (x >= n && y >= m) { done = d; break outer; }
      }
    }
    if (done < 0) { A.forEach((x) => push(-1, x)); B.forEach((x) => push(1, x)); } else {
      const rev = []; let x = n; let y = m;
      for (let d = done; d > 0; d--) {
        const pv = trace[d]; const at = (k) => pv[k + d + 1]; const k = x - y;
        const pk = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1; const px = at(pk); const py = px - pk;
        while (x > px && y > py) { rev.push([0, A[--x]]); y--; }
        if (x === px) rev.push([1, B[--y]]); else rev.push([-1, A[--x]]);
      }
      while (x > 0 && y > 0) { rev.push([0, A[--x]]); y--; }
      rev.reverse().forEach(([k, z]) => push(k, z));
    }
  }
  for (let i = a.length - e; i < a.length; i++) push(0, a[i]);
  return ops;
}
/** 把夹在两处改动之间的零碎相同词并进改动，读起来更清楚 */
function tidy(ops) {
  const out = [];
  for (let i = 0; i < ops.length; i++) {
    const [k, x] = ops[i]; const s = x.join('');
    if (k === 0 && i && i < ops.length - 1 && !/[A-Za-z0-9\u3400-\u9fff]/.test(s) && s.length < 3) { out.push([-1, [s]], [1, [s]]); } else out.push([k, [s]]);
  }
  const res = []; let del = ''; let ins = '';
  const flush = () => { if (del) res.push([-1, del]); if (ins) res.push([1, ins]); del = ins = ''; };
  for (const [k, [s]] of out) { if (k === -1) del += s; else if (k === 1) ins += s; else { flush(); res.push([0, s]); } }
  flush(); return res;
}
export const diffWords = (a, b) => tidy(diffSeq(tokenize(a), tokenize(b)));

export function renderDiff(a, b, { only } = {}) {
  return h('span.diff', diffWords(a, b).map(([k, s]) => (k === 0 ? s : k < 0 ? (only === 'new' ? null : h('del', s)) : (only === 'old' ? null : h('ins', s)))));
}

/** 行级改动块：{same, lines} 或 {old:[], new:[], oldLine, newLine}，行号从 1 开始 */
export function hunks(a, b) {
  const ops = diffSeq(a.split('\n'), b.split('\n')); const out = []; let ol = 1; let nl = 1; let cur = null;
  for (const [k, lines] of ops) {
    if (k === 0) { cur = null; out.push({ same: true, lines, oldLine: ol, newLine: nl }); ol += lines.length; nl += lines.length; } else {
      if (!cur) { cur = { old: [], new: [], oldLine: ol, newLine: nl }; out.push(cur); }
      if (k < 0) { cur.old.push(...lines); ol += lines.length; } else { cur.new.push(...lines); nl += lines.length; }
    }
  }
  return out;
}

/**
 * 生成可以照着手改的步骤（找到 / 改成），并当场演算一遍：
 * 按步骤依次替换后必须得到新稿，否则这一块退回到整行替换。
 */
export function editSteps(oldText, newText) {
  let state = oldText; const steps = [];
  const count = (s, x) => { let n = 0; for (let i = s.indexOf(x); i >= 0 && n < 2; i = s.indexOf(x, i + 1)) n++; return n; };
  for (const hk of hunks(oldText, newText)) {
    if (hk.same) continue;
    const line = hk.newLine;
    if (!hk.old.length) { steps.push({ kind: 'insert', after: line - 1, text: hk.new.join('\n'), n: hk.new.length }); }
    else if (!hk.new.length) { steps.push({ kind: 'delete', from: line, to: line + hk.old.length - 1, text: hk.old.join('\n') }); }
    else if (hk.old.length === hk.new.length) {
      hk.old.forEach((o, i) => { if (o !== hk.new[i]) steps.push(...lineSteps(o, hk.new[i], line + i, (x) => count(state, x))); });
    } else steps.push({ kind: 'block', from: line, to: line + hk.old.length - 1, old: hk.old.join('\n'), text: hk.new.join('\n') });
    // 推进到这一块改完之后的状态
    const ls = state.split('\n'); ls.splice(line - 1, hk.old.length, ...hk.new); state = ls.join('\n');
  }
  return { steps, ok: state === newText && replay(oldText, steps) === newText };
}
function lineSteps(o, n, line, uses) {
  const ops = diffWords(o, n); const marks = []; let p = 0; let q = 0;
  for (const [k, s] of ops) { if (k === 0) { p += s.length; q += s.length; } else if (k < 0) { marks.push([p, p + s.length, q, q]); p += s.length; } else { const l = marks[marks.length - 1]; if (l && l[1] === p && l[3] === q) l[3] = q + s.length; else marks.push([p, p, q, q + s.length]); q += s.length; } }
  const merged = [];
  for (const m of marks) { const l = merged[merged.length - 1]; if (l && m[0] - l[1] < 60) { l[1] = m[1]; l[3] = m[3]; } else merged.push([...m]); }
  const changed = merged.reduce((a, m) => a + (m[1] - m[0]), 0);
  const whole = [{ kind: 'line', line, old: o, text: n }];
  if (o.length < 80 || changed > o.length * 0.6) return whole;
  const res = []; let lastEnd = 0;
  for (const [a, b, c, d] of merged) {
    let l = 24; let r = 24; let find = ''; let x = 0; let y = 0; let ok = false;
    while (l <= 400) {
      x = Math.max(lastEnd, a - l); while (x > lastEnd && /\S/.test(o[x - 1])) x--;
      y = Math.min(o.length, b + r); while (y < o.length && /\S/.test(o[y])) y++;
      find = o.slice(x, y); if (uses(find) === 1) { ok = true; break; } l += 40; r += 40;
    }
    const nxt = merged[merged.findIndex((m) => m[0] === a) + 1];
    if (!ok || (nxt && y > nxt[0])) return whole;
    res.push({ kind: 'replace', line, old: find, text: n.slice(c - (a - x), d + (y - b)), from: o.slice(a, b), to: n.slice(c, d) });
    lastEnd = y;
  }
  return res;
}
export function replay(text, steps) {
  let ls = text.split('\n');
  for (const s of steps) {
    if (s.kind === 'insert') ls.splice(s.after, 0, ...s.text.split('\n'));
    else if (s.kind === 'delete') ls.splice(s.from - 1, s.to - s.from + 1);
    else if (s.kind === 'block') ls.splice(s.from - 1, s.to - s.from + 1, ...s.text.split('\n'));
    else if (s.kind === 'line') ls[s.line - 1] = s.text;
    else { const full = ls.join('\n'); const i = full.indexOf(s.old); if (i < 0) return null; ls = (full.slice(0, i) + s.text + full.slice(i + s.old.length)).split('\n'); }
  }
  return ls.join('\n');
}
