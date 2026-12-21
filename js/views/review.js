// 审稿：多个审稿人、唱反调、按期刊和严格度、只提问
import { h, t, fill, uid, toast, clip, stamp } from '../core.js';
import { S, doc, touch } from '../store.js';
import { chat, parseItems, one, pool } from '../ai.js';
import { quote, findQuote } from '../edits.js';
import { brief, fullText } from '../context.js';
import { toFile } from '../latex.js';
import { addComment } from './revise.js';
import { head, btn, row, tag, task, field, seg, check, empty, goBtn } from '../ui.js';

const ROLES = () => [
  ['method', t('方法审稿人', 'Methods reviewer'), 'a methods expert: assumptions, derivations, baselines, statistics, ablations, whether the design supports the conclusions'],
  ['domain', t('领域专家', 'Domain expert'), 'a senior researcher in exactly this field: novelty against known work, missing related work, whether the problem matters'],
  ['clarity', t('挑剔的读者', 'Critical reader'), 'a careful reader from a neighbouring field: undefined terms and notation, logic gaps, figures that do not explain themselves'],
  ['practice', t('工程应用者', 'Practitioner'), 'an engineer who would use this: realism of the setup, cost, robustness, reproducibility, missing implementation details'],
  ['editor', t('主编', 'Editor'), 'the handling editor: scope, contribution relative to length, whether title and abstract match the content'],
];
const STRICT = () => [['mild', t('宽松', 'Lenient')], ['normal', t('正常', 'Normal')], ['harsh', t('严格', 'Strict')]];
const HOW = { mild: 'Be encouraging. Raise only problems that would clearly stop acceptance.', normal: 'Apply the usual standard of a good journal in this field.', harsh: 'Apply the standard of the most selective venue in this field. Assume the burden of proof is on the authors.' };
const SEV = () => ({ major: [t('大问题', 'Major'), 'bad'], minor: [t('小问题', 'Minor'), 'warn'] });

function conf() { return (S.p.reviewConf ||= { roles: ['method', 'domain', 'clarity'], strict: 'normal', ask: false }); }
const toComment = (who, x, btnEl) => { const hit = x.quote && findQuote(x.quote); const a = hit && toFile(doc().flat, hit.from); const s = hit && doc().sections.findLast((y) => y.from <= hit.from); addComment({ who, text: x.text, quote: x.quote || '', file: a?.file || '', pos: a?.pos || 0, sec: s?.key || '' }); x.added = true; touch(); btnEl?.replaceWith(h('small', t('已加入意见', 'Added to comments'))); };

async function panel(el) {
  const p = S.p; const c = conf(); const tk = task('review/panel'); const out = h('div.cards');
  const draw = () => { const r = p.reviews[0]; fill(out, r ? [r.sum && h('article.card', h('header', h('strong', t('汇总', 'Summary')), h('small', r.at), h('span.grow'), h('small', [r.target, STRICT().find((x) => x[0] === r.strict)?.[1]].filter(Boolean).join(' · '))), h('p', r.sum.verdict), r.sum.agree && h('p', h('strong', t('大家都提到：', 'Raised by several: ')), r.sum.agree), r.sum.differ && h('p', h('strong', t('看法不同：', 'Disagreement: ')), r.sum.differ), r.sum.first && h('p', h('strong', t('先改这些：', 'Fix first: ')), r.sum.first)),
    r.roles.map((x) => h('section.cards', h('h3', x.name), x.view && h('p.why', x.view), x.items.length ? x.items.map((y) => h('article.card', h('header', r.ask ? tag(t('提问', 'Question'), 'info') : tag((SEV()[y.sev] || SEV().minor)[0], (SEV()[y.sev] || SEV().minor)[1]), h('span.grow'), y.added ? h('small', t('已加入意见', 'Added to comments')) : btn(t('加入意见', 'Add to comments'), (e) => toComment(x.name, y, e.target))), h('p', y.text), y.ask && h('p.why', y.ask), y.quote && quote(y.quote))) : h('p.note', t('没有提出问题', 'Raised nothing')))), h('p.note', t('这是 AI 模拟的审稿，只能帮你提前找漏洞，不代表真实审稿结果。', 'This is a simulated review. It helps you find weak spots and does not predict a real decision.'))] : empty(t('还没有评审。选好审稿人，几位会分开看稿，最后汇总。', 'No review yet. Choose reviewers; they read separately and then the results are combined.'))); };
  const run = () => tk.run(t('审稿人正在看稿…', 'The reviewers are reading…'), async ({ signal, say }) => {
    const rs = ROLES().filter((r) => c.roles.includes(r[0])); if (!rs.length) throw new Error(t('至少选一位审稿人', 'Choose at least one reviewer')); const f = fullText(); if (f.cut) toast(t('稿件很长，只送了前面一部分去评审', 'The paper is long, so only the first part was sent'), 'bad'); let n = 0;
    const roles = await pool(rs, 3, async ([id, name, who]) => { const text = await chat({ task: t('模拟审稿', 'Simulated review'), signal, system: `Task: review this paper as ${who}. ${p.target ? `Target venue: ${p.target}.` : ''} ${HOW[c.strict]} Judge only what is in the text. Do not invent related papers; if you think work is missing, describe the kind of work.
${c.ask ? 'Ask questions only. Do not say what the answer should be and do not suggest fixes. Each question should make the author see a weakness for themselves.\nReturn 4 to 8 blocks: <c sev="major|minor"><quote>the sentence that prompted it, verbatim, or empty</quote><text>the question</text></c>' : 'Return first <view>your overall impression in two sentences</view>, then 3 to 8 blocks, most serious first: <c sev="major|minor"><quote>the sentence it concerns, verbatim, or empty</quote><text>the problem, concrete and specific</text><ask>what would resolve it</ask></c>'}`, user: `${brief()}\n\nFull text:\n${f.text}` }); say(t(`${++n} / ${rs.length} 位看完了`, `${n} of ${rs.length} finished`)); return { id, name, view: one(text, 'view')?.text || '', items: parseItems(text, 'c').filter((x) => x.text).map((x) => ({ id: uid(), sev: x.sev, text: x.text, ask: c.ask ? '' : x.ask || '', quote: x.quote || '' })) }; });
    let sum = null; if (!c.ask && roles.length > 1) { say(t('正在汇总…', 'Combining the reviews…')); const s = await chat({ task: t('模拟审稿', 'Simulated review'), signal, system: 'Task: you are the editor. Combine the separate reviews. Do not add new criticism and do not smooth over disagreement.\nReturn: <sum><verdict>two sentences on where the paper stands</verdict><agree>problems raised by more than one reviewer</agree><differ>where they disagree, or empty</differ><first>the three things to fix first</first></sum>', user: roles.map((r) => `## ${r.name}\n${r.view}\n${r.items.map((x) => `- (${x.sev}) ${x.text}`).join('\n')}`).join('\n\n') }); sum = one(s, 'sum'); }
    p.reviews = [{ at: stamp(), target: p.target, strict: c.strict, ask: c.ask, roles, sum }, ...p.reviews].slice(0, 5); touch(); draw();
  });
  fill(el, head(t('模拟审稿', 'Simulated review'), t('投出去之前，先让几位不同的审稿人各看一遍。', 'Let several different reviewers read the paper before you submit it.')),
    h('div.checks', ROLES().map(([id, n]) => check(n, c.roles.includes(id), (v) => { c.roles = v ? [...c.roles, id] : c.roles.filter((x) => x !== id); touch(); }))),
    h('div.two', field(t('目标期刊或会议', 'Target venue'), h('input', { type: 'text', value: p.target || '', placeholder: 'IEEE Transactions on Signal Processing', oninput: (e) => { p.target = e.target.value; touch(); } })), h('div.field', h('span', t('严格度', 'Strictness')), seg(STRICT(), c.strict, (v) => { c.strict = v; touch(); }, t('严格度', 'Strictness')))),
    check(t('只提问，不给答案', 'Only ask questions, give no answers'), c.ask, (v) => { c.ask = v; touch(); }), row(btn(t('开始评审', 'Start the review'), run, 'main'), p.comments.some((x) => ROLES().some((r) => r[1] === x.who)) && goBtn(t('看已加入的意见', 'See added comments'), 'revise/comments')), tk.el, out); draw();
}

