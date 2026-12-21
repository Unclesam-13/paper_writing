// 起草：从零开始写一篇论文。各页在左栏竖着排（左栏顶上切换“稿件 / 起草”）：新建 → 拆文章 → 素材 → 构思 → 大纲 → 读文献 → 写作 → 图表公式 → 规范 → 中英对照 → 进度
import { t } from '../core.js';
import { newPaper, material } from './write/start.js';
import { split } from './write/split.js';
import { idea, outline } from './write/plan.js';
import { reading } from './write/read.js';
import { draft, data } from './write/draft.js';
import { norms, bilingual } from './write/norms.js';
import { progress } from './write/progress.js';

export default { id: 'write', name: () => t('起草', 'Draft'), tabs: [
  { id: 'new', name: () => t('新建', 'New'), render: newPaper }, { id: 'split', name: () => t('拆文章', 'Take apart'), render: split },
  { id: 'material', name: () => t('素材', 'Materials'), render: material },
  { id: 'idea', name: () => t('构思', 'Idea'), render: idea }, { id: 'outline', name: () => t('大纲', 'Outline'), render: outline },
  { id: 'reading', name: () => t('读文献', 'Reading'), render: reading }, { id: 'draft', name: () => t('写作', 'Writing'), render: draft },
  { id: 'data', name: () => t('图表公式', 'Figures'), render: data }, { id: 'norms', name: () => t('规范', 'Conventions'), render: norms },
  { id: 'bilingual', name: () => t('中英对照', 'Bilingual'), render: bilingual }, { id: 'progress', name: () => t('进度', 'Progress'), render: progress },
] };
