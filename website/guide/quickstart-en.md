# Your first analysis in DAWN Science

Run a small analysis with a known answer before you bring your own data. This example uses simulated field measurements in two CSV files.

## Install and connect

1. Choose a [desktop release](https://github.com/Jiawang1209/DAWN-Science/releases) for your system and processor. Check the release notes before opening an installer. Node.js is only needed for development.
2. Choose English in the setup wizard. Select a model provider, enter the API details supplied by the provider and test the connection. A single model is sufficient.
3. Choose the Python and R installations you want to use. For notebooks and the editor’s Run commands, the selected environments need `ipykernel` and `IRkernel` respectively. You can configure them later.
4. Check tool permissions before running commands. External providers may receive messages, attachment contents and tool results. Keep credentials and restricted data out of the project.

The v1.1.20 build configuration uses ad hoc signing without Apple notarization on macOS and produces unsigned Windows x64 packages. Check the download source and follow your institution’s installation requirements. The portable Windows and Linux deb packages need manual updates.

## Open a sample project

Get the [sample files](../examples/biomass/). Copy only `plots-a.csv` and `plots-b.csv` to an empty folder and open it as a project. Keep the reference scripts in the original folder.

```text
Read plots-a.csv in Python and plots-b.csv in R.
Report the valid count, missing count and mean biomass in g/m² by group.
Exclude NA, keep true zeros, preserve the inputs and save two scripts
and two CSV result tables. Show which denominator you used.
```

Review the scripts and working directory before execution. You can use one language for both groups if you only have one interpreter.

## Verify independently

Run the reference scripts in the original sample directory. Keep your project results in a separate folder. Running them again replaces the two reference runs under `results/`.

```sh
python3 mean.py
Rscript --vanilla mean.R
```

| Group | Values | Valid | Missing | Mean |
| --- | --- | --- | --- | --- |
| A | 10, 20, NA | 2 | 1 | 15 g/m² |
| B | 12, 14, NA, 28, 30 | 4 | 1 | 21 g/m² |

A result of 10 for A warrants a closer look at the denominator. You cannot tell from the number alone whether the code replaced NA with zero or counted all three rows. Check the actual script.

## Work with a team

In a local native session on a supported Mac, open the team dock and select automatic planning with four research roles. Review the proposed inputs, outputs and limits on revisions before approval. The Planner can propose one or two branches. The Orchestrator coordinates each Worker and Reviewer. A reviewer can send work back and review the revision before delivery. Isolated execution currently requires the macOS process sandbox.

A successful run confirms that code executed under specific conditions. Before drawing scientific conclusions, check the data, assumptions and methods. The [full handbook](index.md) is available in Chinese.
