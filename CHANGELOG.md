# Version 0.8.10 (2027-01-02)
- Update to flowR 2.17.25: faster dataflow analysis, slicing and search; forward slices include the code whose execution depends on a changed branch or loop; hovers show whole doubles such as `2` without the `L` of integers
- Slices keep calls of package functions that may change an object they are given: if flowR does not know whether a value is an environment (such as an R6 object), removing a plot of it may now keep the code, as it may affect what reads the value afterwards
- Offer flowR's new linting rule `package-version`, which reports packages in versions its configuration excludes
- VS Code for the Web: read the bundled base R signatures with flowR 2.17.25
- Dependencies: no known vulnerabilities in `npm audit`

# Version 0.8.9 (2026-12-06)
- Update to flowR 2.17.21: run states say which cell an out-of-order cell used and which it gets top to bottom, cells moved after they ran are flagged, and stale cells say what their source provides
- Next steps: once cells ran, each cell says what running it next means, safe, blocked (with what it needs and which cell provides it), stranding the notebook, or a rerun that unblocks others, in the cell status bar of Jupyter notebooks, the hover and text after the first line of each cell, and a "Next steps" section of the Notebook Cells view
- Text notebooks (R Markdown, Quarto, Sweave, `# %%`): chunks run through flowR in the R terminal ("Run with N affected chunks", "Rerun Out-of-Date Notebook Cells") count as runs, so these notebooks get run states, next steps and reruns as Jupyter notebooks do. An edit in a chunk that ran marks it edited, reordering the chunks keeps their runs, other edits that add or move chunks, closing the R terminal or "Forget the Chunk Runs of Text Notebooks" forget them

# Version 0.8.8 (2026-12-05)
- Update to flowR 2.17.20: cell order of notebooks is faster again on larger notebooks, allows freer orders (repeated and non-standard runs), finds chunks and their labels as knitr does, and orders cells by what R binds and draws (own functions shadowing plot functions, columns through nested pipes, `source`d files, reads in loops); dataflow fixes for plots, quotes, `pacman::p_load`, branches and S3 methods

# Version 0.8.7 (2026-11-30)
- Needs flowR 2.17.15 or later, the first release with its notebook and project analyses and complete "reads ... from" texts for cells
- Notebook cells: a status bar item says whether the cells of an R Markdown, Quarto, Sweave, `# %%` or Jupyter notebook run top to bottom, which runs are not reproducible, and which reruns change results. The `notebook-cell-order` linting rule flags reads before their cell, with quick fixes that reorder the cells (with or without the text above each) or, for cells that need each other in a cycle, move one statement into a cell of its own. Jupyter cells show their run state (edited, missing, out of order, repeated, stale), and new commands draw the cell dependency graph and the cell order tree
- Notebook cells in the sidebar and the margin: a "Notebook Cells" view in the flowR sidebar shows the status (checkmark or warning) with the failing reads, notes, unreproducible runs, the working order, reorder and split actions, and the diagrams, as the flowR playground does; an icon with a short text at the end of the first line of each cell, like a CodeLens, says whether it runs, fails top to bottom, changes its result on a rerun (repeat arrow), or ran out of date (hover over it for why). Example notebooks for each case are in `examples/notebooks` (launch configuration "Run Extension on Notebook Examples")
- Overview: a file opened while another is still analyzed is no longer left unanalyzed until its next edit
- Hovers explain the icons: the Notebook Cells view (now with smaller status icons) and the cell icons say what each icon means, the overview says what the color of each category and dot means and why an entry is grayed out; a notebook already open when VS Code starts gets its status and cell icons without an edit; the overview, the Notebook Cells view, the cell icons and the linter no longer stay empty when flowR is asked before its parser is loaded (e.g. in a restored window)
- Jupyter notebooks: after an edit, "Rerun N affected cells" in the status bar of an out-of-date cell, in the notebook toolbar ("Rerun Out-of-Date Notebook Cells") and in the "Out of date" section of the Notebook Cells view runs the edited cells and those that read from them again, in an order they run in. Text notebooks (R Markdown, Quarto, Sweave, `# %%`) have no run state VS Code can execute, so they do not offer it
- Works alongside other extensions: with the R extension (REditorSupport.r) installed, its lenses above each chunk of R Markdown, Quarto, Sweave or `# %%` cells (Run Chunk, Run Above, ...) gain "Run with N affected chunks", which runs the chunk and those that read from it in its R terminal, in an order they run in (setting `vscode-flowr.cellOrder.runLenses`). The cell status at the end of the line can be turned off with `vscode-flowr.cellOrder.inlineStatus` when Error Lens or the GitLens line blame already write there; the Jupyter rerun sits next to Run All in the notebook toolbar
- Notes on reruns: a cell that builds on its own result (`x <- x + 1`), draws on the plot of another, or reads a name several cells set gets an information diagnostic that says what to rerun first
- Project files: for a script in a workspace whose files read of each other, the status bar says whether a file such as `main.R` runs them in order, lists a working order, and offers the `project-entry-point` quick fix that creates a `main.R` sourcing them. "Show File Dependency Graph" and "Show File Order Tree" draw every file of the workspace with what it reads of the others
- Offer flowR's new linting rules `notebook-cell-order`, `project-entry-point` and `autoload-files`, and carry out quick fixes that change another file, creating it if needed
- Dependencies: no known vulnerabilities in `npm audit` (overrides for `glob`, `minimatch` and `serialize-javascript` in the build and test tools)
- Update to flowR 2.17.10, whose dataflow analysis is several times faster on larger scripts
- Edits continue the analysis of the document instead of starting over: each document keeps its analyzer and hands every new version to flowR's `updateFile`, with flowR's incremental dataflow analysis turned on, so an edit to the last statement or a comment does not analyze the whole script again

