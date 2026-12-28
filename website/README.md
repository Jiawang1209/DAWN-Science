# DAWN Science 官网与手册

[官方网站](https://jiawang1209.github.io/DAWN-Science/) · [中文使用手册](guide/index.md) · [英文快速开始](guide/quickstart-en.md) · [R 网络分析](guide/network.md) · [Python 多模型筛选](guide/iris.md) · [样地练习](examples/biomass/)

官网和手册按 [VERSION](VERSION) 中指定的桌面版本编写，可以在发布前预览。网站独立构建，只需要 Node.js 22.22.2 或兼容的较新版本及 npm。阅读网站无需启动 Electron，也不需要模型密钥。

[文献库与深度解析](guide/literature.md)使用[样地练习包](examples/biomass/)中的教学简报、两份 CSV 和 11 条模拟题录。先运行 `compare.py`，对照原文改图，再用 `figure1.py` 核对 6 个观测点和两条均值线。

首页的「文献模式」展示 `literature.png` 中的预设问答和原文定位。「对照论文，画自己的图」依次使用 `library.png`、`literature-methods.png`、`literature-revision.png` 和 `literature-project.png`，分别展示建库、核对方法、对照已有脚本和实际运行结果。更新时用同一版应用重拍，检查题录、图注、脚本文件名和图上的样方数是否与练习包一致。

## 在本机预览

在仓库根目录运行以下命令。

```sh
npm --prefix website ci --ignore-scripts
npm --prefix website test
npm --prefix website run preview
```

浏览器打开 `http://127.0.0.1:4173/DAWN-Science/`。预览服务只监听本机，按 Ctrl+C 退出。需要换端口时设置 `PORT`。直接打开构建后的 `website/dist/index.html` 也可以离线阅读、搜索和下载练习包。外部发行页和代码仓库需要联网。

浏览器回归测试复用仓库根目录的 Playwright。开发环境已在根目录安装依赖后，运行以下命令。

```sh
npx playwright install chromium
npm --prefix website run test:browser
```

## 更新内容

- 修改 `guide/` 中的 Markdown。新增中文章节时，在 [目录](guide/index.md) 的分组中加入相对链接，并在 `src/icons.mjs` 添加同名导航图标。网站导航、上一篇与下一篇、章节搜索索引据此生成。
- 截图放在 `assets/`，使用隔离的演示项目和模拟数据或软件包自带的数据。检查项目名、用户名、会话文本、终端路径和凭据。新增文件需显式列入 `scripts/build.mjs`。
- 更新版本时，核对 `workbench.png`、`workbench-dark.png`、`reader.png`、`plot.png`、`r-network.png`、`python-ml.png`、`python-ide.png`、`r-fit-ide.png` 和 `python-pca-ide.png` 右下角的版本号。版本号属于截图内容，修改 `VERSION` 后还需要用对应版本的桌面应用重新截图。
- 首屏的「R 脚本」和「Python 脚本」展示网络分析与模型筛选的实机截图。「科研实例」展示[线性拟合](examples/fit/)和 [PCA 降维](examples/pca/)的结果图。运行 `fit.R` 后用 `ggsave("r-fit.png", p, width = 6, height = 4.2, dpi = 240, bg = "white")` 导出。在 `pca.py` 的 `plt.show()` 前用 `fig.savefig("python-pca.png", dpi=240, facecolor="white")` 导出。核对后放入 `assets/`。
- [R 网络分析](examples/network/)和 [Python 多模型筛选](examples/iris/)分别使用 ggNetView 和 scikit-learn 自带的数据。在空目录解压网站生成的练习包，用独立内核运行，核对输出、图、手册和首页案例。脚本或依赖变化后重新核对结果。生成网站本身无需安装 R 或 Python。
- 重建网络布局对照图时，运行 `network.R` 后用 `ggsave("network-gephi.png", p, width = 5, height = 4.5, dpi = 95, bg = "white")` 输出图像。仅将 `layout_module` 改为 `"adjacent"`，重跑绘图部分，按相同参数输出 `network-adjacent.png`。核对后放入 `assets/`。
- [样地练习](examples/biomass/)使用两组模拟数据。改动数据时同步修订教学简报、参考表、示例算式、正文和首页交互。使用练习目录的副本运行参考脚本。
- 模板放在 `src/`，站内路径相对于当前页面。`npm --prefix website run build` 会重建 `website/dist/`。不要在生成目录里手改内容。
- 准备新版文档时，将 `website/VERSION` 写成不带 `v` 的版本号，同步更新根目录中英文 README 标题、手册目录、快速开始和常见问题。运行 `npm --prefix website test` 核对版本。桌面端的 `release:tag` 命令只更新应用清单与锁文件、提交并打标签，不改动文档版本。
- 发布前核对平台、签名、模型配置与团队执行限制。下载按钮始终指向正式发行页。

## 用现有 GitHub 仓库发布

1. 首次配置时，在仓库的 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。检查 `github-pages` 环境的部署规则，限制为 `main`。
2. 将网站源文件及[工作流](../.github/workflows/pages.yml)合入 `main`。之后每次推送到远端 `main` 都会自动触发 **DAWN Science Pages**。工作流安装网站依赖、构建并检查静态文件，确认提交仍是远端 `main` 的最新版本后，发布 `website/dist/`。
3. 连续推送或单独重跑发布任务时，工作流会在部署前核对远端 `main`，跳过已被新提交取代的版本。涉及网站的拉取请求只做检查。更新网站无需升版、打标签或重新打包桌面应用。
4. 发布后，打开[官网](https://jiawang1209.github.io/DAWN-Science/)核验首页、手册搜索、下载链接及练习包。如果变更域名或项目路径，同步更新中英文 README 导航及 `src/frame.mjs` 中的站点地址。

需要手动重试时，在 **Actions → DAWN Science Pages → Run workflow** 选择 `main`。需要回退时，在 `main` 恢复上一版站点源文件并推送。

[GitHub Pages 项目网站](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) · [自定义发布工作流](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
