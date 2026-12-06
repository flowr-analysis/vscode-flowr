import * as vscode from 'vscode';
import { getFlowrSession, registerCommand } from './extension';
import { analyzeProject, CellOrder } from '@eagleoutice/flowr/notebook/cell-order';
import type { CellFacts, CellIndex } from '@eagleoutice/flowr/notebook/cell-facts-model';
import { applySplit } from '@eagleoutice/flowr/notebook/cell-split';
import { CellOrderMermaid } from '@eagleoutice/flowr/notebook/cell-order-mermaid';
import type { CellOrderAnswer, CellOrderQuery, CellOrderTexts } from '@eagleoutice/flowr/queries/catalog/cell-order-query/cell-order-query-format';
import type { ProjectEntryPointResult } from '@eagleoutice/flowr/linter/rules/project-entry-point';
import type { FlowrAnalyzer } from '@eagleoutice/flowr/project/flowr-analyzer';
import { SourceLocation, type SourceRange } from '@eagleoutice/flowr/util/range';
import { ConfigurableRefresher, isRTypeLanguage } from './configurable-refresher';
import { getConfig, LinterRefresherConfigKeys, Settings } from './settings';
import { isLocInDocument, lintDiagnostic, quickFixEdit } from './lint';
import { rangeToVscodeRange } from './flowr/utils';
import { LintQuickFix } from '@eagleoutice/flowr/linter/linter-format';

