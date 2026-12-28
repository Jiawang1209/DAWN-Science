<div align="center">

<img src="packaging/icon.png" width="82" alt="DAWN Science">

# DAWN Science v1.2.0

**An open-source research workbench for R, Python and AI agents.**

Build a paper library, check the methods behind a figure and apply them to your own data. Trace each result back to its script and source files.

[简体中文](README.zh-CN.md) · [Website](https://jiawang1209.github.io/DAWN-Science/) · [Download](https://github.com/Jiawang1209/DAWN-Science/releases) · [Quick start](https://jiawang1209.github.io/DAWN-Science/guide/quickstart-en.html) · [Handbook 中文](https://jiawang1209.github.io/DAWN-Science/guide/index.html) · [Example data](website/examples/biomass/)

</div>

![DAWN Science showing a research conversation, analysis files and a plot side by side](website/assets/workbench.png)

*Desktop screenshots use sample field data and scripted chat responses. Python generated the plot from the two CSV files.*

## Check a result you can calculate by hand

1. [Install a desktop release](https://github.com/Jiawang1209/DAWN-Science/releases) and connect a model. Start with a copy of the [two sample CSV files](website/examples/biomass/) in a new folder.
2. Open that folder as a project. Configure the interpreters you want to use, then check the working directory and tool permissions.
3. Ask DAWN to analyze the files. Inspect the generated scripts and compare the results with the [reference outputs](website/examples/biomass/reference/).

> Read plots-a.csv with Python and plots-b.csv with R. For each group, report the number of valid and missing biomass measurements and the mean in g/m². Exclude NA, keep true zeros and save both scripts and both result tables without modifying the inputs.

Group A has **2 valid observations and a mean of 15 g/m²**. Group B has **4 valid observations and a mean of 21 g/m²**. If you get 10 for A, check whether the missing observation was counted in the denominator.

## From a paper to your own analysis

**Why does Figure 1 show two points for Site A when the study lists three plots?** The methods on page 1 of the [grassland field notes](website/examples/biomass/Grassland-biomass.pdf) say that only measured plots contribute to the mean. That gives you a concrete check for the code. The denominator for Site A is 2.

![Literature mode with a collection on the left, an answer about sample sizes in the center and the highlighted Figure 1 caption on the right](website/assets/literature.png)

| Research task | Where to start |
| --- | --- |
| Organize a collection | Open **Literature mode** from the home screen. Import PDFs, BibTeX or RIS records. Sort the [library table](website/assets/library.png), inspect abstracts and full-text availability, then group papers by topic. |
| Read one paper closely | Double-click its title. Ask a question in the center pane and follow a source link to the PDF. Use [Methods](website/assets/literature-methods.png) to find passages and parameters, check the page and save an excerpt. |
| Prepare a review or meta-analysis | Select papers and choose **Ask selected**. Compare study designs and findings. Verify sample sizes, units and error measures in **Extract**. Group multiple reports of the same study before exporting. |
| Adapt an existing plot | Right-click a project PDF and choose **Read in the paper dock**. Pin a figure beside your R or Python script and choose [Compare with current script](website/assets/literature-revision.png). Review the changes before applying or running them. |

![Python output, the plotting script and the original figure pinned beside the IDE](website/assets/literature-project.png)

In the [grassland exercise](website/examples/biomass/), run [compare.py](website/examples/biomass/compare.py) to see how the denominator affects the means. Then run [figure1.py](website/examples/biomass/figure1.py) on the same CSVs. Look for **six points and two horizontal mean lines**. You can organize, annotate and run the example locally. For questions, use the session model or select a different one.

[Follow the exercise in English](website/guide/quickstart-en.md) · [Full literature guide in Chinese](website/guide/literature.md)

## Inside the workbench

| Task | How DAWN helps |
| --- | --- |
| [Track a multi-step analysis](website/guide/goals.md) | Set a goal with `/goal`, define what counts as done and check the task list as the work progresses. |
| [Work with code](website/guide/ide.md) | Open a script beside the conversation, edit a selection and run it in a live R or Python kernel. Continue from the notebook while that kernel is running. |
| [Analyze a microbial network in R](website/guide/network.md) | Build an association network with ggNetView and see which connections survive a higher correlation threshold. |
| [Select a model in Python](website/guide/iris.md) | Compare 15 classifiers using five-fold cross-validation, then evaluate the selected model on held-out Iris samples. |
| [Check a citation](website/guide/reading.md) | Select a passage in a PDF, bring the source and page into the conversation, and return to the original text to check the claim. |
| [Coordinate a team](website/guide/team.md) | Approve a plan, follow parallel workers and see review requests, revisions and the final summary in the original conversation. |
| [Keep a result](website/guide/results.md) | Inspect recorded inputs and execution details, save a file version and assemble scripts, figures and tables for handoff. |
| [Use a server](website/guide/remote.md) | Open an SSH project and use the interpreters and dependencies installed there. |

**Four-role research.** The Planner proposes one or two branches. The Orchestrator dispatches approved work. A Reviewer can return a branch to its Worker for revision. Roles can use the conversation model or different configured models. Isolated code execution for this workflow currently requires the macOS process sandbox.

## Setup and data handling

- Desktop packages are listed under [Releases](https://github.com/Jiawang1209/DAWN-Science/releases). Check the assets and signing notes for your OS and processor. Desktop users do not need Node.js.
- For notebooks and the editor’s Run commands, install `ipykernel` in the selected Python environment or `IRkernel` in the selected R installation.
- The desktop app keeps local projects on your machine. Messages, attachments and tool outputs may reach the model provider or other services you choose. Review access before using restricted data.

## Development

Use Node.js 22.22.2+ on the 22.x line, 24.15.0+ on the 24.x line, or 26+.

```sh
git clone https://github.com/Jiawang1209/DAWN-Science.git
cd DAWN-Science
npm ci
npm run app
```

Use `npm run dev:mock` for an isolated session with a simulated model. Run `npm test` for automated checks and `npm run test:e2e` for desktop scenarios.

[Website and handbook source](website/README.md) · [CLI](docs/CLI.md) · [Skills](docs/skills.md) · [MCP](docs/mcp.md) · [Report an issue](https://github.com/Jiawang1209/DAWN-Science/issues)

DAWN stands for **Data Agent Workbench with Notebooks**. Built with Electron, React, TypeScript and the [pi](https://github.com/earendil-works/pi) agent toolkit.

Copyright © 2026 DAWN Science contributors · [AGPL-3.0-or-later](LICENSE)
