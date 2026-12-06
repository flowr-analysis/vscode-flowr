[![vscode-flowR logo](https://raw.githubusercontent.com/flowr-analysis/vscode-flowr/refs/heads/main/media/flowR-vscode-positron-logo.png)](https://github.com/flowr-analysis/flowr)

<div align="center">

[![Marketplace](https://badgen.net/vs-marketplace/v/code-inspect.vscode-flowr?color=green)](https://marketplace.visualstudio.com/items?itemName=code-inspect.vscode-flowr)
[![Marketplace](https://badgen.net/open-vsx/version/code-inspect/vscode-flowr?label=Positron/Open%20VSX&color=18a066)](https://open-vsx.org/extension/code-inspect/vscode-flowr)
[![flowR Badge](https://badgen.net/badge/icon/flowr/cyan?icon=github&label)](https://github.com/flowr-analysis/flowr)
[![vscode.dev Badge](https://badgen.net/badge/icon/vscode.dev/blue?icon=visualstudio&label)](https://vscode.dev)

</div>

This extension brings [_flowR_](https://github.com/flowr-analysis/flowr) to Visual Studio Code and Positron. See the [installation instructions](#installing) to get started!
With this extension, you gain access to the following features (as the extension is under active development, many more features are [planned](https://github.com/flowr-analysis/vscode-flowr/issues?q=is%3Aissue%20state%3Aopen%20type%3AFeature)):

1. 🐞 [**Linting**](#linting): Analyze your R scripts for common issues and potential bugs and apply quick fixes for issues that can be fixed automatically.

2. 🍕 [**Slicing**](#slicing): Reduce the Program to just the parts relevant to a specific variable or figure or see what influence a loaded dataset has on the program.
   This is useful, when you want to reuse code for a figure or statistical analysis in another context or if you just want to understand the code better.

   <details><summary>Slicing Example</summary>

      ![Slicing with flowR](https://raw.githubusercontent.com/flowr-analysis/vscode-flowr/refs/heads/main/media/gif/slice-with-clear-opt.gif)

   </details>

3. 📚 [**Inspect Dependencies**](#dependency-view): View the library a given script loads, the files it reads and writes, as well as the sourced scripts.
   This helps you understanding what is required to run a script, where it reads data from, and where it writes data to.

   <details><summary>Example of the Dependency View</summary>

      ![Dependency View with flowR](https://raw.githubusercontent.com/flowr-analysis/vscode-flowr/refs/heads/main/media/gif/show-dependencies-opt.gif)

   </details>

4. 🔎 [**Resolve Values**](#dataflow): Get information on the values inferred by flowR.

   <details><summary>Example of the inferred values</summary>

      ![Inferring Values with flowR](https://raw.githubusercontent.com/flowr-analysis/vscode-flowr/refs/heads/main/media/gif/value-info.gif)

   </details>

5. 🕸️ [**Dataflow Graph**](#dataflow): Visualize the dataflow in a script.
   This helps you understand how data is transformed in a script and where it is used.

   <details><summary>Example of the Dataflow Graph</summary>

      ![Dataflow Graph with flowR](https://raw.githubusercontent.com/flowr-analysis/vscode-flowr/refs/heads/main/media/gif/show-df-graph-opt.gif)

   </details>

6. 🧑‍💻 [**flowR REPL Access**](#repl): Explore flowR's capabilities in a REPL (not available in the browser).
   This allows you to interactively explore the features of flowR and understand how it can help you in your daily work.

   <details><summary>Example of the flowR REPL</summary>

      ![The flowR REPL](https://raw.githubusercontent.com/flowr-analysis/vscode-flowr/refs/heads/main/media/gif/use-repl-opt.gif)

   </details>

7. 📦 [**Package Information**](#package-information): Hover over a call to see which package it comes from and its version from flowR's [signature database](#signature-database), jump straight to its real source, and get a [Project](#project-view) overview of your declared libraries.

8. ✨ [**Autocompletion**](#autocompletion): Get function-name and argument suggestions, plus signature help, for packages loaded via `library()`, backed by the same signature database.

If you notice anything that could be improved, have a feature request, or notice a bug, please [open an issue](#issues-and-feature-requests)!

<details><summary>Reporting an Issue</summary>

   Using the bug icon opens the issue form in your default browser:

   ![How to report an issue](https://raw.githubusercontent.com/flowr-analysis/vscode-flowr/refs/heads/main/media/gif/report-issue-opt.gif)

</details>

So far, the extension appeared in the following publications:

* [Tool Demonstration at ASE '24](https://doi.org/10.1145/3691620.3695359)
  <details><summary>Reference</summary>

   ```bibtex
   @inproceedings{DBLP:conf/kbse/SihlerT24,
      author       = {Florian Sihler and
                        Matthias Tichy},
      editor       = {Vladimir Filkov and
                        Baishakhi Ray and
                        Minghui Zhou},
      title        = {flowR: {A} Static Program Slicer for {R}},
      booktitle    = {Proceedings of the 39th {IEEE/ACM} International Conference on Automated
                        Software Engineering, {ASE} 2024, Sacramento, CA, USA, October 27
                        - November 1, 2024},
      pages        = {2390--2393},
      publisher    = {{ACM}},
      year         = {2024},
      url          = {https://doi.org/10.1145/3691620.3695359},
      doi          = {10.1145/3691620.3695359},
      timestamp    = {Mon, 03 Mar 2025 21:16:51 +0100},
      biburl       = {https://dblp.org/rec/conf/kbse/SihlerT24.bib},
      bibsource    = {dblp computer science bibliography, https://dblp.org}
   }
   ```

   </details>

* [Tool Demonstration at FSE '26](https://doi.org/10.1145/3803437.3806402)
  <details><summary>Reference</summary>

   ```bibtex
   @inproceedings{DBLP:conf/sigsoft/SihlerGPST26,
      author       = {Florian Sihler and
                        Oliver Gerstl and
                        Lars Pfrenger and
                        Julian Schubert and
                        Matthias Tichy},
      title        = {Supporting the Comprehension of Data Analysis Scripts},
      booktitle    = {Companion Proceedings of the 34th {ACM} International Conference
                        on the Foundations of Software Engineering, {FSE} 2026},
      publisher    = {{ACM}},
      year         = {2026},
      url          = {https://doi.org/10.1145/3803437.3806402},
      doi          = {10.1145/3803437.3806402},
      eprint       = {2604.15963},
      eprinttype   = {arXiv},
      eprintclass  = {cs.SE}
   }
   ```

   </details>

For general publications on flowR, please check the [main flowR Repository](https://github.com/flowr-analysis/flowr?tab=readme-ov-file#-publications-on-flowr).


## Use

This section provides a brief overview of the features provided by this extension and how to use them. See [below](#installing) for instructions on how to install the extension.

### Prerequisites

Installing the extension is sufficient for all features!
Yet, flowR may benefit from a local R installation (which has to be available on your `PATH`) so it can incorporate your local R setup into its analysis.

Additionally, we recommend using the [R extension](https://marketplace.visualstudio.com/items?itemName=REditorSupport.r) for Visual Studio Code or the [R extension](https://open-vsx.org/vscode/item/?itemName=REditorSupport.r) for Positron along with this extension. For more information on R development in Visual Studio Code, you can also check out [this helpful article](https://code.visualstudio.com/docs/languages/r). In case of migration from RStudio to Positron you can also check out [this article](https://positron.posit.co/rstudio-keybindings.html).

### Linting

By default, the extension enables all linting rules available in *flowR* except `code-clones` (experimental), `naming-convention`, `roxygen-arguments`, `syntactically-valid` and `true-false-abbreviation`; extensive information about the rules can be found on the [wiki page](https://github.com/flowr-analysis/flowr/wiki/Linter). The rules *flowR* ports from `R CMD check` (such as `dependency-declaration`, `documentation-mismatch` or `s3-method-consistency`) and the package-structure rules `software-has-license` and `software-has-tests` are only applied when the file is part of an R package (i.e. a `DESCRIPTION` file is present up the directory tree), so they do not add noise to standalone scripts. You can adjust the enabled rules under `vscode-flowr.linter.enabledRules`. Some linters additionally ship with code actions in the form of quick fixes which, once invoked, automatically edit or remove the relevant code snippet.

To manually invoke the linter, you can use the "Code Quality Analysis (Linter)" command. Additionally, you can modify under what conditions the linter automatically refreshes its results in the extension's settings.

![A screenshot of a deprecated function linting result](https://raw.githubusercontent.com/flowr-analysis/vscode-flowr/refs/heads/main/media/lint-match.png)

Linting results found in the code will be highlighted with a squiggly line underneath them, and will additionally appear in VS Code's Problems view. Hovering over a linting results also provides a link to the relevant wiki page, where you can find more information about the rule and potential fixes.

![A screenshot of a set of linting results in the Problems view](https://raw.githubusercontent.com/flowr-analysis/vscode-flowr/refs/heads/main/media/lint-problems-view.png)

For issues that have quick fixes available, you can use the lightbulb icon in your code window, hover over the ⚠️ icon in VS Code's Problems view, or use the builtin Quick Fix command.

![A screenshot of a quick fix suggestion for a naming convention mismatch](https://raw.githubusercontent.com/flowr-analysis/vscode-flowr/refs/heads/main/media/lint-quick-fix.png)

### Notebook Cells

For R Markdown, Quarto, Sweave, `# %%` scripts and Jupyter notebooks, flowR relates the cells to each other (which cell reads what another provides, for variables, packages, files and global state such as the random seed). The status bar shows whether the cells run top to bottom ("runs top to bottom", "out of order" or "cells in a cycle"), how many runs are not reproducible, and how many notes there are on reruns that change results, such as `x <- x + 1`. Click it for the reads that fail, the notes, how the cells read each other, and a working order, or to reorder the cells. The `notebook-cell-order` linting rule reports the same as diagnostics with quick fixes that reorder the cells, with or without the text above each, or, when the cells need each other in a cycle, move one statement into a cell of its own. For Jupyter notebooks, the order in which you ran the cells marks them as edited, missing something, out of order, repeated, or stale (shown beside each cell), and "Show Cells Affected by This Cell" lists the cells that need to rerun after a change. "Show Cell Dependency Graph" and "Show Cell Order Tree" draw the cells as diagrams. The **Notebook Cells** entry in the flowR sidebar shows the same status with its details and actions, and an icon with a short text at the end of the first line of each cell, like a CodeLens, says whether it runs (check), fails when the notebook runs top to bottom (cross), changes its result on a rerun (repeat arrow), or ran out of date (clock); hover over it for the reason. The status bar, the sidebar entry and the icons can be switched off with `vscode-flowr.cellOrder.enabled`. The folder `examples/notebooks` has a notebook for each of these cases.

In a Jupyter notebook, after you edit a cell that already ran, "Rerun N affected cells" (in the status bar of the cell, the notebook toolbar and the Notebook Cells view) runs that cell and every cell that reads from it again, in an order they run in. Once cells ran, each cell also says what running it next means: safe, blocked (with what it needs and which cell provides it), stranding the notebook so that no order runs the cells left, or, for a cell that ran, that a rerun unblocks others. This shows in the status bar of each Jupyter cell, after the icon at the end of its first line, and in the "Next steps" section of the Notebook Cells view.

In R Markdown, Quarto, Sweave and `# %%` files, the chunks that flowR runs in the R terminal ("Run with N affected chunks" below, or "Rerun Out-of-Date Notebook Cells") count as runs, so these files get the same run states, next steps and reruns. An edit inside a chunk that ran marks it edited, reordering the chunks keeps their runs; adding, removing or moving chunks by hand, closing the R terminal, or "Forget the Chunk Runs of Text Notebooks" forgets them. Chunks run with the lenses of the R extension itself are not seen.

With the [R extension](https://marketplace.visualstudio.com/items?itemName=REditorSupport.r) installed, its lenses above each chunk (Run Chunk, Run Above, ...) gain "Run with N affected chunks": it runs the chunk and the chunks that read from it in the R terminal, in an order they run in (`vscode-flowr.cellOrder.runLenses`). If another extension such as Error Lens or the GitLens line blame already writes at the end of the line, turn the cell status there off with `vscode-flowr.cellOrder.inlineStatus`.

For a plain script in a workspace whose files read of each other, the status bar instead shows how the files run together: whether a file such as `main.R`, a makefile, `_targets.R` or a package `DESCRIPTION` says in which order they run, or else an order that works. The `project-entry-point` linting rule offers a quick fix that creates a `main.R` sourcing the files in that order. "Show File Dependency Graph" and "Show File Order Tree" draw every file of the workspace with what it reads of the others. This needs the internal flowR engine, as it analyzes the files on disk.

### Slicing

Slicing describes the process of reducing a program to just the parts relevant to a specific variable or figure. A backward slice includes all parts of the program that a variable or figure depends on (the *relevant code*), while a forward slice includes all parts of the program that a variable has an *influence* on.

With the extension loaded, select a variable you are interested in and either press <kbd>Alt</kbd>+<kbd>S</kbd> to highlight a backward slice for it once or <kbd>Alt</kbd>+<kbd>P</kbd> to mark the position and continuously update the backward slice as you edit the file. With the command palette (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>), you can additionally highlight forward slices.

The editor will gray out all code that is not part of the generated slice.
By default, the editor will also show you a reconstruction of any backward slices in a separate view (this can be changed in the settings).

If you want to clear the slice highlight, press <kbd>Alt</kbd>+<kbd>C</kbd> or use the icon in the upper right of your editor:

![Clear Slice](https://raw.githubusercontent.com/flowr-analysis/vscode-flowr/refs/heads/main/media/clear-slice.png)

Note, that there are other ways to slice, for example with the [Dependency View](#dependency-view).

#### Detailed Explanation

You can generate a [backward slice](https://github.com/flowr-analysis/flowr/wiki/Terminology#program-slice) of the currently highlighted variable in any R code by using the "Show Relevant Code for Cursor Position Once (Backward Slice)" command. All code that is not part of the generated slice will then be grayed out. To generate a forward slice, use the "Show Influence for Cursor Position Once (Forward Slice)" command.

Optionally, you can also use one of the two "Toggle Slice" options, which will automatically cause the slice to be updated when code changes occur or when the cursor is moved.

You can also view the reconstruction of a piece of code based on the current backward slice. The "Show Current Backward Slice in Editor (Reconstruct)" command opens a view next to the current editor that will automatically update the reconstruction as you slice. By default, this should be shown to you automatically whenever you create a backward slice (but this can be changed in the settings).

To clear the slice highlighting, use the "Clear Current Slice Presentation" command or the crossed out eye icon in the upper right of the editor.

If a slice comes out empty, flowR tells you why (for example, the cursor is not on an R expression, the file has syntax errors flowR could only partially recover from, the slices of the marked positions have nothing in common, or flowR itself failed): as a warning when you sliced explicitly, in the status bar while the slice updates continuously, and in the reconstruction.

If you close the reconstruction (or the diff view, see the `vscode-flowr.style.sliceDisplay` setting), it stays closed until you clear the slice or explicitly open it again with "Show Current Slice in Editor (Reconstruct)".

When you mark multiple positions (<kbd>Alt</kbd>+<kbd>P</kbd>), the editor shows the union of their slices by default. Use "Toggle Union/Intersection of Position Slices" (setting `vscode-flowr.slice.positionCombination`) to only show the code that is part of the slice of *every* marked position.

"Removal Slice" (editor context menu, or the trash button next to a [dependency](#dependency-view)) marks the statements only the expression under the cursor (or the dependency) needs, and shows the script without them in a diff view. Example: removing `plot(helper)` also removes `helper <- raw$a * 2` if nothing else uses `helper`, but keeps `raw <- read.csv(...)` if `raw` is used later. A removed plot takes its `png()`/`dev.off()`, its `ggsave()` and a `library()` only it needs with it; removing a `ggsave()` removes the plot it saves. Statements inside loops and blocks are removed on their own, comment lines right above removed code go with it. Statements the rest of the script needs in part are kept whole.

"Toggle Negative Slice" (setting `vscode-flowr.slice.negative`) inverts every slice: the slice itself is grayed out and the reconstruction shows the remaining code, which is useful to see what you can cut. "Fold Code Outside the Slice" folds the grayed out regions (in negative mode, the slice itself); clearing the slice unfolds them again.

![A screenshot of the extension being used to reconstruct a slice](https://raw.githubusercontent.com/flowr-analysis/vscode-flowr/refs/heads/main/media/reconstruct.png)

### Dependency View

![A screenshot of a dependency diagram for a piece of code](https://raw.githubusercontent.com/flowr-analysis/vscode-flowr/refs/heads/main/media/dependencies.png)

Using the extension, the sidebar should contain a flowR icon whose **Overview** view holds more information on the current file, listing the libraries loaded, the files read and written, and the sourced scripts. If you expand the respective sections, clicking on the found entries should open them in the editor. The arrow buttons next to an entry (also in its context menu) [slice](#slicing) for it: backward for the code it depends on, forward for the code it influences. Entries are grouped by dataset, file or package. Paths show the file name (shortened in the middle if long) with the folder aside; calls show the function with its package aside (`filter`, *from dplyr*). Entries name the variables the data comes from and goes to: `filter(df) → small`, `data.csv → raw`, `small → out.csv`. Clicking an entry highlights its code and grays out the entries that do not relate to it (neither in its backward nor forward slice). <kbd>Alt</kbd>+<kbd>D</kbd> ("Locate in Dependency View") selects the entry of the code under the cursor. Empty categories are collected in a "No findings" group at the bottom. Categories use the colors of the [line indicators](#line-category-indicators) (theme colors `vscodeFlowr.category.*`).

#### Line Category Indicators

A slim colored bar next to the line numbers (and a mark in the overview ruler) shows what a line does. It appears when you open an R file. A line with several categories shows the one furthest along the analysis (library and plot: plot). Hover the line's code for the categories and the reason, e.g. `dplyr::select(...)` counts as a library dependency because `::` loads the package without `library()`.

| Color | Category |
|-------|----------|
| green | library loads |
| teal | remote installs |
| light green | sourced scripts |
| blue | imported data |
| sky blue | data transformations (dplyr, tidyr, `merge`, `subset`, `aggregate`, ...) |
| purple | statistical tests |
| pink | tests |
| orange | visualizations |
| vermillion | outputs |
| yellow | calls needing an interactive session (`View`, `browser`, ...) |

Only categories enabled in the dependency view are marked. Toggle the bars with the color button in the dependency view's title bar or `vscode-flowr.style.lineCategoryIndicators`.

### Search

"Search Variables, Functions and Strings" (search button in the dependency view, or the command palette) searches the current file using flowR's dataflow graph.

- Suggestions appear as you type, with a summary such as *2 definitions · 3 uses · passed to filter() · flows into clean*. Parts of names match too: `csv` finds `measurements.csv`, `md` finds `my_data`.
- The buttons in the search bar show or hide variables, functions, called functions and strings. `@variable`, `@function`, `@call` and `@string` (or `@v`, `@f`, `@c`, `@s`) filter a single search; typing `@` lists them.
- Picking a result lists its definitions, uses and calls, and where its value goes, one line each. `@def`, `@use`, `@call` and `@flow` narrow the list (also in the first step, e.g. `clean @use`). Moving through it previews the location, Enter jumps there.
- Other text is searched literally ("Find ... in the code").

### Document Symbols

flowR provides symbols for the outline, breadcrumbs and *Go to Symbol in Editor* (<kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>O</kbd>) in R and R Markdown: assigned variables and functions (nested by function), and dependencies such as libraries, imported data, plots and outputs. If the R extension's language server runs, it already lists assignments, so flowR only adds the dependencies. Change this with `vscode-flowr.symbols.withRLanguageServer` (`full`, `off`); `vscode-flowr.symbols.enabled` turns the symbols off.

### Package Information

Hovering over a call in an R file tells you which package it stems from — for example, hovering over `map` after `library(purrr)` shows *`map` is provided by the `purrr` package*, together with details resolved from flowR's [signature database](#signature-database): its recorded version, a link to its real source and documentation, and whether it is deprecated, can throw, or is an S3 generic. Hovering over the package name inside `library(pkg)`/`require(pkg)` shows that package's database version, function count, and CRAN link.

<kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+click (Go to Definition) resolves to: a locally defined function or variable's own definition; a package function's exact source line on GitHub (e.g. `ggplot()` opens `github.com/cran/ggplot2/blob/<version>/R/plot.R#L106`); or a `library(pkg)`/`require(pkg)` name's CRAN page.

Set `vscode-flowr.packageInfo.enabled` to `false` to turn these hovers, Go to Definition and Find References off, for example to rely only on another R language server.

### Autocompletion

Once a script `library()`s a package the [signature database](#signature-database) knows, the extension suggests that package's exported functions as you type, and — once you're inside a call's parentheses — its documented argument names (already-supplied named arguments are excluded). A signature-help tooltip, triggered by `(` and `,`, shows the full parameter list as you fill in a call. Suggestions are labeled with their originating package, and note on hover that they come from flowR's signature database.

If the [R extension](https://marketplace.visualstudio.com/items?itemName=REditorSupport.r)'s language server is available (it is installed, `r.lsp.enabled` is on, and R's `languageserver` package is installed), the two harmonize instead of competing: that server completes from your actual R session, so by default flowR only adds what it cannot know — functions, arguments and package names of packages you do not have installed. `vscode-flowr.completion.withRLanguageServer` switches this to `full` (suggest everything, duplicates included) or `off` (leave R completions entirely to the language server). This is decided per keystroke, so installing, disabling or reconfiguring either extension takes effect without a window reload.

### MCP Server

On desktop, flowR registers its [MCP server](https://github.com/flowr-analysis/flowr/tree/main/mcp) (`@eagleoutice/flowr-mcp`, started with `npx`, Node 22 or newer) with VS Code (1.101 or newer), so MCP clients such as Copilot's agent mode can slice, lint and query R code with flowR. The server brings its own flowR and signature database. Turn it off with `vscode-flowr.mcp.enabled`.

### Project View

When the open workspace contains an R project manifest — a `renv.lock`, a `DESCRIPTION`, or an `rv.lock`/`rproject.toml` — a **Project** tab appears in the flowR sidebar. It lists the libraries each manifest declares and, for every one, whether flowR's [signature database](#signature-database) knows it: matched (with the database version), a base package bundled with R, unmatched, or unavailable. The tab is hidden when no manifest is detected. The [dependency view](#dependency-view)'s **Libraries** category similarly annotates every `library()`/`require()` call it finds with the resolved database version, once known.

### Signature Database

flowR resolves the exports, definitions, versions and dependencies of R packages from a precomputed *signature database*, so [hovers, go-to-definition](#package-information) and [autocompletion](#autocompletion) work out of the box without a local R installation. It also backs the [project view](#project-view)'s manifest matching and dependency resolution during slicing.

The **Signature DB** tab in the flowR sidebar shows what is actually downloaded, browsable down to individual packages, versions and functions:

* **Base R** — the packages that ship with R itself (`base`, `stats`, `utils`, …). Required for any symbol resolution to work at all, and cannot be removed once downloaded (it can still be re-synced).
* **Current CRAN** — the latest version of every current CRAN package. Its data is split into shards you can download independently: the top (most-used) packages only, for a fast/small download, or the full set. It also embeds its own copy of the Base R data, so it can resolve base symbols on its own.
* **Full CRAN History** — every historical version of every CRAN package, for cases where a script pins an older version.

Use the download icon on the view's title bar to sync everything that is missing, or the download/remove icons on an individual scope's row to fetch or delete just that one — for **Current CRAN** you are asked which shard(s) you want. Nothing is downloaded automatically unless `vscode-flowr.config.solver.sigdb.autoSync` is enabled. The search icon (on the title bar, or on a specific scope's row to search only within it) looks up a package or function directly, and understands the same syntax as flowR's own `:signature` REPL query: a bare package name, `pkg::fn`, `pkg@version`, `pkg@version::fn`, and `*`/`?` glob wildcards in any part (e.g. `ggplot2@3.*::ggp*`); searching for a bare function name looks across every downloaded package. You can also point the extension at an additional local database directory via `vscode-flowr.config.solver.sigdb.customPath`.

The active database (which scopes are downloaded) is shown when hovering the flowR status-bar item and in the REPL banner.

In the browser (e.g. on [vscode.dev](https://vscode.dev)), the extension ships with the **Base R** scope bundled, since the other scopes cannot be downloaded there. Package information and suggestions for CRAN packages such as `dplyr` or `ggplot2` are therefore unavailable in the browser.

### Value Resolution

You can get information on the values inferred by flowR by hovering over variables in R source files. This will show you a summary of the inferred values, including types and possible values.

### Dataflow

You can generate and view the dataflow graph for any R source file by using the "Show Dataflow Graph" command while the file is open in the active editor (open the command palette with <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd> and search for the command). The dataflow graph will then be displayed in an interactive tab on the side, where you can pan and zoom to inspect it. There is also a simplified version that contains less details!

In the future, we plan on including the ability to select nodes in the dataflow graph and have relevant code sections highlighted, and vice versa.

![A screenshot of a dataflow diagram for a piece of code](https://raw.githubusercontent.com/flowr-analysis/vscode-flowr/refs/heads/main/media/dataflow.png)

### REPL

flowR offers a [REPL](https://github.com/flowr-analysis/flowr/wiki/Interface#using-the-repl), a "read-eval-print loop", which allows you to interactively explore the features of flowR. You can open a new REPL either with the "Launch a new flowR REPL" command (in the command palette which you can open with <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>) or by clicking on the shell icon of the flowR sidebar:

![How to open the flowR REPL](https://raw.githubusercontent.com/flowr-analysis/vscode-flowr/refs/heads/main/media/repl.png)

This opens a new terminal in which you can interact with the (local) flowR installation:

![A screenshot of the flowR REPL](https://raw.githubusercontent.com/flowr-analysis/vscode-flowr/refs/heads/main/media/repl-sample.png)

## Installing

### From Visual Studio Marketplace

You can get the extension here: <https://marketplace.visualstudio.com/items?itemName=code-inspect.vscode-flowr>.

<details><summary>Example Installation</summary>

   ![How to install the extension](https://raw.githubusercontent.com/flowr-analysis/vscode-flowr/refs/heads/main/media/gif/install-extension-opt.gif)

</details>

### From Open VSX
You can get the extension here: <https://open-vsx.org/extension/code-inspect/vscode-flowr>.


### From GitHub Release

You can find official releases of the extension in the [Releases](https://github.com/flowr-analysis/vscode-flowr/releases) section of the repository. Simply select the version you would like to download, open up the asset's section at the bottom, and download the `vscode-flowr-[version].vsix` contained in it.

From Visual Studio Code, open the Extensions tab and click on the three dots in the top right to select "Install from VSIX..." Alternatively, you can use the Command Palette to select the option directly. Then, you can select the `vsix` file you downloaded to install it.

This works the same way in Positron. The repository for Visual Studio Code is the same as the one for Positron, so you can use the same `vsix` file.

### From Build Artifact

You can easily download the most recent build of the extension by heading to the [Actions tab](https://github.com/flowr-analysis/vscode-flowr/actions/workflows/package.yml), where you will find a list of runs. Selecting the most recent run will display a summary of it, at the bottom of which you can find the Artifacts section and the `Extension vsix` artifact. Download it and unzip it.

Then, you can install it the same way as you would the `vsix` downloaded [from GitHub Releases](#from-github-release).

## Issues and Feature Requests

If you have an issue with the extension, or you have a good idea for a new feature, you can open an issue from within the extension, prefilled with information about your setup.

To do so, press the feedback button in the [dependency view](#dependency-view) or run "flowR: Give Feedback (Opens Browser)".

## Development

### Building and Running from Source

After cloning the repository, required dependencies can be installed using [npm](https://www.npmjs.com/):

```shell
npm ci
```

Note that this does not install [R](https://www.r-project.org/), which is also not strictly required for development, but (obviously) highly encouraged.

Opening the cloned repository in Visual Studio Code allows using the [existing launch configurations](https://github.com/flowr-analysis/vscode-flowr/blob/main/.vscode/launch.json) which can launch Visual Studio Code with the extension enabled. To use them, open the Run and Debug view and press the Run button at the top, or use the <kbd>F5</kbd> shortcut to start debugging.

You can then open the [example folder](https://github.com/flowr-analysis/vscode-flowr/tree/main/example) contained in this repository to try out the extension for yourself.

To build the extension into a `vsix` file, see [this documentation article](https://code.visualstudio.com/api/working-with-extensions/publishing-extension).

This will also work for Positron, as the extension is the same for both Visual Studio Code and Positron.

### Testing

`npm test` runs the test suite in a desktop instance of Visual Studio Code (on a headless Linux machine, run it with `xvfb-run`). `npm run test-web` runs the browser-capable part of the suite in the web version of Visual Studio Code (headless Chromium; install it once with `npx playwright install chromium`). The CI runs both.

### Releasing and flowR Updates

A commit on `main` whose message starts with `[release:patch]`, `[release:minor]` or `[release:major]` bumps the version, publishes the extension, and uses the matching `# Version` section of the [changelog](CHANGELOG.md) as release notes.

The `flowr-update` workflow checks daily (and whenever it is triggered manually or by a `flowr-release` repository dispatch) whether a newer flowR version is available. If so, it updates the dependency, records it in the changelog (`scripts/bump-flowr.mjs`), runs the desktop and web tests and, only if they pass, opens (or updates) a pull request titled `[release:<step>] Bump to flowR <version>`. Squash-merging it with that title releases the update. The workflow needs a `RELEASE_TOKEN` secret allowed to push branches and open pull requests, so that the pull request triggers the regular CI.

### Git Hooks

This repository contains some git hooks to ensure that linting and other actions happen. Register these hooks by running:

```shell
git config core.hooksPath .githooks
```

### Contributors

<a href="https://github.com/flowr-analysis/vscode-flowr/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=flowr-analysis/vscode-flowr"  alt="vscode-flowR Contributors"/>
</a>

----

_vscode-flowr_ is part of _flowr_, which is actively developed by [Florian Sihler](https://eagleoutice.github.io/portfolio/) under the
[GPLv3 License](LICENSE).\
It is partially supported by the German Research Foundation (DFG) under the grant [504226141](https://gepris.dfg.de/gepris/projekt/504226141) ("CodeInspector").

