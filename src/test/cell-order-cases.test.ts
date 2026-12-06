import * as vscode from 'vscode';
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { activateExtension } from './test-util';
import type { FlowrInternalSession } from '../flowr/internal-session';
import { nextStepTexts, notebookStatus, projectDiagram, projectStatus, projectView, runsOf } from '../cell-order';
import { quickFixEdit } from '../lint';
import type { CellOrderAnswer } from '@eagleoutice/flowr/queries/catalog/cell-order-query/cell-order-query-format';

/** a notebook as its code cells, and what flowR should find in it */
interface Case {
	readonly name:     string
	readonly cells:    readonly string[]
	/** whether a cell reads what no cell above provides, or the formats in which it does */
	readonly wrong?:   boolean | readonly string[]
	/** whether a cell reads global state only a cell below sets, which the linter flags as well */
	readonly soft?:    true
	/** whether no order runs every cell, or the formats in which none does */
	readonly cycle?:   boolean | readonly string[]
	/** whether the cells are in a cycle that no move of one statement mends */
	readonly unfixed?: true
	/** whether only to check that nothing throws, and that each fix offered leaves cells that run */
	readonly loose?:   true
	/** how many reruns change results, by format if they differ */
	readonly hazards?: number | Readonly<Record<string, number>>
}

/** the formats that knit each chunk with a new plot */
const knitted = ['Rmd', 'qmd', 'crlf'];
const holds = (value: boolean | readonly string[] | undefined, format: string) => typeof value === 'object' ? value.includes(format) : value === true;

const cases: readonly Case[] = [
	{ name: 'in-order', cells: ['x <- 1', 'y <- x + 1'] },
	{ name: 'use-before-def', cells: ['y <- x + 1', 'x <- 1'], wrong: true },
	{ name: 'chain-reversed', cells: ['z <- y * 2', 'y <- x + 1', 'x <- 1'], wrong: true },
	{ name: 'library-later', cells: ['d <- tibble(a = 1)', 'library(tibble)'], wrong: true },
	{ name: 'function-later', cells: ['f(1)', 'f <- function(v) v + 1'], wrong: true },
	{ name: 'cycle', cells: ['y <- x + 1\nz <- 2', 'x <- z'], wrong: true, cycle: true },
	{ name: 'cycle-three', cells: ['a <- c0\nb0 <- 1', 'b <- a + b0\nc1 <- 2', 'c0 <- c1'], wrong: true, cycle: true, unfixed: true },
	{ name: 'accumulates', cells: ['x <- 1', 'x <- x + 1'], hazards: 1 },
	{ name: 'competes', cells: ['x <- 1', 'x <- 2', 'print(x)'], hazards: 1 },
	{ name: 'draws', cells: ['plot(1:3)', 'lines(1:3)'], hazards: { R: 1, Rnw: 1, ipynb: 1 }, wrong: knitted, cycle: knitted, unfixed: true },
	{ name: 'draws-nothing', cells: ['x <- 1', 'lines(1:3)'], wrong: knitted, cycle: knitted, unfixed: true },
	{ name: 'file-later', cells: ['d <- read.csv("out.csv")', 'write.csv(data.frame(a = 1), "out.csv")'], wrong: true },
	{ name: 'option-soft', cells: ['print(getOption("digits"))', 'options(digits = 3)'], soft: true },
	{ name: 'seed-later', cells: ['r <- runif(1)', 'set.seed(1)'], hazards: 1, soft: true },
	{ name: 'self-only', cells: ['x <- x + 1'] },
	{ name: 'rm-between', cells: ['x <- 1', 'rm(x)', 'print(x)'], wrong: true },
	{ name: 'blank-cell', cells: ['', 'y <- x', 'x <- 1'], wrong: true },
	{ name: 'single', cells: ['x <- 1'] },
	{ name: 'comment-cell', cells: ['# only a comment', 'y <- x', 'x <- 2'], wrong: true },
	{ name: 'long-chain', cells: Array.from({ length: 12 }, (_, i) => i === 11 ? 'v0 <- 1' : `v${11 - i} <- v${10 - i} + 1`), wrong: true },
	{ name: 'unlink', cells: ['write.csv(data.frame(a = 1), "a.csv")', 'unlink("a.csv")', 'd <- read.csv("a.csv")'], wrong: true },
	/* closing the device twice fails, so the cell that closes it reruns after one that opens it */
	{ name: 'dev-off', cells: ['png("a.png")', 'plot(1)', 'dev.off()'], hazards: { R: 1, Rnw: 1, ipynb: 1 } },
	{ name: 'partial', cells: ['x$a <- 1', 'x <- list()'], wrong: true },
	{ name: 'two-wrong', cells: ['print(a + b)', 'a <- 1', 'b <- 2'], wrong: true },
	{ name: 'pipe', cells: ['r <- d |> nrow()', 'd <- data.frame(a = 1:3)'], wrong: true },
	{ name: 'nested-function', cells: ['f <- function() g()', 'g <- function() 1', 'f()'] },
	{ name: 'assign-call', cells: ['assign("x", 1)', 'print(x)'] },
	{ name: 'backticks', cells: ['`my var` <- 1', 'y <- `my var`'] },
	{ name: 'unicode', cells: ['\u00e4 <- 1', 'b <- \u00e4 + 1'] },
	{ name: 'syntax-error', cells: ['y <- x +', 'x <- 1'], loose: true },
	{ name: 'source-missing', cells: ['source("nothere.R")', 'y <- z'], loose: true }
];