const CellScheme = 'vscode-notebook-cell';
const NotebookFile = /\.(rmd|qmd|rnw)$/i;
const ScriptCell = /^#\s?%%/m;
const Source = 'flowr-cell-order';
const Reorder = 'vscode-flowr.cellOrder.reorder';
const Split = 'vscode-flowr.cellOrder.split';
const RerunCommand = 'vscode-flowr.cellOrder.rerun';
const RunAffectedCommand = 'vscode-flowr.cellOrder.runAffected';
const ForgetRunsCommand = 'vscode-flowr.cellOrder.forgetRuns';
/** the lines that start or end a chunk or cell, an edit that touches one may move cells */
const CellBoundary = /^\s*(`{3,}|~{3,}|<<.*>>=|@\s*$|#\s?%%)/m;
/** the R extension, whose lenses run the chunks of R Markdown, Quarto, Sweave and `# %%` cells, and whose `r.runChunks` runs given ranges in its R terminal */
const RExtension = 'REditorSupport.r';

/** a document or VS Code notebook whose cells depend on each other */
interface Notebook {
	/** what flowR analyzes: the document, or the notebook as the text of its file */
	readonly document:  vscode.TextDocument
	readonly notebook?: vscode.NotebookDocument
	/** the cells flowR sees (the code cells that are not blank), by their number in the answer */
	readonly cells:     readonly vscode.NotebookCell[]
}

interface View {
	readonly nb:     Notebook
	readonly answer: CellOrderAnswer
	readonly texts:  CellOrderTexts
	/** whether some cell ran, so the run states and next steps mean something */
	readonly ran:    boolean
}

/** the chunks of a text notebook run through flowR in the R terminal, in the order they ran, and those edited since */
interface TextRuns {
	runs:   CellIndex[]
	edited: Set<CellIndex>
}

/** the files of a workspace folder that read of each other, each file being one unit as a cell is in a notebook */
export interface ProjectView {
	/** the path of the folder */
	readonly folder:   string
	readonly facts:    readonly CellFacts[]
	readonly entry?:   string
	readonly order?:   readonly CellIndex[]
	/** the findings of `project-entry-point`, each with its place */
	readonly findings: readonly (ProjectEntryPointResult & { readonly loc: SourceLocation })[]
}

function fromNotebook(notebook: vscode.NotebookDocument): Notebook | undefined {
	const code = notebook.getCells().filter(c => c.kind === vscode.NotebookCellKind.Code);
	if(notebook.uri.scheme !== 'file' || code.length === 0 || !code.every(c => c.document.languageId === 'r')) {
		return undefined;
	}
	const json = JSON.stringify({
		cells:          notebook.getCells().map(c => ({ cell_type: c.kind === vscode.NotebookCellKind.Code ? 'code' : 'markdown', source: c.document.getText() })),
		metadata:       {},
		nbformat:       4,
		nbformat_minor: 5
	});
	const document = { uri: notebook.uri, fileName: notebook.uri.fsPath, version: notebook.version, languageId: 'json', isUntitled: false, getText: () => json } as unknown as vscode.TextDocument;
	return { document, notebook, cells: code.filter(c => c.document.getText().trim() !== '') };
}

function notebookOf(document: vscode.TextDocument | undefined): Notebook | undefined {
	if(!document) {
		return undefined;
	} else if(document.uri.scheme === CellScheme) {
		const notebook = vscode.workspace.notebookDocuments.find(n => n.getCells().some(c => c.document === document));
		return notebook && fromNotebook(notebook);
	}
	return NotebookFile.test(document.fileName) || (document.languageId === 'r' && ScriptCell.test(document.getText())) ? { document, cells: [] } : undefined;
}

function activeNotebook(): Notebook | undefined {
	const editor = vscode.window.activeNotebookEditor;
	return notebookOf(vscode.window.activeTextEditor?.document) ?? (editor && fromNotebook(editor.notebook));
}

/** the folder of the active R script that is no notebook, whose files may read of each other */
function activeProject(): vscode.WorkspaceFolder | undefined {
	const document = vscode.window.activeTextEditor?.document;
	return document?.uri.scheme === 'file' && isRTypeLanguage(document) && !notebookOf(document) ? vscode.workspace.getWorkspaceFolder(document.uri) : undefined;
}

async function ask(nb: Notebook, query: Omit<CellOrderQuery, 'type'> = {}) {
	/* with names, flowR words the answer as well, calling each cell by its number */
	const { result, dfi } = await (await getFlowrSession()).retrieveQuery(nb.document, [{ type: 'cell-order', names: [], ...query }]);
	const answer = result['cell-order']?.results[0];
	return answer && { answer, dfi };
}

function withProject<T>(folder: string, work: (analyzer: FlowrAnalyzer) => Promise<T>): Promise<T | undefined> {
	return getFlowrSession().then(s => s.withProject?.(folder, work));
}

/** the cells that ran, in the order they ran, and those edited since */
export function runsOf(nb: Pick<Notebook, 'cells'>, edited: ReadonlySet<string>): Omit<CellOrderQuery, 'type'> {
	const ran = nb.cells.flatMap((c, i) => c.executionSummary?.executionOrder === undefined ? [] : [{ i, order: c.executionSummary.executionOrder }]);
	return {
		session: ran.sort((a, b) => a.order - b.order).map(r => r.i),
		edited:  nb.cells.flatMap((c, i) => edited.has(c.document.uri.toString()) ? [i] : [])
	};
}

/** the cells of a Jupyter notebook to run again: those edited since they ran and those that read from them, in an order they run in */
export function rerunCells({ answer, texts }: Pick<View, 'answer' | 'texts'>): CellIndex[] {
	const outdated = new Set(texts.states.filter(s => s.label === 'edited' || s.label === 'stale').map(s => s.cell));
	return (answer.firstOrder ?? answer.cells.map((_, i) => i)).filter(i => outdated.has(i));
}

/** a chunk and the chunks that read from it, directly or through others, in an order they run in; only cells with a fence or marker, not inline code */
export function withAffected(answer: Pick<CellOrderAnswer, 'cells' | 'firstOrder'>, cell: CellIndex): CellIndex[] {
	const runs = new Set([cell, ...CellOrder.affected(answer.cells, [cell])]);
	return (answer.firstOrder ?? answer.cells.map((_, i) => i)).filter(i => runs.has(i) && answer.cells[i].cell.head !== undefined);
}

const baseName = (path: string | undefined) => path?.split(/[\\/]/).pop() ?? '?';
const fileNamer = (facts: readonly CellFacts[]) => (i: CellIndex) => baseName(facts[i].cell.file);

/** the mermaid diagram of the cells of the document: how they read each other, or the orders they run in */
export async function cellDiagram(document: vscode.TextDocument, kind: 'graph' | 'orders'): Promise<string> {
	const nb = notebookOf(document);
	const found = nb && await ask(nb);
	if(!found || found.answer.cells.length === 0) {
		throw new Error('This file has no notebook cells (R Markdown and Quarto chunks, Sweave chunks, `# %%` cells, or the code cells of a notebook).');
	} else if(kind === 'orders') {
		return CellOrderMermaid.orders(found.answer.cells);
	} else if(!found.dfi) {
		throw new Error('The cell graph needs the internal flowR engine, not a server.');
	}
	return CellOrderMermaid.graph(found.answer.cells, found.dfi.graph);
}

/** the mermaid diagram of every file of the workspace folder of the document, also those another file sources: how they read each other, or the orders they run in */
export async function fileDiagram(document: vscode.TextDocument, kind: 'graph' | 'orders'): Promise<string> {
	const folder = vscode.workspace.getWorkspaceFolder(document.uri);
	const diagram = folder && await withProject(folder.uri.fsPath, analyzer => projectDiagram(analyzer, kind));
	if(diagram === undefined) {
		throw new Error('No file of this workspace folder reads of another (or the flowR engine cannot analyze projects).');
	}
	return diagram;
}

/** the mermaid diagram of every file of the project, `undefined` if no file reads of another */
export async function projectDiagram(analyzer: FlowrAnalyzer, kind: 'graph' | 'orders'): Promise<string | undefined> {
	const facts = await analyzeProject(analyzer, true);
	if(!facts.some(f => f.needs.some(n => !n.soft))) {
		return undefined;
	}
	return kind === 'orders' ? CellOrderMermaid.orders(facts, fileNamer(facts)) : CellOrderMermaid.graph(facts, (await analyzer.dataflow()).graph, fileNamer(facts));
}

/** the line of the document where a cell starts, 1-based */
const startLine = (facts: CellFacts) => facts.cell.head ?? facts.cell.from;

/** where a range of what flowR analyzed is in the editor: in the cell of a notebook, or in the document */
function placeOf(nb: Notebook, facts: readonly CellFacts[], cell: CellIndex, [sl, sc, el, ec]: SourceRange): { readonly uri: vscode.Uri, readonly range: vscode.Range } | undefined {
	const target = nb.notebook ? nb.cells[cell] : undefined;
	const from = target ? facts[cell].cell.from : 1;
	return nb.notebook && !target ? undefined : { uri: target?.document.uri ?? nb.document.uri, range: rangeToVscodeRange([sl - from + 1, sc, el - from + 1, ec]) };
}

function reveal(nb: Notebook, cell: CellIndex, facts: readonly CellFacts[]) {
	const target = nb.cells[cell];
	if(target) {
		const editor = vscode.window.visibleNotebookEditors.find(e => e.notebook === nb.notebook);
		const range = new vscode.NotebookRange(target.index, target.index + 1);
		if(editor) {
			editor.selection = range;
			editor.revealRange(range, vscode.NotebookEditorRevealType.InCenterIfOutsideViewport);
		}
	} else {
		const at = new vscode.Position(startLine(facts[cell]) - 1, 0);
		void vscode.window.showTextDocument(nb.document, { selection: new vscode.Range(at, at) });
	}
}

function cellData(cell: vscode.NotebookCell, text = cell.document.getText()): vscode.NotebookCellData {
	const data = new vscode.NotebookCellData(cell.kind, text, cell.document.languageId);
	data.metadata = cell.metadata;
	data.outputs = cell.outputs.map(o => new vscode.NotebookCellOutput([...o.items], o.metadata));
	data.executionSummary = cell.executionSummary;
	return data;
}

/** replaces the cells of the notebook with `next`, only from the first to the last cell that changes */
async function replaceCells(notebook: vscode.NotebookDocument, next: readonly (vscode.NotebookCell | vscode.NotebookCellData)[]): Promise<void> {
	const all = notebook.getCells();
	let head = 0;
	while(head < all.length && head < next.length && next[head] === all[head]) {
		head++;
	}
	let tail = 0;
	while(tail < all.length - head && tail < next.length - head && next[next.length - 1 - tail] === all[all.length - 1 - tail]) {
		tail++;
	}
	const edit = new vscode.WorkspaceEdit();
	edit.set(notebook.uri, [vscode.NotebookEdit.replaceCells(new vscode.NotebookRange(head, all.length - tail), next.slice(head, next.length - tail).map(c => 'document' in c ? cellData(c) : c))]);
	await vscode.workspace.applyEdit(edit);
}

/** replaces the lines `from` to `to` of the document with `text` */
async function replaceLines(document: vscode.TextDocument, change: { readonly from: number, readonly to: number, readonly text: string }): Promise<void> {
	const edit = new vscode.WorkspaceEdit();
	edit.replace(document.uri, new vscode.Range(change.from - 1, 0, change.to - 1, document.lineAt(change.to - 1).text.length), change.text);
	await vscode.workspace.applyEdit(edit);
}

/** puts the cells into the first order in which all of them run, the text above each moving along `withText` */
async function reorder({ nb, answer }: View, withText = false): Promise<void> {
	const order = answer.firstOrder;
	if(!order) {
		void vscode.window.showInformationMessage('flowR: No order lets every cell run.');
	} else if(nb.notebook) {
		const moved: (vscode.NotebookCell | vscode.NotebookCellData)[] = nb.notebook.getCells();
		nb.cells.forEach((c, k) => moved[c.index] = nb.cells[order[k]]);
		await replaceCells(nb.notebook, moved);
	} else {
		const change = CellOrder.reorder(nb.document.getText().split(/\r?\n/), answer.cells, withText);
		if(change) {
			await replaceLines(nb.document, change);
		} else {
			void vscode.window.showInformationMessage('flowR: The cells are in order, or cannot be moved as text.');
		}
	}
}

/** breaks the cycle of cells that need each other, moving the statement flowR picks into a cell of its own */
async function split({ nb, answer }: View): Promise<void> {
	const at = answer.cycle?.split;
	if(!at) {
		void vscode.window.showInformationMessage('flowR: No move of one statement lets the cells run.');
	} else if(nb.notebook) {
		const source = nb.cells[at.cell];
		const offset = answer.cells[at.cell].cell.from;
		const lines = source.document.getText().split(/\r?\n/);
		const statement = new vscode.NotebookCellData(vscode.NotebookCellKind.Code, lines.slice(at.from - offset, at.to - offset + 1).join('\n'), 'r');
		const target = at.before === undefined ? undefined : nb.cells[at.before];
		const next = nb.notebook.getCells().flatMap(c => [...c === target ? [statement] : [], c === source ? cellData(c, lines.filter((_, i) => i < at.from - offset || i > at.to - offset).join('\n')) : c]);
		await replaceCells(nb.notebook, target ? next : [...next, statement]);
	} else {
		const change = applySplit(nb.document.getText().split(/\r?\n/), answer.cells, at);
		if(change) {
			await replaceLines(nb.document, change);
		}
	}
}

/** the short text and codicon of a next-step mark */
const NextLabels: Record<string, { readonly label: string, readonly icon: string }> = {
	safe:    { label: 'safe to run next', icon: 'debug-start' },
	strands: { label: 'strands the notebook', icon: 'issues' },
	blocked: { label: 'blocked', icon: 'circle-slash' },
	ran:     { label: 'rerun unblocks', icon: 'debug-restart' }
};

/** the next-step mark of each cell that says something: every cell not run yet, and those that ran if a rerun unblocks others */
export function nextStepTexts({ texts, ran }: Pick<View, 'texts' | 'ran'>): { readonly cell: CellIndex, readonly label: string, readonly icon: string, readonly note: string }[] {
	return ran ? texts.nextSteps.filter(s => s.mark !== 'ran' || s.note !== '').map(s => ({ cell: s.cell, note: s.note, ...NextLabels[s.mark] ?? { label: s.mark, icon: 'info' } })) : [];
}

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
/** why no order runs every cell: the cells in a cycle, if they are why, else what the failures say */
const noOrder = ({ cycle }: CellOrderAnswer) => `No order lets every cell run${cycle ? `: cells ${cycle.cells.map(i => i + 1).join(', ')} need each other` : ''}`;
const markdownList = (title: string, lines: readonly string[]) => lines.length > 0 ? `**${title}**\n\n${lines.map(l => `- ${l}`).join('\n')}\n\n` : '';

/** a line of the cell order status: clicking it reveals its cell or file, or carries out its action */
export interface Entry {
	readonly label:   string
	readonly detail?: string
	readonly icon?:   string
	readonly run?:    () => unknown
}

export interface Section {
	readonly label:   string
	readonly icon:    string
	readonly entries: readonly Entry[]
}

/** what the status bar says, and its tooltip in markdown */
export interface StatusText {
	readonly text:    string
	readonly tooltip: string
}

/** the status of the cells of a notebook */
export function notebookStatus({ answer, texts }: Pick<View, 'answer' | 'texts'>): StatusText {
	const issues = texts.states.filter(s => s.issue);
	const order = answer.firstOrder;
	return {
		text: (texts.failures.length > 0 ? '$(warning) out of order' : order ? '$(check) runs top to bottom' : '$(warning) cells in a cycle')
			+ (issues.length > 0 ? `, ${plural(issues.length, 'run')} not reproducible` : texts.hazards.length > 0 ? `, ${plural(texts.hazards.length, 'note')}` : ''),
		tooltip: markdownList('Wrong order', texts.failures)
			+ markdownList('Reruns change results', texts.hazards)
			+ markdownList('Runs that are not reproducible', issues.map(s => `cell ${s.cell + 1}: ${s.reason}`))
			+ markdownList('Cell details', texts.links)
			+ (order ? `**Working order:** ${order.map(i => i + 1).join(', ')}` : `**${noOrder(answer)}.**`)
	};
}

/** the files of the folder, what they read of each other, and the findings of `project-entry-point` */
export async function projectView(analyzer: FlowrAnalyzer, folder: string): Promise<ProjectView> {
	/* each file is a unit, also those a main.R sources, to show what each reads of the others */
	const result = await analyzer.query([{ type: 'cell-order', files: 'every' }, { type: 'linter', rules: ['project-entry-point'] }]);
	const { cells, entry, firstOrder } = result['cell-order'].results[0];
	const lint = result.linter.results['project-entry-point'];
	const findings = lint && !('error' in lint) ? (lint.results as ProjectEntryPointResult[]).filter((f): f is ProjectView['findings'][number] => f.loc !== undefined) : [];
	return { folder, facts: cells, entry, order: firstOrder, findings };
}

/** the status of the files of a project, `undefined` if no file reads of another */
export function projectStatus({ facts, entry, order }: ProjectView): StatusText | undefined {
	const links = CellOrder.describeLinks(facts, fileNamer(facts));
	return links.length === 0 ? undefined : {
		text:    entry ? `$(check) runs via ${baseName(entry)}` : order ? `$(warning) ${plural(facts.length, 'file')}, no main.R` : '$(warning) files in a cycle',
		tooltip: (entry ? `**${baseName(entry)} says in which order the files run**\n\n` : '**No file says in which order the files run**\n\n')
			+ (!entry && order ? `**Works as:** ${order.map(fileNamer(facts)).join(' → ')}\n\n` : '')
			+ markdownList('File details', links)
	};
}

type CellMark = 'ok' | 'fail' | 'note' | 'stale';
const CellOrderViewId = 'flowr-cell-order';

type CellNode = { readonly kind: 'status', readonly status: StatusText } | { readonly kind: 'section', readonly section: Section } | { readonly kind: 'entry', readonly entry: Entry };

/** what the icons of the sidebar and the margin mean, for their hover */
const IconNotes: Record<string, string> = {
	'ok':               'Check: runs with what the cells above it provide.',
	'fail':             'Red cross: fails when the notebook runs top to bottom.',
	'note':             'Repeat arrow: running it again changes its result.',
	'stale':            'Clock: its last run is out of date.',
	'arrow-swap':       'Arrows: reorders the cells, click to apply.',
	'list-ordered':     'List: an order in which every cell runs.',
	'split-horizontal': 'Split: moves a statement into a cell of its own, click to apply.',
	'references':       'References: what each cell reads from the others.',
	'arrow-up':         'Arrow: reads from a cell above, click to go there.',
	'graph':            'Graph: diagrams of the cells, click to open.',
	'type-hierarchy':   'Tree: every order that runs, click to open.',
	'file':             'File: click to open.',
	'new-file':         'New file: creates it, click to apply.',
	'run-all':          'Run: runs these cells again in this order, click to apply.',
	'debug-start':      'Play: running it next keeps an order that runs the cells left.',
	'issues':           'Warning: it runs, but afterwards no order runs the cells left.',
	'circle-slash':     'Blocked: it cannot run now, as it needs what no cell that ran provides.',
	'debug-restart':    'Rerun: it ran already, running it again unblocks other cells.'
};
/** the short text after the icon of a cell */
const MarkLabels: Record<CellMark, string> = { ok: 'runs', fail: 'fails top to bottom', note: 'rerun may change results', stale: 'out of date' };
/** the codicons the sidebar draws as the (smaller) icons of the margin */
const MarkOf: Record<string, CellMark> = { check: 'ok', error: 'fail', warning: 'note', info: 'note', history: 'stale' };

/** the sidebar entry: the status as in the status bar, with what it says section by section, as the playground shows it */
class CellOrderTree implements vscode.TreeDataProvider<CellNode> {
	constructor(readonly onDidChangeTreeData: vscode.Event<void>, private readonly shown: () => { readonly status: StatusText, readonly sections: readonly Section[] } | undefined, private readonly resources: vscode.Uri) {}

	getChildren(node?: CellNode): CellNode[] {
		const shown = this.shown();
		if(!shown) {
			return [];
		} else if(!node) {
			return [{ kind: 'status', status: shown.status }, ...shown.sections.map(section => ({ kind: 'section' as const, section }))];
		}
		return node.kind === 'section' ? node.section.entries.map(entry => ({ kind: 'entry' as const, entry })) : [];
	}

	private icon(codicon: string, fallback?: vscode.ThemeColor): { iconPath: vscode.TreeItem['iconPath'], note?: string } {
		const mark = MarkOf[codicon];
		return mark
			? { iconPath: vscode.Uri.joinPath(this.resources, 'small', `${mark}.svg`), note: IconNotes[mark] }
			: { iconPath: new vscode.ThemeIcon(codicon, fallback), note: IconNotes[codicon] };
	}

	getTreeItem(node: CellNode): vscode.TreeItem {
		if(node.kind === 'status') {
			const codicon = /^\$\(([^)]+)\)/.exec(node.status.text)?.[1] ?? 'info';
			const item = new vscode.TreeItem(node.status.text.replace(/\$\([^)]*\)\s*/g, ''));
			item.iconPath = vscode.Uri.joinPath(this.resources, 'small', `${codicon === 'check' ? 'ok' : 'fail'}.svg`);
			item.tooltip = new vscode.MarkdownString(`${codicon === 'check' ? 'Check: every cell runs in this order.' : 'Red cross: not every cell runs top to bottom.'}\n\n${node.status.tooltip}`);
			item.command = { title: 'Show Cell Order Details', command: 'vscode-flowr.cellOrder.show' };
			return item;
		} else if(node.kind === 'section') {
			const item = new vscode.TreeItem(node.section.label, vscode.TreeItemCollapsibleState.Expanded);
			const { iconPath, note } = this.icon(node.section.icon);
			item.iconPath = iconPath;
			item.description = `${node.section.entries.length}`;
			item.tooltip = note ? `${node.section.label}\n\n${note}` : node.section.label;
			return item;
		}
		const { entry } = node;
		const item = new vscode.TreeItem(entry.label);
		const { iconPath, note } = entry.icon ? this.icon(entry.icon) : { iconPath: undefined, note: undefined };
		item.tooltip = [entry.label, entry.detail, note].filter(Boolean).join('\n\n');
		item.iconPath = iconPath;
		item.command = entry.run ? { title: entry.label, command: 'vscode-flowr.internal.cellOrder.run', arguments: [entry] } : undefined;
		return item;
	}
}

