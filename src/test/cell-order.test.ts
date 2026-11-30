import * as vscode from 'vscode';
import * as assert from 'assert';
import { activateExtension, openTestFile } from './test-util';
import type { WebviewCallbacks } from '../flowr/diagrams/diagram';
import { quickFixEdit } from '../lint';
import { rerunCells, withAffected } from '../cell-order';
import { FlowrAnalyzerBuilder } from '@eagleoutice/flowr/project/flowr-analyzer-builder';
import { FlowrInlineTextFile } from '@eagleoutice/flowr/project/context/flowr-file';

const reorder = 'Reorder the cells to run top to bottom';

async function until<T>(read: () => T | undefined, what: string): Promise<T> {
	for(let i = 0; i < 100; i++) {
		const value = read();
		if(value !== undefined) {
			return value;
		}
		await new Promise(resolve => setTimeout(resolve, 200));
	}
	return assert.fail(`timed out waiting for ${what}`);
}

suite('cell order', () => {
	suiteSetup(async() => {
		await activateExtension();
	});

	test('an R Markdown file flags a read before its cell and offers to reorder', async() => {
		const editor = await openTestFile('cell-order-example.Rmd');
		await vscode.commands.executeCommand('vscode-flowr.lint.run');
		const diagnostics = vscode.languages.getDiagnostics(editor.document.uri).filter(d => d.message.startsWith('notebook-cell-order:'));
		assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics.map(d => d.message)));
		const actions: vscode.CodeAction[] = await vscode.commands.executeCommand('vscode.executeCodeActionProvider', editor.document.uri, diagnostics[0].range, vscode.CodeActionKind.QuickFix.value, 5);
		const action = actions.find(a => a.title.startsWith(reorder));
		assert.ok(action?.edit, `expected a reorder quick fix, got: ${JSON.stringify(actions.map(a => a.title))}`);
		assert.ok(await vscode.workspace.applyEdit(action.edit));
		assert.strictEqual(editor.document.getText().replaceAll('\r\n', '\n').indexOf('x <- 1') < editor.document.getText().indexOf('y <- x + 1'), true);
	});

	test('cells that need each other in a cycle offer to split a cell', async() => {
		const editor = await openTestFile('cell-cycle-example.Rmd');
		await vscode.commands.executeCommand('vscode-flowr.lint.run');
		const diagnostics = vscode.languages.getDiagnostics(editor.document.uri).filter(d => d.message.startsWith('notebook-cell-order:'));
		assert.ok(diagnostics.length > 0);
		const actions: vscode.CodeAction[] = await vscode.commands.executeCommand('vscode.executeCodeActionProvider', editor.document.uri, diagnostics[0].range, vscode.CodeActionKind.QuickFix.value, 5);
		const action = actions.find(a => a.title.startsWith('The cells need each other'));
		assert.ok(action?.edit, `expected a split quick fix, got: ${JSON.stringify(actions.map(a => a.title))}`);
		assert.ok(await vscode.workspace.applyEdit(action.edit));
		const text = editor.document.getText().replaceAll('\r\n', '\n');
		assert.ok(text.indexOf('z <- 2') < text.indexOf('x <- z') && text.indexOf('x <- z') < text.indexOf('y <- x + 1'), text);
	});

	test('a cell that builds on its own result gets a note on reruns', async() => {
		const editor = await openTestFile('cell-rerun-example.Rmd');
		const notes = await until(() => {
			const found = vscode.languages.getDiagnostics(editor.document.uri).filter(d => d.source === 'flowr-cell-order' && d.severity === vscode.DiagnosticSeverity.Information);
			return found.length > 0 ? found : undefined;
		}, 'a note on reruns');
		assert.strictEqual(notes[0].range.start.line, 5, notes[0].message);
		assert.ok(notes[0].message.includes('rerun cell 1 first'), notes[0].message);
	});

	test('the cells to rerun are the edited and the stale ones, in the working order', () => {
		const states = [{ cell: 0, label: 'stale' }, { cell: 1, label: 'repeated', issue: true }, { cell: 2, label: 'edited' }, { cell: 3, label: 'stale' }];
		const view = { answer: { firstOrder: [2, 0, 1, 3], cells: [{}, {}, {}, {}] }, texts: { states } } as unknown as Parameters<typeof rerunCells>[0];
		assert.deepStrictEqual(rerunCells(view), [2, 0, 3]);
	});

	test('a chunk runs with the chunks that read from it, not with inline code or unrelated chunks', async() => {
		const analyzer = await new FlowrAnalyzerBuilder().setEngine('tree-sitter').build();
		analyzer.addFile(new FlowrInlineTextFile('/tmp/affected.Rmd', '```{r}\nx <- 1\n```\n\nInline `r x`.\n\n```{r}\ny <- x + 1\n```\n\n```{r}\nw <- 5\n```\n\n```{r}\nz <- y * 2\n```\n'));
		analyzer.addRequest({ request: 'file', content: '/tmp/affected.Rmd' });
		const answer = (await analyzer.query([{ type: 'cell-order' }]))['cell-order'].results[0];
		const chunks = answer.cells.flatMap((c, i) => c.cell.head === undefined ? [] : [i]);
		assert.deepStrictEqual(withAffected(answer, chunks[0]), [chunks[0], chunks[1], chunks[3]]);
		assert.deepStrictEqual(withAffected(answer, chunks[2]), [chunks[2]]);
	});

	test('the sidebar and the margin show the status of each cell', async() => {
		await openTestFile('cell-margin-example.Rmd');
		type Shown = { status: string, sections: { label: string, entries: string[] }[], marks: Record<string, number[]> };
		let shown: Shown | undefined;
		for(let i = 0; i < 100 && !shown?.marks.fail.length; i++) {
			await new Promise(resolve => setTimeout(resolve, 200));
			shown = await vscode.commands.executeCommand<Shown | undefined>('vscode-flowr.internal.cellOrder.shown');
		}
		assert.ok(shown, 'no cell order status');
		assert.match(shown.status, /out of order/);
		assert.ok(shown.sections.some(s => s.label === 'Wrong order' && s.entries.length > 0), JSON.stringify(shown.sections));
		assert.ok(shown.sections.some(s => s.entries.includes('Reorder the cells to run top to bottom')), JSON.stringify(shown.sections));
		assert.deepStrictEqual(Object.fromEntries(Object.entries(shown.marks).map(([k, v]) => [k, [...v].sort((a, b) => a - b)])), { ok: [4], fail: [0, 8], note: [], stale: [] });
	});

	test('a quick fix in another file creates that file', async() => {
		const editor = await openTestFile('example.R');
		const folder = vscode.workspace.workspaceFolders?.[0];
		assert.ok(folder);
		const main = vscode.Uri.joinPath(folder.uri, 'project-entry-main.R');
		await vscode.workspace.fs.delete(main).then(undefined, () => undefined);
		const edit = quickFixEdit(editor.document, [{ type: 'replace', description: 'Add a main.R', loc: [1, 1, 1, 0, main.fsPath], replacement: 'source("example.R")\n' }]);
		assert.ok(await vscode.workspace.applyEdit(edit));
		const created = await vscode.workspace.openTextDocument(main);
		assert.strictEqual(created.getText(), 'source("example.R")\n');
		await created.save();
		await vscode.workspace.fs.delete(main);
	});

	for(const [command, file] of [['vscode-flowr.cell-graph', 'cell-order-example.Rmd'], ['vscode-flowr.cell-orders', 'cell-order-example.Rmd'], ['vscode-flowr.file-graph', 'removal-outputs.R'], ['vscode-flowr.file-orders', 'removal-outputs.R']]) {
		test(`${command} draws a diagram`, async() => {
			await openTestFile(file);
			const result = await new Promise<{ error: boolean, message?: string }>(resolve => {
				void vscode.commands.executeCommand(command, {
					onError:     (message: string) => resolve({ error: true, message }),
					onGenerated: () => resolve({ error: false })
				} satisfies WebviewCallbacks);
			});
			assert.strictEqual(result.error, false, result.message);
		});
	}

	test('a notebook flags a read before its cell and reorders the cells', async() => {
		const folder = vscode.workspace.workspaceFolders?.[0];
		assert.ok(folder);
		const notebook = await vscode.workspace.openNotebookDocument(vscode.Uri.joinPath(folder.uri, 'cell-order-example.ipynb'));
		await vscode.window.showNotebookDocument(notebook);
		const first = notebook.cellAt(0).document.uri;
		const diagnostics = await until(() => {
			const found = vscode.languages.getDiagnostics(first).filter(d => d.source === 'flowr-cell-order');
			return found.length > 0 ? found : undefined;
		}, 'a diagnostic on the first cell');
		assert.ok(diagnostics[0].message.startsWith('notebook-cell-order:'), diagnostics[0].message);
		assert.strictEqual(diagnostics[0].range.start.line, 0);
		const actions: vscode.CodeAction[] = await vscode.commands.executeCommand('vscode.executeCodeActionProvider', first, diagnostics[0].range, vscode.CodeActionKind.QuickFix.value, 5);
		const action = actions.find(a => a.title === reorder);
		assert.ok(action?.command, `expected a reorder quick fix, got: ${JSON.stringify(actions.map(a => a.title))}`);
		await vscode.commands.executeCommand(action.command.command);
		await until(() => notebook.cellAt(0).document.getText() === 'x <- 1' ? true : undefined, 'the cells in the new order');
	});

	test('a notebook whose cells need each other splits a cell', async() => {
		const folder = vscode.workspace.workspaceFolders?.[0];
		assert.ok(folder);
		const notebook = await vscode.workspace.openNotebookDocument(vscode.Uri.joinPath(folder.uri, 'cell-cycle-example.ipynb'));
		await vscode.window.showNotebookDocument(notebook);
		const first = notebook.cellAt(0).document.uri;
		const diagnostics = await until(() => {
			const found = vscode.languages.getDiagnostics(first).filter(d => d.source === 'flowr-cell-order');
			return found.length > 0 ? found : undefined;
		}, 'a diagnostic on the first cell');
		const actions: vscode.CodeAction[] = await vscode.commands.executeCommand('vscode.executeCodeActionProvider', first, diagnostics[0].range, vscode.CodeActionKind.QuickFix.value, 5);
		const action = actions.find(a => a.title.startsWith('The cells need each other'));
		assert.ok(action?.command, `expected a split quick fix, got: ${JSON.stringify(actions.map(a => a.title))}`);
		await vscode.commands.executeCommand(action.command.command);
		await until(() => notebook.cellCount === 3 ? true : undefined, 'a cell of its own');
		assert.deepStrictEqual(notebook.getCells().map(c => c.document.getText()), ['z <- 2', 'x <- z', 'y <- x + 1']);
	});
});