/** each text format as how it wraps the code of the cells, the text between them standing for prose */
const formats: Readonly<Record<string, (cells: readonly string[]) => string>> = {
	Rmd:  cells => cells.map((c, i) => `Some text ${i}.\n\n\`\`\`{r}\n${c}\n\`\`\``).join('\n\n') + '\n',
	qmd:  cells => '---\ntitle: q\n---\n\n' + cells.map((c, i) => `Text ${i}.\n\n\`\`\`{r}\n${c}\n\`\`\``).join('\n\n') + '\n',
	Rnw:  cells => '\\documentclass{article}\n\\begin{document}\n' + cells.map((c, i) => `Text ${i}.\n<<>>=\n${c}\n@`).join('\n') + '\n\\end{document}\n',
	R:    cells => cells.map((c, i) => `# %% cell ${i}\n${c}`).join('\n\n') + '\n',
	/* R Markdown as written on Windows */
	crlf: cells => cells.map((c, i) => `Some text ${i}.\r\n\r\n\`\`\`{r}\r\n${c.replaceAll('\n', '\r\n')}\r\n\`\`\``).join('\r\n\r\n') + '\r\n'
};
const extensionOf = (format: string) => format === 'crlf' ? 'Rmd' : format;

/** the lines of code, without fences and prose, to check that a fix loses or adds none */
const codeLines = (cells: readonly string[]) => cells.flatMap(c => c.split(/\r?\n/)).filter(l => l.trim() !== '').sort();

async function until<T>(read: () => T | undefined | Promise<T | undefined>, what: string, tries = 100): Promise<T> {
	for(let i = 0; i < tries; i++) {
		const value = await read();
		if(value !== undefined) {
			return value;
		}
		await new Promise(resolve => setTimeout(resolve, 200));
	}
	return assert.fail(`timed out waiting for ${what}`);
}

