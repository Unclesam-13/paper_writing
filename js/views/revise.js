// 返修：意见 → 路线图 → 改法 → 对比 → 核实 → 回复信
import { h, t, fill, emit, uid, download, toast, modal, clip, today, copyText, getLang, baseName, ask } from '../core.js';
import { S, doc, build, file, touch, texFiles, secByKey, secName, changed, jumpFile } from '../store.js';
import { sectionParas, stripComments } from '../latex.js';
import { askItems, chat, parseItems, pool } from '../ai.js';
import { queue, editList, pending, quote, accept, locate } from '../edits.js';
import { hunks, renderDiff, editSteps } from '../diff.js';
import { numbered, brief, EDIT_FORMAT, goalHint, styleHint, paperLang } from '../context.js';
import { head, btn, row, tag, task, seg, area, field, empty, refresh, goBtn } from '../ui.js';
import { current } from '../jobs.js';

const STRAT = () => ({ accept: t('接受，照改', 'Accept'), defend: t('不改，说明理由', 'Defend'), clarify: t('解释清楚', 'Clarify'), experiment: t('补实验或数据', 'New experiment') });
const STATUS = () => ({ todo: t('待处理', 'To do'), done: t('已改', 'Changed'), reply: t('只回复', 'Reply only'), wont: t('不改', 'No change') });
const saved = () => { touch(); emit('comments'); };
export function addComment(c) { const x = { id: uid(), no: S.p.comments.reduce((a, b) => Math.max(a, b.no), 0) + 1, who: '', text: '', src: 'manual', file: '', pos: 0, sec: '', quote: '', status: 'todo', strategy: '', plan: '', reply: '', ...c }; S.p.comments.push(x); saved(); return x; }
const secOf = (c) => secByKey(c.sec);
/** 意见相关的正文：所在一级章节，太长就取就近部分 */
function contextParas(c, max = 15000) {
  const d = doc(); const s = secOf(c); if (!s) return d.paras.slice(0, 0); const topSec = s.level > 1 && /section|节|chapter/i.test(c.text) ? d.sections.findLast((x) => x.index <= s.index && x.level <= 1) || s : s;
  const out = []; let n = 0; for (const p of sectionParas(d, topSec)) { if (n + p.text.length > max) break; out.push(p); n += p.text.length; } return out;
}