class CellOrderService implements vscode.CodeActionProvider {
	private readonly status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
	private readonly diagnostics = vscode.languages.createDiagnosticCollection(Source);
	private readonly projectDiagnostics = vscode.languages.createDiagnosticCollection('flowr-project');
	private readonly itemsChanged = new vscode.EventEmitter<void>();
	private readonly views = new Map<string, View>();
	/** the last project the status showed, until a file of it changes */
	private project:         ProjectView | undefined;
	/** the cells that changed since they ran, by their document */
	private readonly edited = new Set<string>();
	/** the runs of the chunks of text notebooks, by their document */
	private readonly textRuns = new Map<string, TextRuns>();
	private readonly output: vscode.OutputChannel;
	private ticket = 0;
	private timer:           NodeJS.Timeout | undefined;
	/** what the status bar, the sidebar and the margin show now */
	private shown:           { readonly status: StatusText, readonly sections: readonly Section[], readonly view?: View } | undefined;
	private readonly shownChanged = new vscode.EventEmitter<void>();
	private readonly marks:  Record<CellMark, vscode.TextEditorDecorationType>;
	/** the short text after each icon */
	private readonly labels: vscode.TextEditorDecorationType;
	/** the lines of the margin icons, by kind, for the tests */
	private marked:          Record<CellMark, number[]> = { ok: [], fail: [], note: [], stale: [] };

