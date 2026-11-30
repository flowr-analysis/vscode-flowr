import * as vscode from 'vscode';
import assert from 'assert';
import { activateExtension, openTestFile } from './test-util';
import type { FlowrInternalSession } from '../flowr/internal-session';

suite('session startup', () => {
	suiteSetup(async() => {
		await activateExtension();
	});

	// the views ask for an analysis while the session still loads its parser, as when VS Code restores a window
	test('an analysis asked for during the startup waits for the parser', async() => {
		const editor = await openTestFile('example.R');
		const session: FlowrInternalSession = await vscode.commands.executeCommand('vscode-flowr.session.internal');
		const loading = session as unknown as { parser: FlowrInternalSession['parser'], ready: Promise<void> };
		const parser = loading.parser;
		loading.parser = undefined;
		loading.ready = new Promise(resolve => setTimeout(() => {
			loading.parser = parser;
			resolve();
		}, 500));
		const { result } = await session.retrieveQuery(editor.document, [{ type: 'dependencies' }]);
		assert.ok(result.dependencies);
	});
});