// ---------- 意见 ----------
let filter = 'todo';
async function comments(el) {
  const p = S.p; const tk = task('revise/comments'); const list = h('div.cards'); const road = h('div');
  const draw = () => { const xs = p.comments.filter((c) => filter === 'all' || (filter === 'todo' ? c.status === 'todo' : c.status !== 'todo')); fill(list, xs.length ? xs.map(card) : empty(p.comments.length ? t('这一类没有意见', 'No comments here') : t('还没有意见。稿子里的批注会自动读进来，也可以粘贴审稿意见。', 'No comments yet. Notes inside the manuscript are read automatically, and you can paste review letters.'))); };
  const card = (c) => {
    const s = secOf(c); const n = p.edits.filter((e) => e.srcId === c.id); const st = task('revise/c/' + c.id); const my = h('div'); const redraw = () => { saved(); el.isConnected && box.replaceWith(card(c)); };
    const strat = h('select', { 'aria-label': t('处理策略', 'Strategy'), value: c.strategy, onchange: (e) => { c.strategy = e.target.value; saved(); } }, h('option', { value: '' }, c.suggest ? t(`选策略（建议：${STRAT()[c.suggest] || ''}）`, `Choose (suggested: ${STRAT()[c.suggest] || ''})`) : t('选择处理策略', 'Choose a strategy')), Object.entries(STRAT()).map(([k, v]) => h('option', { value: k }, v)));
    const stat = h('select', { 'aria-label': t('状态', 'Status'), value: c.status, onchange: (e) => { c.status = e.target.value; saved(); draw(); } }, Object.entries(STATUS()).map(([k, v]) => h('option', { value: k }, v)));
    const box = h('article.card', { class: c.status === 'todo' ? '' : 'off' }, h('header', h('strong', `#${c.no}`), c.who && tag(c.who, 'info'), s ? h('span', secName(s)) : h('span', t('未定位', 'No location')), h('span.grow'), stat),
      h('p', c.text), c.why && h('p.why', c.why), row(strat, btn(t('让 AI 给改法', 'Get AI edits'), () => propose([c], st, my), c.strategy === 'defend' ? '' : ''), c.src === 'tex' && btn(t('看原处', 'Show in text'), () => { const f = file(c.file); const hit = f && locate(f.text, c.text.slice(0, 40), c.pos); jumpFile(c.file, hit?.from ?? c.pos, hit?.to ?? c.pos); }, 'quiet'), n.length ? goBtn(t(`${n.length} 处改法`, `${n.length} edits`), 'revise/edits', 'quiet') : null, btn(t('补充', 'Notes'), () => note(c, redraw), 'quiet')), c.plan && h('p.why', t('我的想法：', 'My notes: ') + c.plan), st.el, my);
    return box;
  };
  const makeRoad = () => tk.run(t('正在整理路线图…', 'Building the roadmap…'), async ({ signal }) => {
    const cs = p.comments.filter((c) => c.status === 'todo'); if (!cs.length) throw new Error(t('没有待处理的意见', 'There are no open comments'));
    const text = await chat({ task: t('修改路线图', 'Revision roadmap'), signal, system: `Task: turn reviewer and supervisor comments into an ordered revision roadmap.
- Merge comments that ask for the same thing. Cover every comment exactly once across the tasks.
- Put structural changes before local ones, and new experiments first if other tasks depend on them.
- For each comment, suggest one strategy: accept (change the paper), defend (explain why not), clarify (the point is there but unclear), experiment (needs new data or experiments). The author decides.
Return:
<task comments="comma separated comment numbers" sec="section number without S" effort="small|medium|large"><title>imperative, short</title><what>concrete steps for the author</what><after>why it comes at this point, or empty</after></task>
then for every comment:
<strategy comment="number" pick="accept|defend|clarify|experiment"><why>one sentence</why></strategy>`, user: `${brief()}\n\nComments:\n${cs.map((c) => `#${c.no} (${c.who || 'unknown'}, at ${secOf(c) ? 'S' + secOf(c).index + ' ' + secOf(c).title : 'unknown location'}): ${c.text}`).join('\n')}` });
    p.roadmap = { at: today(), tasks: parseItems(text, 'task').map((x) => ({ id: uid(), done: false, title: x.title || '', what: x.what || '', after: x.after || '', effort: x.effort || '', nos: (x.comments || '').match(/\d+/g)?.map(Number) || [], sec: doc().sections[Number(x.sec)]?.key || '' })) };
    for (const x of parseItems(text, 'strategy')) { const c = cs.find((y) => y.no === Number(x.comment)); if (c) { c.suggest = x.pick; c.why = x.why || ''; } }
    p.roadmap.missed = cs.filter((c) => !p.roadmap.tasks.some((x) => x.nos.includes(c.no))).map((c) => c.no); saved(); drawRoad(); draw();
  });
  const EFF = { small: t('小', 'Small'), medium: t('中', 'Medium'), large: t('大', 'Large') };
  const drawRoad = () => { const r = p.roadmap; fill(road, r && h('div.cards', h('h3', t('修改路线图', 'Revision roadmap')), r.missed?.length ? h('p.flags', t(`AI 漏掉了意见 ${r.missed.map((x) => '#' + x).join('、')}，请自己安排`, `The AI missed comments ${r.missed.map((x) => '#' + x).join(', ')}. Place them yourself.`)) : null,
    h('ul.list', r.tasks.map((x, i) => h('li', h('input', { type: 'checkbox', checked: x.done, 'aria-label': t('完成', 'Done'), onchange: (e) => { x.done = e.target.checked; touch(); } }), h('div.fill', h('strong', `${i + 1}. ${x.title}`), h('p', x.what), x.after && h('p.why', x.after), h('small', [x.nos.map((n) => '#' + n).join(' '), secByKey(x.sec) && secName(secByKey(x.sec)), EFF[x.effort] && t(`工作量${EFF[x.effort]}`, EFF[x.effort] + ' effort')].filter(Boolean).join(' · '))), btn('↑', () => { if (i) { r.tasks.splice(i - 1, 0, r.tasks.splice(i, 1)[0]); touch(); drawRoad(); } }, 'icon', { 'aria-label': t('上移', 'Move up') }), btn('↓', () => { if (i < r.tasks.length - 1) { r.tasks.splice(i + 1, 0, r.tasks.splice(i, 1)[0]); touch(); drawRoad(); } }, 'icon', { 'aria-label': t('下移', 'Move down') })))))); };
  const all = () => { const cs = p.comments.filter((c) => c.status === 'todo' && ['accept', 'clarify'].includes(c.strategy || c.suggest)); if (!cs.length) { toast(t('先给意见选“接受”或“解释清楚”', 'First mark comments as Accept or Clarify'), 'bad'); return; } propose(cs, tk); };
  fill(el, head(t('意见', 'Comments'), t('稿子里的批注已自动读入。先整理路线图、定好策略，再逐条改。', 'Notes in the manuscript are read in automatically. Build a roadmap, choose a strategy, then work through them.'), btn(t('粘贴意见', 'Paste comments'), () => paste(draw)), btn(t('自己加一条', 'Add one'), () => note(null, draw))),
    row(btn(t('整理成路线图', 'Build a roadmap'), makeRoad, 'main'), btn(t('给“接受”的意见批量出改法', 'Get edits for all accepted'), all)), tk.el, road,
    seg([['todo', t('待处理', 'To do')], ['closed', t('已处理', 'Handled')], ['all', t('全部', 'All')]], filter, (v) => { filter = v; draw(); }, t('筛选', 'Filter')), list);
  drawRoad(); draw();
}
async function propose(cs, tk, box) {
  const before = S.p.edits.length; const from = current();
  await tk.run(t('AI 正在想改法…', 'The AI is drafting edits…'), async ({ signal, say }) => {
    let n = 0; await pool(cs, 3, async (c) => {
      const ps = contextParas(c); if (!ps.length) { if (cs.length === 1) throw new Error(t('这条意见还没对应到章节，先点“补充”选一节', 'This comment has no section yet. Choose one under Notes.')); return; }
      const items = await askItems('edit', { task: t('按意见修改', 'Edit from comment'), signal, system: `Task: propose edits that resolve one comment on the paper. Strategy chosen by the author: ${c.strategy || c.suggest || 'accept'}. Change only what the comment needs; leave unrelated sentences alone. If the comment needs facts you do not have, write [TO ADD: ...] at that spot.${goalHint(ps)}${styleHint()}\n${EDIT_FORMAT}`,
        user: `${brief()}\n\nComment #${c.no} from ${c.who || 'a reviewer'}: ${c.text}\n${c.plan ? `Author's own idea for handling it: ${c.plan}\n` : ''}\nText of the section:\n${numbered(ps)}` });
      queue(items.map((x) => ({ ...x, task: t('按意见修改', 'Edit from comment'), srcId: c.id, cat: `#${c.no}`, extra: c.text + (c.plan || '') }))); say(t(`已处理 ${++n} / ${cs.length} 条意见`, `${n} of ${cs.length} comments done`));
    });
  });
  const got = S.p.edits.slice(before); if (box) fill(box, got.length ? editList(got) : null); else if (got.length && current() === from) { toast(t(`给出了 ${got.length} 处改法`, `${got.length} edits proposed`), 'good'); location.hash = '#/revise/edits'; }
  if (!got.length && !tk.el.querySelector('.bad')) fill(tk.el, h('p.note', t('AI 认为这里不用改正文', 'The AI found nothing to change in the text')));
}
function note(c, after) {
  const x = c ? { ...c } : { who: '', text: '', sec: '', plan: '' }; const d = doc();
  return modal(c ? t(`意见 #${c.no}`, `Comment #${c.no}`) : t('加一条意见', 'Add a comment'), (close) => [
    h('div.two', field(t('谁提的', 'From'), h('input', { type: 'text', value: x.who, placeholder: t('导师、审稿人 1', 'Supervisor, Reviewer 1'), oninput: (e) => { x.who = e.target.value; } })), field(t('对应章节', 'Section'), h('select', { value: x.sec, onchange: (e) => { x.sec = e.target.value; } }, h('option', { value: '' }, t('未定位', 'None')), d.sections.map((s) => h('option', { value: s.key }, secName(s)))))),
    field(t('意见', 'Comment'), area(x.text, (v) => { x.text = v; }, { rows: 4 })), field(t('我的想法', 'My notes'), area(x.plan, (v) => { x.plan = v; }), t('AI 出改法和写回复时会参考', 'Used when the AI drafts edits and replies')),
    h('div.row.end', c && btn(t('删除', 'Delete'), () => { S.p.comments = S.p.comments.filter((y) => y.id !== c.id); saved(); close(); refresh(); }, 'quiet'), btn(t('保存', 'Save'), () => { if (!x.text.trim()) { toast(t('先写意见内容', 'Write the comment first'), 'bad'); return; } if (c) Object.assign(c, x); else addComment(x); saved(); close(); after?.(); }, 'main'))]);
}
/** 不用 AI 的拆分：按编号或空行 */
export function splitLetter(s) {
  const out = []; let who = ''; let cur = null; const push = () => { if (cur && cur.text.trim().length > 12 && !/^(?:dear\b|hi\b|尊敬的|您好)[^.。]{0,60}[,，:：]?\s*$/i.test(cur.text.trim())) out.push({ who: cur.who, text: cur.text.replace(/\s+/g, ' ').trim() }); cur = null; };
  for (const l of s.split('\n')) {
    const r = l.match(/^\s*(?:#+\s*)?((?:Reviewer|Referee|Associate Editor|Editor|审稿人|审稿专家|评审)\s*[#:：]?\s*\d*)\s*[:：]?\s*$/i); if (r) { push(); who = r[1].trim(); continue; }
    const n = l.match(/^\s*(?:\(?\d+[.)、]|[-*•]|(?:Comment|意见)\s*\d+(?:\.\d+)?\s*[:：.]?)\s+(.+)$/i); if (n) { push(); cur = { who, text: n[1] }; } else if (!l.trim()) push(); else if (cur) cur.text += ' ' + l; else cur = { who, text: l };
  }
  push(); return out;
}
function paste(after) {
  let text = ''; const tk = task();
  return modal(t('粘贴意见', 'Paste comments'), (close) => [h('p', t('整封审稿意见、导师的消息都可以直接贴进来。', 'Paste a whole review letter or messages from your supervisor.')), area('', (v) => { text = v; }, { rows: 12, 'aria-label': t('意见原文', 'Comment text') }), tk.el,
    h('div.row.end', btn(t('按编号拆分', 'Split by numbering'), () => { const xs = splitLetter(text); if (!xs.length) { toast(t('没拆出意见', 'No comments found'), 'bad'); return; } xs.forEach(addComment); close(); after(); toast(t(`加入 ${xs.length} 条意见`, `${xs.length} comments added`), 'good'); }), btn(t('让 AI 拆分并对应章节', 'Split with AI and match sections'), () => tk.run(t('正在拆分…', 'Splitting…'), async ({ signal }) => {
      if (!text.trim()) throw new Error(t('先粘贴内容', 'Paste something first'));
      const xs = await askItems('c', { task: t('拆分意见', 'Split comments'), signal, system: 'Task: split a review letter or message into separate actionable comments. Copy each comment verbatim; do not summarise. Skip greetings, general praise and summaries of the paper. Match each to the most relevant section.\nReturn: <c who="who wrote it" sec="section number without S, or empty"><text>the comment, verbatim</text></c>', user: `${brief()}\n\nLetter:\n${text}` });
      xs.filter((x) => x.text).forEach((x) => addComment({ who: x.who || '', text: x.text, sec: doc().sections[Number(x.sec)]?.key || '' })); close(); after(); toast(t(`加入 ${xs.length} 条意见`, `${xs.length} comments added`), 'good');
    }), 'main'))], { wide: true });
}

// ---------- 修改队列 ----------
let show = 'todo';
async function edits(el) {
  const list = h('div'); const draw = () => fill(list, editList(S.p.edits.filter((e) => (show === 'todo' ? ['todo', 'lost'].includes(e.state) : e.state === show)).slice().reverse(), show === 'todo' ? t('没有等你决定的修改。去“意见”让 AI 给改法，或在右侧稿件里选中文字。', 'No edits are waiting. Get edits under Comments, or select text in the manuscript.') : t('这里还是空的', 'Nothing here yet')));
  const clean = () => pending().filter((e) => !e.flags?.length);
  fill(el, head(t('修改', 'Edits'), t('所有 AI 改法都在这里排队。接受后写进工作稿，随时可以退回。', 'Every AI edit waits here. Accepted edits go into the working copy and can be undone at any time.'), clean().length > 1 && btn(t(`接受没有警告的 ${clean().length} 处`, `Accept ${clean().length} without warnings`), async () => { const xs = clean(); if (await ask(t('一次接受这些修改？', 'Accept all of these?'), t(`有 ${xs.length} 处会写进工作稿。建议先逐条看过，之后也能单独退回。`, `${xs.length} edits will go into the working copy. Reading them first is better, though each can be undone later.`), t('全部接受', 'Accept all'))) { xs.forEach(accept); refresh(); } })),
    seg([['todo', t('待决定', 'Waiting')], ['accepted', t('已接受', 'Accepted')], ['rejected', t('不用的', 'Skipped')]], show, (v) => { show = v; draw(); }, t('筛选', 'Filter')), list); draw();
}

// ---------- 对比 ----------
let base = ''; let cur = '';
const sideText = (id) => (id.startsWith('orig:') ? file(id.slice(5))?.orig : file(id.replace(/^now:/, ''))?.text) ?? '';
async function compare(el) {
  const opts = texFiles().flatMap((f) => [...(f.text !== f.orig ? [[`orig:${f.path}`, t(`${f.path}（打开时）`, `${f.path} (as opened)`)]] : []), [`now:${f.path}`, f.text !== f.orig ? t(`${f.path}（现在）`, `${f.path} (now)`) : f.path]]);
  const first = changed().find((f) => /\.(tex|md)$/.test(f.path)); const ids = opts.map((x) => x[0]); if (!ids.includes(base)) base = first ? `orig:${first.path}` : ids.find((x) => x !== `now:${S.p.main}`) || ids[0]; if (!ids.includes(cur)) cur = first ? `now:${first.path}` : `now:${S.p.main}`;
  const out = h('div.cards'); const sel = (v, set, label) => field(label, h('select', { value: v, onchange: (e) => { set(e.target.value); draw(); } }, opts.map(([a, b]) => h('option', { value: a }, b))));
  const draw = () => {
    const a = sideText(base); const b = sideText(cur); const hs = hunks(a, b); const ch = hs.filter((x) => !x.same); if (!ch.length) { fill(out, empty(t('两边完全一样', 'The two versions are identical'))); return; }
    fill(out, h('p.note', t(`共 ${ch.length} 处改动`, `${ch.length} changes`)), hs.map((x, i) => {
      if (x.same) { const n = x.lines.filter((l) => l.trim()).length; return n ? h('p.fold', t(`… ${n} 行没有变化 …`, `… ${n} unchanged lines …`)) : null; } const only = !x.old.length ? 'ins' : !x.new.length ? 'del' : '';
      return h('div.hunk', { 'data-i': i }, h('small', t(`第 ${x.newLine} 行`, `Line ${x.newLine}`)), h('p.paper', only ? h(only, (x.new.length ? x.new : x.old).join('\n')) : renderDiff(x.old.join('\n'), x.new.join('\n'))));
    }));
  };
  const steps = () => { const a = sideText(base); const b = sideText(cur); if (a === b) { toast(t('两边没有差别', 'No differences')); return; } exportSteps(a, b, baseName(cur.slice(4))); };
  fill(el, head(t('新旧对比', 'Compare versions'), t('红色是删掉的，绿色是新加的。', 'Red is removed, green is added.'), btn(t('导出“找到 / 改成”清单', 'Export find/replace list'), steps, 'main'), btn(t('打印或存 PDF', 'Print or save as PDF'), () => print(), 'no-print')), h('div.two.no-print', sel(base, (v) => { base = v; }, t('旧稿', 'Old')), sel(cur, (v) => { cur = v; }, t('新稿', 'New'))), out); draw();
}
export function stepsMarkdown(a, b, name) {
  const { steps, ok } = editSteps(a, b); const zh = getLang() === 'zh'; const acc = S.p?.edits.filter((e) => e.state === 'accepted') || [];
  const reason = (s) => acc.find((e) => e.why && ((s.text && s.text.includes(e.new.slice(0, 60))) || (s.old && (s.old.includes(e.old.slice(0, 60)) || e.old.includes(s.old)))))?.why;
  const fence = (s) => { const f = '`'.repeat(Math.max(3, ...[...s.matchAll(/`+/g)].map((m) => m[0].length + 1))); return `${f}latex\n${s}\n${f}`; }; const N = (n) => (zh ? `第 ${n} 行` : `line ${n}`);
  const body = steps.map((s, i) => { let x;
    if (s.kind === 'replace') x = `${N(s.line)}\n\n${zh ? '找到' : 'Find'}:\n\n${fence(s.old)}\n\n${zh ? '改成' : 'Replace with'}:\n\n${fence(s.text)}`;
    else if (s.kind === 'line') x = `${N(s.line)}${zh ? '，整行换成' : ', replace the whole line with'}:\n\n${fence(s.text)}\n\n${zh ? '原来是' : 'It was'}:\n\n${fence(s.old)}`;
    else if (s.kind === 'insert') x = zh ? `在第 ${s.after} 行之后插入 ${s.n} 行:\n\n${fence(s.text)}` : `Insert ${s.n} line(s) after line ${s.after}:\n\n${fence(s.text)}`;
    else if (s.kind === 'delete') x = `${zh ? `删除第 ${s.from}–${s.to} 行` : `Delete lines ${s.from}–${s.to}`}:\n\n${fence(s.text)}`;
    else x = `${zh ? `第 ${s.from}–${s.to} 行整块换成` : `Replace lines ${s.from}–${s.to} with`}:\n\n${fence(s.text)}\n\n${zh ? '原来是' : 'They were'}:\n\n${fence(s.old)}`;
    const r = reason(s); return `### ${i + 1}. ${x}${r ? `\n\n> ${zh ? '为什么' : 'Why'}: ${r.replace(/\n/g, ' ')}` : ''}`; });
  return { ok, n: steps.length, text: `# ${zh ? '逐处修改清单' : 'Edit list'}: ${name}\n\n${zh ? `共 ${steps.length} 处，请严格按顺序做。行号已经算上前面的修改，和 Overleaf 左侧行号一致。改完后全文应有 **${b.split('\n').length}** 行。` : `${steps.length} steps. Follow them in order. Line numbers already account for the earlier steps and match Overleaf. When finished, the file should have **${b.split('\n').length}** lines.`}\n\n${body.join('\n\n')}\n` };
}
function exportSteps(a, b, name) { const r = stepsMarkdown(a, b, name); if (!r.ok) toast(t('清单演算没有完全对上，请以压缩包里的稿件为准', 'The list did not replay exactly. Use the exported manuscript instead.'), 'bad'); download(`${name}_${t('修改清单', 'edits')}_${today()}.md`, r.text); if (r.ok) toast(t(`已导出 ${r.n} 处，按顺序演算过，结果和新稿一致`, `${r.n} steps exported. Replaying them gives exactly the new version.`), 'good'); }

// ---------- 核实“说改了” ----------
const VER = () => ({ yes: [t('真的改了', 'Done'), 'good'], partly: [t('只改了一部分', 'Partly'), 'warn'], no: [t('没看到改动', 'Not found'), 'bad'] });
async function verify(el) {
  const p = S.p; const tk = task('revise/verify'); const out = h('div.cards'); const opts = [['orig', t('打开时的原稿', 'The manuscript as opened')], ...texFiles().filter((f) => f.path !== p.main).map((f) => [f.path, f.path])]; p.base ||= 'orig';
  const claimed = () => p.comments.filter((c) => c.status === 'done'); const oldDoc = () => (p.base === 'orig' ? build('orig').raw : file(p.base)?.text || '');
  const draw = () => fill(out, claimed().length ? claimed().map((c) => { const v = c.verify; return h('article.card', h('header', h('strong', `#${c.no}`), c.who && tag(c.who, 'info'), v && tag(VER()[v.verdict]?.[0] || '?', VER()[v.verdict]?.[1]), h('span.grow'), v && h('small', v.at)), h('p', c.text), v?.why && h('p.why', v.why), v?.quote && quote(v.quote), v?.todo && h('p', h('strong', t('还差：', 'Still missing: ')), v.todo), v && v.verdict !== 'yes' && row(btn(t('重新打开这条意见', 'Reopen this comment'), () => { c.status = 'todo'; if (v.todo) c.plan = [c.plan, v.todo].filter(Boolean).join('\n'); saved(); draw(); }))); }) : empty(t('还没有标成“已改”的意见。', 'No comments are marked as changed yet.'), goBtn(t('去意见', 'Open comments'), 'revise/comments')));
  const run = () => tk.run(t('正在对照新旧稿…', 'Comparing versions…'), async ({ signal, say }) => {
    const cs = claimed(); const ch = hunks(oldDoc(), doc().raw).filter((x) => !x.same); let n = 0;
    if (!ch.length) { for (const c of cs) c.verify = { verdict: 'no', why: t('新旧稿完全一样，没有任何改动。', 'The two versions are identical.'), at: today() }; touch(); draw(); return; }
    let text = ''; for (const x of ch) { const s = `--- old (line ${x.oldLine})\n${stripComments(x.old.join('\n'))}\n+++ new (line ${x.newLine})\n${stripComments(x.new.join('\n'))}\n\n`; if (text.length + s.length > 60000) { text += '(more changes omitted)'; break; } text += s; }
    await pool(cs, 3, async (c) => { const ps = contextParas(c, 10000); const [r] = await askItems('check', { task: t('核实修改', 'Verify changes'), signal, system: 'Task: the author says a comment has been addressed. Check the list of actual changes. Be strict: a change elsewhere that does not answer the comment does not count. If the comment has several parts, every part must be done for "yes".\nReturn one block: <check verdict="yes|partly|no"><quote>the new sentence that answers the comment, copied verbatim from the new text, or empty</quote><why>one or two sentences</why><todo>what is still missing, or empty</todo></check>', user: `Comment #${c.no} from ${c.who || 'a reviewer'}: ${c.text}\n\nCurrent text around the comment:\n${numbered(ps) || '(no location)'}\n\nAll changes between the old and new version:\n${text}` }); c.verify = r ? { verdict: r.verdict, quote: r.quote || '', why: r.why || '', todo: r.todo || '', at: today() } : null; say(t(`已核实 ${++n} / ${cs.length}`, `${n} of ${cs.length} checked`)); draw(); });
    touch();
  });
  fill(el, head(t('核实修改', 'Verify changes'), t('对标成“已改”的意见，拿新旧稿逐条对照，看是不是真的改到位了。', 'For comments marked as changed, compare both versions and see whether each was really addressed.')), row(h('label.check', t('旧稿用', 'Old version'), h('select', { value: p.base, onchange: (e) => { p.base = e.target.value; touch(); } }, opts.map(([a, b]) => h('option', { value: a }, b)))), btn(t('开始核实', 'Verify'), run, 'main')), tk.el, out); draw();
}

// ---------- 回复信 ----------
const ANS = () => ({ answered: [t('答到了', 'Answered'), 'good'], partly: [t('答了一部分', 'Partly answered'), 'warn'], missed: [t('没答到点上', 'Missed'), 'bad'] });
export function letterIssues(c, edits) {
  const r = (c.reply || '').trim(); const out = []; if (!r) return [t('还没有回复', 'No reply yet')]; if (r.length < 25) out.push(t('回复太短', 'The reply is very short'));
  const says = /\b(we have|has been|have been|we) (?:now )?(revised|added|rewritten|changed|included|corrected|updated|clarified)|已(?:经)?(?:修改|补充|添加|改写|更正)/i.test(r); if (says && !edits.length && c.verify?.verdict !== 'yes') out.push(t('说已经改了，但没有对应的修改记录', 'Claims a change, but no matching edit is on record')); if (/\[TO ADD:|【待补/.test(r)) out.push(t('还有“待补”没填', 'Still has placeholders to fill')); if (c.status === 'todo') out.push(t('意见还是“待处理”', 'The comment is still open')); return out;
}
async function letter(el) {
  const p = S.p; const tk = task('revise/letter'); const out = h('div.cards'); p.letter ||= { lang: paperLang() === 'Chinese' ? 'zh' : 'en' }; const linked = (c) => p.edits.filter((e) => e.srcId === c.id && e.state === 'accepted');
  const draw = () => fill(out, p.comments.length ? p.comments.map((c) => { const is = letterIssues(c, linked(c)); const a = ANS()[c.answer?.verdict]; return h('article.card', h('header', h('strong', `#${c.no}`), c.who && tag(c.who, 'info'), c.strategy && tag(STRAT()[c.strategy]), a && tag(a[0], a[1])), h('p', c.text), area(c.reply, (v) => { c.reply = v; c.answer = null; touch(); }, { rows: Math.min(10, Math.max(3, Math.ceil((c.reply || '').length / 90))), 'aria-label': t('回复', 'Reply'), placeholder: t('写回复，或让 AI 起草', 'Write a reply, or let the AI draft one') }), c.answer?.why && c.answer.verdict !== 'answered' && h('p.why', c.answer.why), is.length ? h('ul.flags', is.map((x) => h('li', x))) : null); }) : empty(t('还没有意见', 'No comments yet'), goBtn(t('去意见', 'Open comments'), 'revise/comments')));
  const draft = () => tk.run(t('正在起草回复…', 'Drafting replies…'), async ({ signal, say }) => {
    const cs = p.comments.filter((c) => !(c.reply || '').trim()); if (!cs.length) throw new Error(t('每条都有回复了', 'Every comment already has a reply')); let n = 0;
    await pool(cs, 3, async (c) => { const es = linked(c); const [r] = await askItems('reply', { task: t('起草回复信', 'Draft reply letter'), signal, system: `Task: draft the author's reply to one comment, in ${p.letter.lang === 'zh' ? 'Simplified Chinese' : 'English'}. Be polite, direct and specific. Strategy: ${c.strategy || 'accept'}. Say that something was changed only if it is in the list of accepted edits; otherwise write [TO ADD: ...]. When defending, give reasons that the paper itself supports. Mention where the change is (section). No flattery beyond a short thank-you.\nReturn: <reply><text>the reply</text></reply>`, user: `${brief()}\n\nComment from ${c.who || 'a reviewer'}: ${c.text}\n${c.plan ? `Author's notes: ${c.plan}\n` : ''}\nAccepted edits for this comment:\n${es.length ? es.map((e) => `- in ${e.sec}: "${clip(e.old, 300)}" became "${clip(e.new, 600)}"`).join('\n') : '(none recorded)'}` }); if (r?.text) c.reply = r.text; say(t(`已起草 ${++n} / ${cs.length}`, `${n} of ${cs.length} drafted`)); });
    touch(); draw();
  });
  const audit = () => tk.run(t('正在检查有没有漏答…', 'Checking for unanswered points…'), async ({ signal }) => {
    const cs = p.comments.filter((c) => (c.reply || '').trim()); if (!cs.length) throw new Error(t('还没有写回复', 'There are no replies yet'));
    const xs = await askItems('a', { task: t('检查回复信', 'Audit reply letter'), signal, system: 'Task: for each comment, judge whether the reply answers every point raised. Split multi-part comments in your head and check each part. A thank-you without substance is "missed".\nReturn for each: <a no="comment number" verdict="answered|partly|missed"><why>which point is unanswered, or empty</why></a>', user: cs.map((c) => `#${c.no}\nComment: ${c.text}\nReply: ${c.reply}`).join('\n\n') });
    for (const x of xs) { const c = cs.find((y) => y.no === Number(x.no)); if (c) c.answer = { verdict: x.verdict, why: x.why || '' }; } touch(); draw(); const bad = p.comments.filter((c) => !(c.reply || '').trim()).length; if (bad) toast(t(`有 ${bad} 条意见完全没有回复`, `${bad} comments have no reply at all`), 'bad');
  });
  fill(el, head(t('回复信', 'Reply letter'), t('按每条意见的策略和已接受的修改来写，没有记录的改动不会说“已改”。', 'Built from each comment’s strategy and the edits you accepted. It will not claim changes that are not on record.'), btn(t('导出 .tex', 'Export .tex'), () => download(`response_${today()}.tex`, letterTex())), btn(t('复制全文', 'Copy all'), () => copyText(letterMd()))), row(h('label.check', t('用', 'Write in'), h('select', { value: p.letter.lang, onchange: (e) => { p.letter.lang = e.target.value; touch(); } }, h('option', { value: 'en' }, 'English'), h('option', { value: 'zh' }, '中文'))), btn(t('起草还空着的回复', 'Draft the empty replies'), draft, 'main'), btn(t('检查漏答', 'Check for missed points'), audit)), tk.el, out); draw();
}
const groups = () => { const g = new Map(); for (const c of S.p.comments) { const k = c.who || (S.p.letter?.lang === 'zh' ? '其他意见' : 'Other comments'); if (!g.has(k)) g.set(k, []); g.get(k).push(c); } return [...g]; };
export function letterMd() { const zh = S.p.letter?.lang === 'zh'; return groups().map(([w, cs]) => `## ${w}\n\n${cs.map((c, i) => `**${zh ? '意见' : 'Comment'} ${i + 1}.** ${c.text}\n\n**${zh ? '回复' : 'Response'}.** ${c.reply || '[TO ADD: reply]'}`).join('\n\n')}`).join('\n\n'); }
const texEsc = (s) => String(s || '').replace(/\\/g, '\\textbackslash{}').replace(/([&%$#_{}])/g, '\\$1').replace(/\\textbackslash\\\{\\\}/g, '\\textbackslash{}').replace(/\^/g, '\\^{}').replace(/~/g, '\\~{}');
export function letterTex() { const zh = S.p.letter?.lang === 'zh'; return `\\documentclass[11pt]{${zh ? 'ctexart' : 'article'}}\n\\usepackage[margin=2.5cm]{geometry}\n\\usepackage{xcolor}\n\\setlength{\\parindent}{0pt}\\setlength{\\parskip}{6pt}\n\\begin{document}\n\\section*{${zh ? '对审稿意见的回复' : 'Response to Reviewers'}}\n\\textbf{${texEsc(doc().title)}}\n\n${groups().map(([w, cs]) => `\\subsection*{${texEsc(w)}}\n${cs.map((c, i) => `\\textbf{${zh ? '意见' : 'Comment'} ${i + 1}.} \\textit{${texEsc(c.text)}}\n\n\\textcolor{blue}{\\textbf{${zh ? '回复' : 'Response'}.} ${texEsc(c.reply || '[TO ADD: reply]')}}\n`).join('\n')}`).join('\n')}\n\\end{document}\n`; }

export default { id: 'revise', name: () => t('返修', 'Revise'), tabs: [
  { id: 'comments', name: () => t('意见', 'Comments'), render: comments }, { id: 'edits', name: () => t('修改', 'Edits'), render: edits }, { id: 'compare', name: () => t('对比', 'Compare'), render: compare },
  { id: 'verify', name: () => t('核实', 'Verify'), render: verify }, { id: 'letter', name: () => t('回复信', 'Reply letter'), render: letter }] };
