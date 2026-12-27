# 文献模式第四轮 · 独立样本与修后回归

## 样本怎么选

2026 年 12 月 27 日，在本批论文调试前固定取样规程。以旧 8 篇和合成夹具开发，再对未参与调试的 12 篇英文研究文章做首次测试。按 Crossref 的三组题名查询 grassland grazing、drought grassland、plant species diversity grassland 和四种期刊版式分层。各格按相关度取第一篇符合条件、有可用原版 PDF 的新研究，排除重复、订正、撤稿和非研究性项目。PeerJ 直连受限，用同篇的 PMC 开放副本。10.7717/peerj.9853 是该格第 7 个结果，其余 11 篇均为各自检索结果第 1 条。选样是检索驱动的，包括气候模拟和干旱预测，不能代表所有生态论文。模型预训练数据未知。

| 本地文件 | 第一作者与年份 | 论文 | 本轮下载来源 |
|---|---|---|---|
| BBG.pdf | Groner 等，2018 | [10.5194/bg-15-1947-2018](https://bg.copernicus.org/articles/15/1947/2018/) | [PDF](https://bg.copernicus.org/articles/15/1947/2018/bg-15-1947-2018.pdf) |
| BFR.pdf | Zuo 等，2022 | [10.3389/fpls.2022.870613](https://www.frontiersin.org/journals/plant-science/articles/10.3389/fpls.2022.870613/full) | [PDF](https://www.frontiersin.org/journals/plant-science/articles/10.3389/fpls.2022.870613/pdf) |
| BPJ.pdf | Smith 等，2022 | [10.7717/peerj.13179](https://peerj.com/articles/13179/) | [PDF](https://pmc-oa-opendata.s3.amazonaws.com/PMC8958970.1/PMC8958970.1.pdf) |
| BPL.pdf | Botham 等，2020 | [10.1371/journal.pone.0234437](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0234437) | [PDF](https://journals.plos.org/plosone/article/file?id=10.1371%2Fjournal.pone.0234437&type=printable) |
| DBG.pdf | Orth 等，2020 | [10.5194/bg-17-2647-2020](https://bg.copernicus.org/articles/17/2647/2020/) | [PDF](https://bg.copernicus.org/articles/17/2647/2020/bg-17-2647-2020.pdf) |
| DFR.pdf | Karlowsky 等，2018 | [10.3389/fpls.2018.01593](https://www.frontiersin.org/journals/plant-science/articles/10.3389/fpls.2018.01593/full) | [PDF](https://www.frontiersin.org/journals/plant-science/articles/10.3389/fpls.2018.01593/pdf) |
| DPJ.pdf | Shaukat 等，2020 | [10.7717/peerj.9853](https://peerj.com/articles/9853/) | [PDF](https://pmc-oa-opendata.s3.amazonaws.com/PMC7485508.1/PMC7485508.1.pdf) |
| DPL.pdf | Barros 等，2018 | [10.1371/journal.pone.0206138](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0206138) | [PDF](https://journals.plos.org/plosone/article/file?id=10.1371%2Fjournal.pone.0206138&type=printable) |
| GBG.pdf | Zhong 等，2018 | [10.5194/bg-15-4447-2018](https://bg.copernicus.org/articles/15/4447/2018/) | [PDF](https://bg.copernicus.org/articles/15/4447/2018/bg-15-4447-2018.pdf) |
| GFR.pdf | Wei 等，2022 | [10.3389/fpls.2022.973662](https://www.frontiersin.org/journals/plant-science/articles/10.3389/fpls.2022.973662/full) | [PDF](https://www.frontiersin.org/journals/plant-science/articles/10.3389/fpls.2022.973662/pdf) |
| GPJ.pdf | Tong 等，2024 | [10.7717/peerj.17453](https://peerj.com/articles/17453/) | [PDF](https://pmc-oa-opendata.s3.amazonaws.com/PMC11144397.1/PMC11144397.1.pdf) |
| GPL.pdf | Gennet 等，2017 | [10.1371/journal.pone.0176367](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0176367) | [PDF](https://journals.plos.org/plosone/article/file?id=10.1371%2Fjournal.pone.0176367&type=printable) |

## 首次测试与纠错分开记录

1. 冻结样本、解析与凝练逻辑后用临时文献库导入。按独立页数核对，204 页均有文本，12 条默认首句都能定位到对应页。首测题名 9/12、第一项含首作者姓氏 6/12、出版年 12/12、该文 DOI 10/12、摘要非空 9/12。修订侧栏阅读顺序、上标、跨行 DOI 和摘要边界后，重新导入 5 项均为 12/12。题名统一字符、大小写并忽略标点与空格，摘要仅检有无，未逐字确认所有作者和摘要。
2. 每篇第一张合格数值表按逻辑行、组别、首尾数据核对。首测 10 张中 7 张完整、3 张部分，2 篇无此类表。修后用原始页面单独复核 DFR 第 7 页、BFR 第 4 页及 DBG 第 2 页。分别恢复 18 行共 36 组均值及误差、14 组坐标、6 个变量和跨行来源。DFR 第 9 页的脚注仍可能混入。
3. 在 5 篇定向抽取的首式中，首测 1 个完整、2 个部分、2 个未提取。修后复核 GPJ 第 4 页分母、BBG 第 3 页式 1 的求和项、DPJ 第 7 页分式和根号。DFR 第 5 页已可定位行内计算式，未补造下标。GPL 第 5 页因字形错码及图元丢失仍无可靠公式，BBG 第 3 页式 2、3 以及 DPJ 第 12 页复杂求和仍须读原页。
4. DPL 第 9 页图 3 的红线在曲线模块用单种子追踪，100 个估读点，覆盖 99.24% 横轴像素列。对同图五处人工估读，最大纵轴差约 0.00359。这是同图内部比较，不能替代原数据。该图用独立模块复测，桌面取点流程另用旧图及合成图验证。曲线模块与界面在首测指纹记录后完成最后调整，单列为功能核查。
5. 以上论文从第一次检查起已属已知样本。今后执行下方测试只能当回归。

## 同一句原文，两档模型

通过临时桌面界面依次选择「研究探索 → 证据凝练 → 主要发现 → 每篇取首句」，12 篇各取 1 条，开启逐句请求。用本地 [Qwen3-1.7B-4bit](https://huggingface.co/mlx-community/Qwen3-1.7B-4bit) 和 [Qwen3-8B-4bit](https://huggingface.co/mlx-community/Qwen3-8B-4bit)，MLX-LM 0.32.2，随机种子 2，温度 0，关闭思考，限制 850 tokens。模型未随软件打包。按原文哈希对应，逐条核对两次完整输入一致。成对打乱左右位置，遮蔽模型标签，由同一 AI 助手核对后再揭晓，未作独立专家复核。

| 本机 4 位模型 | A 可用初稿 | B 需要修订 | C 实质错误 | 单条生成中位数 |
|---|---:|---:|---:|---:|
| 1.7B | 3 | 4 | 5 | 1.30 秒 |
| 8B | 5 | 6 | 1 | 3.16 秒 |

A 要求对象、条件、方向、量值单位和不确定性与原句相符。B 是方向基本正确但术语、限定、表达或完整性需修订。C 包括无据新增、方向反转、错组、改变指标和结论或无有效回答。5 条改善、6 条持平、1 条退步。8B 在 GFR 保留模型解释的变异及组别，在 GPL 将本地植物盖度扩大成一般植被盖度，在 GPJ 混淆单个地块与单次。候选句中也有对他人工作的解释或上下文不足的表述。此项只比较选定句的忠实度。

三组各四篇的首次跨篇归纳生成 11 条。出现无依据的地震与蜘蛛基因流机制，说明引用编号本身不足以保证可靠。最终核查规则对这 11 条逐条重放，均要求修订。按原句重跑 8B 得到 6 条差异说明，未再提出跨组机制。部分仅罗列变量或保留英文，不能当作科学结论。另以新版界面重新选句，有 5 篇首句改变。两项均为同批回归。共同指标、方向和限定依赖有限词表，可能漏报或误报。不同论文也可能来自同一数据集，必须回原文核对。

## 离线再验

安装项目已有依赖，完成 `npm run build` 后在独立测试环境下运行。将路径替换为上表 12 份本地文件所在目录。下方回归不向远程模型提交论文，不下载论文或权重。

```sh
DAWN_ECOLOGY_HOLDOUT="/path/to/papers" node_modules/.bin/playwright test \
  -c playwright.perf.config.ts e2e/study-ecology-holdout.perf.ts
```

回归按哈希查找各记录，校验题录、表格、公式、提取句和页码，再把一条证据固定到 IDE 旁，确认编辑器、会话草稿和模型请求计数不变。旧样本另见[第三轮记录](literature-ecology-check.md)。

Word 测试只用临时 DOCX 副本，核对原生引文刷新、书签与正文差异。没有运行 VBA。Zotero 桌面端在临时库通过 RIS 和[本机接口](https://www.zotero.org/support/dev/web_api/v3/local_api)读取旧样本 8 条。未连接个人账号或验证云端写回。