# Version 0.8.6 (2026-11-21)
- Show flowR's new "Interactive Calls" dependency category (`View`, `browser`, ...) and offer its new linting rules (`overwritten-file`, `secret-exfiltration`, `process-state-in-session`, `call-contracts`, `interactive-functions`, and the experimental, disabled by default `code-clones`)
- Offer flowR's MCP server to the editor's MCP clients on desktop (`vscode-flowr.mcp.enabled`)
- Complete the columns of data frames after `df$`, `df[["` and `df[, "`, using the shape flowR infers (columns it is sure of first)
- Update to flowR 2.17.9; removal slices are now computed by flowR (`removal` option of the slice query) instead of by the extension
- A fully downloaded signature database no longer slows down the extension: file hashes, the opened databases and the known package names are cached instead of being recomputed on every completion, hover and tree refresh
- Update to flowR 2.16.2 and offer its new `unused-import`, `unclosed-connection`, `unescaped-arguments` and `namespace-access` linting rules (enabled by default)
- Line indicators use the middle lane of the scrollbar, so lint warnings no longer paint over their color
- Dependency view: entries from sourced scripts open that script and name it; the last enabled category cannot be disabled (an empty list means all)
- Toggles (negative slice, union/intersection, line indicators, categories) write where the setting is set, not always to the user settings
- Slice keybindings and the clear button also work in R Markdown; removal marks disappear on edit
- Dependency view: selecting an entry grays out the unrelated entries (instead of dimming code); Alt+D locates the code under the cursor in the view; empty categories are grouped under "No findings"
- Removal slices remove statements in loops and blocks, a plot's `png()`/`dev.off()`/`ggsave()`, comment lines above removed code, and parts of shared lines; the calls between a device and its `dev.off()` go together, also for plot functions flowR does not know (e.g. `stm::cloud`)
- Update to flowR 2.16.4 and offer its linting rules ported from `R CMD check` (e.g. `dependency-declaration`, `documentation-mismatch`, `call-arguments`, `rd-files`), enabled by default for files inside an R package
- Data transformations, the variables data comes from, plot titles and the files plots are saved to now come from flowR instead of the extension's own heuristics, so a call combining several variables reads `merge(a, b) → m` and an output names what it writes (`p → growth.png`)
- The dependency view now also refreshes when lines are inserted above all code (e.g. pressing Enter at the start of the file), which previously left stale line numbers
- Findings of scripts loaded with `source()` no longer appear in R Markdown files that source them, and quick fixes are now also offered in R Markdown
- Continuous slices (position slices and following the cursor) always show the slice of the latest edit: results of earlier keystrokes that finish late are discarded, and updates requested while slicing are no longer dropped
- Parse with the official r-lib release of tree-sitter-r (1.3.0)
- Colored bars next to the line numbers mark lines that load libraries, import data, source scripts, transform data, test, plot or write outputs (`vscode-flowr.style.lineCategoryIndicators`); hovering the line explains them
- Slice for a dependency directly with the arrow buttons next to it in the dependency view
- Search a file's variables, functions and strings using the dataflow graph ("Search Variables, Functions and Strings", also in the dependency view), with part-of-name matching, filter buttons and `@` filters
- Document symbols (outline, breadcrumbs, Go to Symbol) for assignments, functions and dependencies; next to the R language server only dependencies (`vscode-flowr.symbols.*`)
- Toggle the line indicators with a button in the dependency view
- The Signature Database and Project views start collapsed
- Removal slices: mark the statements only the expression under the cursor (or a dependency) needs, with a diff of the script without them
- Dependency view: entries grouped by dataset, file or package; file names instead of long paths; `filter(df) → small` (from dplyr) instead of `function "dplyr::filter"`, `data.csv → raw` for imports; clicking highlights the code; empty categories grayed out at the bottom
- New category for data transformations (dplyr, tidyr, `merge`, `subset`, `aggregate`, ...); categories ordered along the analysis; plots named by title, variable or saved file
- One line indicator color per line: setup in greens, data in blues, results in orange and vermillion
- Position slices can show the intersection instead of the union of all marked positions (`vscode-flowr.slice.positionCombination`, "Toggle Union/Intersection of Position Slices")
- Negative slices (`vscode-flowr.slice.negative`, "Toggle Negative Slice") gray out the slice and reconstruct the remaining code, and "Fold Code Outside the Slice" folds the grayed out regions
- The diff view and the reconstruction no longer open each other in turn, and a closed reconstruction or diff view is not reopened automatically until the slice is cleared
- A syntax error in one place (e.g. in another R Markdown chunk) no longer disables value hovers, slicing and package information for the whole file
- Large files no longer stall the editor after opening them: the linter runs once per document version, shared by diagnostics and quick fixes, instead of twice
- An empty slice now explains why it is empty (no R expression at the cursor, syntax errors, no code in common, or a flowR failure) instead of silently showing nothing
- Linting failures and failing linting rules are reported, and the dependency view marks results that are stale or incomplete because of syntax errors
- Following the cursor with a slice waits until the cursor rests instead of re-slicing on every selection change
- New setting `vscode-flowr.packageInfo.enabled` turns off flowR's package information hovers, Go to Definition and Find References
- In the browser, the bundled Base R signature database is now loaded, so hovers and suggestions for base packages work and scripts that load a base package with `library()` no longer fail to analyze
- In the browser, R Markdown files are recognized, and the linting rules for R package code apply to files in an R package

