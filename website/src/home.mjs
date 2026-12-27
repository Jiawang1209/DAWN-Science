import { icon } from "./icons.mjs";
import { escape, releases, repo } from "./frame.mjs";

const examples = [
  {
    id: "fit",
    script: "fit.R",
    language: "r",
    file: "r-fit",
    desc: "31 株黑樱桃树的直径与材积散点图，标出拟合方程、R² 和均值的 95% 置信带",
    link: "线性拟合教程",
    tool: "R　/　ggplot2",
    title: "在线性拟合图上标注公式和 R²",
    question: "用 31 株黑樱桃树的数据，估算树干直径与材积的关系。",
  },
  {
    id: "pca",
    script: "pca.py",
    language: "python",
    file: "python-pca",
    desc: "葡萄酒样本的 PCA 得分图，每个类别有一条同色的 95% 数据椭圆",
    link: "PCA 降维教程",
    tool: "Python　/　scikit-learn",
    title: "用 PCA 把 13 项指标投影到二维",
    question: "给三类葡萄酒样本分别画出 95% 数据椭圆，比较各组的分布。",
  },
];
const screens = [
  ["workbench", "工作台", "项目、会话和土壤 pH 结果图", "workbench", "认识工作台"],
  ["r-network", "R 脚本", "在 R 编辑器里用 ggNetView 构建微生物关联网络", "network", "网络分析教程"],
  ["python-ml", "Python 脚本", "在 Python IDE 中用五折交叉验证筛选 15 个鸢尾花分类模型", "iris", "多模型筛选教程"],
  ["reader", "PDF 阅读器", "选中方法原文，带着页码核对结论", "reading", "练习核对引文"],
  ["workbench-dark", "深色模式", "深色工作台中的图表预览", "results", "追溯分析结果"],
];
const steps = [
  ["team", "并行执行", "批准分工后，两个分支分别核查样地数据。随后，Python 处理 A 组，R 处理 B 组。"],
  ["repair", "退回返工", "A 组把缺测样方计入分母，Reviewer 要求修订。B 组已通过，保留结果。"],
  ["delivery", "复审交付", "Reviewer 复查 A 组脚本和结果。两组通过后，交付摘要自动回到主会话。"],
];
const shot = (file, desc) =>
  `<a class="zoom frame" href="assets/${file}.png"><img src="assets/${file}.png" alt="${desc}"><span>${icon("expand")}</span></a>`;
const switcher = (items, aria) =>
  `<div class="switch" role="group" aria-label="${aria}">${items.map(([file, title, desc], i) => `<button data-image="${file}" data-caption="${desc}" aria-pressed="${i === 0}">${title}</button>`).join("")}</div>`;