suite('cell order counterexamples', () => {
	let session: FlowrInternalSession;
	let root: vscode.Uri;

	suiteSetup(async() => {
		await activateExtension();
		session = await vscode.commands.executeCommand('vscode-flowr.session.internal');
		const folder = vscode.workspace.workspaceFolders?.[0];
		assert.ok(folder);
		root = vscode.Uri.joinPath(folder.uri, '.cell-cases');
		await vscode.workspace.fs.createDirectory(root);
	});

	suiteTeardown(async() => {
		await vscode.commands.executeCommand('workbench.action.closeAllEditors');
		await vscode.workspace.fs.delete(root, { recursive: true }).then(undefined, () => undefined);
	});

	async function ask(document: vscode.TextDocument): Promise<CellOrderAnswer> {
		const { result } = await session.retrieveQuery(document, [{ type: 'cell-order', names: [] }]);
		return result['cell-order'].results[0];
	}

	async function open(name: string, text: string): Promise<vscode.TextEditor> {
		const uri = vscode.Uri.joinPath(root, name);
		await vscode.workspace.fs.writeFile(uri, Buffer.from(text));
		return vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
	}

	/** checks what flowR finds, that the status says so, and that each fix it offers leaves cells that run top to bottom */
	function checkAnswer(c: Case, format: string, answer: CellOrderAnswer) {
		if(c.loose) {
			assert.ok(answer.texts);
			const status = notebookStatus({ answer, texts: answer.texts });
			assert.ok(!/undefined|NaN/.test(status.text + status.tooltip), `${status.text}\n${status.tooltip}`);
			return;
		}
		const wrong = holds(c.wrong, format);
		const hazards = typeof c.hazards === 'object' ? c.hazards[format] ?? 0 : c.hazards ?? 0;
		/* a blank Sweave chunk is no cell, a blank chunk of the other formats is one */
		assert.strictEqual(answer.cells.length, c.cells.filter(t => format !== 'Rnw' || t.trim() !== '').length, 'cells');
		assert.ok(answer.texts);
		assert.strictEqual(answer.texts.failures.length > 0, wrong, `failures: ${JSON.stringify(answer.texts.failures)}`);
		assert.strictEqual(answer.firstOrder === undefined, holds(c.cycle, format), 'first order');
		assert.strictEqual(answer.hazards.length, hazards, `hazards: ${JSON.stringify(answer.texts.hazards)}`);
		const status = notebookStatus({ answer, texts: answer.texts });
		assert.ok(!/undefined|NaN/.test(status.text + status.tooltip), `${status.text}\n${status.tooltip}`);
		assert.match(status.text, wrong ? /out of order/ : holds(c.cycle, format) ? /cycle/ : /runs top to bottom/);
		assert.strictEqual(/note/.test(status.text), hazards > 0, status.text);
	}

	/** what flowR finds in the text, analyzed afresh as another file */
	async function askAfresh(name: string, text: string): Promise<CellOrderAnswer> {
		const uri = vscode.Uri.joinPath(root, `fresh-${name}`);
		await vscode.workspace.fs.writeFile(uri, Buffer.from(text));
		return ask(await vscode.workspace.openTextDocument(uri));
	}

	for(const [ext, wrap] of Object.entries(formats)) {
		for(const c of cases) {
			test(`${ext}: ${c.name}`, async() => {
				const text = wrap(c.cells);
				const editor = await open(`${c.name}-${ext}.${extensionOf(ext)}`, text);
				const document = editor.document;
				checkAnswer(c, ext, await ask(document));
				await vscode.commands.executeCommand('vscode-flowr.lint.run');
				const warnings = vscode.languages.getDiagnostics(document.uri).filter(d => d.message.startsWith('notebook-cell-order:') && d.severity === vscode.DiagnosticSeverity.Warning);
				assert.ok(c.loose || (warnings.length > 0) === (holds(c.wrong, ext) || c.soft === true), JSON.stringify(warnings.map(d => d.message)));
				for(const w of warnings) {
					assert.ok(codeLines(c.cells).includes(document.lineAt(w.range.start.line).text) && document.getText(w.range).trim() !== '', `${w.message} at ${JSON.stringify(w.range)}`);
				}
				if(warnings.length === 0) {
					return;
				}
				const actions: vscode.CodeAction[] = await vscode.commands.executeCommand('vscode.executeCodeActionProvider', document.uri, warnings[0].range, vscode.CodeActionKind.QuickFix.value, 5);
				const fixes = actions.filter(a => /^(Reorder|The cells need each other)/.test(a.title));
				// global state read too early is no failure to fix
				assert.ok(c.loose || (fixes.length > 0) === (holds(c.wrong, ext) && (!c.unfixed || !holds(c.cycle, ext))), JSON.stringify(actions.map(a => a.title)));
				for(const [i, fix] of fixes.entries()) {
					assert.ok(fix.edit, fix.title);
					const reset = new vscode.WorkspaceEdit();
					reset.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), text);
					assert.ok(await vscode.workspace.applyEdit(reset));
					assert.ok(await vscode.workspace.applyEdit(fix.edit), fix.title);
					const after = await askAfresh(`${i}-${c.name}-${ext}.${extensionOf(ext)}`, document.getText());
					assert.deepStrictEqual(after.texts?.failures, [], `${fix.title}:\n${document.getText()}`);
					assert.deepStrictEqual(codeLines(after.cells.map(f => document.getText(new vscode.Range(f.cell.from - 1, 0, f.cell.to, 0)))).filter(l => !/^(```|<<|@|# %%)/.test(l)), codeLines(c.cells), fix.title);
				}
				await document.save();
			});
		}
	}

	/** writes the notebook as an ipynb file and opens it as a notebook */
	async function openNotebook(name: string, cells: readonly (string | { readonly code: string, readonly ran?: number, readonly md?: true })[]): Promise<vscode.NotebookDocument> {
		const uri = vscode.Uri.joinPath(root, `${name}.ipynb`);
		const json = {
			cells:          cells.map(c => typeof c === 'string' ? { code: c } : c).map(c => c.md ? { cell_type: 'markdown', metadata: {}, source: [c.code] } : { cell_type: 'code', metadata: {}, execution_count: c.ran ?? null, outputs: [], source: c.code.split('\n').map((l, i, all) => i < all.length - 1 ? `${l}\n` : l) }),
			metadata:       { kernelspec: { name: 'ir', display_name: 'R', language: 'R' }, language_info: { name: 'R' } },
			nbformat:       4, nbformat_minor: 5
		};
		await vscode.workspace.fs.writeFile(uri, Buffer.from(JSON.stringify(json)));
		const notebook = await vscode.workspace.openNotebookDocument(uri);
		await vscode.window.showNotebookDocument(notebook);
		return notebook;
	}

	const cellWarnings = (notebook: vscode.NotebookDocument) => notebook.getCells().flatMap(c => vscode.languages.getDiagnostics(c.document.uri).filter(d => d.source === 'flowr-cell-order' && d.severity === vscode.DiagnosticSeverity.Warning).map(d => ({ cell: c, d })));

	for(const c of cases.filter(c => holds(c.wrong, 'ipynb') && !c.unfixed)) {
		test(`ipynb: ${c.name}`, async() => {
			const notebook = await openNotebook(c.name, [{ code: 'Title', md: true }, ...c.cells]);
			const found = await until(() => {
				const found = cellWarnings(notebook);
				return found.length > 0 ? found : undefined;
			}, 'a diagnostic in a cell');
			for(const { cell, d } of found) {
				assert.ok(cell.document.getText(d.range).trim() !== '' && d.range.end.line < cell.document.lineCount, `${d.message} at ${JSON.stringify(d.range)} in ${cell.document.getText()}`);
			}
			const [first] = found;
			const actions: vscode.CodeAction[] = await vscode.commands.executeCommand('vscode.executeCodeActionProvider', first.cell.document.uri, first.d.range, vscode.CodeActionKind.QuickFix.value, 5);
			const fix = actions.find(a => /^(Reorder|The cells need each other)/.test(a.title));
			assert.ok(fix?.command, JSON.stringify(actions.map(a => a.title)));
			await vscode.commands.executeCommand(fix.command.command);
			await until(() => cellWarnings(notebook).length === 0 && notebook.getCells().map(x => x.document.getText()).join('') !== ['Title', ...c.cells].join('') ? true : undefined, 'no diagnostic after the fix');
			assert.strictEqual(notebook.cellAt(0).kind, vscode.NotebookCellKind.Markup, 'the markdown cell stays first');
			assert.deepStrictEqual(codeLines(notebook.getCells().filter(x => x.kind === vscode.NotebookCellKind.Code).map(x => x.document.getText())), codeLines(c.cells));
			await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
		});
	}

	test('ipynb: blank, markdown and whitespace cells keep the diagnostics on their cells', async() => {
		const notebook = await openNotebook('gaps', ['', { code: 'Intro', md: true }, '   ', 'z <- 1', { code: 'More', md: true }, 'y <- x * z', '', 'x <- 1', 'x <- x + 1']);
		const found = await until(() => {
			const found = cellWarnings(notebook);
			return found.length > 0 ? found : undefined;
		}, 'a diagnostic in a cell');
		assert.deepStrictEqual(found.map(f => [f.cell.index, f.cell.document.getText(f.d.range)]), [[5, 'x']]);
		const notes = await until(() => {
			const notes = notebook.getCells().flatMap(c => vscode.languages.getDiagnostics(c.document.uri).filter(d => d.source === 'flowr-cell-order' && d.severity === vscode.DiagnosticSeverity.Information).map(d => [c.index, c.document.getText(d.range)]));
			return notes.length > 0 ? notes : undefined;
		}, 'a note on reruns');
		assert.deepStrictEqual(notes, [[8, 'x']]);
		await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
	});

	test('ipynb: a notebook with a cell in another language is no notebook of R cells', async() => {
		const uri = vscode.Uri.joinPath(root, 'mixed.ipynb');
		await vscode.workspace.fs.writeFile(uri, Buffer.from(JSON.stringify({ cells: [{ cell_type: 'code', metadata: { vscode: { languageId: 'python' } }, execution_count: null, outputs: [], source: ['print(x)'] }, { cell_type: 'code', metadata: {}, execution_count: null, outputs: [], source: ['x <- 1'] }], metadata: { kernelspec: { name: 'ir', display_name: 'R', language: 'R' }, language_info: { name: 'R' } }, nbformat: 4, nbformat_minor: 5 })));
		const notebook = await vscode.workspace.openNotebookDocument(uri);
		await vscode.window.showNotebookDocument(notebook);
		await vscode.commands.executeCommand('vscode-flowr.cellOrder.reorder');
		await new Promise(resolve => setTimeout(resolve, 1000));
		assert.deepStrictEqual(cellWarnings(notebook), []);
		await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
	});

	test('ipynb: execution counts map to the runs in order', async() => {
		const notebook = await openNotebook('ran', [{ code: 'x <- 1', ran: 2 }, { code: '', ran: 7 }, { code: 'x <- x + 1', ran: 5 }, { code: 'y <- x', ran: 1 }, 'z <- 3']);
		const nb = { cells: notebook.getCells().filter(c => c.kind === vscode.NotebookCellKind.Code && c.document.getText().trim() !== '') };
		assert.deepStrictEqual(runsOf(nb, new Set()), { session: [2, 0, 1], edited: [] });
		assert.deepStrictEqual(runsOf(nb, new Set([nb.cells[1].document.uri.toString()])), { session: [2, 0, 1], edited: [1] });
		await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
	});

	/** the run states of the cells, as the status bar of a notebook shows them */
	const states: readonly { readonly name: string, readonly cells: readonly string[], readonly session: readonly number[], readonly edited?: readonly number[], readonly labels: Readonly<Record<number, string>> }[] = [
		{ name: 'up to date', cells: ['x <- 1', 'y <- x'], session: [0, 1], labels: {} },
		{ name: 'stale after a rerun', cells: ['x <- 1', 'y <- x'], session: [1, 0], labels: { 1: 'missing x' } },
		{ name: 'provider ran again', cells: ['x <- 1', 'y <- x'], session: [0, 1, 0], labels: { 1: 'stale' } },
		{ name: 'out of order', cells: ['y <- x', 'x <- 1'], session: [1, 0], labels: { 0: 'out of order' } },
		{ name: 'edited', cells: ['x <- 1', 'y <- x'], session: [0, 1], edited: [0], labels: { 0: 'edited', 1: 'stale' } },
		{ name: 'repeated', cells: ['x <- 1', 'x <- x + 1'], session: [0, 1, 1], labels: { 1: 'repeated' } },
		{ name: 'missing', cells: ['x <- 1', 'y <- x', 'z <- y'], session: [1, 2], labels: { 1: 'missing x', 2: 'missing y' } },
		{ name: 'edited first', cells: ['x <- 1', 'y <- x'], session: [1, 0], edited: [1], labels: { 1: 'edited' } }
	];
	for(const s of states) {
		test(`run states: ${s.name}`, async() => {
			const editor = await open(`state-${s.name.replaceAll(' ', '-')}.Rmd`, formats.Rmd(s.cells));
			const { result } = await session.retrieveQuery(editor.document, [{ type: 'cell-order', names: [], session: s.session, edited: s.edited }]);
			const texts = result['cell-order'].results[0].texts;
			assert.ok(texts);
			assert.deepStrictEqual(Object.fromEntries(texts.states.map(t => [t.cell, t.label])), s.labels, JSON.stringify(texts.states));
			const status = notebookStatus({ answer: result['cell-order'].results[0], texts });
			assert.ok(!/undefined|NaN/.test(status.text + status.tooltip), status.tooltip);
			assert.strictEqual(/not reproducible/.test(status.text), texts.states.some(t => t.issue), status.text);
		});
	}

	/** what running each cell next means, after the runs of `session` */
	for(const format of [...Object.keys(formats), 'ipynb']) {
		test(`next steps: ${format}`, async() => {
			const cells = ['x <- 1', 'y <- x', 'z <- y'];
			const document = format === 'ipynb' ? (await openNotebook('next', cells)).cellAt(0).document : (await open(`next.${extensionOf(format)}`, formats[format](cells))).document;
			const ask = async(session: number[], edited?: number[]) => {
				const { result } = format === 'ipynb'
					? await sessionIpynb(document, session, edited)
					: await sessionText(document, session, edited);
				const answer = result['cell-order'].results[0];
				assert.ok(answer.texts);
				return Object.fromEntries(nextStepTexts({ texts: answer.texts, ran: session.length > 0 }).map(t => [t.cell, t.label + (t.note ? `: ${t.note}` : '')]));
			};
			assert.deepStrictEqual(await ask([]), {});
			assert.deepStrictEqual(await ask([0]), { 1: 'safe to run next', 2: 'blocked: needs y, which cell 2 provides' });
			assert.deepStrictEqual(await ask([0, 1], [0]), { 0: 'safe to run next', 2: 'safe to run next' });
			await vscode.commands.executeCommand('workbench.action.closeAllEditors');
		});
	}
	const sessionText = (document: vscode.TextDocument, s: number[], edited?: number[]) => session.retrieveQuery(document, [{ type: 'cell-order', names: [], session: s, edited }]);
	async function sessionIpynb(cell: vscode.TextDocument, s: number[], edited?: number[]) {
		const notebook = vscode.workspace.notebookDocuments.find(n => n.getCells().some(c => c.document === cell));
		assert.ok(notebook);
		const json = JSON.stringify({ cells: notebook.getCells().map(c => ({ cell_type: 'code', source: c.document.getText() })), metadata: {}, nbformat: 4, nbformat_minor: 5 });
		const document = { uri: notebook.uri, fileName: notebook.uri.fsPath, version: notebook.version, languageId: 'json', isUntitled: false, getText: () => json } as unknown as vscode.TextDocument;
		return session.retrieveQuery(document, [{ type: 'cell-order', names: [], session: s, edited }]);
	}

	const shownSections = async() => (await vscode.commands.executeCommand<{ sections: { label: string, entries: string[] }[] } | undefined>('vscode-flowr.internal.cellOrder.shown'))?.sections ?? [];
	const section = async(label: string) => (await shownSections()).find(s => s.label === label)?.entries;

	test('ipynb: the sidebar says what running each cell next means', async() => {
		await openNotebook('next-sidebar', [{ code: 'x <- 1', ran: 1 }, 'y <- x', 'z <- y']);
		assert.deepStrictEqual(await until(() => section('Next steps'), 'next steps'), ['cell 2: safe to run next', 'cell 3: blocked']);
		await vscode.commands.executeCommand('workbench.action.closeAllEditors');
	});

	for(const format of ['Rmd', 'qmd', 'Rnw', 'R']) {
		test(`${format}: chunks that ran turn edited on an edit and are forgotten once chunks move`, async() => {
			const editor = await open(`runs.${format}`, formats[format](['x <- 1', 'y <- x', 'z <- y']));
			await until(async() => (await shownSections()).length > 0 ? true : undefined, 'the cell status');
			await vscode.commands.executeCommand('vscode-flowr.internal.cellOrder.ran', editor.document.uri, [0, 1]);
			assert.deepStrictEqual(await until(() => section('Next steps'), 'next steps'), ['cell 3: safe to run next']);
			const line = editor.document.getText().split(/\r?\n/).indexOf('x <- 1');
			await editor.edit(b => b.insert(new vscode.Position(line, 6), '0'));
			const outdated = await until(() => section('Out of date'), 'out of date cells');
			assert.ok(outdated.some(e => e.startsWith('cell 1: edited')), JSON.stringify(outdated));
			const chunk: Record<string, string> = { Rmd: '```{r}\nw <- 0\n```\n\n', qmd: '```{r}\nw <- 0\n```\n\n', Rnw: '<<>>=\nw <- 0\n@\n', R: '# %% new\nw <- 0\n\n' };
			await editor.edit(b => b.insert(new vscode.Position(line - 1, 0), chunk[format]));
			await until(async() => await section('Next steps') === undefined ? true : undefined, 'the runs to be forgotten');
			await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
		});
	}

	/** a project on disk outside the workspace, as files and their code */
	function project(name: string, files: Readonly<Record<string, string>>): string {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), `flowr-${name}-`));
		for(const [file, code] of Object.entries(files)) {
			fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
			fs.writeFileSync(path.join(dir, file), code);
		}
		return dir;
	}

	const projects: readonly { readonly name: string, readonly files: Readonly<Record<string, string>>, readonly status?: RegExp, readonly fix?: boolean, readonly nested?: true }[] = [
		{ name: 'two files', files: { 'a.R': 'x <- 1\n', 'b.R': 'y <- x + 1\n' }, status: /2 files, no main\.R/, fix: true },
		{ name: 'reversed names', files: { 'a.R': 'y <- x + 1\n', 'b.R': 'x <- 1\n' }, status: /2 files, no main\.R/, fix: true },
		{ name: 'with main', files: { 'main.R': 'source("a.R")\nsource("b.R")\n', 'a.R': 'x <- 1\n', 'b.R': 'y <- x + 1\n' }, status: /runs via main\.R/ },
		{ name: 'main in a subfolder', files: { 'analysis/main.R': 'source("../a.R")\n', 'a.R': 'x <- 1\n', 'b.R': 'y <- x + 1\n' }, status: /no main\.R/, fix: true, nested: true },
		{ name: 'files in subfolders', files: { 'R/a.R': 'x <- 1\n', 'scripts/b.R': 'y <- x + 1\n' }, status: /2 files, no main\.R/, fix: true, nested: true },
		{ name: 'cycle', files: { 'a.R': 'x <- y\nz <- 1\n', 'b.R': 'y <- z\n' }, status: /cycle/ },
		{ name: 'independent', files: { 'a.R': 'x <- 1\n', 'b.R': 'y <- 2\n' } },
		{ name: 'one file', files: { 'a.R': 'x <- 1\ny <- x\n' } },
		{ name: 'syntax error', files: { 'a.R': 'x <- 1\n', 'b.R': 'y <- x +\n', 'c.R': 'z <- (\n' }, status: /3 files, no main\.R/, fix: true },
		{ name: 'sourced helper', files: { 'a.R': 'source("helpers.R")\nx <- helper(1)\n', 'helpers.R': 'helper <- function(v) v + 1\n', 'b.R': 'y <- x + 1\n' }, status: /no main\.R/, fix: true },
		{ name: 'notebook and script', files: { 'a.R': 'x <- 1\n', 'report.Rmd': '```{r}\ny <- x + 1\n```\n' }, status: /no main\.R/, fix: true },
		{ name: 'thirty files', files: Object.fromEntries(Array.from({ length: 32 }, (_, i) => [`f${String(i).padStart(2, '0')}.R`, i === 0 ? 'v0 <- 1\n' : `v${i} <- v${i - 1} + 1\n`])), status: /32 files, no main\.R/, fix: true },
		{ name: 'thirty files reversed', files: Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`f${String(i).padStart(2, '0')}.R`, i === 30 ? 'v30 <- 1\n' : `v${i} <- v${i + 1} + 1\n`])), status: /31 files, no main\.R/, fix: true },
		{ name: 'thirty files with main', files: { ...Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`f${String(i).padStart(2, '0')}.R`, i === 0 ? 'v0 <- 1\n' : `v${i} <- v${i - 1} + 1\n`])), 'main.R': Array.from({ length: 30 }, (_, i) => `source("f${String(i).padStart(2, '0')}.R")`).join('\n') + '\n' }, status: /runs via main\.R/ }
	];
	for(const p of projects) {
		test(`project: ${p.name}`, async() => {
			const dir = project(p.name.replaceAll(' ', '-'), p.files);
			try {
				const view = await session.withProject(dir, analyzer => projectView(analyzer, dir));
				assert.ok(view);
				const status = projectStatus(view);
				assert.strictEqual(status !== undefined, p.status !== undefined, JSON.stringify(status));
				if(status && p.status) {
					assert.match(status.text, p.status);
					assert.ok(!/undefined|NaN/.test(status.text + status.tooltip), status.tooltip);
				}
				const diagram = await session.withProject(dir, analyzer => projectDiagram(analyzer, 'orders'));
				assert.strictEqual(diagram !== undefined, p.status !== undefined);
				await session.withProject(dir, analyzer => projectDiagram(analyzer, 'graph'));
				const fixes = view.findings.flatMap(f => f.quickFix ?? []);
				assert.strictEqual(fixes.length > 0, p.fix === true, JSON.stringify(view.findings));
				/* flowR writes the main.R next to the first file, in a subfolder when that file is in one */
				if(fixes.length > 0 && !p.nested) {
					const document = await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(dir, Object.keys(p.files)[0])));
					assert.ok(await vscode.workspace.applyEdit(quickFixEdit(document, fixes)));
					/* only the files of this project: saving all would also save the fixtures other tests left edited */
					await Promise.all(vscode.workspace.textDocuments.filter(d => d.isDirty && d.uri.fsPath.startsWith(dir)).map(d => d.save()));
					const fixed = await session.withProject(dir, analyzer => projectView(analyzer, dir));
					assert.ok(fixed?.entry, `no entry after the fix: ${fs.readdirSync(dir, { recursive: true }).join(', ')}`);
					assert.deepStrictEqual(fixed.findings, []);
					assert.match(projectStatus(fixed)?.text ?? '', /runs via main\.R/);
				}
			} finally {
				await vscode.commands.executeCommand('workbench.action.closeAllEditors');
				fs.rmSync(dir, { recursive: true, force: true });
			}
		});
	}

	test('edits while the status is shown: reorder after an edit uses the new text', async() => {
		const editor = await open('edit-then-reorder.R', formats.R(['y <- x + 1', 'x <- 1']));
		await editor.edit(b => b.insert(new vscode.Position(0, 0), '# %%\nz <- y\n\n'));
		await vscode.commands.executeCommand('vscode-flowr.cellOrder.reorder');
		const after = await ask(editor.document);
		assert.deepStrictEqual(after.texts?.failures, [], editor.document.getText());
		assert.strictEqual(after.cells.length, 3);
	});

	test('edits while the status is shown: a script that stops being a notebook', async() => {
		const editor = await open('stops.R', formats.R(['y <- x + 1', 'x <- 1']));
		await editor.edit(b => b.replace(new vscode.Range(0, 0, editor.document.lineCount, 0), 'y <- 1\n'));
		await vscode.commands.executeCommand('vscode-flowr.cellOrder.reorder');
		await vscode.commands.executeCommand('vscode-flowr.cellOrder.split');
		assert.strictEqual(editor.document.getText(), 'y <- 1\n');
	});

	test('edits while the status is shown: the quick pick opens and closes', async() => {
		await open('show.Rmd', formats.Rmd(['y <- x + 1', 'x <- 1']));
		const shown = vscode.commands.executeCommand('vscode-flowr.cellOrder.show');
		await new Promise(resolve => setTimeout(resolve, 1500));
		await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
		await shown;
	});

	for(const [command, name] of [['vscode-flowr.cell-graph', 'cycle'], ['vscode-flowr.cell-orders', 'cycle'], ['vscode-flowr.cell-orders', 'draws']]) {
		test(`${command} draws a diagram for an R Markdown ${name}`, async() => {
			await open(`diagram-${name}.Rmd`, formats.Rmd(cases.find(c => c.name === name)?.cells ?? []));
			const result = await new Promise<{ error: boolean, message?: string }>(resolve => {
				void vscode.commands.executeCommand(command, {
					onError:     (message: string) => resolve({ error: true, message }),
					onGenerated: () => resolve({ error: false })
				});
			});
			assert.strictEqual(result.error, false, result.message);
		});
	}

	test('vscode-flowr.cell-graph draws a diagram for a notebook', async() => {
		const notebook = await openNotebook('diagram', ['y <- x + 1', 'x <- 1']);
		await vscode.window.showTextDocument(notebook.cellAt(0).document);
		const result = await new Promise<{ error: boolean, message?: string }>(resolve => {
			void vscode.commands.executeCommand('vscode-flowr.cell-graph', {
				onError:     (message: string) => resolve({ error: true, message }),
				onGenerated: () => resolve({ error: false })
			});
		});
		assert.strictEqual(result.error, false, result.message);
	});

	for(const [command, ext] of [['vscode-flowr.cell-graph', 'qmd'], ['vscode-flowr.cell-orders', 'Rnw'], ['vscode-flowr.cell-graph', 'R'], ['vscode-flowr.cell-orders', 'R']]) {
		test(`${command} draws a diagram for ${ext}`, async() => {
			await open(`diagram.${ext}`, formats[ext](['y <- x + 1', 'x <- 1']));
			const result = await new Promise<{ error: boolean, message?: string }>(resolve => {
				void vscode.commands.executeCommand(command, {
					onError:     (message: string) => resolve({ error: true, message }),
					onGenerated: () => resolve({ error: false })
				});
			});
			assert.strictEqual(result.error, false, result.message);
		});
	}
});
