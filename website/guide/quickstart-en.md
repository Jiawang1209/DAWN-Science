# Your first analysis in DAWN Science

Run a small analysis with a known answer before you bring your own data. This example uses simulated field measurements in two CSV files.

## Install and connect

1. Choose a [desktop release](https://github.com/Jiawang1209/DAWN-Science/releases) for your system and processor. Check the release notes before opening an installer. Node.js is only needed for development.
2. Choose English in the setup wizard. Select a model provider, enter the API details supplied by the provider and test the connection. A single model is sufficient.
3. Choose the Python and R installations you want to use. For notebooks and the editor’s Run commands, the selected environments need `ipykernel` and `IRkernel` respectively. You can configure them later.
4. Check tool permissions before running commands. External providers may receive messages, attachment contents and tool results. Keep credentials and restricted data out of the project.

The v1.2.0 build configuration uses ad hoc signing without Apple notarization on macOS and produces unsigned Windows x64 packages. Check the download source and follow your institution’s installation requirements. The portable Windows and Linux deb packages need manual updates.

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

## From the paper library to your project

Why are there only two points for Site A in Figure 1? In **Literature mode**, import the [field notes PDF](../examples/biomass/Grassland-biomass.pdf). Return to the library to see the table. Click a title to inspect its details, double-click to read, or choose **Discuss** at the top right to show the conversation beside the table.

To practice with a collection, import [reading-list.bib](../examples/biomass/reading-list.bib). These 11 fictional records have abstracts only. Select two or more papers, choose **Ask selected** and check the scope above the input. Compare sampling units and missing-data rules before deciding which studies belong together.

![A table of papers with three records selected for comparison](../assets/library.png)

Open the PDF and ask how the sites were sampled. Follow a source number such as `[S1]` back to the page. The caption explains what each point and line represents. **Methods** helps you find the sampling description. Read the sentence beginning “Only plots with observed biomass” to verify the denominator. If the highlight covers only a caption, inspect the figure itself.

![A sample answer in the center and the highlighted caption on the original page](../assets/literature.png)

*Screenshots show the Chinese interface with a teaching PDF, sample records and scripted responses. The plots come from the actual Python scripts.*

**If you start from an answer**, open the intended project conversation in the main window. Check the destination at the bottom right of Literature mode, choose **Use in project** under the answer and select a source passage. Map its variables to your data or pin the passage beside the IDE.

**If you start from a script**, open a fresh copy of the entire [exercise folder](../examples/biomass/) as a local project. The plotting steps require Matplotlib 3.6 or later and `ipykernel` in the selected Python environment.

1. Open [compare.py](../examples/biomass/compare.py) from Files, choose **Modify script** and run it to see what happens when missing plots count as zero.
2. Right-click the PDF and choose **Read in the paper dock**. Capture Figure 1 and its caption, then choose **Pin to IDE**.
3. Choose **Compare with current script** → **Adapt plot from paper**. Check the reference, your script and the data columns. Choose **Stage in chat for review**. Read the draft before sending it and review the changes before applying or running them.

```text
Adapt the plot in compare.py to match Figure 1. Use the biomass column in both CSV files.
Skip NA, keep true zeros, plot one point per measured plot and draw a mean line for each site.
Label the sample sizes and units. Show the changes first and keep the input files intact.
```

Run [figure1.py](../examples/biomass/figure1.py) to check the result independently. The six measured plots should give horizontal lines at **15 and 21 g/m²**.

![The Python plot, the code that produced it and Figure 1 pinned beside the IDE](../assets/literature-project.png)

For a review, associate each claim with a passage you have checked. For a meta-analysis, use **Extract** to verify sample sizes, effect measures and units. A CSV row can represent a single piece of evidence. Group related reports, repeated measurements and shared controls before counting independent studies.

Reading and annotating work locally. For questions, follow the session’s API model or select another configured model. Before using an external provider, check the selected passages, images, field summaries and script, including unsaved edits.

## Run a script in the IDE

Choose a standalone project. Unzip it, open the folder as a project and select the matching interpreter under Settings. Open the script from Files, choose Modify script in the preview and run it with no text selected.

- [R linear regression](../examples/fit/) uses 31 black cherry trees from the built-in `trees` dataset. Run `fit.R` with ggplot2 to display the regression equation, R² and a 95% confidence band for the mean timber volume.
- [Python PCA](../examples/pca/) projects 13 measurements from 178 wine samples onto two axes. Install the dependencies with `python -m pip install -r requirements.txt`, then run `pca.py`. The first two components account for 55.41% of the variance after standardization.
- [R network analysis](../examples/network/) uses the data bundled with ggNetView 0.3.0. Follow the installation notes in the archive. Run `network.R` and change the absolute Spearman correlation threshold from 0.70 to 0.75. The network shrinks from 268 to 142 edges.
- [Python model selection](../examples/iris/) uses the Iris dataset included with scikit-learn. Install the packages with `python -m pip install -r requirements.txt` in the selected environment. Run `select_model.py` to compare 15 classifiers on the same five folds. Only the selected model is evaluated on the 30 held-out flowers.

## Work with a team

In a local native session on a supported Mac, open the team dock and select automatic planning with four research roles. Review the proposed inputs, outputs and limits on revisions before approval. The Planner can propose one or two branches. The Orchestrator coordinates each Worker and Reviewer. A reviewer can send work back and review the revision before delivery. Isolated execution currently requires the macOS process sandbox.

A successful run confirms that code executed under specific conditions. Before drawing scientific conclusions, check the data, assumptions and methods. The [full handbook](index.md) is available in Chinese.
