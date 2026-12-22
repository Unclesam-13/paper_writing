import { h, t, fill, prefs, toast, modal, download, setLang, getLang, emit, on, today, stamp } from '../core.js';
import { openProject, pickInput } from '../store.js';
import { makeBackup, readBackup, restoreBackup, storageInfo, askPersist, keepData } from '../backup.js';
import { PROVIDERS, aiConf, saveAi, getKey, setKey, listModels, chat, AiError } from '../ai.js';
import { head, btn, row, field, task, seg, check } from '../ui.js';

async function ai(el) {
  const c = aiConf(); const tk = task('settings/ai'); const dl = h('datalist', { id: 'models' });
  const base = h('input', { type: 'url', value: c.base, placeholder: 'https://…/v1', spellcheck: 'false' }); const model = h('input', { type: 'text', value: c.model, list: 'models', spellcheck: 'false', placeholder: t('点右边获取列表，或直接填', 'Load the list or type a name') }); const key = h('input', { type: 'password', value: getKey(), autocomplete: 'off', spellcheck: 'false', placeholder: t('在服务商网站申请', 'Get one from the provider') }); const max = h('input', { type: 'number', min: 0, step: 1024, value: c.maxTokens, placeholder: t('不填就用服务商的默认值', 'Leave empty for the provider default') });
  let remember = c.remember !== false; const save = () => { saveAi({ ...aiConf(), base: base.value.trim().replace(/\/(chat\/completions)?\/?$/, ''), model: model.value.trim(), maxTokens: max.value.trim(), remember }); setKey(key.value.trim(), remember); };
  for (const x of [base, model, key, max]) x.addEventListener('change', save);
  const prov = h('select', { value: c.provider, onchange: (e) => { const p = PROVIDERS.find((x) => x.id === e.target.value); base.value = p.base; model.value = p.model; dl.replaceChildren(); saveAi({ ...aiConf(), provider: p.id }); save(); } }, PROVIDERS.map((p) => h('option', { value: p.id }, p.id === 'custom' ? t('其他（兼容 OpenAI 格式）', 'Other (OpenAI-compatible)') : p.name)));
  const load = () => tk.run(t('正在获取模型列表…', 'Loading models…'), async () => { save(); const xs = await listModels(); fill(dl, xs.map((x) => h('option', { value: x }))); if (!model.value && xs[0]) { model.value = xs[0]; save(); } toast(t(`找到 ${xs.length} 个模型，点模型框选择`, `${xs.length} models found. Click the model box to choose.`), 'good'); model.focus(); });
  const test = () => tk.run(t('正在测试…', 'Testing…'), async ({ signal }) => { save(); const s = await chat({ task: 'test', plain: true, record: false, signal, system: 'Reply with the single word OK.', user: 'Test' }); if (!s) throw new AiError('empty'); toast(t('连上了，可以用了', 'Connected'), 'good'); });
  fill(el, head(t('AI 接口', 'AI service'), t('任何兼容 OpenAI 格式的服务都能用。按用量向服务商付费，这个应用本身不收钱，也没有服务器。', 'Any OpenAI-compatible service works. You pay the provider for usage; this app is free and has no server.')),
    h('div.two', field(t('服务商', 'Provider'), prov), field(t('接口地址', 'Address'), base), field(t('密钥', 'API key'), key), h('div.field', h('span', t('模型', 'Model')), h('div.row', { style: { 'flex-wrap': 'nowrap' } }, model, btn(t('获取列表', 'Load'), load)), dl), field(t('最长输出（tokens）', 'Max output (tokens)'), max, t('提示“被截断”或“用在了思考上”时调大；带深度思考的模型可以填 16000', 'Raise it if answers are cut off or the thinking uses it all up; try 16000 for models with deep thinking'))),
    check(t('在这台电脑上记住密钥', 'Remember the key on this computer'), remember, (v) => { remember = v; save(); }), h('p.note', t('密钥只存在这个浏览器里，只会发给上面这个地址。公用电脑请取消勾选，关掉标签页后就会忘记。', 'The key stays in this browser and is sent only to the address above. On a shared computer, untick this and it is forgotten when the tab closes.')), row(btn(t('测试连接', 'Test the connection'), test, 'main')), tk.el,
    h('p.note', t('用 AI 功能时，相关的稿件段落和文献段落会发给这家服务。涉密或未公开的内容请先确认可以发送。', 'When you use an AI tool, the relevant parts of your manuscript and papers are sent to this service. Make sure you are allowed to send unpublished or confidential text.')));
}
async function general(el) {
  const th = prefs.get('theme', 'auto'); const inst = h('div'); const drawInst = () => fill(inst, btn(t('安装到电脑', 'Install on this computer'), () => emit('install'))); drawInst(); on('installable', drawInst);
  fill(el, head(t('界面和其他', 'Interface and other')), h('div.field', h('span', t('语言', 'Language')), h('div', seg([['zh', '中文'], ['en', 'English']], getLang(), setLang, 'Language'))), h('div.field', h('span', t('外观', 'Appearance')), h('div', seg([['auto', t('跟随系统', 'System')], ['light', t('浅色', 'Light')], ['dark', t('深色', 'Dark')]], th, (v) => { prefs.set('theme', v); if (v === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = v; }, t('外观', 'Appearance')))),
    field(t('OpenAlex 密钥（可选）', 'OpenAlex key (optional)'), h('input', { type: 'password', value: prefs.get('oaKey', ''), autocomplete: 'off', onchange: (e) => prefs.set('oaKey', e.target.value.trim()) }), t('查撤稿和选期刊时用。不填也能用，只是每天的免费次数少一些。可在 openalex.org 免费申请。', 'Used for retraction checks and journal search. It works without a key but with a small daily quota. Keys are free at openalex.org.')),
    h('div.field', h('span', t('装到桌面', 'Install')), inst, h('small', t('安装后像普通软件一样打开，断网也能编辑、对比和做规则检查。AI、查文献和第一次读 PDF 需要联网。', 'Opens like a normal app. Editing, comparison and rule checks work offline. AI, literature lookups and the first PDF import need a connection.'))));
}
const size = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.ceil(n / 1e3)} KB`);
/** 同一份稿件两边都有时，逐份问；不提供“覆盖” */
const askClash = (xs) => modal(t('这些稿件这里已经有了', 'These manuscripts are already here'), (close) => {
  const pick = Object.fromEntries(xs.map((x) => [x.id, 'both'])); const when = (n) => (n ? stamp(new Date(n)) : '?');
  return [h('p', t('默认保留两份：备份里的那份会另存，名字后面加上恢复日期。这里已有的稿件不会被改动。', 'By default both are kept: the one from the backup is added with the restore date in its name. The manuscripts already here are not changed.')),
    h('ul.list', xs.map((x) => h('li', h('div.fill', h('strong', x.name), h('div', h('small', t(`这里的：${when(x.mine)}；备份里的：${when(x.theirs)}`, `Here: ${when(x.mine)}. In the backup: ${when(x.theirs)}.`)))),
      h('select', { value: 'both', 'aria-label': x.name, onchange: (e) => { pick[x.id] = e.target.value; } }, h('option', { value: 'both' }, t('保留两份', 'Keep both')), h('option', { value: 'skip' }, t('不恢复这份', 'Skip this one')))))),
    h('div.row.end', h('button', { type: 'button', onclick: () => close(null) }, t('取消', 'Cancel')), h('button.main', { type: 'button', onclick: () => close(pick) }, t('开始恢复', 'Restore')))];
});
let restored = null; // 上次恢复的结果，切换页面回来还能看到
async function data(el) {
  const st = h('div'); const res = h('div'); const tk = task('settings/data');
  const drawStore = async () => { const x = await storageInfo(); fill(st,
    h('p', x.kept === null ? t('这个浏览器不支持申请长期保存。', 'This browser cannot promise to keep the data.') : x.kept ? t('已获准长期保存：磁盘空间不足时，浏览器不会自动清理这里的稿件。', 'Long-term storage is granted: the browser will not clear your manuscripts on its own when disk space runs low.') : t('还没获准长期保存：磁盘空间不足时，浏览器可能自动清理这里的稿件。', 'Long-term storage is not granted yet: the browser may clear your manuscripts when disk space runs low.')),
    x.used === null ? null : h('p.note', t(`已占用 ${size(x.used)}`, `${size(x.used)} used`) + (x.quota ? t(`，浏览器最多允许约 ${size(x.quota)}`, ` of about ${size(x.quota)} allowed by the browser`) : '')),
    x.kept === false ? row(btn(t('再申请一次', 'Ask again'), async () => { const ok = await askPersist(); toast(ok ? t('已获准', 'Granted') : t('浏览器没有同意。把应用安装到电脑，或者多用几次之后再试，通常会同意。', 'The browser declined. It usually agrees after you install the app or use it more often.'), ok ? 'good' : 'bad'); await drawStore(); })) : null);
  };
  const drawRes = () => fill(res, restored && [restored.done.length ? h('ul.list', restored.done.map((p) => h('li', h('div.fill', h('strong', p.name), p.lost.length ? h('p.note.bad', t(`${p.lost.length} 个附件损坏，没有恢复：`, `${p.lost.length} damaged attachment(s) not restored: `) + p.lost.join('、')) : null), btn(t('打开', 'Open'), async () => { if (await openProject(p.id)) location.hash = '#/home/overview'; else toast(t('这份稿件已经移除了', 'This manuscript has been removed'), 'bad'); })))) : null,
    restored.failed.map((f) => h('p.note.bad', t(`“${f.name}”没能恢复：${f.why}`, `“${f.name}” could not be restored: ${f.why}`)))]);
  const backup = () => tk.run(t('正在打包…', 'Packing…'), async (o) => {
    const b = await makeBackup(o); if (!b.count) throw new Error(t('还没有稿件，不用备份。', 'There are no manuscripts to back up yet.'));
    download(`paper-writing_${t('备份', 'backup')}_${today()}.zip`, b.blob); toast(t(`已备份 ${b.count} 份稿件，共 ${size(b.blob.size)}`, `${b.count} manuscript(s) backed up, ${size(b.blob.size)}`), 'good');
    if (b.removed) toast(t(`稿件文字里出现了 ${b.removed} 处你的密钥，备份里已换成 [key removed]。`, `Your key appeared ${b.removed} time(s) in the manuscript text. It is replaced with [key removed] in the backup.`), 'bad', 12000);
  });
  const restore = () => pickInput({ accept: '.zip', multiple: false, onFiles: ([f]) => f && tk.run(t('正在读取备份…', 'Reading the backup…'), async (o) => {
    const r = await restoreBackup(await readBackup(f), { ...o, onClash: askClash }); if (!r) return; restored = r; drawRes(); keepData(); await drawStore();
    if (r.done.length) toast(t(`已恢复 ${r.done.length} 份稿件`, `${r.done.length} manuscript(s) restored`), 'good'); else if (!r.failed.length) toast(t('没有恢复任何稿件', 'Nothing was restored'));
  }) });
  fill(el, head(t('数据和备份', 'Data and backup'), t('所有稿件、意见、修改记录、PDF 和截图都只存在这个浏览器里。清除浏览器数据会把它们一起删掉，请定期备份。', 'All manuscripts, comments, edit records, PDFs and figure crops are stored only in this browser. Clearing browser data deletes them, so back up regularly.')),
    h('h3', t('存储', 'Storage')), st, h('h3', t('备份', 'Backup')),
    row(btn(t('备份全部数据', 'Back up everything'), backup, 'main'), btn(t('从备份恢复', 'Restore from a backup'), restore)), tk.el, res,
    h('p.note', t('备份是一个 ZIP 文件，里面有全部稿件和附件，没有 AI 密钥和界面设置，也没有电脑文件夹的读写许可。它没有加密，请放在安全的地方。恢复只会新增稿件，不会覆盖这里已有的。', 'The backup is a ZIP with all manuscripts and attachments. It has no AI key, interface settings or folder permissions. It is not encrypted, so keep it somewhere safe. Restoring only adds manuscripts and never overwrites the ones here.')));
  drawRes(); await drawStore();
}
export default { id: 'settings', name: () => t('设置', 'Settings'), tabs: [{ id: 'ai', name: () => t('AI 接口', 'AI service'), render: ai }, { id: 'data', name: () => t('数据和备份', 'Data and backup'), render: data }, { id: 'general', name: () => t('界面和其他', 'Interface'), render: general }] };
