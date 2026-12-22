// 起草：从零开始写一篇论文。各页在左栏竖着排，分三组：读（别人的论文）、写我的稿子、检查。左栏顶上切换“稿件 / 起草”
import { t } from '../core.js';
import { newPaper, material } from './write/start.js';
import { library } from './write/lib.js';
import { draftCheck } from './write/check.js';
import { idea, outline } from './write/plan.js';
import { draft, data } from './write/draft.js';
import { norms, bilingual } from './write/norms.js';
import { progress } from './write/progress.js';

export default { id: 'write', name: () => t('起草', 'Draft'), alias: { split: 'lib', reading: 'lib' }, groups: () => ({ read: t('读', 'Read'), mine: t('写我的稿子', 'Write my paper'), check: t('检查', 'Check') }), tabs: [
  { id: 'new', name: () => t('新建论文', 'New paper'), render: newPaper },
  { id: 'lib', group: 'read', deep: true, name: () => t('论文库', 'Library'), render: library },
  { id: 'idea', group: 'mine', name: () => t('构思', 'Idea'), render: idea }, { id: 'outline', group: 'mine', name: () => t('大纲', 'Outline'), render: outline },
  { id: 'draft', group: 'mine', name: () => t('写作', 'Writing'), render: draft }, { id: 'data', group: 'mine', name: () => t('我的图表', 'My figures'), render: data },
  { id: 'material', group: 'mine', name: () => t('素材', 'Materials'), render: material },
  { id: 'check', group: 'check', name: () => t('草稿体检', 'Draft check'), render: draftCheck }, { id: 'norms', group: 'check', name: () => t('用词和符号', 'Terms, symbols'), render: norms },
  { id: 'bilingual', group: 'check', name: () => t('中英对照', 'Bilingual'), render: bilingual }, { id: 'progress', group: 'check', name: () => t('进度', 'Progress'), render: progress },
] };