const next = (url, label) => `<a class="more" href="guide/${url}.html">${label} ${icon("arrow")}</a>`;
const paths = [
  ["reading", "读文献，核对引文", "把 PDF 选文、页码和图表一起带进对话，随时回到原页。"],
  ["ide", "改脚本，运行选区", "对照代码和输出，继续在笔记本里检查变量。"],
  ["remote", "就地分析远端数据", "打开 SSH 项目，使用服务器上的解释器和文件。"],
  ["results", "追溯结果的来源", "查看执行记录，保留脚本和已核对的文件版本。"],
];
function example({ id, file, desc, link, tool, title, question, script, language }, read) {
  const lines = read(`examples/${id}/${script}`).trimEnd().split(/\r?\n/);
  const source = lines.map((line, i) =>
    `<span data-line="${i + 1}"${line.trimStart().startsWith("#") ? ' class="comment"' : ""}>${escape(line)}</span>`,
  ).join("\n");
  return `<figure>
    <figcaption><div class="kicker">${tool}</div>
      <h3>${title}</h3><p>${question}</p>
    </figcaption>
    ${shot(file, desc)}
    <details class="case-code">
      <summary>${icon("ide")}查看完整代码<span>${script} · ${lines.length} 行</span>${icon("down")}</summary>
      <pre><code class="language-${language}" tabindex="0" aria-label="${script}">${source}</code></pre>
    </details>
    <div class="buttons">${next(id, link)}
      <a href="examples/${id}.zip" download aria-label="下载练习包 · ${title}">${icon("download")}下载练习包</a>
    </div>
  </figure>`;
}
const os = [
  ["macOS", "下载 .dmg。Apple 芯片选 arm64，Intel 处理器选 x64。此版本使用临时签名，未经 Apple 公证。"],
  ["Windows", "x64 系统可选择 .exe 安装版或 portable 便携版。此版本未签名，便携版需手动更新。"],
  ["Linux", "按处理器选择 x64 或 arm64，再按发行版选择 .AppImage 或 .deb。使用 .deb 时需手动更新。"],
];
function contours() {
  const lines = Array.from(
    { length: 25 },
    (_, i) =>
      `<path d="M${134 + i * 22} -32 C${635 + i * 17} ${98 + i * 8},${263 + i * 12} ${375 + i * 8},${792 + i * 26} 740"/>`,
  );
  return `<svg aria-hidden="true" class="topo" viewBox="0 0 1240 660" preserveAspectRatio="none">${lines.join("")}</svg>`;
}
export function home(version, read) {
  return `<main id="main">
 <section class="hero" id="workbench">
 ${contours()}
 <div class="wrap">
 <div class="intro">
 <a class="version" href="${releases}"><span>v${version}</span> 开源科研工作台 ${icon("external")}</a>
 <h1>从一张数据表，<br><span>到可复查的分析。</span></h1>
 <p>在同一个项目里读论文、写代码、运行 R 和 Python。<br class="desktop-break">让 AI 协助分析，随时核对图表背后的脚本与数据。</p>
 <div class="buttons"><a class="btn" href="#download">${icon("download")}下载 DAWN Science</a>
 <a class="btn light" href="guide/start.html">快速开始 ${icon("arrow")}</a></div>
 <small>macOS <b>·</b> Windows <b>·</b> Linux</small>
 </div>
 <figure data-gallery>
 ${shot(screens[0][0], screens[0][2])}
 <figcaption>${switcher(screens, "查看工作台实机界面")}
 ${screens.map(([file, , , page, label], i) => `<span data-for-image="${file}"${i ? " hidden" : ""}>${next(page, label)}</span>`).join("")}</figcaption>
 </figure>
 </div></section>
 <section class="wrap paths">
 <div class="section-title"><h2>在工作台里做研究</h2>${next("index", "查看使用手册")}</div>
 <div class="route-list">${paths.map(([id, title, desc]) => `<a href="guide/${id}.html" class="route"><i>${icon(id)}</i><div><h3>${title}</h3><p>${desc}</p></div>${icon("arrow")}</a>`).join("")}</div>
 </section>
 <section id="team" class="tint">
 <div class="wrap split">
 <div class="story"><div class="kicker">团队协作</div>
 <h2>分开执行，逐项复审</h2>
 <p>在会话中批准分工，打开「团队」坞，看每个分支交了什么、哪里需要返工。</p>
 <dl>
 <dt>Planner</dt><dd>读懂任务，拆分一到两条分支</dd>
 <dt>Orchestrator</dt><dd>调度任务，汇总通过审阅的结果</dd>
 <dt>Worker</dt><dd>核查数据，执行分析或修订脚本</dd>
 <dt>Reviewer</dt><dd>独立核对，退回问题并复审</dd>
 </dl>
 ${next("team", "了解分工与模型设置")}
 <small>四个角色可共享会话模型，也可单独配置。<br>当前隔离执行代码需要 macOS 进程沙箱。</small>
 </div>
 <figure data-gallery>
 ${switcher(steps, "查看同一任务的三个阶段")}
 ${shot(steps[0][0], steps[0][2])}
 <figcaption aria-live="polite"><p data-note>${steps[0][2]}</p>实机流程演示 · 模拟模型与样地数据</figcaption>
 </figure>
 </div></section>
 <section class="wrap" id="example">
 <div class="section-title"><h2>科研实例</h2>${next("ide", "编辑器指南")}</div>
 <div class="examples">${examples.map((item) => example(item, read)).join("")}</div>
 <div class="split" id="biomass">
 <div class="story">
 <div class="kicker">基础练习　/　样地生物量</div>
 <h2>缺测的样方，算不算？</h2>
 <p>两组样地各有一个缺测值 NA。把它当成零，算出的均值会低多少？切换分母，看两组结果如何变化。</p>
 <p>下载模拟数据，用 Python 和 R 各跑一组。再对照参考脚本，检查样方数、单位与均值。</p>
 <div class="buttons"><a class="btn light" href="examples/biomass.zip" download>${icon("download")}下载练习包</a>${next("biomass", "跟着教程做")}</div>
 </div>
 <div class="experiment">
 <div class="measure"><b>平均生物量</b><span>g/m²</span></div>
 <div class="switch" role="group" aria-label="选择均值的分母">
 <button data-denominator="valid" aria-pressed="true">按有效样方数</button><button data-denominator="all" aria-pressed="false">按全部行数</button></div>
 <div aria-live="polite">
 ${[
   ["A", "10,20,NA", 30, 2],
   ["B", "12,14,NA,28,30", 84, 4],
 ]
   .map(
     ([g, values, sum, n]) => `<div class="series" data-observations="${values}">
 <div class="measure"><b>${g} 组</b><code>${values.split(",").join("　")}</code><strong>${sum / n}</strong></div>
 <div class="track"><div style="width:${(sum / n / 30) * 100}%"></div></div>
 <small>${sum} ÷ ${n} = ${sum / n} g/m²</small></div>`,
   )
   .join("")}
 <p id="explanation">两组均排除 NA，分别有 2 个和 4 个有效样方。实测零值仍应计入。</p></div>
 </div></div></section>
 <section id="download">
 <div class="wrap split">
 <div><div class="kicker">桌面版　/　v${version}</div><h2>开始你的研究项目</h2><p>桌面版无需安装 Node.js。请在发行页核对版本、系统与签名说明，选择对应的安装包。</p>
 <div class="buttons"><a class="btn" href="${releases}">前往 GitHub 下载 ${icon("external")}</a><a class="more" href="guide/start.html">安装指南 ${icon("arrow")}</a></div></div>
 <div class="systems"><div class="switch" role="group" aria-label="选择系统">${os.map(([name], i) => `<button data-os="${i}" aria-pressed="${i === 0}">${name}</button>`).join("")}</div>
 ${os.map(([, desc], i) => `<p data-system="${i}">${desc}</p>`).join("")}
 <a href="${repo}">查看项目源码 ${icon("external")}</a></div>
 </div></section></main>`;
}
