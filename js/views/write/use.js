// 起草 · 论文库：“用到我的稿子”。只有你点了的那一条才会放过去；放到哪里、来自哪篇，两边都看得到，也能撤回
import { h, t, fill, uid, clip, toast, ask, today, stamp } from '../../core.js';
import { S, touch } from '../../store.js';
import { btn, tag, goBtn } from '../../ui.js';
import { itemName } from '../../pdf.js';
import { loose, addModel, isModel, skeleton } from './take.js';

const flat = (s) => String(s || '').replace(/\n{3,}/g, '\n\n').trim();
/** 每个去处：has 现在在不在那里；put 放过去（返回 false 表示没放）；drop 撤回；edited 放过去以后你改过没有 */
const DEST = () => ({
  mat: { name: t('素材', 'Materials'), to: 'write/material', has: (w, u) => w.mats.find((m) => m.use === u.key || u.was?.(m)), put: (w, u) => { const x = u.mat(); if (!x) return false; w.mats.push({ id: uid(), ...x, date: today(), from: u.name, item: u.item, tab: u.tab, page: u.page || 0, use: u.key }); return true; }, edited: (w, u, m) => m.text !== u.mat()?.text, drop: (w, u, m) => { w.mats = w.mats.filter((x) => x !== m); } },
  intro: { name: t('引言的“缺口”', 'the Gap step of the Introduction'), to: 'write/draft/intro', has: (w, u) => (w.intro?.from || []).find((x) => x.use === u.key && (w.intro.gap || '').includes(x.text)), put: (w, u) => { const x = u.mat(); if (!x) return false; const I = (w.intro ||= {}); const text = x.text.replace(/\s*\n+\s*/g, ''); I.gap = flat(`${I.gap || w.idea.card.gap || ''}\n${text}`); I.from = [...(I.from || []).filter((y) => y.use !== u.key), { use: u.key, item: u.item, name: u.name, tab: u.tab, page: u.page || 0, text }]; return true; }, drop: (w, u, x) => { w.intro.gap = flat(w.intro.gap.replace(x.text, '')); w.intro.from = w.intro.from.filter((y) => y !== x); } },
  term: { name: t('用词和符号', 'Terms and symbols'), to: 'write/norms/terms', has: (w, u) => (w.glossary || []).find((g) => loose(g.term) === loose(u.term.term)), put: (w, u) => { const x = u.term; (w.glossary ||= []).push({ id: uid(), term: x.term, zh: x.zh, meaning: x.meaning, from: u.name, page: x.page, item: u.item }); return true; }, edited: (w, u, g) => g.zh !== u.term.zh || g.meaning !== u.term.meaning, drop: (w, u, g) => { w.glossary = w.glossary.filter((x) => x !== g); } },
  model: { name: t('大纲的范文（结构和篇幅参考它）', 'model papers for the outline'), to: 'write/outline/model', has: (w, u) => isModel(w, u.take), put: (w, u) => { addModel(w, u.take); return true; }, drop: (w, u, p) => { w.model.papers = w.model.papers.filter((x) => x !== p); w.model.ids = (w.model.ids || []).filter((x) => x !== u.item); } },
  skel: { name: t('大纲骨架（每段只留怎么写）', 'the outline, as a skeleton'), to: 'write/outline/outline', has: (w, u) => w.outline?.from === 'skeleton' && (w.outline.item ? w.outline.item === u.item : w.outline.model === u.name), put: async (w, u) => {
    if (w.outline?.items?.length && !(await ask(t('替换现在的大纲？', 'Replace the current outline?'), t('这篇的骨架会替换现在的大纲。原来的留一份，在“大纲”页可以点“退回原来的大纲”。', 'The skeleton of this paper replaces your current outline. The old one is kept; restore it on the Outline page.'), t('替换', 'Replace')))) return false;
    if (w.outline?.items?.length) w.outlineOld = { at: stamp(), outline: w.outline }; w.outline = skeleton(u.take); return true; } },
});
/** u：{ key 这一条的编号, item 论文 id, name 论文名, tab 在论文页的哪个标签, page, mat() | term | take 要放过去的内容 }；ids：可以去的地方 */
export function useBox(w, u, ids) {
  const el = h('div.row.use'); const D = DEST(); let open = false;
  const draw = () => {
    const all = ids.map((k) => ({ d: D[k], hit: D[k].has(w, u) })); const rest = u.mat && !u.mat() ? [] : all.filter((x) => !x.hit); // 还空着的格子不给按钮
    const put = async (d) => { if (!(await d.put(w, u))) { if (d === D.mat || d === D.intro) toast(t('这一条还是空的', 'This one is still empty'), 'bad'); return; } open = false; touch(); draw(); };
    const drop = async (d, hit) => { if (d.edited?.(w, u, hit) && !(await ask(t('撤回？', 'Take it back?'), t(`它放到“${d.name}”以后改过。撤回会把改过的那份一起删掉。`, `It was edited after it went to ${d.name}. Taking it back deletes the edited copy too.`), t('撤回', 'Take back')))) return; d.drop(w, u, hit); touch(); draw(); };
    fill(el, all.filter((x) => x.hit).map(({ d, hit }) => [tag(t(`已用到：${d.name}`, `Used in: ${d.name}`), 'good'), goBtn(t('去看', 'Open'), d.to, 'link'), d.drop ? btn(t('撤回', 'Take back'), () => drop(d, hit), 'link') : null]),
      !rest.length ? null : rest.length === 1 ? btn(t(`用到：${rest[0].d.name}`, `Use in: ${rest[0].d.name}`), () => put(rest[0].d)) : open ? [h('small', t('用到我稿子的：', 'Use in my paper: ')), rest.map(({ d }) => btn(d.name, () => put(d))), btn('×', () => { open = false; draw(); }, 'icon', { 'aria-label': t('取消', 'Cancel') })] : btn(t('用到我的稿子…', 'Use in my paper…'), () => { open = true; draw(); }));
  };
  draw(); el.refresh = draw; return el;
}
/** 去处那一页上的来源标记：来自哪篇、第几页，点了回到那一篇 */
export function fromPaper(x) {
  const old = x.item ? null : /^(?:拆文章|Take apart) · (.+)$/.exec(x.from || x.name || ''); const it = S.p.lib.find((y) => (x.item ? y.id === x.item : itemName(y) === (old ? old[1] : x.from))); const id = it?.id || (S.p.w.takes?.[x.item] ? x.item : '');
  const name = it ? itemName(it) : x.name || x.from || ''; if (!name) return null; const label = `${clip(name, 36)}${x.page ? t(` · 第 ${x.page} 页`, ` · p. ${x.page}`) : ''}`;
  return id ? h('a.crumb', { href: `#/write/lib/${id}${x.tab ? '/' + x.tab : ''}`, title: t('回到这篇论文', 'Back to this paper') }, t('来自：', 'From: '), label) : h('small', clip(name, 40));
}