# Version 0.8.4 (2026-08-01)
- Update to flowR 2.13.8: a braceless loop body (`for(f in files) read.csv(f)`) is no longer mistaken for a quotation, so its reads/writes show up in the dependency view and its symbols are linted; `.Rmd` chunk options parse correctly; and package versions are also guessed for orphan dependencies
- No longer suggest function and argument names inside a string literal, including multi-line and raw strings (`r"(...)"`), while still completing package names inside `library("...")`
- Hovers no longer claim a signature-database origin for calls flowR models itself (primitives like `+`, `if`, and configured built-ins), and stop marking every parameter of such a call as optional; they now also show flowR's own call properties (e.g. `pure`, `reads`) and which argument is returned
- Read `DESCRIPTION` and `rproject.toml` in the project view through flowR's own file API instead of extension-side regexes, so the two stay in step; `uvr.toml` projects are now recognized as well
- Offer the `syntactically-valid` linting rule in the `vscode-flowr.linter.enabledRules` setting, which flowR has but the setting did not list

# Version 0.8.3 (2026-07-25)
- Update to flowR 2.13.3, fixing cursor-position resolution so slicing, reconstruct, value hovers and package links no longer come up empty or resolve to a too-broad node (e.g. a whole `cat(x)` call instead of the `x` under the cursor)
- Harmonize autocompletion with the R extension's language server instead of switching off whenever it is installed: flowR now adds what that server cannot know (functions, arguments and package names of packages you do not have installed), configurable via the new `vscode-flowr.completion.withRLanguageServer` setting
- Fix autocompletion being silently unavailable depending on which extension activated first, or when the R extension is installed without R's `languageserver` package
- Hover and Go to Definition now work for functions called via `::`/`:::`, without needing a `library()` load, since the namespace is already explicit in the source
- Fix autocompletion not re-opening the suggestion list for a function's arguments after accepting its name
- Drop the redundant absolute file path from linter messages, which already point at their file via the editor and the Problems panel
- Render namespaced calls in the dependency view as `pkg::fn` instead of stringifying their identifier (e.g. `map,purrr,false`)
- Fix a "No view is registered" error after an update by registering the contributed tree views synchronously instead of behind a timer, while keeping their analysis lazy
- A partially downloaded signature database (e.g. only "Top CRAN") now reports its missing packages as unavailable instead of erroring, mounting only the shards actually on disk; manifest parses are cached, so hovers and completions no longer re-read many megabytes each time
- Hide the undeclared/unused dependency categories from the dependency view overview
- Remove the local telemetry commands and their build flag

