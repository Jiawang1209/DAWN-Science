<div align="center">

<img src="packaging/icon.png" alt="DAWN Science — R + Python" width="128" height="128">

# DAWN Science

**Data Agent Workbench with Notebooks — for science.**

An open-source, local-first AI workbench where multiple agents collaborate with you on R and Python data science.

[Download](#install) · [Run from source](#run-from-source) · [Docs](#documentation) · [中文](#中文)

</div>

---

## What it is

An **open-source, local-first desktop environment for research work**. Work with an AI agent through a conversation or a full-page terminal. The model runs Python / R in a **persistent kernel** — variables remain across executions while that conversation’s kernel is running — and you can keep typing into the same kernel from a notebook pane, with your cells recorded in the conversation. A project is a folder; a server becomes a remote workspace over SSH, without installing a DAWN service. Remote Python/R execution uses the interpreters and kernel packages configured on that server.

**The idea:**

```
question  →  plan  →  call tools  →  run  →  traceable result
```

The goal is to make the result **inspectable: what ran, which files it used, and what was actually checked**.

**Domains:** data science · ecology · environmental science · bioinformatics

<!-- TODO: real screenshot at docs/screenshot.png -->

---

## The name

| | |
|---|---|
| **D** | **Data** |
| **A** | **Agent** |
| **W** | **Workbench** |
| **N** | **Notebook** |

*Data* (inside the acronym) + *Science* (the product name) spell **data science**; *Science* also covers ecology, environmental science and bioinformatics.

---

## Install

Download from [Releases](https://github.com/Jiawang1209/DAWN-Science/releases). **This is an early build (0.0.x): macOS uses ad-hoc signing without Developer ID notarization, and Windows installers are not Authenticode-signed**, so the first launch takes one extra click:

| Platform | Install | First launch |
|---|---|---|
| macOS | Open the `.dmg`, drag to Applications | Right-click → Open. On macOS 15+, also go to *System Settings → Privacy & Security* and click *Open Anyway* |
| Windows | Run `…-setup.exe`, or just run `…-portable.exe` | SmartScreen: *More info → Run anyway*. **Windows builds are not yet verified on a real machine** — please report what breaks |
| Linux | `chmod +x *.AppImage && ./DAWN-Science-*.AppImage`, or `sudo dpkg -i *.deb` | AppImage needs `sudo apt install libfuse2` |

**First launch** walks through four compact, centered cards with the workbench blurred behind them: meet DAWN Science, explore its features, connect an AI model, and optionally connect R/Python interpreters. Choose 中文 or English in the guide; that preference also applies in the workbench. DeepSeek is selected initially. Switching providers fills in their default API URL; you can edit the URL and key, or use a custom service; catalog URLs and common endpoint paths help identify the connection. You can specify a model ID and protocol for custom services, test connectivity before saving, and see validation errors on the same page. Local environment setup is optional. The compact overview lists R and Python first, followed by uv, pixi, Conda/Mamba, Node/npm and Git. Click a path to choose a detected environment in a small popover, browse for an executable, or paste its full path; existing choices survive detection. Detailed R/Python selection remains available in Settings → Kernel. Saved optional tools apply to AI local commands and newly opened local terminals; they do not replace the bundled app runtime or built-in Git operations.

**The app itself does not need Node.js.** External tools are only needed for the features that use them, and the UI says so when one is missing:

| To do this | You need |
|---|---|
| Notebook / run Python | Python 3 + `pip install ipykernel` |
| R kernel | R + `IRkernel` |
| Git facts about a project | git |
| Remote workspace | SSH access; Python/R execution also needs the corresponding interpreter and `ipykernel` / `IRkernel` on the server. No DAWN service is installed |
| Hand work to Claude Code / Codex | The respective CLI installed locally (nice-to-have; chat works without it) |

---

## Choose how to work

After the first-run guide, DAWN opens its homepage. **Conversation mode** is the default; choose either mode to enter its workspace:

| Entry | What opens |
|---|---|
| **Conversation mode** | The graphical conversation workspace, with messages, tool activity, notebooks and results |
| **Terminal mode** | A full-page terminal with project navigation on the left; select a project to work in its directory |

The homepage also offers **New chat · Open project · New project · Open workbench**. *Open workbench* keeps your current selection and lets you choose a project inside the workspace, including registered projects with no conversations yet. Opening the workbench alone does not create a task. *New chat* starts an unassigned conversation; a task is created when you send the first message.

**New task** in the sidebar and **New project** on the homepage both let you choose a local or server project. For a server task, select or create a folder before starting, or leave the folder blank to use your home directory. For a new server project, DAWN creates a named folder under the selected parent, which defaults to your home directory. Running `cd` changes the working directory while keeping the selected project root.

Expand a server to see its project folders, even when disconnected. Click **+** next to a folder to start a conversation there. Conversations with no selected project stay directly under the server. Use the conversation menu to assign them to a project without changing their working directory. Removing a project from DAWN keeps its files and conversations.

To change the host, port or account of a server with saved sessions, add a separate connection. For a server without sessions, disconnect before changing these fields.

Inside the terminal, **Normal mode** accepts Shell commands; **DAWN mode** accepts natural-language requests through the configured AI model. You can also type `dawn` to enter the Agent and `/exit` to return to the Shell. *Return to conversation* opens the corresponding Agent conversation so you can continue in the graphical interface. See [terminal and CLI usage](docs/CLI.md).

**Start with a server shell.** In Terminal mode, choose **SSH** in the toolbar or run `dawn ssh [server name]` in the local shell. Select a saved server or add one. DAWN opens a new SSH tab without creating an AI task. Change directories there, then click **DAWN mode** or type `dawn` at the idle prompt to start a conversation on that server. Use `/exit` to return to the same shell. In DAWN mode, `/servers` and `/ssh [server name]` open the server picker.

Opening a terminal from an existing remote API conversation still shares that conversation. Typing plain `ssh` in a local shell does not change where DAWN tools run.

---

## Features

| | |
|---|---|
| **Conversation & terminal modes** | Two homepage entries into the workbench; use graphical conversations or a full-page terminal, with project navigation and a shared return path to Agent conversations |
| **Kernel in the conversation** | The model calls `run_code`; you watch every cell stream by in the dock's *Notebook* pane, type into the same kernel yourself, and your cells land in the conversation |
| **Persistent kernels** | Variables remain across cells and view switches while the kernel is running. Stopping the conversation/kernel or quitting DAWN ends local kernel memory |
| **Remote workspaces** | SSH files, terminals, transfers and configured Python/R kernels, without a DAWN service on the server |
| **File toolbar** | Hover over icons for labels. Create a folder in the current directory, or preview and add missing analysis folders at the selected local or remote project root. Upload is available over SSH. The report button explains when a local native API project needs recorded analysis steps. |
| **Project information** | Hover over a sidebar project or choose *Project information* from its menu to see the directory, conversation count and five recent conversations; select one to open it |
| **Right dock** | Files (local / remote), transfers, notebook, generated artifacts, web preview, watching the agent's browser |
| **`@` references** | `@` a workspace file in the input box — path and type are passed, not contents |
| **Multi-agent** | Bundled sub-agents, reusable Bots, resumable team members and dependency-aware tasks; review a proposed arrangement before approving execution |
| **Research workflows** | Versioned recipes for tabular ecology and figure reproduction; check → analyze → independent review, with input versions, executable acceptance checks and explicit blocked/revision states |
| **Professional Bots** | Manage reusable native/API assistants in the Bot dock, chat privately within a workspace, dispatch with `/`, discuss in one shared chat with individual avatars and bubbles, follow up with peers, hand off work and accept user intervention, or let the main conversation form a team and collect verified scripts, notes and figures with inline previews |
| **Three permission levels** | Allow all / ask / block, plus a hard-deny list |
| **Skills & plugins** | Skills with three-level toggles, local import and [public GitHub discovery / pinned installation](docs/skills.md); Office (Word/Excel/PowerPoint/PDF), browser and long-term memory (three-track confirmation) plugins |
| **Remote assistant** | WeChat / Feishu channels — scan a QR code, keep asking from your phone |
| **Scheduled tasks** | At the set time, open a fresh session and run the task description |
| **Artifacts & evidence** | Generated-file previews plus task/tool evidence, input/output fingerprints, acceptance details and retained historical copies where available |
| **File rewind** | Preview and restore tracked workspace file changes from a conversation turn; raw data and approved plans are excluded, and files outside retention limits are reported |
| **Scientific sources** | Optional OpenAlex, Crossref, GEO, SRA and UniProt plugins for literature/data lookup and saving records actually returned by those sources |
| **App updates** | Check for releases in Settings → About; supported packaged installations can download, install and restart. Portable Windows and Linux deb installations use manual updates |
| **Any provider** | Through `pi`'s provider layer; or switch to a locally installed Claude Code / Codex (ACP) |
| **Appearance** | Light / dark, one-click accent color, Chinese / English UI |

---

## Persistent goals and independent review

Both ordinary requests and `/goal` can show a checklist above the composer. For a clear sequence of tasks or a broad new goal, DAWN asks the model to give each independently verifiable stage a short title. The model can refine the list as it learns more. Tool discovery and execution become available on the next request after the initial list. A simple lookup or a single operation can proceed directly. You do not need to specify whether to use a checklist.

If a choice would materially change the outcome, the model can first ask up to three questions on the existing clarification card. You can select an option or enter your own answer. For a multi-step request, DAWN waits for your response before planning the work. If you cancel or skip every question in this opening step, the current turn stops and an active goal waits for you to resume it. A skipped answer grants no permission.

During checklist planning in the desktop app, each question has its own 60-second countdown. Typing, selecting an option, or clicking the stopwatch pauses that question. Collapsing the card or switching conversations keeps the timer running. Pausing, editing or clearing an active goal stops automatic answers for its current set of questions.

Each timeout can trigger one additional call to the current model. DAWN asks for a reversible default based on your request and earlier answers. Revising an answer discards later model defaults that used it and keeps your other answers. The transcript identifies model answers. They grant no permissions. If you ask DAWN to wait or a safe, valid answer is unavailable, DAWN waits for you. Planning continues once the entire set is resolved.

For a multi-step request, a short status appears if planning takes more than 0.6 seconds. It disappears while you answer, then indicates when DAWN is using your answers. Only the model's completed checklist creates task rows. The model is asked to respect your stated quantities and units, clarify decisions that change the result, and handle reversible details directly.

When the scope is unclear, DAWN lets the model investigate. If an ordinary task still has no checklist after two successful operations or the first file edit, whichever comes first, DAWN asks the model to reassess. Resuming a goal keeps its existing steps.

In a native API main conversation, ask DAWN to deliver a multi-step result in plain language. After a project review, try “Apply the fixes in order, add regression tests and deliver once verified.” The model decides whether to create a persistent goal from the request and context. To start one explicitly, type `/goal` followed by the objective. A checklist alone does not start automatic continuation.

While a regular turn is running, press **Enter** to queue `/goal` for a new turn. To stop the current step and start the goal immediately, press **Cmd/Ctrl+Enter** or choose **Redirect** on the queued message. You can take the goal back before it starts. Messages queued behind the goal wait until it finishes, pauses, gets blocked or is cleared. If you already have an unfinished goal, edit or clear it first.

1. **Plan.** DAWN reminds the model to update stale progress after a file edit or several tool results. Only the model marks a step complete. Updates may arrive in batches. Completed steps stay visible when the model sends a repair-only list. The goal bar lets you pause, edit, resume or clear the objective.
2. **Review.** Before accepting a completion request, DAWN asks the current session model for a separate, tool-free review. When file editing tools change multiple identified non-test files, an additional first check looks for counterexamples in the implementation and available specifications before seeing the completion claim or test logs. The final review checks proposed examples and the completion claim against bounded tool records. Up to eight examples stay with the goal across automatic repair rounds, even if the review groups them into fewer follow-up items. Each needs a separate quotation from fresh verification output. Test names and aggregate pass counts alone do not establish coverage. The agent should reproduce each case against the requirements before changing the work. For changes made with file editing tools, a passing review must cite successful checks or reads after the last change. A malformed review response gets one format retry. Reviews cost additional tokens. The reviewer cannot open files, run tests or inspect image pixels.
3. **Revise.** The task list shows a short title for each gap. The original conversation receives the details. DAWN automatically continues when idle, verifies the changes and requests review again. A goal can pass on the first attempt. After three unsuccessful repair rounds, a missing prerequisite or a failed review request, automatic execution stops for your attention.

Pausing a goal keeps its checklist and independent review examples separate from later chats. Resuming the same goal restores them, including after a restart. Editing the objective starts a fresh checklist on resume. Only a completed goal triggers a completion notification. A blocked goal uses the error notification setting.

| Work | Examples of evidence to request |
|---|---|
| Code | Reproduce a defect, check the patch and run regression tests including failure paths. |
| Scientific data | Reconcile record counts, versions, units, missing values and aggregates with the source. |
| Figures | Compare plotted values, axes and units to the table. Check rendering and export dimensions. |
| Reports | Match statements and numbers to sources and check the requested sections and output format. |

If the project has an acceptance script, name it in the request. For example, `/goal Fix the import issues. Run python3 -m unittest discover and python3 verify.py. Keep the input and both test suites unchanged.` Use commands appropriate to your project. Only the execution session runs them, subject to the existing permission settings.

A failed local inspection command can be corrected without losing the option to start a goal in the same user turn. A premature or malformed completion request can be corrected in place. Keep edits and test runs separate. If a script ends with a recognized failing test command, rerunning that exact test in the same directory can clear the failure without repeating earlier edits. For a standalone Python script passed via a quoted here-document, a syntax error can also be reconciled by a successful correction in the same directory, with the same interpreter and all unaffected lines retained in order. A failed assertion does not qualify. Three consecutive rejected submissions within a round stop automatic retries. This limit is separate from the repair limit and does not cap the number of tasks. Permission denials still stop execution.

A review covers the evidence available to the model. Inspect critical outputs yourself. Pausing or clearing a goal stops future rounds and does not undo completed work. Restored goals require manual resumption.

---

## Four pillars

### D · Data

Persistent Python and R kernels (variables kept across cells and view switches until the kernel stops; interruptible) · database connections and schema browsing · standardized artifact schemas (tables carry structure, charts carry data source and metric meaning, models carry hyper-parameters and evaluation metrics).

### A · Agent

An agent that plans, calls tools, executes and reports — not just chats. By default a local agent loop drives any API endpoint (DeepSeek / Kimi / Qwen …); it can also hand off to a locally installed Claude Code or Codex. MCP tool gateway · progressive skill loading · **optional multi-agent orchestration**. [MCP results, cancellation and recovery](docs/mcp.md).

### W · Workbench

A project is bound to a folder; configuration, knowledge and kernels hang off the project · local / WSL / SSH / GPU runtimes · run management for long jobs (pre-flight checks, heartbeats, bounded logs, environment snapshots).

**Key structure: the conversation and notebook share a live kernel.** Switching views keeps its variables available. Stopping the conversation/kernel or quitting DAWN closes local kernels; save scripts and outputs to reproduce the analysis after restarting.

### N · Notebook

Conversation, notebook and side-by-side view are **three projections of one append-only entry sequence, not three implementations**. `code_cell` is a first-class citizen: re-runnable, editable, exportable to `.ipynb`, and cells written by a human are structurally identical to cells written by the agent.

---

## Core claim: traceability

Two kinds of information are **modeled separately**:

| Layer | Content | Trust |
|---|---|---|
| **Agent claims** | what the agent says it did | to be verified |
| **Repo facts** | git diff, test exit codes, lint / build results | authoritative |

**State advances only when both agree**; a claim alone is never enough:

```
agent says "implemented", tests fail            → cannot enter DONE
agent says "reviewed", no review artifact       → cannot hand off
agent says "mergeable", diff ≠ plan             → back to REWORKING
```

---

## Status

**Early release (0.0.x), with interfaces still changing.** This README describes the current source checkout; an installed release may not include every change yet. Application updates and task evidence/version checks are implemented. Developer ID signing/notarization and Windows Authenticode signing remain unfinished.

| | |
|---|---|
| Validation | Vitest node/UI/kernel groups; Electron, real-kernel, visual and streaming-performance checks. See the dated [project audit](docs/validation/project-audit-20261112/README.md), [project information validation](docs/validation/project-info-20261113/README.md) and [homepage/terminal validation](docs/reviews/2026-12-01-home-workspace-modes-verification.md) for actual results and limits |
| Platforms | Packaging targets macOS, Windows and Linux. Recent validation is primarily on macOS; packaging success does not establish Windows/Linux real-machine compatibility |
| Research evidence | Frozen task contracts, file fingerprints, host acceptance and independent review support inspection. A passed check is limited to its configured rules and does not certify scientific correctness |
| Real-model evaluation | A [bounded single-/multi-agent comparison](docs/validation/research-budget-300-20261108/README.md) completed both delivery paths on one synthetic task; it does not establish general quality, cost or speed gains |
| History | [Development history](docs/DEVELOPMENT_HISTORY.md) and [review records](docs/reviews/) document individual changes and verification |

---

## Run from source

Node.js 22.22.2+ (22.x), 24.15.0+ (24.x), or 26+.

```bash
git clone https://github.com/Jiawang1209/DAWN-Science.git
cd DAWN-Science
npm ci
cp .env.example .env        # add your API key (or do it in the first-run wizard)
npm run app                 # build and launch
```

Development:

```bash
npm run dev:mock            # real pipeline + fake model, isolated dir, never touches real credentials
npm test                    # unit + integration
npm run test:e2e            # build, then Playwright against the real build
npm run test:e2e:kernel     # kernel group in its own worker (requires an existing build)
npm run dist                # package for the current platform → release/
```

Command-line Agent (source build):

```bash
npm run build:cli
./bin/dawn --help
# Set DAWN_CONFIG and your provider's API key environment variable, then:
./bin/dawn
```

Normal is your existing Shell; `dawn` enters Agent, `/exit` returns. In DAWN's built-in terminal, the Agent reuses the desktop runtime, configured models and credential store. Standalone CLI mode uses its own data directory and environment credentials; conversation-history selection/resume requires a running desktop connection. See [CLI setup](docs/CLI.md).

Cross-compiling and Linux build deps: [打包与发布](docs/打包与发布.md).

---

## Stack

| Layer | Choice |
|---|---|
| Core | TypeScript / Node |
| LLM providers | `@earendil-works/pi-ai` (including DeepSeek / Kimi / Qwen) |
| Agent loop | `@earendil-works/pi-agent-core` |
| Kernels | `enchannel-zmq-backend` + `@nteract/messaging` + `spawnteract` (Jupyter protocol — one stack for R and Python) |
| Terminal | `node-pty` + `xterm.js` |
| Tool protocol | `@modelcontextprotocol/sdk` (server + client) |
| Persistence | SQLite (`better-sqlite3`, WAL) |
| Shell | Electron |
| Front-end | React + Vite · Streamdown / Shiki / KaTeX · xterm.js |

---

## Documentation

Most docs are in Chinese.

| Doc | Answers |
|---|---|
| [Feature map](docs/项目与功能地图.md) | Where a research task runs, how modules connect and what to test |
| [CLAUDE.md](CLAUDE.md) | Where each feature's spec lives, the three admission rules, known pitfalls — **start here** |
| [Design specs](docs/superpowers/specs/) | What to build, why, and what never to build |
| [Master roadmap](docs/superpowers/plans/2026-08-08-master-roadmap.md) | Order of work, decision gates, risks |
| [Design contract](docs/DESIGN.md) | How the UI looks and why |
| [Reference map](docs/REFERENCES.md) | Which project to read for which component |
| [Skills](docs/skills.md) / [MCP](docs/mcp.md) | Configure extensions, tool results, cancellation and recovery |
| [Terminal & CLI](docs/CLI.md) | DAWN / Normal modes, return to conversation, desktop model reuse and standalone CLI setup |
| [Project audit](docs/validation/project-audit-20261112/README.md) | Dated local validation results and platform limits |
| [Packaging & release](docs/打包与发布.md) | How to package and install on a fresh machine |
| [Development history](docs/DEVELOPMENT_HISTORY.md) | Every change and its reason |

---

## Acknowledgements

These projects were studied during design. **Except `pi`, which is a dependency, all are read-only references — design was learned, code was not copied.**

| Project | What we learned |
|---|---|
| [pi](https://github.com/earendil-works/pi) | agent loop and provider layer (used as a dependency) |
| [Buzz](https://github.com/block/buzz) | process-group termination, context-recovery ladder, unified event stream, dual-protocol decoupling |
| [pi-crew](https://github.com/baphuongna/pi-crew) | GreenLevel grading, verification-environment hygiene, worktree practice |
| [ccb](https://github.com/SeemSeam/claude_codex_bridge) | provider adapter contract, completion contract |
| hive | team panel interaction (visual reference only) |

---

## License

[GNU Affero General Public License v3.0 or later](LICENSE)

```
Copyright (C) 2026  DAWN Science contributors

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.
```

**Why AGPL**: this is an open-source tool for research, and we want improved versions to stay open for everyone — including versions offered as a network service. 

Third-party dependencies (`pi` etc.) are MIT / Apache-2.0, compatible with AGPL.

---

<div align="center">

# 中文

**Data Agent Workbench with Notebooks — for science.**

开源的本地 AI 工作台：R 与 Python 数据科学，多智能体协作，面向科研。

</div>

---

## 这是什么

一个**开源、本地优先的桌面科研工作环境**。你可以通过会话或整页终端与 AI 协作，模型在**同一台内核**里跑 Python / R——该对话的内核运行期间，变量在连续执行之间保留；你可以在旁边的笔记本里接着敲，敲的记进对话。项目绑定文件夹，通过 SSH 使用远端工作区，不需要安装 DAWN 服务；远端 Python/R 执行使用服务器上配置的解释器和内核包。

**设计理念：**

```
问题  →  规划  →  调用工具  →  执行流程  →  产生可追溯结果
```

目标是让结果**可以检查：执行了什么、用了哪些文件、实际通过了哪些核验**。

**领域定位：** 数据科学 · 生态学 · 环境科学 · 生物信息

<!-- TODO：放一张真实使用的截图 docs/screenshot.png -->

---

## DAWN 是什么的缩写

| | | |
|---|---|---|
| **D** | **Data** | 数据 |
| **A** | **Agent** | 智能体 |
| **W** | **Workbench** | 工作台 |
| **N** | **Notebook** | 笔记本 |

`Data`（缩写内）+ `Science`（产品名）合起来是**数据科学**；而 `Science` 同时把生态学、环境科学、生物信息一并包住。

---

## 安装

去 [Releases](https://github.com/Jiawang1209/DAWN-Science/releases) 下载对应平台的包。**当前是早期版本（0.0.x）：macOS 使用 ad-hoc 签名，尚无 Developer ID 签名及公证；Windows 安装包尚无 Authenticode 签名**，第一次打开要多点一步：

| 平台 | 安装 | 第一次打开 |
|---|---|---|
| macOS | 打开 `.dmg`，拖进 Applications | 右键 → 打开；macOS 15 起要去「系统设置 → 隐私与安全性」底部点「仍要打开」 |
| Windows | 运行 `…-setup.exe`；或直接跑 `…-portable.exe` | SmartScreen：「更多信息 → 仍要运行」。**Windows 版尚未在真机上验证过**——哪里不对请反馈 |
| Linux | `chmod +x *.AppImage && ./DAWN-Science-*.AppImage`；或 `sudo dpkg -i *.deb` | AppImage 需要 `sudo apt install libfuse2` |

**第一次打开**通过桌面居中、背景虚化的四张卡片依次介绍产品、主要功能、API Key 和可选的 R/Python 计算环境。向导可切换中文或 English，选择会沿用到工作台。默认选择 DeepSeek 并自动填入地址，切换服务商时地址随之更新；仍可手动修改 API URL 和 Key；目录中的地址和常见接口路径帮助识别连接，自定义服务可以指定模型 ID 和协议。保存前可直接测试连通，保存仍会验证并显示原有错误提示。R/Python 路径可检测或手动填写，也可跳过，之后到「设置 → 内核」补充。

**软件本身不需要 Node.js。** 要用哪个功能才装哪样，缺了界面会明说：

| 要做什么 | 要装 |
|---|---|
| 笔记本 / 跑 Python | Python 3 + `pip install ipykernel` |
| R 内核 | R + `IRkernel` |
| 项目的 git 事实 | git |
| 远端工作区 | SSH 访问；运行 Python/R 还需服务器上对应的解释器及 `ipykernel` / `IRkernel`。无需安装 DAWN 服务 |
| 借用 Claude Code / Codex 干活 | 自己装好对应 CLI（锦上添花，不装不影响对话） |

---

## 选择工作方式

首次向导完成后进入首页，默认是**会话模式**。点击模式按钮，直接进入相应工作页面：

| 入口 | 打开什么 |
|---|---|
| **会话模式** | 图形会话工作区，查看消息、工具过程、笔记本和结果 |
| **终端模式** | 整页终端，左侧保留项目导航；选择项目后，在它的目录里工作 |

首页同时提供 **新建对话 · 打开项目 · 新建项目 · 进入工作台**。「进入工作台」保留当前选择，进去后再自由选择项目，尚未创建会话的已登记项目也能选择；仅进入工作台不会创建任务。「新建对话」从未指定项目的会话开始，首次发送消息时才创建任务。

终端内部还有 **Normal 模式**和 **DAWN 模式**：Normal 用来输入 Shell 命令，DAWN 用来通过已配置的 AI 模型接收自然语言请求。也可以输入 `dawn` 进入 Agent、输入 `/exit` 回到 Shell。点击「返回会话」，打开对应的 Agent 会话，在图形界面继续交流。详见[终端与 CLI 使用说明](docs/CLI.md)。

侧栏「新建任务」和首页「新建项目」都可以选择 **本地项目** 或 **服务器项目**。新建任务时可选已有文件夹，也可以在目录选择器里新建。留空时，本地从普通对话开始，服务器使用登录账号的家目录。服务器行上的新建按钮会预选这台服务器。「开始对话」之前不会创建远端会话，手动创建的文件夹会保留。

服务器上已有会话时，如需更换地址、端口或账号，请添加新的服务器连接。尚无会话时，先断开连接即可修改这些信息。名称和分组可直接修改。

首页新建本地项目或服务器项目时，都可以在「项目说明」下方勾选「自动创建科研目录」，预览目录和说明文件。点击「创建项目」后才会写入。

服务器项目默认保存在服务器家目录。新建项目或从首页打开空项目后，可以先浏览文件、上传数据和补齐科研目录，发送第一条消息时才创建会话。首页「远程工作区」按服务器和项目文件夹归类，执行 `cd` 不会改动已设定的项目位置。

在本地或服务器新建项目时勾选「自动创建科研目录」即可开启分析步骤记录。已有项目可在「项目文件夹」中预览并确认添加。服务器项目使用原生 API 会话在项目目录运行 Python、R 脚本或笔记本后，可点击「生成报告」。DAWN 会把分步报告、总报告和图表快照写回服务器的 `results/reports/`，并更新项目 README。生成报告时，当前模型会接收分析摘要和结果表节选，请先确认数据适合发送。

展开侧栏里的服务器即可看到项目文件夹，断开连接后也能查看。点文件夹旁的 **＋** 就能在该目录新建会话。不同服务器的同名文件夹互相独立。未指定项目的会话直接列在服务器下，右键选择「归入项目文件夹…」可整理历史会话，原工作目录保持不变。移除项目会保留会话和服务器上的文件。

**直接连接服务器**。进入终端模式，点工具栏的 **SSH**，或在本地 Shell 输入 `dawn ssh [服务器名]`。选中已有服务器，或添加服务器并保存连接。新标签先打开远端 Shell，此时不创建 AI 任务。可以先 `cd` 到数据目录，在空闲提示符下点击 **DAWN 模式** 或输入 `dawn`，再用自然语言操作服务器。输入 `/exit` 回到原 Shell。DAWN 模式中可用 `/servers`、`/ssh [服务器名]` 打开服务器菜单。

从已有的远端 API 会话打开终端，仍然沿用原会话的上下文。在本地终端手动输入普通 `ssh` 登录，不会自动切换 AI 工具的执行目标。

---

## 有什么

| | |
|---|---|
| **会话与终端模式** | 首页两个入口，分别使用图形会话或整页终端，保留项目导航，并可从终端返回对应 Agent 会话 |
| **对话里的内核** | 模型调 `run_code`，你在坞里的「笔记本」格看它的每个 cell 流过；在同一台内核里自己敲，敲的记进对话 |
| **持久内核** | 内核运行期间，变量在连续 cell 和视图切换之间保留，可中断；停止对话/内核或退出应用会结束本地内核内存状态 |
| **远端工作区** | 通过 SSH 使用文件、终端、传输和已配置的 Python/R 内核，无需在服务器上安装 DAWN 服务 |
| **文件工具栏** | 悬停图标查看功能。文件夹加号在当前目录新建文件夹，路径栏左侧的带勾文件夹可设置项目目录。服务器也可以从输入框上方的工作目录菜单选择，或输入绝对路径后点「打开路径」。原生 API 会话可直接切换，已启动的内核保持原目录。支持远端的 ACP 适配器会在选定目录新开会话。点击目录树图标「项目文件夹」可预览并补齐科研目录，确认后才写入。未指定远端项目时会先让你选择文件夹，选好后浏览文件和运行 `cd` 都不会改变补齐的位置。服务器还可上传文件和文件夹。「生成报告」需要本地或已连接的服务器项目、原生 API 会话和已记录的分析步骤，悬停灰色图标可查看原因。 |
| **项目信息** | 悬停侧栏项目，或点击「⋯ → 项目信息」，查看目录、会话数及最近 5 段会话，并直接打开会话 |
| **右侧坞** | 文件（本地/远端）、传输、笔记本、产物清单、网页预览、agent 浏览器旁观 |
| **`@` 引用** | 输入框里 `@` 工作区文件——喂路径和类型，不喂内容 |
| **多智能体** | 自带子 agent、可复用 Bot、可续聊团队成员及依赖任务；先查看安排方案，再批准执行 |
| **科研流程** | 版本化的生态表格分析与图表复现模板；核查 → 分析 → 独立审阅，绑定输入版本、宿主可执行验收及明确的阻塞/修正状态 |
| **专业 Bot** | 坞中管理固定职责助手、按工作区直接交流；主对话自动从已配置 Bot 组队，`/` 随时派单；成员在同一团队对话中追问/交接，用户随时插话；独立头像、名字、专业角色及消息气泡展示交流，汇总已核验脚本、说明及图表，成果可在消息内展开预览并用 × 收起。首版支持 native/API，ACP/CLI 不作为 Bot 成员 |
| **权限三档** | 全放行 / 问一句 / 拦下；硬拒清单 |
| **技能与插件** | 技能三档开关、导入及[公开 GitHub 发现与固定版本安装](docs/skills.md)；Office（Word/Excel/PPT/PDF）、浏览器、记忆（三轨确认制）插件 |
| **远程助理** | 微信 / 飞书通道，扫码接入，手机上继续问 |
| **定时任务** | 到点开一段全新会话跑任务说明 |
| **产物与证据** | 生成文件预览、任务与工具证据、输入/输出指纹、逐项验收详情，以及已有留存的历史副本 |
| **文件回退** | 预览并恢复一轮对话中跟踪到的工作区文件改动；原始数据与已批准方案除外，超出留存限制的文件明确提示 |
| **科研来源** | 可选 OpenAlex、Crossref、GEO、SRA、UniProt 插件，检索文献/数据并保存实际返回的记录 |
| **应用更新** | 在「设置 → 关于」检查新版；支持的打包安装可下载、安装并重启。Windows 便携版与 Linux deb 版需手动更新 |
| **多服务商** | 走 `pi` 的 provider 层；也可切到本机的 Claude Code / Codex（ACP） |
| **外观** | 明暗主题、一键换主题色、中英文界面 |

---

## 持续目标与独立复核

普通对话和 `/goal` 都能在输入框上方显示任务清单。比如「核对两份表，按年份汇总，再复核总数」，DAWN 会让模型给每个能单独核对的阶段起一个短标题。范围较大的新目标也会先规划。模型开始列清单时会显示「正在整理步骤…」，收到完整步骤后自动展开。下一次请求才提供工具加载和执行能力，后续可根据实际情况细化清单。查一个数字、读一个文件等简单操作可以直接做，不用特意说明是否列清单。

如果几种合理选择会让交付结果明显不同，模型应先用提问卡片集中询问 1 到 3 个问题。例如，要统计「各期参与情况」，按月还是按场次分组、统计去重人数还是参与人次，都会影响结果。你可以点选或直接填写答案。已有答案、已委托模型决定或只涉及可调整的执行细节时，可以直接开始规划。

具体问题和选项由模型生成。DAWN 会检查部分明确的单次活动限制，并退回以「向用户确认」等占位步骤开头的首份清单。提问期间会等待回答，提交后再按选择列出步骤。取消提问或跳过全部问题会停止本轮，持续目标会等待你确认后继续。跳过不代表同意任何选项。

桌面端普通多步任务和 `/goal` 在列清单前提问时，每道题单独倒计时 60 秒。直接输入文字、选择选项或点秒表，都能暂停本题计时。模型正在生成答案时可点秒表中的停止图标接管。切换会话或收起卡片不会停止计时。暂停、修改或清除正在执行的目标会停止这组问题的自动代答。

超时后，当前模型会结合原始要求和前面已答的内容为这一题选择默认方案，每道超时题可能多一次模型调用。回改前面的回答时，DAWN 会撤回依据旧答案生成的代答，保留你填写的其他答案。整组答完才会继续列清单，历史记录会标出「模型代答」。代答不授予权限。你明确要求等待、问题需要本人确认、模型无法给出有效回答或请求失败时，卡片会保留并等待手动回答。

多步任务的规划请求等待超过 0.6 秒后，输入框上方会提示「正在梳理需求…」。提问卡出现时提示收起，提交答案后如果仍需等待，会显示「正在根据回答整理步骤…」。这些提示不占用清单条目。清单更新时若标题重复，DAWN 会保留原清单并提示模型修正。

如果起初看不出工作量，模型可以先调查。普通对话中，如果还没有清单，第 2 次成功操作或首次用文件工具写入、修改后，DAWN 会提醒模型重新判断，以先发生的为准。恢复目标时沿用已有清单。

在原生 API 主会话中，可以直接描述需要交付的成果。比如先让 DAWN 审查项目，收到建议后回复「逐项进行修复，补齐回归测试，全部验收通过后交付」。模型会结合上下文判断是否创建持续目标。也可以输入 `/goal` 加目标内容，明确启动。仅出现任务清单时不会自动跨轮执行。

普通任务运行时，输入 `/goal` 加目标内容并按**回车**，目标会先排队，等当前轮结束再启动。要停下当前步骤并立即启动目标，按 **Cmd/Ctrl + 回车**，或点击待发条上的**调整方向**。目标排队时可以**取回**。排在目标后面的消息，会等目标完成、暂停、受阻或清除后再依次发送。已有未完成的目标时，请先编辑或清除原目标。

1. **自主规划**。文件修改或多次工具调用后，如果清单尚未同步，DAWN 会提醒模型核对进度。模型可批量更新清单，返修时会保留前面已完成的步骤。下方的目标栏可以暂停、编辑、恢复或清除目标。
2. **独立复核**。模型申请完成时，DAWN 使用当前会话的模型独立检查。若文件编辑工具改动了多个可识别的非测试文件，首次复核会额外发起一次请求，先根据规范和实现片段找出可能出错的具体输入，这一步看不到完成说明和测试日志。验收时再对照原始要求和工具记录摘要，核实候选问题与完成说明。首次独立检查最多生成八组验收样例。复核可以把问题归并为较少的返修项，自动返修时仍保留全部样例。复核需逐项引用本轮验证输出，缺项会退回补验。仅列测试名称和通过总数不足以证明具体输入已覆盖。样例是待核实的问题，原会话应按原始约定实测后再决定是否修改。通过文件编辑工具修改产物后，复核通过还需引用最后一次修改后成功的验证或回读记录。复核返回格式无效时会自动重试一次。复核会额外消耗模型用量。复核请求没有工具权限，不能自行打开文件、执行测试或查看图片像素。
3. **自动返修**。复核发现具体缺口时，DAWN 在清单中显示简短标题，将详细依据发回原会话，等会话空闲后自动接续。原会话核实问题、修复并重新验证，再次申请复核。首轮通过即可交付，无需刻意分轮。连续三次返修后仍未通过、缺少必要条件或复核请求失败时，自动执行会停止，等待用户处理。

暂停后可以继续普通对话。恢复原目标时会取回它的清单和独立复核样例，重启后也保留，需要手动恢复。编辑目标后，恢复时会重新规划清单。只有目标通过验收才会发送完成通知，目标受阻时按错误通知设置提醒。

| 工作类型 | 可直接提出的验收要求 |
|---|---|
| 代码开发 | 复现问题，逐项修复并补回归测试，检查正常流程和失败时的数据保护。 |
| 科研数据处理 | 按样品编号保留最新版本，区分零值和缺测，核对输入、去重、缺测和分组汇总数量，保留可复跑脚本。 |
| 绘图 | 按汇总表绘制柱状图，逐项核对图中数值、坐标轴、单位和图例，检查实际渲染及导出尺寸。 |
| 报告撰写 | 根据原始表格撰写简报，逐项核对章节、关键数字和出处，区分已有结论和推断。 |

如果项目已有验收脚本，可以写进目标。例如 `/goal 修复导入问题，运行 python3 -m unittest discover 和 python3 verify.py，保留原始输入和两套测试。` 请按项目实际情况替换命令。命令由原会话在已有权限内执行。

本地排查命令报错后，模型仍可在同一轮用户委托中创建目标。建议分开执行修改和验证。若脚本最后一行是可识别的测试命令，且日志确认测试失败，可在原目录用相同参数单独复测，无需重放前面的修改。独立运行的 Python 内联脚本（带引号的 here-document）若在解析阶段报语法错误，可在原目录用相同解释器修正后重试。系统会核对其余有效行及顺序，并要求命令成功。测试断言失败不适用这条例外。较长的完成说明会压缩保存，格式错误或清单尚未完成时可以当轮纠正。单轮内连续三次提交失败会停止自动重试。这与三次返修分别计数，均不限制任务条数。权限拒绝仍会阻止自动执行。

复核结论受证据覆盖范围限制，重要成果仍需人工检查。暂停或清除目标会停止后续自动执行，已经完成的操作不会撤销。重新打开中断的会话后，需要手动恢复目标。

---

## 四个支柱

### D · Data

Python 与 R 持久内核（内核运行期间变量跨 cell 和视图切换保留，且**可中断**）· 数据库连接与 schema 浏览 · 产物 schema 标准化（表格附固定结构、图表附数据源与指标含义、模型附超参与评估指标）。

### A · Agent

能规划、调工具、执行、回报的 agent，而不只是聊天。默认走本地 agent loop 驱动任意 API 端点（DeepSeek / Kimi / Qwen 等），也可切换到本机安装的 Claude Code 或 Codex。MCP 工具网关 · Skills 渐进式加载 · **可选的多智能体编排模块**。[MCP 返回内容、取消与断线恢复](docs/mcp.md)。

### W · Workbench

Project 绑定文件夹，配置、知识与内核都挂在 Project 上 · 本地 / WSL / SSH / GPU 执行环境 · 长任务的 Run 管理（提交前预检、心跳、有界日志、环境快照）。

**关键结构：对话与笔记本共用运行中的内核。** 切换视图保留变量；停止对话/内核或退出应用会关闭本地内核，重启后应通过保存的脚本和结果重现分析。

### N · Notebook

对话、笔记本、并排——**是同一份 append-only Entry 序列的三种投影，不是三套实现**。`code_cell` 是一等公民：可重跑、可编辑、可导出 `.ipynb`，且人写的 cell 与 agent 写的同构。

---

## 核心主张：可追溯

系统把两类信息**分开建模**：

| 层 | 内容 | 可信度 |
|---|---|---|
| **Agent 声明层** | agent 说自己做了什么 | 待验证 |
| **Repo 事实层** | git diff、测试退出码、lint / build 结果 | 权威 |

**状态推进必须由两者结合决定**，声明单独不足以推进：

```
agent 说「已完成实现」，但测试未通过        → 不得进入 DONE
agent 说「已 review 完成」，但无 review 工件 → 不得完成交接
agent 说「可合并」，但 diff 与计划不一致     → 回到 REWORKING
```

---

## 当前状态

**早期版本（0.0.x），接口仍在调整。** 本文描述当前源码，已安装的发布版可能尚未包含全部变更。应用更新、任务证据和版本核验已经实现；正式 Developer ID 签名、公证及 Windows Authenticode 签名尚未完成。

| | |
|---|---|
| 验证 | Vitest 的 node/UI/kernel 分组，以及 Electron、真实内核、视觉和流式性能检查。实际结果与边界见带日期的[项目审查](docs/validation/project-audit-20261112/README.md)、[项目信息验证](docs/validation/project-info-20261113/README.md)和[首页与终端验收](docs/reviews/2026-12-01-home-workspace-modes-verification.md) |
| 平台 | 提供 macOS、Windows、Linux 打包目标；近期验证主要在 macOS，打包成功不等于 Windows/Linux 真机兼容性已验收 |
| 科研证据 | 冻结任务契约、文件指纹、宿主验收和独立审阅支持追溯；通过仅表示满足已配置规则，不等于科学结论已获认证 |
| 真实模型评测 | [有界的单/多执行者对照](docs/validation/research-budget-300-20261108/README.md)已在一个自制任务上走通两条交付路径，不能据此宣称普遍的质量、费用或速度收益 |
| 记录 | [开发历史](docs/DEVELOPMENT_HISTORY.md)与[审查记录](docs/reviews/)保存各次改动及验证依据 |

---

## 从源码运行

需要 Node.js 22.22.2 及以上的 22.x、24.15.0 及以上的 24.x，或 26 及以上版本。

```bash
git clone https://github.com/Jiawang1209/DAWN-Science.git
cd DAWN-Science
npm ci
cp .env.example .env        # 填你的 API key（也可以不填，首启向导里填）
npm run app                 # 构建并启动
```

开发：

```bash
npm run dev:mock            # 真链路 + 假模型，隔离目录，不碰真实凭证
npm test                    # 单元 + 集成
npm run test:e2e            # 先 build，再 Playwright 跑真实产物
npm run test:e2e:kernel     # 已构建后单跑独立内核组
npm run dist                # 打当前平台的安装包，产物在 release/
```

命令行 Agent（源码版）：

```bash
npm run build:cli
./bin/dawn --help
# 设置 DAWN_CONFIG 和所用服务的 API key 环境变量后：
./bin/dawn
```

Normal 就是原来的 Shell；输入 `dawn` 进入 Agent，`/exit` 返回。DAWN 内置终端中的 Agent 复用桌面的运行时、已配置模型和凭证库；独立 CLI 模式使用自己的数据目录和环境凭证，历史会话选择/恢复需要连接正在运行的桌面。详见[配置与使用](docs/CLI.md)。

打包细节（交叉打包能不能、Linux 要装什么）见 [打包与发布](docs/打包与发布.md)。

---

## 技术栈

| 层 | 选型 |
|---|---|
| 核心 | TypeScript / Node |
| LLM provider | `@earendil-works/pi-ai`（含 DeepSeek / Kimi / Qwen） |
| Agent loop | `@earendil-works/pi-agent-core` |
| 科学内核 | `enchannel-zmq-backend` + `@nteract/messaging` + `spawnteract`（Jupyter 协议，一套通吃 R 与 Python） |
| 终端 | `node-pty` + `xterm.js` |
| 工具协议 | `@modelcontextprotocol/sdk`（server + client 双向） |
| 持久化 | SQLite（`better-sqlite3`，WAL） |
| 桌面壳 | Electron |
| 前端 | React + Vite · Streamdown / Shiki / KaTeX · xterm.js |

---

## 文档

| 文档 | 回答什么 |
|---|---|
| [项目与功能地图](docs/项目与功能地图.md) | 从科研任务定位实现模块、数据流和回归用例 |
| [CLAUDE.md](CLAUDE.md) | 每个功能的规格在哪、三条准入规则、容易踩的坑——**先看这个** |
| [设计规格](docs/superpowers/specs/) | 建什么、为什么、什么绝不做 |
| [主开发规划](docs/superpowers/plans/2026-08-08-master-roadmap.md) | 按什么顺序、在哪停下判断、风险怎么应对 |
| [视觉与交互契约](docs/DESIGN.md) | 界面怎么长、为什么 |
| [参考地图](docs/REFERENCES.md) | 实现某个部件时，去读哪个项目的哪一段 |
| [技能](docs/skills.md) / [MCP](docs/mcp.md) | 扩展配置、工具结果、取消与恢复 |
| [终端与 CLI](docs/CLI.md) | DAWN / Normal 模式、返回会话、复用桌面模型，以及独立 CLI 配置 |
| [项目审查](docs/validation/project-audit-20261112/README.md) | 带日期的本地验证结果及平台边界 |
| [打包与发布](docs/打包与发布.md) | 怎么打包、装到新电脑 |
| [开发历史](docs/DEVELOPMENT_HISTORY.md) | 每次变更与其理由 |

---

## 致谢

设计过程中研读了以下项目。**除 `pi` 作为依赖外，其余均为只读参考——学设计，不复制代码。**

| 项目 | 借鉴内容 |
|---|---|
| [pi](https://github.com/earendil-works/pi) | agent loop 与 provider 层（作为依赖使用） |
| [Buzz](https://github.com/block/buzz) | 进程组终止、上下文恢复阶梯、统一事件流、双协议解耦 |
| [pi-crew](https://github.com/baphuongna/pi-crew) | GreenLevel 分级、验证环境净化、worktree 实战细节 |
| [ccb](https://github.com/SeemSeam/claude_codex_bridge) | provider 适配契约、completion contract |
| hive | team 面板交互（仅视觉参考） |

---

## 许可

[GNU Affero General Public License v3.0 or later](LICENSE)

```
Copyright (C) 2026  DAWN Science contributors

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.
```

**选择 AGPL 的理由**：这是一个面向科研的开源工具，我们希望它的改进版本同样对所有人开放——包括以网络服务形式提供的版本。

依赖的第三方库（`pi` 等）为 MIT / Apache-2.0，与 AGPL 兼容。
