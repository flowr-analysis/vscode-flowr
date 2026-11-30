import * as vscode from 'vscode';
import assert from 'assert';

/* runs in its own VS Code instance that starts with a notebook open (see .vscode-test.mjs) */
suite('startup with a notebook open', () => {
	test('shows the cell icons and the overview without an edit', async() => {
		// as in a restored window, the overview is open while flowR still starts
		await vscode.commands.executeCommand('flowr-dependencies.focus');
		const ext = vscode.extensions.getExtension('code-inspect.vscode-flowr');
		assert.ok(ext, 'extension not found');
		await ext.activate();
		assert.ok(vscode.window.activeTextEditor?.document.fileName.endsWith('cell-margin-example.Rmd'), vscode.window.activeTextEditor?.document.fileName);
		let marks: Record<string, number[]> | undefined;
		for(let i = 0; i < 150 && !marks?.fail.length; i++) {
			await new Promise(resolve => setTimeout(resolve, 200));
			marks = (await vscode.commands.executeCommand<{ marks: Record<string, number[]> } | undefined>('vscode-flowr.internal.cellOrder.shown'))?.marks;
		}
		assert.deepStrictEqual(marks?.fail.toSorted((a, b) => a - b), [0, 8]);
		let roots: unknown[] = [];
		for(let i = 0; i < 100 && roots.length === 0; i++) {
			roots = await vscode.commands.executeCommand<unknown[] | undefined>('vscode-flowr.internal.dependencyView.shown') ?? [];
			await new Promise(resolve => setTimeout(resolve, 200));
		}
		assert.ok(roots.length > 0, 'the overview is still empty');
	});
});