# Version 0.8.2 (2026-07-21)
- Update to flowR 2.13.1, fixing a webpack bundling break caused by flowR's new doc-files module
- Autocomplete package names for library, attach and similar calls, with the newest known version shown alongside
- Use proper R partial argument matching for argument name completion and signature help
- Show S3 and S4 class ownership and more accurate doc links in the signature database view and hovers
- Suggest similar package names on hover when a library call references an unknown package
- Add a "Guess Dependency Versions" command to the Dependency View, producing a Markdown report
- Fix Ctrl+hover incorrectly opening package doc pages, only Ctrl+click does now
- Ctrl+click a call to a package function to open its source, without underlining it in the editor
- Collapse "Go to Definition" on a function call to its body instead of listing both the call and the binding
- Fix Signature DB sync failing due to a wrong release tag and picking a shard codec this runtime can't decompress
- Warn when guessing dependency versions without the full CRAN history scope downloaded
- Support spaces and --param/--required filters in the Signature DB search, matching flowR's own query syntax
- Make the documentation link in the function hover more prominent
- Attribute bare calls to functions from R's other default-loaded packages (e.g. stats::acf) on hover, not just base
- Autocomplete functions from base and other default-loaded packages even without a library() call, and for pkg:: calls to any package, with the loaded-by-default package list configurable
- Hide dotted names like print.data.frame from autocompletion until you type the dot yourself, configurable via a new setting
- Fix a race where reopening the reconstructed slice editor could briefly show stale or empty content
- Fix autocompletion showing every function unfiltered right after typing a dot, instead of narrowing to what was typed

# Version 0.8.1 (2026-07-15)
- Update to flowR 2.12.3, various sigdb improvements

# Version 0.7.1 (2026-07-06)
- Improve hover-over and package presentation

# Version 0.7.0 (2026-07-06)
- Package Db, flowR 2.11.1

# Version 0.6.18 (2026-07-02)
- Fix auto-activate flowR sidebar

# Version 0.6.17 (2026-07-02)
- Update flowR to 2.10.10, Various Stability Fixes

# Version 0.6.16 (2026-05-31)
- Update flowR to 2.10.6, Improve Activation

# Version 0.6.15 (2026-05-28)
- Fix minor usability errors, improve zoom and pan

# Version 0.6.14 (2026-04-07)
- Update flowR to 2.10.3, Migrate Tree-Sitter

# Version 0.6.13 (2026-03-27)
- More Linting Rules per Default

# Version 0.6.12 (2026-03-26)
- Bump flowR (and fighting release tokens)

# Version 0.6.11 (2026-03-26)
- Bump flowR, Update Tests

# Version 0.6.10 (2026-02-03)
- Fixes, bump flowR to 2.8.15

# Version 0.6.9 (2026-01-17)
- Bugfixes and Call-Graph View

# Version 0.6.8 (2026-01-06)
- Bump flowR to 2.8.5

# Version 0.6.7 (2025-12-23)
- CFG Simplification Support

# Version 0.6.6 (2025-12-22)
- Improve flowR performance

# Version 0.6.5 (2025-12-21)
- Fix refresh for hover-over values

# Version 0.6.4 (2025-12-17)
- Selective Graph Views, Hover-Over Values, Bug-Fixes

