# Paper Writing · 论文写作

从构思、大纲、读文献一路写到初稿；或者打开已有的 LaTeX 稿件，把导师意见、AI 改法、参考文献核对和投稿前检查放在一处。**AI 只提修改，每一处都要你点“接受”才会写进去，原稿始终不动。**

**在线使用：<https://unclesam-13.github.io/paper_writing/>**（建议用 Edge 或 Chrome）

[English below](#english)

## 怎么开始

1. 打开上面的网址。从零开始写，点“从头写一篇”，选模板（IEEE、Elsevier、ACM、中文期刊、中文学位论文，或者先用 Markdown 写）；改已有的稿子，点“打开稿件文件夹”；手上已经有草稿（包括 AI 写的），打开后点左栏顶上的“起草”，再点“草稿体检”，查出要改的地方，再一段段改。想先试试，就点“看示例稿件”。
2. 到“设置 → AI 接口”，选服务商，填密钥和模型，点“测试连接”。不填也能用标了 ◇ 的功能。
3. 改完点右上角“存成新副本”。只改了一个文件，会在旁边存成 `main_改_日期.tex`；改了多个文件，会存成 `改稿_日期` 文件夹。也可以“导出压缩包”，上传到 Overleaf。新建的稿件第一次保存时会让你选一个文件夹，在里面新建子文件夹存放；之后磁盘上的文件没被别处改过就直接更新，改过就另存一份。
4. AI 任务在后台运行：点了之后可以去别的页面，顶栏会显示“AI 运行中”，做完会提示“去看看”。关掉或刷新网页才会中断。

## 能做什么

◇ 表示不需要 AI。

| 页面 | 功能 |
|---|---|
| 起草 | 左栏分三组。**读**：论文库，一篇论文一个页面，点“拆开这篇”得到速览（带页码的笔记）、图表公式、章节结构和每段怎么写、术语、参考文献；◇ 图、表、公式按图注、表题和编号从原页截出（矢量图也能截，表格拆成单元格、跨页的并成一张，公式由 AI 还原成 LaTeX 并和截图对照；没截到的编号会列出来，点一下在原页上框选；可以只拆这一项，不用 AI）；每篇的结果各自保存，点了“用到我的稿子”的那一条才会放进素材、引言、大纲或术语表，两边都标着来源，能撤回；批量检索、◇ 导入 Zotero（BibTeX、RIS、CSL JSON）、对比表、相关工作分组、研究空白。**写我的稿子**：构思（一句话贡献、研究问题卡、检查贡献点能不能被证明）；大纲（参考范文按目标期刊生成到段落、◇ 拖动调整、写进稿件当骨架、证据地图、◇ 篇幅预算）；写作（◇ 写作向导、要点扩成段落、引言五步、讨论清单、卡住时提问、推荐引用）；我的图表（从实验记录起草方法、◇ CSV 转表格并核对结果描述里的数字、图注和子图代码、用话描述公式）；素材（◇ 导入 Word、Markdown、PDF、CSV 和科研工作台里的灵感、实验、数据、会议笔记）。**检查**：草稿体检（把自己的草稿，包括 AI 写的，查出要改的地方、◇ 没被引用或没有标题的图表、.bib 里没有的引用，也能反过来整理成构思、反向大纲、素材和进度，每一块单独点了才放过去）；用词和符号（◇ 符号表、◇ 缩写和术语统一、◇ 中文写作规范）；中英对照；进度（◇ 每节状态看板和分工、◇ 每日字数和专注计时、◇ 快照和退回、◇ 待办和状态同步到科研工作台、◇ 导出 Word）。新建论文：◇ 按模板生成骨架，◇ 不选文件夹也能开始，◇ Markdown 写作再转 LaTeX |
| 稿件 | ◇ 读分文件稿件（`\input`）；◇ 自动读出稿子里的批注和 TODO；◇ 导入科研工作台（Obsidian）里的稿件和文献；◇ 网页内编辑，带 LaTeX 高亮 |
| 返修 | 意见整理成路线图，每条选策略；AI 给“原文 → 改成”，逐条接受；◇ 新旧稿红绿对比；◇ 导出“找到 / 改成”清单；核实“说改了”是否真改了；起草回复信，检查漏答 |
| 论证 | 动笔前逐章提问；多视角提问补提纲；本节目标；反向提纲；论断强度检查和论断账本；◇ 待补清单 |
| 文献 | ◇ 导入 PDF；◇ 核对参考文献是否存在、信息对不对、有没有撤稿、预印本有没有正式版；找缺引用的句子，自动写 `\cite` 并补 `.bib`；核对原文是否支持你的话；跨文献问答带页码；找文献间的矛盾 |
| 审稿 | 多个审稿人分别评审再汇总；按目标期刊和严格度评审；唱反调；只提问不给答案 |
| 语言 | 分类校对；◇ 查空话和 AI 腔；中文草稿转英文段落；标题和摘要备选；句型库；学习你的文风 |
| 投稿 | ◇ 规则体检（缩写、引用、图表、交叉引用、遗留批注）；期刊指南变检查清单；◇ AI 使用记录和披露声明；选期刊；组会幻灯片（可编辑的 .pptx，带讲稿） |

## 怎么防止 AI 乱来

- AI 给的每处修改都先排队，由你决定。接受之后也能退回。
- 每处修改都在本机再查一遍：出现原文没有的数字、`.bib` 里没有的引用、丢了引用或标签、花括号不配对，都会标出来。
- AI 引用的原话要能在稿子或 PDF 里找到，找不到就明确标出，或者直接丢弃。页码也会核对。
- 缺材料时写 `[TO ADD: …]`，不编造。

这些检查拦不住所有错误。用之前请自己读一遍。

## 数据和隐私

- 没有服务器，没有统计代码。稿件、意见、PDF 文字和密钥都存在你自己的浏览器里。
- 用 AI 功能时，相关的稿件和文献段落会发给**你选的 AI 服务商**。
- 核对文献、找文献和选期刊时，标题或关键词会发给 Crossref 和 OpenAlex。
- 清除浏览器数据会把稿件、PDF 和截图一起删掉。到“设置 → 数据和备份”点“备份全部数据”，会下载一个 ZIP；换电脑或数据丢失后点“从备份恢复”读回来。遇到已有的同一份稿件会先问你，默认保留两份，从不覆盖。备份里没有 AI 密钥，也没有加密，请放在安全的地方。
- 有稿件时，应用会向浏览器申请长期保存，避免磁盘空间不足时被自动清理。同一页能看到是否获准、占了多少空间。它挡不住你自己清除浏览器数据，所以还是要备份。

能直接从网页调用的 AI 服务：DeepSeek、OpenAI、Claude、通义千问、硅基流动、Kimi，以及本机的 Ollama 或 LM Studio（要在它们的设置里允许跨域访问）。

## 已知限制

- 直接读写文件夹需要 Edge 或 Chrome。其他浏览器会改成选文件和下载压缩包。
- 新旧稿对比显示在网页里，可以打印成 PDF，但不是 latexdiff 那种排版后的对比稿。
- 导出的 Word 里公式是近似的文字形式，正式投稿请用 LaTeX 编译的 PDF。
- 模板只用 TeX Live 自带的文档类，投稿前请换成期刊官方模板。
- 扫描版 PDF 读不出文字。PDF 里的表格如果本身是图片或画出来的字，只能截图，拿不到单元格；整张表都认不出来时会列在“没截到”里，可以手动框选。格子里的字换了行，会拆成好几行，要自己合并。拆出来的公式 LaTeX 是 AI 照着 PDF 文字层还原的，请对着截图核对；第一次显示公式要联网下载排版组件（KaTeX）。
- 带深度思考的模型（比如 DeepSeek 的推理模型）有时会把输出长度都用在思考上，回答是空的。遇到时到“设置 → AI 接口”把“最长输出”调到 16000 左右。拆论文或草稿体检时某一步没完成，其余部分照常显示，可以只重试那一步。
- Crossref 和 OpenAlex 没收录的文献（不少中文文献、书和会议论文）会显示“没查到”，不代表是假的。
- OpenAlex 不填密钥时每天的免费次数有限。

## 在自己电脑上运行

不需要安装任何东西，也没有构建步骤。在 Windows 上：

```powershell
powershell -ExecutionPolicy Bypass -File tools\serve.ps1
```

然后打开 <http://localhost:8765>。自动测试在 <http://localhost:8765/tests/>。

## 思路来源

功能设计参考了这些项目的公开思路，代码和提示词都是重新写的：[academic-research-skills](https://github.com/Imbad0202/academic-research-skills)、[claude-scholar](https://github.com/Galaxy-Dawn/claude-scholar)、[academic-research-plugin](https://github.com/JeanDiable/academic-research-plugin)、[paper-qa](https://github.com/Future-House/paper-qa)、[STORM](https://github.com/stanford-oval/storm)、[gpt_academic](https://github.com/binary-husky/gpt_academic)、[PaperDebugger](https://arxiv.org/abs/2512.02589)、[Jenni](https://docs.jenni.ai/docs/ai-tools/reviews/)、[Paperpal](https://paperpal.com/manuscript-check)、[Thesify](https://www.thesify.ai/reviewer)、[Writefull](https://blog.writefull.com/the-sentence-palette-just-got-three-times-bigger/)。

读 PDF 用的是 [PDF.js](https://mozilla.github.io/pdf.js/)（Apache-2.0），第一次用时从 CDN 下载固定版本并校验指纹。

---

## English

Go from idea, outline and reading to a first draft, or open a LaTeX manuscript and handle supervisor comments, AI edits, reference checks and pre-submission checks in one place. **The AI only proposes. Nothing goes in until you accept it, and your original files are never touched.**

**Use it online: <https://unclesam-13.github.io/paper_writing/>** (Edge or Chrome recommended)

1. Click “Start a new paper” to begin from a template (or in Markdown), or “Open a manuscript folder”, or try the sample.
2. In Settings → AI service, choose a provider, then add a key and a model. Comparison, rule checks, reference checks and the editor work without AI.
3. Click “Save a new copy” when done, or export a ZIP for Overleaf.

Drafting from scratch: templates, taking a paper apart (someone else’s PDF into a reading card, model structure, a how-to skeleton, a glossary, references, and figures, tables and equations cropped from the page by caption and equation number (tables as editable cells, joined across pages; equations rebuilt as LaTeX beside the crop; numbers that could not be cropped are listed; can run on its own without AI); your own draft, AI-written included, into an idea card, a reverse outline with paragraph roles and evidence, a progress board and structural problems, previewed before anything is added, each item linked to its source, and paragraphs rewritten to an edited point), materials, a one-sentence contribution and problem card, outlines down to paragraphs with an evidence map and length budget, model-paper structure, batch search, Zotero import, reading cards with page-checked quotes, comparison tables, related-work groups, research gaps, points-to-paragraphs, a five-step introduction, a discussion checklist, citation suggestions, method and results from your records and data (numbers checked), captions, equations from words, notation and terminology checks, Chinese writing conventions, bilingual drafting, a section board with owners, daily word counts, snapshots, Obsidian sync and Word export. AI tasks keep running in the background when you switch pages.

Revising: comment roadmap and strategies, sentence-level edits with accept and undo, version comparison, find/replace lists, verification of claimed changes, reply letters, planning interviews, section goals, reverse outlines, a claim ledger, reference and retraction checks, missing citations, claim-to-source comparison, questions across PDFs with page numbers, simulated reviewers, proofreading, style matching, a phrase bank, Chinese notes to English, journal checklists, an AI-use log with a disclosure statement, journal search and editable slides.

Privacy: there is no server and no analytics. Manuscripts, PDF text and your key stay in your browser. Relevant passages go to the AI provider you choose; titles and keywords go to Crossref and OpenAlex when you look up literature.

Backups: clearing browser data deletes everything, so use Settings → Data and backup → Back up everything to download a ZIP of all manuscripts, PDFs and figure crops, and Restore from a backup to read it back. If a manuscript already exists you are asked first; by default both are kept and nothing is overwritten. The ZIP has no AI key and is not encrypted. The same page shows whether the browser agreed to keep the data long term and how much space it uses.

To run it locally, serve this folder with any static web server, for example `tools\serve.ps1` on Windows. There is no build step.
