# Notebook cell examples

Files for trying out the extension's notebook cell support by hand. Open `notebooks.code-workspace` (the launch configuration "Run Extension on Notebook Examples" does this). Each project is a workspace folder of its own, since the file order covers the files of one folder.

Each notebook shows its state in three places: the status bar, the **Notebook Cells** entry in the flowR sidebar, and an icon with a short text at the end of the first line of each cell. A check means the cell runs with what the cells above it provide; a red cross means it fails when the notebook runs top to bottom; a repeat arrow means running it again changes its result; a clock means its last run is out of date. Hover over the icon for the reason; the entries of the sidebar say what their icons mean on hover.

| File | What to expect |
| --- | --- |
| `cells/in-order.Rmd` | runs top to bottom: check marks only, the inline `` `r avg` `` reads the chunk above it |
| `cells/out-of-order.Rmd` | the first chunk reads what the second defines; quick fixes reorder the chunks, with or without the text above each |
| `cells/library-later.Rmd` | `mutate` is called before `library(dplyr)` |
| `cells/cycle.Rmd` | two chunks need each other; the quick fix moves `z <- 2` into a chunk of its own |
| `cells/reruns.Rmd` | runs top to bottom, with notes: a chunk building on its own result, a read of a name two chunks set |
| `cells/reruns.R` | `# %%` cells: drawing onto the plot of another cell, advancing the random seed |
| `cells/quarto.qmd` | `#|` chunk options; the chunk with `eval: false` provides nothing, so the first chunk fails |
| `cells/sweave.Rnw` | Sweave chunks in the wrong order |
| `cells/script-cells.R` | `# %%` cells in the wrong order, a `# %% [markdown]` cell is text |
| `cells/out-of-order.ipynb` | Jupyter: the warning on the first cell; the quick fix reorders the cells, keeping their outputs |
| `cells/cycle.ipynb` | Jupyter: cells that need each other; the quick fix splits a cell |
| `cells/session.ipynb` | Jupyter, run out of order (see the execution counts): cell 2 stale, cell 4 out of order, cell 6 missing `scaled`, shown beside each cell. Edit a cell that ran to mark it edited, or run cell 3 twice to mark it repeated. "Show Cells Affected by This Cell" lists what to rerun |
| `project-without-main/` | open a script: three files read of each other, no `main.R`; the `project-entry-point` quick fix adds one |
| `project-with-main/` | open a script: runs via `main.R` |

The diagrams ("Show Cell Dependency Graph", "Show Cell Order Tree", "Show File Dependency Graph", "Show File Order Tree") are in the sidebar entry as well. The Jupyter notebooks need an R kernel only to run cells, not for the analysis.