	constructor(context: vscode.ExtensionContext, output: vscode.OutputChannel) {
		this.output = output;
		this.status.command = 'vscode-flowr.cellOrder.show';
		// at the end of the first line of a cell, as a lens: VS Code shows hovers over the text only, never over the margin
		const mark = (icon: CellMark, ruler?: string) => vscode.window.createTextEditorDecorationType({
			after: { contentIconPath: vscode.Uri.joinPath(context.extensionUri, 'resources', 'cells', `${icon}.svg`), width: '0.9em', height: '0.9em', margin: '0 0 0 1.5em', textDecoration: 'none; vertical-align: -0.1em' },
			...ruler ? { overviewRulerColor: new vscode.ThemeColor(ruler), overviewRulerLane: vscode.OverviewRulerLane.Left } : {}
		});
		this.marks = { ok: mark('ok'), fail: mark('fail', 'editorError.foreground'), note: mark('note', 'editorWarning.foreground'), stale: mark('stale', 'editorInfo.foreground') };
		this.labels = vscode.window.createTextEditorDecorationType({
			after: { color: new vscode.ThemeColor('editorCodeLens.foreground'), margin: '0 0 0 0.5em', textDecoration: 'none; font-size: 0.9em; font-family: var(--vscode-font-family)' }
		});
		const tree = vscode.window.createTreeView(CellOrderViewId, { treeDataProvider: new CellOrderTree(this.shownChanged.event, () => this.shown, vscode.Uri.joinPath(context.extensionUri, 'resources', 'cells')) });
		const describeTree = () => {
			tree.message = this.shown ? undefined : 'Open an R Markdown, Quarto, Sweave, `# %%` or Jupyter notebook, or a script whose files read of each other, to see whether its cells run in order.';
			tree.description = this.shown?.status.text.replace(/\$\([^)]*\)\s*/g, '');
		};
		describeTree();
		context.subscriptions.push(tree, this.shownChanged, ...Object.values(this.marks), this.labels, this.shownChanged.event(describeTree),
			vscode.window.onDidChangeVisibleTextEditors(() => this.decorate()));
		const refresher = new ConfigurableRefresher({
			name:             'Cell Order',
			keys:             LinterRefresherConfigKeys,
			refreshCallback:  () => this.refresh(),
			clearCallback:    () => void this.refresh(),
			shouldUpdateHook: () => true,
			output
		});
		const forgetProject = (uri: vscode.Uri) => {
			if(this.project && vscode.workspace.getWorkspaceFolder(uri)?.uri.fsPath === this.project.folder) {
				this.project = undefined;
				this.schedule();
			}
		};
		const watcher = vscode.workspace.createFileSystemWatcher('**/*.{R,r,Rmd,rmd,qmd,Rnw}', false, true, false);
		context.subscriptions.push(this.status, this.diagnostics, this.projectDiagnostics, this.itemsChanged, refresher, watcher,
			watcher.onDidCreate(forgetProject), watcher.onDidDelete(forgetProject),
			vscode.workspace.onDidSaveTextDocument(d => forgetProject(d.uri)),
			vscode.languages.registerCodeActionsProvider([{ scheme: CellScheme }, { scheme: 'file', language: 'r' }], this, { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
			vscode.notebooks.registerNotebookCellStatusBarItemProvider('jupyter-notebook', {
				onDidChangeCellStatusBarItems: this.itemsChanged.event,
				provideCellStatusBarItems:     cell => this.cellItem(cell)
			}),
			vscode.window.onDidChangeActiveNotebookEditor(() => this.schedule()),
			vscode.workspace.onDidChangeNotebookDocument(e => {
				e.cellChanges.filter(c => c.executionSummary).forEach(c => this.edited.delete(c.cell.document.uri.toString()));
				this.schedule();
			}),
			vscode.workspace.onDidChangeTextDocument(e => {
				const cell = e.document.uri.scheme === CellScheme && e.contentChanges.length > 0 ? vscode.workspace.notebookDocuments.flatMap(n => n.getCells()).find(c => c.document === e.document) : undefined;
				if(cell?.executionSummary?.executionOrder !== undefined) {
					this.edited.add(e.document.uri.toString());
				}
				this.textEdited(e);
			}),
			// the R session of the terminal is gone, and with it what the chunks bound
			vscode.window.onDidCloseTerminal(t => /\bR\b/.test(t.name) && this.forgetRuns()));
		registerCommand(context, ForgetRunsCommand, () => this.forgetRuns());
		context.subscriptions.push(vscode.commands.registerCommand('vscode-flowr.internal.cellOrder.ran', async(uri: vscode.Uri, cells: readonly CellIndex[]) => this.ranText(await vscode.workspace.openTextDocument(uri), cells)));
		registerCommand(context, 'vscode-flowr.cellOrder.show', () => this.show());
		context.subscriptions.push(vscode.commands.registerCommand('vscode-flowr.internal.cellOrder.run', (entry?: Entry) => entry?.run?.()),
			vscode.commands.registerCommand('vscode-flowr.internal.cellOrder.shown', () => this.shown && {
				status:   this.shown.status.text,
				sections: this.shown.sections.map(s => ({ label: s.label, entries: s.entries.map(e => e.label) })),
				marks:    this.marked
			}));
		registerCommand(context, 'vscode-flowr.cellOrder.affected', () => this.affected());
		registerCommand(context, RerunCommand, () => this.rerun());
		registerCommand(context, RunAffectedCommand, (uri?: vscode.Uri, cell?: CellIndex) => this.runAffected(uri, cell));
		context.subscriptions.push(vscode.languages.registerCodeLensProvider([{ scheme: 'file' }, { scheme: 'untitled' }], {
			onDidChangeCodeLenses: this.shownChanged.event,
			provideCodeLenses:     document => this.runLenses(document)
		}), vscode.workspace.onDidChangeConfiguration(e => {
			if(e.affectsConfiguration(`vscode-flowr.${Settings.CellOrderInlineStatus}`) || e.affectsConfiguration(`vscode-flowr.${Settings.CellOrderRunLenses}`)) {
				this.decorate();
				this.shownChanged.fire();
			}
		}), vscode.extensions.onDidChange(() => this.shownChanged.fire()));
		registerCommand(context, Reorder, async(withText?: boolean) => {
			const view = await this.current();
			if(!view) {
				return;
			}
			const key = view.nb.document.uri.toString();
			const runs = this.textRuns.get(key);
			await reorder(view, withText === true);
			// the chunks keep what they ran as they move, which the run states then flag
			const order = view.answer.firstOrder;
			if(runs && order && !view.nb.notebook) {
				this.textRuns.set(key, { runs: runs.runs.map(c => order.indexOf(c)), edited: new Set([...runs.edited].map(c => order.indexOf(c))) });
				this.schedule();
			}
		});
		registerCommand(context, Split, async() => {
			const view = await this.current();
			return view && split(view);
		});
		// a notebook already open when the extension starts gets its status and icons without an edit
		this.schedule();
	}

	private schedule() {
		clearTimeout(this.timer);
		this.timer = setTimeout(() => void this.refresh(), 300);
	}

	/** the runs of a text notebook as the query takes them */
	private textSession(document: vscode.TextDocument): Omit<CellOrderQuery, 'type'> {
		const runs = this.textRuns.get(document.uri.toString());
		return runs ? { session: [...runs.runs], edited: [...runs.edited] } : {};
	}

	/** records that the chunks ran in this order in the R terminal */
	private ranText(document: vscode.TextDocument, cells: readonly CellIndex[]) {
		const key = document.uri.toString();
		const runs = this.textRuns.get(key) ?? { runs: [], edited: new Set() };
		runs.runs.push(...cells);
		cells.forEach(c => runs.edited.delete(c));
		this.textRuns.set(key, runs);
		this.schedule();
	}

	/** an edit inside a chunk that ran makes it edited, an edit that adds, removes or moves chunks leaves no way to tell the cells apart */
	private textEdited(e: vscode.TextDocumentChangeEvent) {
		const key = e.document.uri.toString();
		const runs = this.textRuns.get(key);
		const view = this.views.get(key);
		if(!runs || e.contentChanges.length === 0) {
			return;
		}
		const spans = (c: vscode.TextDocumentContentChangeEvent, line: number | undefined) => line !== undefined && line - 1 >= c.range.start.line && line - 1 <= c.range.end.line;
		if(!view || e.contentChanges.some(c => CellBoundary.test(c.text) || (c.range.start.line !== c.range.end.line && view.answer.cells.some(f => spans(c, f.cell.head) || spans(c, f.cell.tail))))) {
			this.textRuns.delete(key);
			return;
		}
		for(const change of e.contentChanges) {
			const line = change.range.start.line + 1;
			const cell = view.answer.cells.findIndex(f => line >= f.cell.from && line <= f.cell.to);
			if(cell >= 0 && runs.runs.includes(cell)) {
				runs.edited.add(cell);
			}
		}
	}

	/** forgets the runs of all text notebooks, as after the R terminal closed */
	private forgetRuns() {
		if(this.textRuns.size > 0) {
			this.textRuns.clear();
			this.schedule();
		}
	}

	private async current(): Promise<View | undefined> {
		await this.refresh();
		const nb = activeNotebook();
		const view = nb && this.views.get(nb.document.uri.toString());
		if(!view) {
			void vscode.window.showInformationMessage('flowR: Open a file with notebook cells first.');
		}
		return view;
	}

	async refresh(): Promise<void> {
		const enabled = getConfig().get<boolean>(Settings.CellOrderEnabled, true);
		const nb = enabled ? activeNotebook() : undefined;
		const folder = enabled && !nb ? activeProject() : undefined;
		const ticket = ++this.ticket;
		try {
			if(folder) {
				await this.refreshProject(folder, ticket);
				return;
			}
			const runs = nb && (nb.notebook ? runsOf(nb, this.edited) : this.textSession(nb.document));
			const found = nb && await ask(nb, runs);
			if(ticket !== this.ticket) {
				return;
			} else if(!nb || !found?.answer.texts || found.answer.cells.length === 0) {
				if(nb) {
					this.views.delete(nb.document.uri.toString());
				}
				this.hide();
				return;
			}
			const view = { nb, answer: found.answer, texts: found.answer.texts, ran: (runs?.session?.length ?? 0) > 0 };
			this.views.set(nb.document.uri.toString(), view);
			this.display(notebookStatus(view), this.notebookSections(view), view);
			await this.notes(view);
			this.itemsChanged.fire();
		} catch(e) {
			this.output.appendLine(`[Cell Order] ${(e as Error).message}`);
			this.hide();
		}
	}

	private async refreshProject(folder: vscode.WorkspaceFolder, ticket: number) {
		const project = this.project?.folder === folder.uri.fsPath ? this.project : await withProject(folder.uri.fsPath, analyzer => projectView(analyzer, folder.uri.fsPath));
		if(ticket !== this.ticket) {
			return;
		}
		this.project = project;
		this.projectDiagnostics.clear();
		const status = project && projectStatus(project);
		if(!project || !status) {
			this.hide();
			return;
		}
		for(const finding of project.findings) {
			const file = SourceLocation.getFile(finding.loc);
			if(file) {
				this.projectDiagnostics.set(vscode.Uri.file(file), [lintDiagnostic('project-entry-point', finding, finding.loc, rangeToVscodeRange(SourceLocation.getRange(finding.loc)))]);
			}
		}
		this.display(status, this.projectSections(project));
	}

	private display(status: StatusText, sections: readonly Section[], view?: View) {
		this.shown = { status, sections, view };
		this.showText(status);
		this.shownChanged.fire();
		this.decorate();
	}

	private hide() {
		this.status.hide();
		if(this.shown) {
			this.shown = undefined;
			this.shownChanged.fire();
			this.decorate();
		}
	}

	/** an icon with a short text at the end of the first line of each cell: it runs, it fails top to bottom, a rerun changes its result, or its last run is out of date */
	private decorate() {
		const view = getConfig().get<boolean>(Settings.CellOrderInlineStatus, true) ? this.shown?.view : undefined;
		const byMark: Record<CellMark, Map<vscode.TextEditor, vscode.DecorationOptions[]>> = { ok: new Map(), fail: new Map(), note: new Map(), stale: new Map() };
		/* the label of each decorated line, with the next step of its cell */
		const labelOf = new Map<vscode.TextEditor, Map<number, string>>();
		if(view) {
			const { nb, answer, texts } = view;
			const steps = nextStepTexts(view);
			const failing = answer.failures.filter(f => f.missing.some(m => !m.soft));
			answer.cells.forEach((facts, cell) => {
				const failure = failing.findIndex(f => f.cell === cell);
				const state = texts.states.find(st => st.cell === cell);
				const hazards = answer.hazards.flatMap((h, i) => h.cell === cell ? [texts.hazards[i]] : []);
				const [kind, says]: [CellMark, string[]] = failure >= 0 ? ['fail', [texts.failures[failure]]]
					: state?.issue ? ['fail', [`${state.label}: ${state.reason}`]]
						: state ? ['stale', [`${state.label}: ${state.reason}`]]
							: hazards.length > 0 ? ['note', hazards]
								: ['ok', ['runs with what the cells above it provide']];
				const target = nb.notebook ? nb.cells[cell]?.document : nb.document;
				const line = nb.notebook ? 0 : startLine(facts) - 1;
				const next = steps.find(st => st.cell === cell);
				const hover = new vscode.MarkdownString([`**flowR, cell ${cell + 1}**`, IconNotes[kind], ...says.map(t => `- ${t}`), ...next ? [`Next: ${next.label}${next.note === '' ? '' : `, ${next.note}`}`] : []].join('\n\n'));
				for(const editor of vscode.window.visibleTextEditors.filter(e => e.document === target)) {
					const list = byMark[kind].get(editor) ?? [];
					// the hover shows over the icon, its text and the first line of the cell
					const range = editor.document.lineAt(Math.min(line, editor.document.lineCount - 1)).range;
					list.push({ range, hoverMessage: hover });
					byMark[kind].set(editor, list);
					const labels = labelOf.get(editor) ?? new Map<number, string>();
					labels.set(range.start.line, next ? `${MarkLabels[kind]} · next: ${next.label}` : MarkLabels[kind]);
					labelOf.set(editor, labels);
				}
			});
		}
		this.marked = Object.fromEntries((Object.keys(byMark) as CellMark[]).map(kind => [kind, [...byMark[kind].values()].flat().map(d => d.range.start.line)])) as Record<CellMark, number[]>;
		for(const editor of vscode.window.visibleTextEditors) {
			for(const kind of Object.keys(this.marks) as CellMark[]) {
				editor.setDecorations(this.marks[kind], byMark[kind].get(editor) ?? []);
			}
			editor.setDecorations(this.labels, (Object.keys(byMark) as CellMark[]).flatMap(kind => (byMark[kind].get(editor) ?? []).map(({ range }) => ({ range, renderOptions: { after: { contentText: labelOf.get(editor)?.get(range.start.line) ?? MarkLabels[kind] } } }))));
		}
	}

	private showText({ text, tooltip }: StatusText) {
		this.status.text = text;
		this.status.tooltip = new vscode.MarkdownString(tooltip);
		this.status.show();
	}

	/** the findings of `notebook-cell-order` in the cells of a notebook, and the reads whose result depends on reruns as notes */
	private async notes({ nb, answer, texts }: View) {
		this.diagnostics.clear();
		const found = new Map<string, vscode.Diagnostic[]>();
		const add = (cell: CellIndex, at: SourceRange | undefined, diag: (range: vscode.Range) => vscode.Diagnostic) => {
			const place = at && placeOf(nb, answer.cells, cell, at);
			if(place) {
				const d = diag(place.range);
				d.source = Source;
				found.set(place.uri.toString(), [...found.get(place.uri.toString()) ?? [], d]);
			}
		};
		answer.hazards.forEach((h, i) => add(h.cell, h.need.range, range => new vscode.Diagnostic(range, `rerun: ${texts.hazards[i]}`, vscode.DiagnosticSeverity.Information)));
		/* the linter reports the findings of text documents, the cells of a notebook are no documents it lints */
		const { result } = nb.notebook ? await (await getFlowrSession()).retrieveQuery(nb.document, [{ type: 'linter', rules: ['notebook-cell-order'] }]) : { result: undefined };
		const findings = result?.linter?.results['notebook-cell-order'];
		for(const finding of findings && !('error' in findings) ? findings.results : []) {
			const loc = finding.loc;
			add(finding.cell, loc && SourceLocation.getRange(loc), range => lintDiagnostic('notebook-cell-order', finding, loc as SourceLocation, range));
		}
		found.forEach((diags, uri) => this.diagnostics.set(vscode.Uri.parse(uri), diags));
	}

	private cellItem(cell: vscode.NotebookCell): vscode.NotebookCellStatusBarItem[] {
		const view = this.views.get(cell.notebook.uri.toString());
		const index = view?.nb.cells.findIndex(c => c.document === cell.document);
		const text = view?.texts.states.find(s => s.cell === index);
		const rerun = view && text && !text.issue ? rerunCells(view) : [];
		const next = view && nextStepTexts(view).find(s => s.cell === index);
		return [
			...text ? [{ text: `$(${text.issue ? 'error' : 'history'}) ${text.label}`, tooltip: text.reason, alignment: vscode.NotebookCellStatusBarAlignment.Left }] : [],
			...next ? [{ text: `$(${next.icon}) ${next.label}`, tooltip: next.note === '' ? `flowR: ${next.label}` : `flowR: ${next.label}, ${next.note}`, alignment: vscode.NotebookCellStatusBarAlignment.Left }] : [],
			...rerun.length > 0 ? [{ text: `$(run-all) Rerun ${plural(rerun.length, 'affected cell')}`, tooltip: `Runs cells ${rerun.map(i => i + 1).join(', ')} in this order`, command: RerunCommand, alignment: vscode.NotebookCellStatusBarAlignment.Left }] : []
		];
	}

	/** beside the lenses of the R extension on each chunk: run it with the chunks that read from it */
	private runLenses(document: vscode.TextDocument): vscode.CodeLens[] {
		const view = this.views.get(document.uri.toString());
		if(!view || view.nb.notebook || !vscode.extensions.getExtension(RExtension) || !getConfig().get<boolean>(Settings.CellOrderRunLenses, true)) {
			return [];
		}
		return view.answer.cells.flatMap((facts, cell) => {
			const head = facts.cell.head;
			const runs = head === undefined ? [] : withAffected(view.answer, cell);
			if(head === undefined || runs.length < 2) {
				return [];
			}
			const line = new vscode.Range(head - 1, 0, head - 1, 0);
			return [new vscode.CodeLens(line, {
				title:     `Run with ${plural(runs.length - 1, 'affected chunk')}`,
				tooltip:   `flowR: runs chunks ${runs.map(i => i + 1).join(', ')} in this order in the R terminal, chunk ${cell + 1} and those that read from it`,
				command:   RunAffectedCommand,
				arguments: [document.uri, cell]
			})];
		});
	}

	/** runs a chunk and the chunks that read from it with the R extension, which sends the code of the active editor to its R terminal */
	private async runAffected(uri: vscode.Uri | undefined, cell: CellIndex | undefined) {
		const document = uri ? await vscode.workspace.openTextDocument(uri) : vscode.window.activeTextEditor?.document;
		const view = document && this.views.get(document.uri.toString());
		const at = view && (cell ?? view.answer.cells.findIndex(f => {
			const line = vscode.window.activeTextEditor?.selection.active.line;
			return line !== undefined && line + 1 >= startLine(f) && line + 1 <= (f.cell.tail ?? f.cell.to);
		}));
		if(!document || !view || at === undefined || at < 0) {
			void vscode.window.showInformationMessage('flowR: Put the cursor in a chunk of an R Markdown, Quarto, Sweave or `# %%` file first.');
			return;
		} else if(!vscode.extensions.getExtension(RExtension)) {
			void vscode.window.showInformationMessage('flowR: Running chunks needs the R extension (REditorSupport.r).');
			return;
		}
		await this.runChunks(document, view, withAffected(view.answer, at));
	}

	/** runs the chunks in this order with the R extension, which sends the code of the active editor to its R terminal, and records the runs */
	private async runChunks(document: vscode.TextDocument, view: View, cells: readonly CellIndex[]) {
		await vscode.window.showTextDocument(document);
		const ranges = cells.map(i => new vscode.Range(view.answer.cells[i].cell.from - 1, 0, view.answer.cells[i].cell.to - 1, document.lineAt(view.answer.cells[i].cell.to - 1).text.length));
		await vscode.commands.executeCommand('r.runChunks', ranges);
		this.ranText(document, cells);
	}

	/** runs the out-of-date cells of the active notebook again, one after the other, chunks of a text notebook in the R terminal */
	private async rerun() {
		const view = await this.current();
		const notebook = view?.nb.notebook;
		if(!view) {
			return;
		}
		const cells = rerunCells(view);
		if(cells.length === 0) {
			void vscode.window.showInformationMessage('flowR: No cell is out of date.');
			return;
		} else if(!notebook) {
			if(!vscode.extensions.getExtension(RExtension)) {
				void vscode.window.showInformationMessage('flowR: Running chunks needs the R extension (REditorSupport.r).');
				return;
			}
			await this.runChunks(view.nb.document, view, cells);
			return;
		}
		for(const cell of cells) {
			const index = view.nb.cells[cell]?.index;
			if(index !== undefined) {
				await vscode.commands.executeCommand('notebook.cell.execute', { ranges: [{ start: index, end: index + 1 }], document: notebook.uri });
			}
		}
	}

	provideCodeActions(document: vscode.TextDocument, range: vscode.Range, context: vscode.CodeActionContext): vscode.CodeAction[] {
		const action = (title: string, command: string, edit?: vscode.WorkspaceEdit) => {
			const a = new vscode.CodeAction(title, vscode.CodeActionKind.QuickFix);
			a.command = edit ? undefined : { command, title };
			a.edit = edit;
			a.diagnostics = [...context.diagnostics];
			return a;
		};
		const project = (this.project?.findings ?? []).filter(f => isLocInDocument(f.loc, document) && rangeToVscodeRange(SourceLocation.getRange(f.loc)).intersection(range));
		const view = this.views.get(notebookOf(document)?.document.uri.toString() ?? '');
		const lint = document.uri.scheme === CellScheme && context.diagnostics.some(d => d.source === Source && d.severity === vscode.DiagnosticSeverity.Warning);
		return [
			...project.flatMap(f => LintQuickFix.choices(f).map(fixes => action(fixes.map(q => q.description).join(', '), '', quickFixEdit(document, fixes)))),
			...lint && view?.answer.firstOrder ? [action('Reorder the cells to run top to bottom', Reorder)] : [],
			...lint && view?.answer.cycle?.split ? [action('The cells need each other: move a statement into a cell of its own', Split)] : []
		];
	}

	private async show() {
		const project = activeProject() && this.project;
		const view = project ? undefined : await this.current();
		const sections = project ? this.projectSections(project) : view && this.notebookSections(view);
		if(!sections) {
			return;
		}
		type Item = vscode.QuickPickItem & { entry?: Entry };
		const items: Item[] = sections.flatMap(s => [{ label: s.label, kind: vscode.QuickPickItemKind.Separator }, ...s.entries.map(e => ({ label: e.icon ? `$(${e.icon}) ${e.label}` : e.label, detail: e.detail, entry: e }))]);
		const picked = await vscode.window.showQuickPick(items, { title: project ? 'flowR: File Order' : 'flowR: Cell Order', placeHolder: this.status.text });
		await picked?.entry?.run?.();
	}

	/** what the status says of the cells of a notebook, section by section, as the sidebar and the quick pick show it */
	notebookSections(view: View): Section[] {
		const { answer, nb, texts } = view;
		const facts = answer.cells;
		const at = (cell: CellIndex) => () => reveal(nb, cell, facts);
		const order = answer.firstOrder;
		const failing = answer.failures.filter(f => f.missing.some(m => !m.soft));
		const rerun = view.ran ? rerunCells(view) : [];
		const reorders: Entry[] = failing.length === 0 || !order ? [] : [
			{ label: 'Reorder the cells to run top to bottom', icon: 'arrow-swap', run: () => reorder(view) },
			...nb.notebook ? [] : [{ label: 'Reorder the cells with the text above each', icon: 'arrow-swap', run: () => reorder(view, true) }]
		];
		return [
			{ label: 'Wrong order', icon: 'error', entries: failing.map((f, i) => ({ label: texts.failures[i], icon: 'error', run: at(f.cell) })) },
			{ label: 'Reruns change results', icon: 'warning', entries: answer.hazards.map((h, i) => ({ label: texts.hazards[i], icon: 'info', run: at(h.cell) })) },
			{ label:   'Out of date', icon:    'history', entries: view.ran ? [
				...texts.states.filter(s => !s.issue).map(s => ({ label: `cell ${s.cell + 1}: ${s.label}`, detail: s.reason, icon: 'history', run: at(s.cell) })),
				...rerun.length > 0 ? [{ label: `Rerun ${plural(rerun.length, 'affected cell')} (${rerun.map(i => i + 1).join(', ')})`, icon: 'run-all', run: () => vscode.commands.executeCommand(RerunCommand) }] : []
			] : [] },
			{ label: 'Runs that are not reproducible', icon: 'history', entries: texts.states.filter(s => s.issue).map(s => ({ label: `cell ${s.cell + 1}: ${s.label}`, detail: s.reason, icon: 'history', run: at(s.cell) })) },
			{ label: 'Next steps', icon: 'debug-start', entries: nextStepTexts(view).map(s => ({ label: `cell ${s.cell + 1}: ${s.label}`, detail: s.note === '' ? undefined : s.note, icon: s.icon, run: at(s.cell) })) },
			{ label:   'Working order', icon:    'list-ordered', entries: order
				? [{ label: `cells ${order.map(i => i + 1).join(', ')}` }, ...reorders]
				: [{ label: noOrder(answer), icon: 'error' }, ...answer.cycle?.split ? [{ label: 'Move a statement into a cell of its own', icon: 'split-horizontal', run: () => split(view) }] : []] },
			{ label: 'Cell details', icon: 'references', entries: CellOrder.links(facts).map((l, i) => ({ label: texts.links[i], icon: 'arrow-up', run: at(l.cell) })) },
			{ label:   'Diagrams', icon:    'graph', entries: [
				{ label: 'Show the cell dependency graph', icon: 'graph', run: () => vscode.commands.executeCommand('vscode-flowr.cell-graph') },
				{ label: 'Show the cell order tree', icon: 'type-hierarchy', run: () => vscode.commands.executeCommand('vscode-flowr.cell-orders') }
			] }
		].filter(s => s.entries.length > 0);
	}

	/** what the status says of the files of a project, section by section */
	projectSections({ facts, entry, order, findings }: ProjectView): Section[] {
		const name = fileNamer(facts);
		const fixes = findings.flatMap(f => f.quickFix ?? []);
		const open = (file: string | undefined) => () => file && vscode.window.showTextDocument(vscode.Uri.file(file));
		return [
			{ label:   entry ? `${baseName(entry)} says in which order the files run` : order ? 'No file says in which order the files run, but this order works' : 'No order lets every file run', icon:    'list-ordered', entries: [
				...(order ?? facts.map((_, i) => i)).map(i => ({ label: name(i), detail: facts[i].cell.file, icon: 'file', run: open(facts[i].cell.file) })),
				...fixes.length > 0 ? [{ label: fixes[0].description, icon: 'new-file', run: () => this.addEntry(fixes) }] : []
			] },
			{ label: 'File details', icon: 'references', entries: CellOrder.links(facts).map((l, i) => ({ label: CellOrder.describeLinks(facts, name)[i], icon: 'arrow-up', run: open(facts[l.cell].cell.file) })) },
			{ label:   'Diagrams', icon:    'graph', entries: [
				{ label: 'Show the file dependency graph', icon: 'graph', run: () => vscode.commands.executeCommand('vscode-flowr.file-graph') },
				{ label: 'Show the file order tree', icon: 'type-hierarchy', run: () => vscode.commands.executeCommand('vscode-flowr.file-orders') }
			] }
		].filter(s => s.entries.length > 0);
	}

	/** carries out the fix of `project-entry-point`, adding the main.R that runs the files */
	private async addEntry(fixes: NonNullable<ProjectEntryPointResult['quickFix']>) {
		const document = vscode.window.activeTextEditor?.document;
		if(document && await vscode.workspace.applyEdit(quickFixEdit(document, fixes))) {
			const file = SourceLocation.getFile(fixes[0].loc);
			await vscode.window.showTextDocument(file ? vscode.Uri.file(file) : document.uri);
		}
	}

	private async affected() {
		const view = await this.current();
		if(!view) {
			return;
		}
		const { nb, answer } = view;
		const line = vscode.window.activeTextEditor?.selection.active.line;
		const notebookCell = vscode.window.activeNotebookEditor?.selection.start;
		const cell = nb.notebook
			? nb.cells.findIndex(c => c.index === notebookCell)
			: answer.cells.findIndex(f => line !== undefined && line + 1 >= startLine(f) && line + 1 <= (f.cell.tail ?? f.cell.to));
		if(cell < 0) {
			void vscode.window.showInformationMessage('flowR: Put the cursor in a code cell first.');
			return;
		}
		const affected = (await ask(nb, { changed: [cell] }))?.answer.affected ?? [];
		if(affected.length === 0) {
			void vscode.window.showInformationMessage(`flowR: No other cell reads what cell ${cell + 1} provides.`);
			return;
		}
		const picked = await vscode.window.showQuickPick(affected.map(a => ({ label: `Cell ${a + 1}`, description: (nb.cells[a]?.document.getText() ?? nb.document.getText().split(/\r?\n/)[answer.cells[a].cell.from - 1]).split('\n')[0], cell: a })), { title: `flowR: Cells Affected by Cell ${cell + 1}` });
		if(picked) {
			reveal(nb, picked.cell, answer.cells);
		}
	}
}

/** registers the cell order status bar item, diagnostics for notebooks, run states, the file order of projects, and commands */
export function registerCellOrder(context: vscode.ExtensionContext, output: vscode.OutputChannel) {
	void new CellOrderService(context, output);
}
