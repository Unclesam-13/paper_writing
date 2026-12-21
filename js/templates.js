// 新论文的骨架。只写结构，用的都是 TeX Live 自带的文档类；投稿前请换成期刊官方模板
// Skeletons for new papers. Only standard TeX Live classes; switch to the journal's official template before submitting.

import { t } from './core.js';

export const TEMPLATES = () => [
  { id: 'ieee-j', name: t('IEEE 期刊', 'IEEE journal'), lang: 'en', cls: '\\documentclass[journal]{IEEEtran}', pkgs: ['amsmath,amssymb', 'graphicx', 'cite', 'booktabs'], kw: 'IEEEkeywords' },
  { id: 'ieee-c', name: t('IEEE 会议', 'IEEE conference'), lang: 'en', cls: '\\documentclass[conference]{IEEEtran}', pkgs: ['amsmath,amssymb', 'graphicx', 'cite', 'booktabs'], kw: 'IEEEkeywords' },
  { id: 'elsevier', name: 'Elsevier', lang: 'en', cls: '\\documentclass[review]{elsarticle}', pkgs: ['amsmath,amssymb', 'graphicx', 'booktabs'], kw: 'keyword', front: true },
  { id: 'acm', name: 'ACM', lang: 'en', cls: '\\documentclass[sigconf]{acmart}', pkgs: ['booktabs'], kw: 'acm' },
  { id: 'article', name: t('通用英文（article）', 'Generic English (article)'), lang: 'en', cls: '\\documentclass[11pt]{article}', pkgs: ['amsmath,amssymb', 'graphicx', 'booktabs', 'hyperref'] },
  { id: 'cn-journal', name: t('中文期刊（ctexart）', 'Chinese journal (ctexart)'), lang: 'zh', cls: '\\documentclass[UTF8,zihao=5]{ctexart}', pkgs: ['amsmath,amssymb', 'graphicx', 'booktabs', 'cite'] },
  { id: 'cn-thesis', name: t('中文学位论文（ctexbook）', 'Chinese thesis (ctexbook)'), lang: 'zh', cls: '\\documentclass[UTF8,zihao=-4,openany]{ctexbook}', pkgs: ['amsmath,amssymb', 'graphicx', 'booktabs', 'cite', 'geometry'], book: true },
];
export const KINDS = () => [['article', t('研究论文', 'Research article')], ['letter', t('短文（Letter）', 'Letter')], ['review', t('综述', 'Review')], ['thesis', t('学位论文', 'Thesis')]];
const SECS = {
  article: { en: ['Introduction', 'Related Work', 'Method', 'Experiments', 'Results and Discussion', 'Conclusion'], zh: ['引言', '相关工作', '方法', '实验', '结果与讨论', '结论'] },
  letter: { en: ['Introduction', 'Method', 'Results', 'Conclusion'], zh: ['引言', '方法', '结果', '结论'] },
  review: { en: ['Introduction', 'Background', 'Taxonomy of Approaches', 'Comparison', 'Open Problems', 'Conclusion'], zh: ['引言', '背景', '方法分类', '对比分析', '尚待解决的问题', '结论'] },
  thesis: { en: ['Introduction', 'Background and Related Work', 'Method', 'Experiments and Analysis', 'Conclusions and Future Work'], zh: ['绪论', '相关理论与研究现状', '研究方法', '实验与分析', '总结与展望'] },
};
export const defaultSecs = (kind, lang) => (SECS[kind] || SECS.article)[lang === 'zh' ? 'zh' : 'en'];
/** 每节写作时该检查的事，写作向导用 */
export const KIND_OF = (title) => { const s = title.toLowerCase(); return /abstract|摘要/.test(s) ? 'abstract' : /intro|引言|绪论|前言/.test(s) ? 'intro' : /related|background|现状|相关|背景/.test(s) ? 'related' : /method|approach|model|方法|模型|原理/.test(s) ? 'method' : /experiment|setup|实验|仿真/.test(s) ? 'experiment' : /result|结果/.test(s) ? 'results' : /discussion|讨论|analysis|分析/.test(s) ? 'discussion' : /conclu|总结|结论|展望/.test(s) ? 'conclusion' : 'other'; };
export const ORDER = ['method', 'experiment', 'results', 'discussion', 'related', 'intro', 'conclusion', 'abstract'];
export const CHECKS = () => ({
  method: [t('读者照着做能复现吗：步骤、参数、数据来源都写了吗', 'Could a reader reproduce it: steps, parameters, data sources'), t('和最接近的已有方法差在哪里，说清楚了吗', 'Is the difference from the closest existing method clear'), t('每个符号第一次出现都定义了吗', 'Is every symbol defined at first use'), t('假设和适用条件写出来了吗', 'Are assumptions and conditions stated')],
  experiment: [t('数据集、设备、仿真设置都列全了吗', 'Datasets, equipment and simulation settings listed'), t('对比的基线是谁，为什么选它们', 'Which baselines, and why these'), t('评价指标怎么算的', 'How each metric is computed'), t('重复了几次、怎么统计的', 'How many runs, and which statistics')],
  results: [t('每个结论都对应一个图或表', 'Every finding points to a figure or table'), t('先说结论，再给数字', 'State the finding first, then the numbers'), t('数字和图表里的一致', 'Numbers match the figures and tables'), t('不好的结果也如实写了', 'Unfavourable results are reported too')],
  discussion: [t('为什么会有这个结果', 'Why the results came out this way'), t('和别人的结果比，一致还是矛盾', 'Agreement or conflict with others’ results'), t('局限和适用范围', 'Limitations and scope'), t('对实际应用意味着什么', 'What it means in practice')],
  related: [t('按思路分组，而不是逐篇罗列', 'Group by idea, do not list paper by paper'), t('每组说清楚不足在哪', 'State what each group lacks'), t('最后落到本文的不同之处', 'End with how this paper differs')],
  intro: [t('背景：为什么这个问题重要', 'Background: why the problem matters'), t('缺口：现有方法缺什么', 'Gap: what current methods lack'), t('本文：做了什么', 'This paper: what you did'), t('贡献：两到四条，能被实验证明', 'Contributions: two to four, each backed by results'), t('文章结构', 'Paper organisation')],
  conclusion: [t('不重复摘要，回到最初的问题', 'Return to the question, do not repeat the abstract'), t('主要发现和数字', 'Main findings with numbers'), t('局限和下一步', 'Limits and next steps')],
  abstract: [t('问题、方法、结果、意义各一两句', 'One or two sentences each: problem, method, result, significance'), t('有具体数字', 'Concrete numbers'), t('不放引用和缩写', 'No citations or undefined abbreviations'), t('字数符合期刊要求', 'Within the word limit')],
  other: [t('这一节的目标写清楚了吗', 'Is the goal of this section clear')],
});