# Version 0.6.3 (2025-10-20)
- Standardize rmd support

# Version 0.6.2 (2025-09-30)
- Preview: linter quickfix support

# Version 0.6.1 (2025-09-08)
- Automatically Updating Linter

# Version 0.6.0 (2025-09-05)
- Visualizations in the Dependency-View, Backward- and Forward-Slices

# Version 0.5.16 (2025-08-20)
- Bump flowR to 2.4.7

# Version 0.5.15 (2025-08-20)
- Bump flowR to 2.4.4

# Version 0.5.14 (2025-08-04)
- Update to flowR 2.2.15, web detection and minor fixes

# Version 0.5.13 (2025-05-13)
- Feedback Button and Description Updates

# Version 0.5.12 (2025-03-17)
- Update to flowR 2.2.12

# Version 0.5.11 (2025-02-25)
- Fix: drop `setImmediate`

# Version 0.5.10 (2025-02-25)
- Minor UI Improvements

# Version 0.5.9 (2025-02-23)
- Update to flowR 2.2.10, fix slices, improve docs

# Version 0.5.8 (2025-02-21)
- Bugfixes, Improved Sourcing, Simplified DFG

# Version 0.5.7 (2025-02-19)
- Tree-Sitter Patches

# Version 0.5.6 (2025-02-19)
- Tree-Sitter Patches

# Version 0.5.5 (2025-02-19)
- Improved Dependency View, More Configuration, Working REPL

# Version 0.5.4 (2025-02-17)
- Configuration Options for the Dependency Query

# Version 0.5.3 (2025-02-17)
- Improve the Dependency View Further, REPL for local use

# Version 0.5.2 (2025-02-16)
- Access to the flowR REPL

# Version 0.5.1 (2025-02-15)
- Dependency View

# Version 0.5.0 (2025-02-14)
- Support for flowR Tree-Sitter Backend

# Version 0.4.3 (2024-10-02)
- Fix: robustify against trailing paths

# Version 0.4.2 (2024-10-02)
- Support WSS (in the browser)

# Version 0.4.1 (2024-10-02)
- Support wss

# Version 0.4.0 (2024-10-01)
- Web-Able Extension

# Version 0.3.9 (2024-09-17)
- Fix: Dataflow-Graph Rendering for Recent FlowR Updates

# Version 0.3.8 (2024-09-14)
- Update to flowR 2.0.24

# Version 0.3.7 (2024-08-30)
- Update to flowR 2.0.17

# Version 0.3.6 (2024-08-28)
- Update to flowR 2.0.15

# Version 0.3.5 (2024-08-09)
- Indicate if a Graph Is Too Large for Mermaid

# Version 0.3.4 (2024-06-27)
- Update to flowR 2.0.11

# Version 0.3.3 (2024-06-25)
- Upgrade to flowR 2.0.10

# Version 0.3.2 (2024-06-02)
- Support for R 3.6.0

# Version 0.3.1 (2024-05-28)
- Upgrade to integrated flowR v2.0.2

# Version 0.3.0 (2024-05-11)
- Upgrade to [flowr v2.0.0](https://github.com/flowr-analysis/flowr/releases/tag/v2.0.0), see the [release notes](https://github.com/flowr-analysis/flowr/releases/tag/v2.0.0) for more information on the changes.

# Version 0.2.1 (2024-05-09)
- Documenting the new features in the README ([#83](https://github.com/flowr-analysis/vscode-flowr/pull/83)) and improving the command names.

# Version 0.2.0 (2024-05-07)
- Allow slicing for multiple cursors, automatic updates of the slice based on the selection, placement of markers and improved preview of reconstructed slice, all thanks to @ManuelHentschel in [#81](https://github.com/flowr-analysis/vscode-flowr/pull/81)!

# Version 0.1.1 (2024-04-13)
- Fixed dataflow display not taking up its max width correctly

# Version 0.1.0 (2024-04-10)
- Added a command to display a source file's dataflow graph

# Version 0.0.3 (2024-03-12)
- Wait for shell initialization before running commands to avoid errors on startup

# Version 0.0.2 (2024-03-12)
- Display additional information in the status bar
- Allow configuring the extension
- Added the ability to interface with a flowR server

# Version 0.0.1 (2024-03-06)
Initial release
