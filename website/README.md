# DAWN Science 官网与手册

[官方网站](https://jiawang1209.github.io/DAWN-Science/) · [中文使用手册](guide/index.md) · [英文快速开始](guide/quickstart-en.md) · [样地练习](examples/biomass/)

官网和手册按 [VERSION](VERSION) 中指定的桌面版本编写，可以在发布前预览。网站独立构建，只需要 Node.js 22.22.2 或兼容的较新版本及 npm。阅读网站无需启动 Electron，也不需要模型密钥。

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
- 截图放在 `assets/`，使用隔离的演示项目和合成数据。检查项目名、用户名、会话文本、终端路径和凭据。新增文件需显式列入 `scripts/build.mjs`。
- 更新版本时，核对 `workbench.png`、`workbench-dark.png`、`reader.png`、`plot.png` 右下角的版本号。版本号属于截图内容，修改 `VERSION` 后还需要用对应版本的桌面应用重新截图。
- 官网示例使用 [两组模拟样地数据](examples/biomass/)。改动数据时同步修订教学简报、参考表、示例算式、正文和首页交互。使用练习目录的副本运行参考脚本。
- 模板放在 `src/`，站内路径相对于当前页面。`npm --prefix website run build` 会重建 `website/dist/`。不要在生成目录里手改内容。
- 准备新版文档时，将 `website/VERSION` 写成不带 `v` 的版本号，同步更新根目录中英文 README 标题、手册目录、快速开始和常见问题。运行 `npm --prefix website test` 核对版本。桌面端的 `release:tag` 命令只更新应用清单与锁文件、提交并打标签，不改动文档版本。
- 发布前核对平台、签名、模型配置与团队执行限制。下载按钮始终指向正式发行页。

## 用现有 GitHub 仓库发布

1. 在确认内容可以公开后，将网站源文件及 [工作流](../.github/workflows/pages.yml) 合入并推送到 `main`。
2. 在仓库的 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。检查 `github-pages` 环境的部署规则，限制为 `main`。
3. 在 **Actions → DAWN Science Pages → Run workflow** 选择 `main` 并手动运行。检查通过后，工作流只上传 `website/dist/`。拉取请求只运行检查，不会发布。桌面应用的发布工作流独立运行。
4. 发布后，打开[官网](https://jiawang1209.github.io/DAWN-Science/)核验首页、手册搜索、下载链接及练习包。如果变更域名或项目路径，同步更新中英文 README 导航及 `src/frame.mjs` 中的站点地址。

之后更新时重复手动发布步骤。需要回退时，在 `main` 恢复上一版站点源文件并重新执行工作流。

[GitHub Pages 项目网站](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) · [自定义发布工作流](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