const esc = (s) => String(s || '').replace(/\\/g, '\\textbackslash{}').replace(/([&%$#_{}])/g, '\\$1');
const lines = (xs) => xs.filter((x) => x !== null && x !== undefined).join('\n');
/** 大纲的一项：{ title, level, points: [] } */
function body(secs, tpl, md) {
  if (md) return secs.map((s) => `${'#'.repeat(Math.min(6, (s.level || 1) + 1))} ${s.title}\n\n${(s.points || []).map((p) => `<!-- · ${p} -->`).join('\n')}${(s.points || []).length ? '\n' : ''}`).join('\n');
  const cmd = tpl.book ? ['chapter', 'section', 'subsection'] : ['section', 'subsection', 'subsubsection'];
  return secs.map((s) => `\\${cmd[Math.min(2, (s.level || 1) - 1)]}{${esc(s.title)}}\n${(s.points || []).map((p) => `% · ${String(p).replace(/\n/g, ' ')}`).join('\n')}${(s.points || []).length ? '\n' : ''}`).join('\n');
}
/** 生成新论文的文件 */
export function makePaper({ tplId, title, authors = [], secs, md = false, abstract = '', keywords = '' }) {
  const tpl = TEMPLATES().find((x) => x.id === tplId) || TEMPLATES()[0]; const zh = tpl.lang === 'zh';
  if (md) {
    const text = `# ${title || (zh ? '论文题目' : 'Paper title')}\n\n${authors.length ? `<!-- ${zh ? '作者' : 'Authors'}: ${authors.join('; ')} -->\n\n` : ''}## ${zh ? '摘要' : 'Abstract'}\n\n<!-- · ${zh ? '最后写：问题、方法、结果、意义' : 'Write last: problem, method, result, significance'} -->\n\n${body(secs, tpl, true)}\n`;
    return [{ path: 'paper.md', text }, { path: 'references.bib', text: '' }];
  }
  const au = authors.length ? authors : [zh ? '作者' : 'Author Name'];
  const auTex = tpl.id.startsWith('ieee') ? `\\author{${au.map(esc).join(', ')}}` : tpl.front ? null : tpl.id === 'acm' ? au.map((a) => `\\author{${esc(a)}}\n\\affiliation{\\institution{${zh ? '单位' : 'Institution'}}\\country{${zh ? '国家' : 'Country'}}}`).join('\n') : `\\author{${au.map(esc).join(' \\and ')}}`;
  const abs = abstract || (zh ? '% · 最后写：问题、方法、结果、意义各一两句' : '% · Write last: problem, method, result, significance');
  const kw = keywords ? (tpl.kw === 'IEEEkeywords' ? `\\begin{IEEEkeywords}\n${esc(keywords)}\n\\end{IEEEkeywords}` : tpl.kw === 'keyword' ? `\\begin{keyword}\n${esc(keywords).replace(/[,;，；]\s*/g, ' \\sep ')}\n\\end{keyword}` : tpl.kw === 'acm' ? `\\keywords{${esc(keywords)}}` : (zh ? `\\noindent\\textbf{关键词：}${esc(keywords)}` : `\\noindent\\textbf{Keywords:} ${esc(keywords)}`)) : null;
  const absEnv = `\\begin{abstract}\n${abs}\n\\end{abstract}`;
  const head = lines([`% ${zh ? '由 Paper Writing 生成的骨架。投稿前请换成期刊的官方模板。' : 'Skeleton made by Paper Writing. Switch to the journal’s official template before submitting.'}`, tpl.cls, ...tpl.pkgs.map((p) => `\\usepackage${p === 'geometry' ? '[a4paper,margin=2.5cm]' : ''}{${p}}`), '']);
  let front;
  if (tpl.front) front = lines(['\\begin{document}', '\\begin{frontmatter}', `\\title{${esc(title)}}`, ...au.map((a) => `\\author{${esc(a)}}`), `\\affiliation{organization={${zh ? '单位' : 'Institution'}}}`, absEnv, kw, '\\end{frontmatter}', '']);
  else if (tpl.id === 'acm') front = lines([`\\title{${esc(title)}}`, auTex, absEnv, kw, '\\begin{document}', '\\maketitle', '']);
  else if (tpl.book) front = lines([`\\title{${esc(title)}}`, auTex, '\\begin{document}', '\\maketitle', '\\frontmatter', `\\chapter*{${zh ? '摘要' : 'Abstract'}}`, abs, kw, '\\tableofcontents', '\\mainmatter', '']);
  else front = lines([`\\title{${esc(title)}}`, auTex, '\\begin{document}', '\\maketitle', absEnv, kw, '']);
  const style = tpl.id.startsWith('ieee') ? 'IEEEtran' : tpl.id === 'acm' ? 'ACM-Reference-Format' : tpl.front ? 'elsarticle-num' : zh ? 'gbt7714-numerical' : 'plain';
  const back = lines(['', zh && style === 'gbt7714-numerical' ? '% 中文参考文献格式可用 gbt7714 宏包：\\usepackage{gbt7714}' : null, `\\bibliographystyle{${zh ? 'plain' : style}}`, '\\bibliography{references}', '\\end{document}', '']);
  return [{ path: 'main.tex', text: head + front + body(secs, tpl, false) + back }, { path: 'references.bib', text: '' }];
}