async function devil(el) {
  const p = S.p; const tk = task('review/devil'); const out = h('div.cards');
  const draw = () => { const d = p.devil; fill(out, d ? [h('article.card', h('header', h('strong', t('最强的反对理由', 'The strongest case against')), h('small', d.at)), d.text.split(/\n\s*\n/).map((x) => h('p', x))), d.hits.map((x) => h('article.card', h('header', tag((SEV()[x.sev] || SEV().minor)[0], (SEV()[x.sev] || SEV().minor)[1]), h('span.grow'), x.added ? h('small', t('已加入意见', 'Added to comments')) : btn(t('加入意见', 'Add to comments'), (e) => toComment(t('反方', 'Devil’s advocate'), x, e.target))), h('p', x.text), x.quote && quote(x.quote), x.test && h('p.why', t('怎样才能反驳它：', 'What would refute it: ') + x.test)))] : empty(t('还没有。AI 会站在反对者的立场，写出最有力的拒稿理由。', 'Nothing yet. The AI takes the opposing side and writes the strongest case for rejection.'))); };
  const run = () => tk.run(t('正在找最薄弱的地方…', 'Looking for the weakest point…'), async ({ signal }) => { const text = await chat({ task: t('唱反调', 'Devil’s advocate'), signal, system: 'Task: argue against this paper as strongly and fairly as possible. Attack the central claim, not the grammar. Never misstate what the paper says.\nReturn <case>200 to 300 words: the single strongest counter-argument, as a sceptical expert would put it</case>, then 3 to 5 blocks: <hit sev="major|minor"><quote>the sentence under attack, verbatim</quote><text>the attack</text><test>the evidence or experiment that would defeat this attack</test></hit>', user: `${brief()}\n\nFull text:\n${fullText().text}` }); p.devil = { at: stamp(), text: one(text, 'case')?.text || clip(text, 2500), hits: parseItems(text, 'hit').filter((x) => x.text).map((x) => ({ sev: x.sev, text: x.text, quote: x.quote || '', test: x.test || '' })) }; touch(); draw(); });
  fill(el, head(t('唱反调', 'Devil’s advocate'), t('不打分，不给面子，只找能推翻你核心结论的理由。', 'No scores, no politeness: only reasons that could overturn your main conclusion.')), row(btn(p.devil ? t('再来一次', 'Run again') : t('开始', 'Start'), run, 'main')), tk.el, out); draw();
}
export default { id: 'review', name: () => t('审稿', 'Review'), tabs: [{ id: 'panel', name: () => t('模拟审稿', 'Reviewers'), render: panel }, { id: 'devil', name: () => t('唱反调', 'Devil’s advocate'), render: devil }] };
