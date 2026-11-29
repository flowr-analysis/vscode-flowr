import { RNode } from '@eagleoutice/flowr/r-bridge/lang-4.x/ast/model/model';
import * as vscode from 'vscode';
import { getFlowrSession, registerCommand } from '../../extension';
import type { DefaultDependencyCategoryName, DependenciesQuery, DependenciesQueryResult, DependencyCategoryName, DependencyInfo } from '@eagleoutice/flowr/queries/catalog/dependencies-query/dependencies-query-format';
import { Unknown } from '@eagleoutice/flowr/queries/catalog/dependencies-query/dependencies-query-format';
import type { LocationMapQueryResult } from '@eagleoutice/flowr/queries/catalog/location-map-query/location-map-query-format';
import type { NodeId } from '@eagleoutice/flowr/r-bridge/lang-4.x/ast/model/processing/node-id';
import type { Identifier } from '@eagleoutice/flowr/dataflow/environments/identifier';
import { Identifier as IdentifierUtil } from '@eagleoutice/flowr/dataflow/environments/identifier';
import { RSymbol } from '@eagleoutice/flowr/r-bridge/lang-4.x/ast/model/nodes/r-symbol';
import type { SourceRange } from '@eagleoutice/flowr/util/range';
import { rangeToVscodeRange, RotaryBuffer } from '../utils';
import { dataFlowOf, describePlots } from './plot-label';
import type { DefaultsMaps } from '../../settings';
import { DependencyViewRefresherConfigKeys, Settings, getConfig, isVerbose, updateWhereSet } from '../../settings';
import { resolveSigDbPackageVersion, getSigDbScopeState } from '../../package-db';
import { getInstalledPackageVersions } from '../../installed-packages';
import type { NormalizedAst } from '@eagleoutice/flowr/r-bridge/lang-4.x/ast/model/processing/decorate';
import type { DataflowInformation } from '@eagleoutice/flowr/dataflow/info';
import { ConfigurableRefresher, isRTypeLanguage, RefreshType } from '../../configurable-refresher';
import type { GuessDepVersionsQueryResult, GuessEvidenceSource } from '@eagleoutice/flowr/queries/catalog/guess-dep-versions-query/guess-dep-versions-query-format';
import { isNotUndefined } from '@eagleoutice/flowr/util/assert';
import type { SlicingCriteria } from '@eagleoutice/flowr/slicing/criterion/parse';
import { SliceDirection } from '@eagleoutice/flowr/util/slice-direction';


const FlowrDependencyViewId = 'flowr-dependencies';

const Defaults = {
	DependenciesQueryEnabledCategories: [],
	DependencyViewUpdateType:           RefreshType.Adaptive,
	DependencyViewUpdateInterval:       10,
	DependencyViewAdaptiveBreak:        5000,
	DependencyViewCacheLimit:           3,
	DependencyViewKeepOnError:          true,
	DependencyViewAutoReveal:           5,
} satisfies DefaultsMaps;


/** the `dependencies` + `location-map` queries the dependency view runs, built from the user's settings (shared with the line indicators) */
export function buildDependencyQueries() {
	const config = getConfig();
	const overrides = config.get<Omit<DependenciesQuery, 'type' | 'ignoreDefaultFunctions'>>(Settings.DependenciesQueryOverrides);
	return [
		{
			type:                   'dependencies',
			ignoreDefaultFunctions: config.get<boolean>(Settings.DependenciesQueryIgnoreDefaults, false),
			enabledCategories:      config.get<DependencyCategoryName[]>(Settings.DependenciesQueryEnabledCategories, Defaults.DependenciesQueryEnabledCategories),
			...overrides
		},
		{
			type: 'location-map'
		}
	] as const satisfies [DependenciesQuery, { type: 'location-map' }];
}

/** registers the Dependency View's internal commands (go-to, enable/disable category, guess versions) */
export function registerDependencyInternalCommands(context: vscode.ExtensionContext, output: vscode.OutputChannel) {
	// for tests: grays out the entries that do not relate to the dependency, returning their labels
	registerCommand(context, 'vscode-flowr.internal.dependency.focus', async(dependency: Dependency) => {
		await focusRelated(dependency, shown.roots);
		return allEntries(shown.roots).filter(e => e.resourceUri && unrelatedEntries.has(e.resourceUri.toString())).map(e => e.label);
	});
	registerCommand(context, 'vscode-flowr.internal.goto.dependency', (dependency: Dependency) => {
		const node = dependency.getNodeId();
		const loc = dependency.getLocation();
		if(node) {
			// move the cursor there too, not just scroll into view, so this behaves like a real "go to"
			const editor = vscode.window.activeTextEditor;
			if(editor && loc) {
				setTimeout(() => {
					const range = rangeToVscodeRange(loc);
					editor.selection = new vscode.Selection(range.start, range.start);
					editor.revealRange(range, vscode.TextEditorRevealType.InCenter);
				}, 50);
			}
		}
	});
	registerCommand(context, 'vscode-flowr.internal.enable-disable.dependency', (dependency: Dependency) => {
		let values = new Set<DependencyCategoryName>(getConfig().get<DependencyCategoryName[]>(Settings.DependenciesQueryEnabledCategories, Defaults.DependenciesQueryEnabledCategories));
		if(!values.size) {
			// empty array means all are enabled, so we add them here to make the edit easier
			values = new Set<DependencyCategoryName>(Object.keys(dependencyDisplayInfo));
		}
		if(values.has(dependency.category)) {
			if(values.size === 1) {
				// an empty list would enable all categories again
				void vscode.window.showInformationMessage('flowR: At least one dependency category stays enabled.');
				return;
			}
			values.delete(dependency.category);
		} else {
			values.add(dependency.category);
		}
		output.appendLine(`Toggling dependency category ${dependency.category}, new value ${[...values].join(', ')}`);
		void updateWhereSet(Settings.DependenciesQueryEnabledCategories, [...values]);
	});
	registerCommand(context, 'vscode-flowr.dependencyView.guessVersions', async() => {
		const doc = vscode.window.activeTextEditor?.document;
		if(!doc || !isRTypeLanguage(doc)) {
			vscode.window.showWarningMessage('Open an R file to guess its dependency versions.');
			return;
		}
		try {
			const session = await getFlowrSession();
			const { result, hasError } = await session.retrieveQuery(doc, [{ type: 'guess-dep-versions' }]);
			if(hasError || !result['guess-dep-versions']) {
				throw new Error('query returned no result');
			}
			// without the full CRAN history scope, guesses can only be checked against currently-available
			// versions - a package that needs an older release to satisfy a constraint would look unsatisfiable
			const historyDownloaded = !!getSigDbScopeState('history').manifest;
			if(!historyDownloaded) {
				vscode.window.showWarningMessage(
					'The full CRAN history signature database isn\'t downloaded - guessed versions may miss older releases. Sync it from the Signature DB view for more accurate results.'
				);
			}
			const file = await vscode.workspace.openTextDocument({ language: 'markdown', content: formatGuessVersionsReport(result['guess-dep-versions'], historyDownloaded) });
			await vscode.window.showTextDocument(file, { preview: true });
			await vscode.commands.executeCommand('markdown.showPreview', file.uri);
		} catch(e) {
			output.appendLine(`[Dependency View] guess-dep-versions failed: ${e instanceof Error ? e.message : String(e)}`);
			vscode.window.showErrorMessage('Failed to guess dependency versions (see the flowR output channel).');
		}
	});
}

// mirrors the executor's own `reallyConstrained` predicate (guess-dep-versions-query-executor.js): a dependency only
// becomes a counted factor in runnableCombinations/possibleCombinations if evidence actually narrows it - date/available
// bounds alone don't count. If nothing in the whole result qualifies, the product is the empty-product identity (1/1),
// not a real "1 of N combinations survive" - showing that as "100%" next to per-package counts in the hundreds reads as
// a contradiction, so report it as N/A instead of a misleading percentage.
const ReallyConstrainingSources = new Set<GuessEvidenceSource>(['declared', 'transitive', 'signature', 'indirect']);

/** a Markdown report of a `guess-dep-versions` query result, reusing flowR's own human-readable evidence `detail` strings */
function formatGuessVersionsReport(result: GuessDepVersionsQueryResult, historyDownloaded: boolean): string {
	const lines = [
		'# Guessed Dependency Versions',
		'',
		[result.rVersion && `R ${result.rVersion}`, result.dateCutoff && `up to ${result.dateCutoff}`, `${result.dependencies.length} dependencies`].filter(Boolean).join(' · '),
		''
	];
	if(!historyDownloaded) {
		lines.push('> ⚠ The full CRAN history signature database isn\'t downloaded - only currently-available versions were considered, so an older release that would satisfy a constraint may be missing or reported as unsatisfiable. Sync it from the Signature DB view for more accurate results.', '');
	}
	if(result.message) {
		lines.push(`> ${result.message}`, '');
	}
	if(result.runnableCombinations !== undefined && result.possibleCombinations) {
		const hasConstrainingEvidence = result.dependencies.some(dep => dep.evidence.some(ev => ReallyConstrainingSources.has(ev.source)));
		if(hasConstrainingEvidence) {
			const pct = Math.round(result.runnableCombinations / result.possibleCombinations * 100);
			lines.push(`**Runnable combinations:** ${result.runnableCombinations} / ${result.possibleCombinations} (${pct}%)`, '');
		} else {
			lines.push('**Runnable combinations:** N/A (no constraining evidence found)', '');
		}
	}
	for(const group of result.linkedGroups ?? []) {
		lines.push(`**Linked:** ${group.join(' + ')}`, '');
	}
	for(const dep of result.dependencies) {
		const tag = dep.base ? ' _(base)_' : dep.used === false ? ' _(not used)_' : '';
		lines.push(`## ${dep.package}${tag}`, '');
		lines.push(dep.unsatisfiable ? '**Unsatisfiable** - no version satisfies every constraint.' : `**Range:** \`${dep.range}\``);
		if(dep.totalVersions !== undefined) {
			lines.push(`(${dep.candidateCount}/${dep.totalVersions} versions survive)`);
		}
		lines.push('');
		for(const ev of dep.evidence) {
			lines.push(`- ${ev.detail}`);
		}
		if(dep.evidence.length > 0) {
			lines.push('');
		}
	}
	return lines.join('\n');
}

/** returns disposer */
export function registerDependencyView(output: vscode.OutputChannel): { dispose: () => void, update: () => Promise<Dependency[] | undefined> } {
	const data = new FlowrDependencyTreeView(output);
	const reveal = vscode.commands.registerCommand(RevealCommand, revealDependency);
	const grayed = vscode.window.registerFileDecorationProvider({
		onDidChangeFileDecorations: entryDecorationsChanged.event,
		provideFileDecoration:      uri => uri.scheme === GrayedScheme || unrelatedEntries.has(uri.toString()) ? { color: new vscode.ThemeColor('disabledForeground') } : undefined
	});
	const locate = vscode.commands.registerCommand('vscode-flowr.dependencyView.locate', () => locateInView(tv, data));
	const shown = vscode.commands.registerCommand('vscode-flowr.internal.dependencyView.shown', () => data.getChildren());
	const tv = vscode.window.createTreeView(
		FlowrDependencyViewId,
		{
			treeDataProvider: data
		}
	);

	let refreshDescDisposable: vscode.Disposable | undefined;

	function refreshDesc() {
		let message: string;
		if(!isRTypeLanguage(vscode.window.activeTextEditor?.document)) {
			message = 'In an R script, this view ';
		} else {
			message = 'This view ';
		}
		if(refreshDescDisposable) {
			refreshDescDisposable.dispose();
			refreshDescDisposable = undefined;
		}
		switch(getConfig().get<string>(Settings.DependencyViewUpdateType, Defaults.DependencyViewUpdateType)) {
			case 'interval': {
				const secs = getConfig().get<number>(Settings.DependencyViewUpdateInterval, Defaults.DependencyViewUpdateInterval);
				message += `updates every ${secs} second${secs === 1 ? '' : 's'}`;
				break;
			}
			case 'adaptive': {
				const breakOff = getConfig().get<number>(Settings.DependencyViewAdaptiveBreak, Defaults.DependencyViewAdaptiveBreak);
				if(getActiveEditorCharLength() > breakOff) {
					const secs = getConfig().get<number>(Settings.DependencyViewUpdateInterval, Defaults.DependencyViewUpdateInterval);
					message += `updates every ${secs} second${secs === 1 ? '' : 's'} (adaptively)`;
					refreshDescDisposable = vscode.workspace.onDidChangeTextDocument(() => {
						if(getActiveEditorCharLength() <= breakOff) {
							refreshDesc();
						}
					});
				} else {
					message += 'updates on every change (adaptively)';
					refreshDescDisposable = vscode.workspace.onDidChangeTextDocument(() => {
						if(getActiveEditorCharLength() > breakOff) {
							refreshDesc();
						}
					});
				}
				break;
			}
			case 'on save': message += 'updates on save'; break;
			case 'on change': message += 'updates on every change'; break;
			case 'never': default:
				message += 'does not update automatically'; break;
		}
		message += ' and shows the dependencies (configure it in the settings).';
		tv.message = message;
	}

	refreshDesc();
	const disposeChange = vscode.workspace.onDidChangeConfiguration(e => {
		if(e.affectsConfiguration(Settings.Category)) {
			refreshDesc();
		}
	});
	const disposeChangeActive = vscode.window.onDidChangeActiveTextEditor(() => {
		refreshDesc();
	});
	const disposeSelection = tv.onDidChangeSelection(e => void focusRelated(e.selection[0], data.getChildren() ?? []));


	data.setTreeView(tv);
	return {
		dispose: () => {
			grayed.dispose();
			locate.dispose();
			shown.dispose();
			reveal.dispose();
			data.dispose();
			disposeChange.dispose();
			disposeChangeActive.dispose();
			disposeSelection.dispose();
			clearRelatedFocus();
			if(refreshDescDisposable) {
				refreshDescDisposable.dispose();
			}
		},
		update: async() => {
			await data.refresh(true);
			return data.getChildren();
		}
	};
}

/** drops edits that cannot move or change any dependency (trailing whitespace, comment-only lines) while keeping line positions intact */
export function textFingerprint(text: string): string {
	return text.replace(/[ \t]+$|^[ \t]*#.*$/gm, '').trimEnd();
}

const emptyDependencies: DependenciesQueryResult = {
	library: [], source: [], read: [], write: [], visualize: [], test: [], undeclared: [], unused: [], '.meta': { timing: -1 }
} as unknown as DependenciesQueryResult;
const emptyLocationMap: LocationMapQueryResult = { map: {
	files: [],
	ids:   {}
}, '.meta': { timing: -1 } };
export interface DependencyCategoryInfo { name: string, verb: string, icon: string, color: string, useReverseLinks?: boolean }
/** the categories shown in the overview; `undeclared`/`unused` are deliberately excluded */
export type DisplayedCategoryName = Exclude<DefaultDependencyCategoryName, 'undeclared' | 'unused'>;
/** in the order of an analysis: set up, load data, transform it, analyze, check, then communicate the results */
export const dependencyDisplayInfo: Record<DisplayedCategoryName, DependencyCategoryInfo> = {
	'library':     { name: 'Libraries', verb: 'loads the library', icon: 'library', color: 'green' },
	'remote':      { name: 'Remote Installs', verb: 'installs', icon: 'cloud-download', color: 'teal' },
	'source':      { name: 'Sourced Scripts', verb: 'sources the script', icon: 'file-code', color: 'light green' },
	'read':        { name: 'Imported Data', verb: 'imports the data', icon: 'file-text', color: 'blue' },
	'transform':   { name: 'Data Transformations', verb: 'transforms the data', icon: 'filter', color: 'light blue' },
	'statistics':  { name: 'Statistical Tests', verb: 'performs statistical test', icon: 'search', color: 'purple' },
	'test':        { name: 'Tests', verb: 'tests for', icon: 'beaker', color: 'pink' },
	'visualize':   { name: 'Visualizations', verb: 'visualizes the data', icon: 'graph', color: 'orange', useReverseLinks: true },
	'write':       { name: 'Outputs', verb: 'produces the output', icon: 'new-file', color: 'red-orange' },
	'interactive': { name: 'Interactive Calls', verb: 'needs an interactive session for', icon: 'person', color: 'yellow' }
};
type Update = Dependency | undefined | null;
class FlowrDependencyTreeView implements vscode.TreeDataProvider<Dependency> {
	private readonly output:               vscode.OutputChannel;
	private activeDependencies:            DependenciesQueryResult = emptyDependencies;
	private locationMap:                   LocationMapQueryResult = emptyLocationMap;
	private readonly _onDidChangeTreeData: vscode.EventEmitter<Update> = new vscode.EventEmitter<Update>();
	readonly onDidChangeTreeData:          vscode.Event<Update> = this._onDidChangeTreeData.event;
	private disposables:                   vscode.Disposable[] = [];
	private parent:                        vscode.TreeView<Dependency> | undefined;
	private rootElements:                  Dependency[] | undefined;
	private refresher:                     ConfigurableRefresher;

	constructor(output: vscode.OutputChannel) {
		this.output = output;

		this.refresher = new ConfigurableRefresher({
			name:             'Dependency View',
			keys:             DependencyViewRefresherConfigKeys,
			// refresh() skips unchanged text itself, and must be retried when it skipped for another reason (busy, hidden)
			shouldUpdateHook: () => true,
			refreshCallback:  async() => {
				/* Gets called when the analysis should be refreshed */
				await this.refresh();
			},
			configChangedCallback: () => {
				/* Gets called when config changes, or update behaviour changes */
				const configuredBufSize = getConfig().get<number>(Settings.DependencyViewCacheLimit, Defaults.DependencyViewCacheLimit);
				if(this.textBuffer.size() !== configuredBufSize) {
					this.textBuffer = new RotaryBuffer(configuredBufSize);
				}
			},
			clearCallback: () => {
				/* Gets called when a non R file is opened */
				this.activeDependencies = emptyDependencies;
				this.locationMap = emptyLocationMap;
				this.rootElements = [];
				this.lastFile = '';
				this.lastText = '';
				this._onDidChangeTreeData.fire(undefined);
			},
			output: output
		});

		/* lazy startup patches */
		setTimeout(() => void this.refresh(), 500);
	}

	public setTreeView(tv: vscode.TreeView<Dependency>) {
		this.parent = tv;
		this.disposables.push(
			// on sidebar visibility change
			tv.onDidChangeVisibility(async() => {
				if(tv.visible) {
					await this.refresh();
				}
			})
		);
	}

	async getDependenciesForActiveFile(document?: vscode.TextDocument): Promise<{ dep: DependenciesQueryResult, loc: LocationMapQueryResult, ast?: NormalizedAst, dfi?: DataflowInformation, partial?: boolean } | 'error'> {
		// use the document captured by the caller so a mid-analysis editor switch can't store A's deps under B
		const doc = document ?? vscode.window.activeTextEditor?.document;
		if(!doc) {
			return { dep: emptyDependencies, loc: emptyLocationMap };
		}
		const session = await getFlowrSession();
		const now = Date.now();
		const { result, hasError, dfi, ast } = await session.retrieveQuery(doc, buildDependencyQueries());
		const total = Date.now() - now;
		if(hasError) {
			this.output.appendLine('[Dependency View] Error: Could not retrieve dependencies (parser error)');
			if(result.dependencies && result['location-map']) {
				this.output.appendLine(`[Dependency View] Refreshed (partially) in ${total}ms! (Dependencies: ${result.dependencies['.meta'].timing}ms, Locations: ${result['location-map']['.meta'].timing}ms)`);
				return { dep: result.dependencies, loc: result['location-map'], ast, dfi, partial: true };
			} else {
				return 'error';
			}
		}
		this.output.appendLine(`[Dependency View] Refreshed in ${total}ms! (Dependencies: ${result.dependencies['.meta'].timing}ms, Locations: ${result['location-map']['.meta'].timing}ms)`);
		return { dep: result.dependencies, loc: result['location-map'], ast, dfi };
	}

	private working = false;
	private pendingRefresh: boolean | 'force' = false;
	/** when the current refresh started, used to recover from a wedged `working` flag (see {@link refresh}) */
	private workingSince = 0;
	private textBuffer:     RotaryBuffer<[{ content: string, path: string }, { dep: DependenciesQueryResult, loc: LocationMapQueryResult, ast?: NormalizedAst, dfi?: DataflowInformation }]> = new RotaryBuffer(0);
	private lastText = '';
	private lastFile = '';
	/** the text flowR last failed on, not to retry it on every tick */
	private failedText:     string | undefined;

	/** shows why the view may be stale or incomplete next to its title (cleared with `undefined`) */
	private setProblem(problem: string | undefined) {
		if(this.parent) {
			this.parent.description = problem && `⚠ ${problem}`;
		}
	}

	public async refresh(force = false) {
		// clear `working` on a forced refresh, or if a prior run has been stuck implausibly long (never wedge auto-refresh)
		if(this.working && (force || Date.now() - this.workingSince > 15_000)) {
			this.working = false;
		}
		if(this.working && this.parent?.visible) {
			// the refresher will not ask again for an unchanged document, so catch up once the running analysis is done
			this.pendingRefresh ||= force ? 'force' : true;
		}
		if(!this.parent?.visible || !vscode.window.activeTextEditor || this.working || (!force && !isRTypeLanguage(vscode.window.activeTextEditor?.document))) {
			if(force) {
				this.output.appendLine('[Dependency View] Do not force refresh (visible: ' + this.parent?.visible + ', working: ' + this.working + ', language: ' + vscode.window.activeTextEditor?.document.languageId + ')');
			} else if(isVerbose()) {
				this.output.appendLine('[Dependency View] Do not refresh (visible: ' + this.parent?.visible + ', working: ' + this.working + ', language: ' + vscode.window.activeTextEditor?.document.languageId + ')');
			}
			return;
		}
		// capture the active document once so an editor switch mid-analysis can't mix up which file the results belong to
		const document = vscode.window.activeTextEditor?.document;
		const text = textFingerprint(document?.getText());
		const file = document?.uri.fsPath;
		if(!force && file === this.lastFile && (text === this.lastText || text === this.failedText)) {
			if(isVerbose()) {
				this.output.appendLine('[Dependency View] Do not refresh (no change)');
			}
			return;
		} else {
			this.lastText = text ?? '';
			this.lastFile = file ?? '';
		}
		this.output.appendLine('[Dependency View] Refreshing dependencies' + (force ? ' (forced)' : ''));
		this.working = true;
		this.workingSince = Date.now();
		try {
			const has = !force && this.textBuffer.get(e => e?.[0].path === document?.uri.fsPath && e?.[0].content === text);
			if(has) {
				try {
					this.output.appendLine(`[Dependency View] Using cached dependencies (Dependencies: ${has[1].dep['.meta'].timing}ms, Locations: ${has[1].loc['.meta'].timing}ms)`);
				} catch(e) {
					this.output.appendLine(`[Dependency View] Error: ${(e as Error).message}`);
					this.output.appendLine((e as Error).stack ?? '');
				}
				this.activeDependencies = has[1].dep;
				this.locationMap = has[1].loc;
				// the cached entry carries the same ast/dfi a fresh analysis would, so slicing still works on a cache hit
				await this.makeRootElements(document, has[1].dfi, has[1].ast);
				this._onDidChangeTreeData.fire(undefined);
				return;
			}
			await vscode.window.withProgress({ location: { viewId: FlowrDependencyViewId } }, () => {
				return this.getDependenciesForActiveFile(document).then(async res => {
					if(res === 'error') {
						const keep = getConfig().get<boolean>(Settings.DependencyViewKeepOnError, Defaults.DependencyViewKeepOnError);
						this.setProblem(keep ? 'flowR could not analyze the file, showing the last result' : 'flowR could not analyze the file');
						if(keep) {
							// keep the old tree but forget the fingerprint, so the next edit re-analyzes instead of being deduped
							this.lastText = '';
							this.failedText = text;
							return;
						} else {
							this.activeDependencies = emptyDependencies;
							this.locationMap = emptyLocationMap;
							await this.makeRootElements(document);
							this._onDidChangeTreeData.fire(undefined);
							return;
						}
					}
					this.setProblem(res.partial ? 'the file has syntax errors, results may be incomplete' : undefined);
					this.activeDependencies = res.dep;
					this.locationMap = res.loc;
					this.textBuffer.push([{ content: text, path: document?.uri.fsPath ?? '' }, res]);
					await this.makeRootElements(document, res.dfi, res.ast);
					this._onDidChangeTreeData.fire(undefined);
				}).catch(e => {
					// not a verdict on the text, so the next refresh tries it again
					this.lastText = '';
					this.output.appendLine(`[Dependency View] Error: ${(e as Error).message}`);
					this.output.appendLine((e as Error).stack ?? '');
				});
			});
		} catch(e) {
			this.output.appendLine('[Dependency View] Error: Could not refresh dependencies');
			this.output.appendLine((e as Error).message);
			this.output.appendLine((e as Error).stack ?? '');
		} finally {
			this.working = false;
			const pending = this.pendingRefresh;
			this.pendingRefresh = false;
			if(pending) {
				void this.refresh(pending === 'force');
			} else {
				setTimeout(() => void this.reveal(), 0);
			}
		}
	}

	private async reveal() {
		if(!this.parent?.visible) {
			return;
		}
		const children = this.getChildren();
		const autoRevealUntil = getConfig().get<number>(Settings.DependencyViewAutoReveal, Defaults.DependencyViewAutoReveal);
		for(const root of children ?? []) {
			if(root.id !== NoFindingsId && root.children?.length && root.children.length <= autoRevealUntil) {
				// a refresh during the reveal replaces the elements, which the next refresh reveals again
				await Promise.resolve(this.parent?.reveal(root, { select: false, focus: false, expand: true })).catch(() => undefined);
			}
		}
	}

	getTreeItem(element: Dependency): vscode.TreeItem | Thenable<vscode.TreeItem> {
		// the hover says what the icon and the color mean, which resolveTreeItem adds when the tooltip is left open
		return Object.assign(new vscode.TreeItem(element.label ?? ''), element, { tooltip: undefined });
	}

	resolveTreeItem(item: vscode.TreeItem, element: Dependency): vscode.TreeItem {
		const base = typeof element.tooltip === 'string' ? element.tooltip : element.tooltip?.value ?? '';
		const note = iconNote(element);
		item.tooltip = note ? `${base}${base ? '\n\n' : ''}${note}` : base || undefined;
		return item;
	}

	getChildren(element?: Dependency): Dependency[] | undefined {
		if(element) {
			return element.children ?? [];
		} else {
			return this.rootElements;
		}
	}

	getParent(element: Dependency): vscode.ProviderResult<Dependency> {
		return element.getParent();
	}

	/** the signature database's resolved version and the locally installed version for every distinctly-named `library()`/`require()` dependency */
	private async resolveLibraryVersions(): Promise<Map<string, LibraryVersionInfo>> {
		const names = new Set((this.activeDependencies.library as DependencyInfo[] | undefined)?.map(l => l.value).filter((v): v is string => !!v && v !== Unknown));
		const installedVersions = await getInstalledPackageVersions();
		const resolved = await Promise.all([...names].map(async name => [name, {
			db:        await resolveSigDbPackageVersion(name),
			installed: installedVersions === undefined ? undefined : installedVersions.get(name) ?? null
		}] as const));
		return new Map(resolved.filter(([, info]) => info.db !== undefined || info.installed !== undefined));
	}

	private async makeRootElements(document: vscode.TextDocument | undefined, dfi?: DataflowInformation, ast?: NormalizedAst) {
		const libraryVersions = await this.resolveLibraryVersions();
		const uniqueIds = new Set<string>();
		plotLabels = describePlots(this.activeDependencies.visualize ?? [], ast);
		const roots = Object.entries(dependencyDisplayInfo).map(([d, i]) => {
			const result = this.activeDependencies[d] as DependencyInfo[];
			return this.makeDependency(i.name, i.verb, result, new vscode.ThemeIcon(i.icon, categoryColor(d)), d, i, dfi, ast, libraryVersions).enforceUniqueIds(uniqueIds);
		});
		// categories without findings go to the bottom, grayed out below a separator
		const empty = roots.filter(r => !r.children?.length);
		for(const r of empty) {
			r.iconPath = new vscode.ThemeIcon(dependencyDisplayInfo[r.category as DisplayedCategoryName].icon, new vscode.ThemeColor('disabledForeground'));
			r.resourceUri = vscode.Uri.from({ scheme: GrayedScheme, path: `/${r.category}` });
		}
		this.rootElements = [...roots.filter(r => r.children?.length), ...empty.length > 0 ? [noFindingsGroup(empty)] : []];
		shown = { roots: this.rootElements, document, version: document?.version };
		// the entries are new, so is what relates to the selection, which the view keeps by id
		clearRelatedFocus();
		const selected = this.parent?.selection[0]?.id;
		const again = selected === undefined ? undefined : allEntries(this.rootElements).find(e => e.id === selected);
		if(again) {
			void focusRelated(again, this.rootElements);
		}
	}

	private makeDependency(label: string, verb: string, elements: DependencyInfo[], themeIcon: vscode.ThemeIcon, category: DependencyCategoryName, categoryInfo: DependencyCategoryInfo, dfi?: DataflowInformation, ast?: NormalizedAst, libraryVersions?: Map<string, LibraryVersionInfo>): Dependency {
		const parent = new Dependency({ label, category, categoryInfo, icon: themeIcon, root: true, verb, children: this.makeChildren(elements, verb, category, categoryInfo, dfi, ast, libraryVersions), ast, dfi, allInfos: elements, libraryVersions });
		parent.children?.forEach(c => c.setParent(parent));
		return parent;
	}

	private makeChildren(elements: DependencyInfo[], verb: string, category: DependencyCategoryName, categoryInfo: DependencyCategoryInfo, dfi?: DataflowInformation, ast?: NormalizedAst, libraryVersions?: Map<string, LibraryVersionInfo>): Dependency[] {
		// we exclude dependency infos that are already displayed through the useReverseLinks setting
		const elementsToShow = categoryInfo.useReverseLinks ? elements.filter(i => !i.linkedIds) : elements;
		return makeGroupedElements(this.locationMap, elementsToShow, elements, verb, category, categoryInfo, dfi, ast, libraryVersions);
	}

	public dispose() {
		for(const d of this.disposables) {
			d.dispose();
		}
		this.refresher.dispose();
	}
}

interface DependenciesParams {
	readonly parent?:           Dependency;
	readonly verb:              string;
	readonly label:             string;
	readonly root?:             boolean;
	readonly children?:         Dependency[];
	readonly info?:             DependencyInfo;
	readonly allInfos:          DependencyInfo[];
	readonly collapsibleState?: vscode.TreeItemCollapsibleState;
	readonly icon?:             vscode.ThemeIcon;
	readonly locationMap?:      LocationMapQueryResult;
	readonly dfi?:              DataflowInformation;
	readonly ast?:              NormalizedAst;
	readonly category:          DependencyCategoryName;
	readonly categoryInfo:      DependencyCategoryInfo;
	readonly libraryVersions?:  Map<string, LibraryVersionInfo>;
	readonly tooltip?:          string;
}

export interface LibraryVersionInfo {
	/** the signature database's resolved version */
	db?:        string;
	/** the locally installed version; `null` when R was reachable but the package is not installed */
	installed?: string | null;
}

export class Dependency extends vscode.TreeItem {
	public readonly children?:     Dependency[];
	public readonly category:      DependencyCategoryName;
	/** the code of the entry, which a click selects */
	public target?:                { uri: vscode.Uri, range: vscode.Range };
	private readonly info?:        DependencyInfo;
	private readonly loc?:         SourceRange;
	private parent?:               Dependency;
	private readonly locationMap?: LocationMapQueryResult;
	private readonly dfInfo?:      { dfi: DataflowInformation, ast: NormalizedAst };

	public setParent(parent: Dependency) {
		this.parent = parent;
		this.id = (parent.id ?? '') + this.id;
	}

	public getParent(): Dependency | undefined {
		return this.parent;
	}

	public getAnalysisInfo(): { dfi: DataflowInformation, ast: NormalizedAst } | undefined {
		return this.dfInfo;
	}

	constructor(
		{ label, root = false, children = [], info, icon, locationMap, collapsibleState, parent, verb, dfi, ast, category, categoryInfo, allInfos, libraryVersions, tooltip }: DependenciesParams
	) {
		collapsibleState ??= children.length === 0 ? vscode.TreeItemCollapsibleState.None : vscode.TreeItemCollapsibleState.Collapsed;
		super(label, collapsibleState);

		this.dfInfo = dfi && ast ? { dfi: dfi, ast } : undefined;
		this.children = children;
		this.info = info;
		this.parent = parent;
		this.locationMap = locationMap;
		this.category = category;
		this.iconPath = icon;

		if(info) {
			const functionName = renderFunctionName(info.functionName);
			const mapped = info.nodeId !== undefined ? locationMap?.map.ids[info.nodeId] : undefined;
			this.loc = mapped?.[1];
			// an entry of a sourced script lives in that script, not in the analyzed document
			const file = mapped ? locationMap?.map.files[mapped[0]] : undefined;
			const active = vscode.window.activeTextEditor?.document.uri;
			const parsed = file && file !== '@inline' ? file.startsWith('file://') ? vscode.Uri.parse(file) : vscode.Uri.file(file) : undefined;
			// flowR knows paths only, so the analyzed document keeps its own scheme (e.g. in remote workspaces)
			const fileUri = parsed && active && parsed.fsPath !== active.fsPath ? parsed : active;
			const otherFile = fileUri && vscode.window.activeTextEditor && fileUri.toString() !== vscode.window.activeTextEditor.document.uri.toString()
				? fileUri.path.split('/').at(-1) : undefined;

			// the signature database's resolved version and local installation state for a `library()`/`require()` dependency
			const versions = category === 'library' && info.value ? libraryVersions?.get(info.value) : undefined;
			const versionBadge = [
				versions?.db && `v${versions.db}`,
				versions?.installed === null ? 'not installed' : versions?.installed && `installed ${versions.installed}`
			].filter(Boolean).join(', ');
			// if the value is undefined or unknown, we already display the function name as the label (see unknownGuardedName)
			const known = info.value !== undefined && info.value !== Unknown;
			const folder = known && typeof info.value === 'string' ? shortenPath(info.value).folder : undefined;
			const pkg = known ? undefined : packageOf(info);
			this.description = `${folder ? `${folder}/ · ` : ''}${known ? `by "${functionName}" ` : pkg ? `from ${pkg} ` : ''}in ${otherFile ? `${otherFile} ` : ''}${this.loc ? `(L. ${this.loc[0]}${this.linkedIds()})` : 'unknown location'}${versionBadge ? ` — ${versionBadge}` : ''}`;
			this.tooltip = `${verb} "${info.value ?? Unknown}" with the "${functionName}" function in ${this.loc ? `line ${this.loc[0]}` : ' an unknown location'}${versions?.db ? ` (signature database: v${versions.db})` : ''}${versions?.installed === null ? ' (not installed locally)' : versions?.installed ? ` (installed locally: v${versions.installed})` : ''} (right-click for more)`;
			this.id = (parent?.id ?? '') + label + info.nodeId + JSON.stringify(this.loc) + functionName + this.linkedIds();
			if(this.loc && fileUri) {
				// highlight the whole call, not only the function name the location map points at
				const span = (info.nodeId !== undefined ? RNode.span(ast?.idMap.get(info.nodeId)) : undefined) ?? this.loc;
				const start = new vscode.Position(span[0] - 1, span[1] - 1);
				const end = new vscode.Position(span[2] - 1, span[3]);
				this.target = { uri: fileUri, range: new vscode.Range(start, end) };
				this.command = {
					command:   RevealCommand,
					title:     'Go to and highlight the dependency',
					arguments: [{ ...this.target, category }]
				};
			}
		} else if(children.length > 0) {
			this.tooltip = `${typeof this.label === 'string' ? this.label : ''}${info ? ' (right-click for more!)' : ''}`;
			this.description = `${children.length} item${children.length === 1 ? '' : 's'}`;
			this.id = label + children.map(c => c.id).join('-');
		} else {
			this.description = '0 items';
			this.id = label;
		}
		if(tooltip) {
			this.tooltip = tooltip;
		}

		if(this.children.length === 0 && locationMap && info) {
			/* in the future we should be able to do better when flowR tells us the locations */
			const activeEditor = vscode.window.activeTextEditor;
			if(categoryInfo.useReverseLinks) {
				const dependents = allInfos.filter(i => i !== info && i.linkedIds && info.nodeId && i.linkedIds.includes(info.nodeId));
				if(dependents.length > 0) {
					this.children = makeGroupedElements(locationMap, dependents, allInfos, verb, category, categoryInfo, dfi, ast);
					this.children.flatMap(c => [c, ...c.children ?? []]).forEach(c => c.iconPath ??= new vscode.ThemeIcon('indent'));
					this.collapsibleState = vscode.TreeItemCollapsibleState.Collapsed;
				}
			} else if(info.linkedIds) {
				this.children = info.linkedIds.toSorted((a, b) => compareByLocation(locationMap, a, b)).map(i => {
					const loc = locationMap.map.ids[i]?.[1];
					const tok = loc ? activeEditor?.document.getText(rangeToVscodeRange(loc)) : undefined;

					if(!tok) {
						return new Dependency({ label: `Linked to unknown location ${i}`, verb: 'is linked to', category, categoryInfo, allInfos });
					}
					return new Dependency({
						label:       tok ?? Unknown,
						verb:        'is linked to',
						locationMap: this.locationMap,
						info:        { nodeId: i, functionName: tok },
						parent:      this,
						icon:        new vscode.ThemeIcon('link'),
						category, categoryInfo, allInfos
					});
				});
				this.collapsibleState = vscode.TreeItemCollapsibleState.Collapsed;
				this.iconPath = undefined;
			}
		}

		if(root) {
			this.contextValue = 'category';
			const enabled = getConfig().get<DependencyCategoryName[]>(Settings.DependenciesQueryEnabledCategories, Defaults.DependenciesQueryEnabledCategories);
			if(enabled.length > 0 && !enabled.includes(this.category)) {
				this.description = 'Disabled';
			}
		} else if(info) {
			this.contextValue = 'dependency';
			this.iconPath ??= new vscode.ThemeIcon('circle-small-filled', categoryColor(category));
		}
		// without an icon, a resource URI would show the file icon of the theme
		if(this.iconPath) {
			this.resourceUri = entryUri();
		}
	}

	private linkedIds(): string {
		const num = this.info?.linkedIds?.length;
		return num ? `, linked to ${num} id` + (num === 1 ? '' : 's') : '';
	}

	enforceUniqueIds(seen: Set<string>) {
		if(seen.has(this.id ?? '')) {
			this.id = this.id + '-' + Math.random().toString(16).slice(2);
		}
		seen.add(this.id ?? '');
		this.children?.forEach(c => c.enforceUniqueIds(seen));
		return this;
	}

	getNodeId(): NodeId | undefined {
		return this.info?.nodeId;
	}

	/** the node ids of this entry, or of all entries below this group or category */
	getNodeIds(): NodeId[] {
		const own = this.info?.nodeId;
		return own !== undefined ? [own] : (this.children ?? []).flatMap(c => c.getNodeIds());
	}

	getLocation(): SourceRange | undefined {
		return this.loc;
	}
}
function getActiveEditorCharLength() {
	return vscode.window.activeTextEditor?.document.getText().length ?? 0;
}

/** what the icon and the color of an entry in the overview mean, for its hover */
function iconNote(element: Dependency): string | undefined {
	const info = dependencyDisplayInfo[element.category as DisplayedCategoryName] as DependencyCategoryInfo | undefined;
	const icon = element.iconPath instanceof vscode.ThemeIcon ? element.iconPath.id : undefined;
	const color = info ? `${info.color} by default, the color of ${info.name} (\`vscodeFlowr.category.${element.category}\` in \`workbench.colorCustomizations\`)` : undefined;
	if(element.id === NoFindingsId) {
		return 'Crossed circle: categories without findings in this file, or turned off.';
	} else if(element.resourceUri?.scheme === GrayedScheme) {
		return 'Grayed out: nothing found in this file, or the category is turned off.';
	}
	const grayed = element.resourceUri && unrelatedEntries.has(element.resourceUri.toString()) ? '\n\nGrayed out: not related to the selected entry.' : '';
	if(element.contextValue === 'category') {
		return `Icon color: ${color}. Its entries use the same color.${grayed}`;
	} else if(icon === 'circle-small-filled') {
		return `Dot color: ${color}.${grayed}`;
	} else if(icon === 'folder') {
		return `Folder: several entries for the same name. Color: ${color}.${grayed}`;
	} else if(icon === 'link') {
		return `Link: a location the entry above is linked to.${grayed}`;
	} else if(icon === 'indent') {
		return `Indented: depends on the entry above.${grayed}`;
	}
	return grayed.trim() || undefined;
}

/** the theme color of a category, matching the line indicators next to the line numbers */
function categoryColor(category: string): vscode.ThemeColor | undefined {
	return category in dependencyDisplayInfo ? new vscode.ThemeColor(`vscodeFlowr.category.${category}`) : undefined;
}

/** Renders a dependency's {@link Identifier} function name as valid R (e.g. `purrr::map`, not `map,purrr,false`). */
export function renderFunctionName(fn: Identifier): string {
	try {
		return IdentifierUtil.toString(fn);
	} catch{
		// be robust against unexpected shapes rather than breaking the whole view
		return Array.isArray(fn) ? String(fn[0]) : String(fn);
	}
}

/** how a dependency is used: its function, or for a namespaced access (`pkg::fn`) the accessed function */
function usageName(e: DependencyInfo, ast?: NormalizedAst): string {
	const node = e.nodeId === undefined ? undefined : ast?.idMap.get(e.nodeId);
	const fn = IdentifierUtil.getName(e.functionName);
	return (fn === '::' || fn === ':::') && RSymbol.is(node) ? renderFunctionName(node.content) : renderFunctionName(e.functionName);
}

/** a dependency's display name: its `value` (rendered as `pkg::fn` when it is a namespaced Identifier), else the called function's name */
/** labels of the plots in the current view, see {@link describePlots} */
let plotLabels = new Map<DependencyInfo, string>();

/** the label of a dependency: its value, else its function (for a plot with its title or file) */

/** the package a dependency's function comes from, if flowR knows it (`dplyr` for `dplyr::filter`) */
export function packageOf(e: DependencyInfo): string | undefined {
	try {
		return IdentifierUtil.getNamespace(e.functionName);
	} catch{
		return undefined;
	}
}

/**
 * A file path shortened for a narrow view: the label is the file name, shortened in the middle so that its start and its
 * suffix (e.g. the year and the extension) stay visible, and the folder goes to the description.
 */
export function shortenPath(path: string, max = 32): { label: string, folder?: string } {
	const at = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
	const name = at >= 0 && at < path.length - 1 ? path.slice(at + 1) : path;
	const folder = at > 0 && at < path.length - 1 ? path.slice(0, at) : undefined;
	if(name.length <= max) {
		return { label: name, folder };
	}
	const tail = Math.ceil((max - 1) / 2);
	return { label: `${name.slice(0, max - 1 - tail)}…${name.slice(-tail)}`, folder };
}

/** the label of a dependency entry: its plot description, value or function */
export function unknownGuardedName(e: DependencyInfo): string {
	const plot = plotLabels.get(e);
	if(plot) {
		return `${IdentifierUtil.getName(e.functionName)} ${plot}`;
	}
	const value = e.value as string | Identifier | undefined;
	if(value !== undefined && value !== Unknown) {
		// a namespaced call keeps its Identifier (e.g. purrr::map), which must be rendered, not stringified as an array
		return typeof value === 'string' ? value : renderFunctionName(value);
	}
	const named = IdentifierUtil.getName(e.functionName);
	return e.lexemeOfArgument ? `${named}: ${e.lexemeOfArgument}` : named;
}

const GrayedScheme = 'flowr-grayed';
const EntryScheme = 'flowr-entry';
const RevealCommand = 'vscode-flowr.internal.dependency.reveal';

let flash: vscode.TextEditorDecorationType | undefined;
let flashTimer: ReturnType<typeof setTimeout> | undefined;

/** selects a dependency's code and briefly frames it in the color of its category */
async function revealDependency({ uri, range, category }: { uri: vscode.Uri, range: vscode.Range, category: DependencyCategoryName }) {
	let editor: vscode.TextEditor;
	try {
		editor = await vscode.window.showTextDocument(uri, { preserveFocus: true });
	} catch(e) {
		void vscode.window.showWarningMessage(`flowR: Cannot open ${uri.path.split('/').at(-1) ?? 'the file'}: ${e instanceof Error ? e.message : String(e)}`);
		return;
	}
	range = editor.document.validateRange(range);
	editor.selection = new vscode.Selection(range.start, range.end);
	editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
	flash?.dispose();
	clearTimeout(flashTimer);
	flash = vscode.window.createTextEditorDecorationType({
		backgroundColor: new vscode.ThemeColor('editor.findMatchHighlightBackground'),
		border:          '1px solid',
		borderColor:     categoryColor(category),
		borderRadius:    '2px',
		isWholeLine:     false
	});
	editor.setDecorations(flash, [range]);
	flashTimer = setTimeout(() => flash?.dispose(), 2000);
}

/** the resource URIs of the entries that do not relate to the selected one, grayed out by the file decoration provider */
const unrelatedEntries = new Set<string>();
/** what the view shows: its entries and the document (version) they were computed for */
let shown: { roots: readonly Dependency[], document?: vscode.TextDocument, version?: number } = { roots: [] };

/** the document the dependency view was computed for */
export function dependencyViewDocument(): vscode.TextDocument | undefined {
	return shown.document;
}
const entryDecorationsChanged = new vscode.EventEmitter<vscode.Uri[] | undefined>();
let focusRequest = 0;
let entryCount = 0;

/** a resource URI per entry, so that {@link focusRelated} can gray it out */
function entryUri(): vscode.Uri {
	return vscode.Uri.from({ scheme: EntryScheme, path: `/${entryCount++}` });
}

/** the entries of the view, depth first */
function allEntries(roots: readonly Dependency[]): Dependency[] {
	return roots.flatMap(r => [r, ...allEntries(r.children ?? [])]);
}

/** removes the graying of {@link focusRelated} */
export function clearRelatedFocus(): void {
	focusRequest++;
	if(unrelatedEntries.size > 0) {
		unrelatedEntries.clear();
		entryDecorationsChanged.fire(undefined);
	}
}

/**
 * Grays out the entries of the view that do not relate to the selected entry, group or category, i.e. whose code is
 * neither in the backward slice (what it depends on) nor in the forward slice (what depends on it) of the selection.
 */
async function focusRelated(dependency: Dependency | undefined, roots: readonly Dependency[]): Promise<void> {
	clearRelatedFocus();
	const request = focusRequest;
	// the analyzed document, not the active one: a click on an entry of a sourced script opens that script
	const document = shown.document;
	const ids = dependency?.getNodeIds() ?? [];
	if(!dependency || !document || document.isClosed || ids.length === 0) {
		return;
	}
	const criteria = ids.map(id => `$${id}`) as SlicingCriteria;
	const info = dependency.getAnalysisInfo();
	const session = await getFlowrSession();
	const slices = await Promise.all([SliceDirection.Backward, SliceDirection.Forward].map(direction => session.retrieveSlice(criteria, direction, document, false, info)));
	if(request !== focusRequest) {
		return;
	}
	const related = new Set<NodeId>([...ids, ...slices.flatMap(s => s.sliceElements.map(e => e.id))]);
	// the selection, what it contains and the groups it lies in stay, as does every entry whose code relates
	const keep = new Set<Dependency>(allEntries([dependency]));
	for(let p = dependency.getParent(); p; p = p.getParent()) {
		keep.add(p);
	}
	for(const entry of allEntries(roots)) {
		if(entry.resourceUri?.scheme === EntryScheme && !keep.has(entry) && !entry.getNodeIds().some(id => related.has(id))) {
			unrelatedEntries.add(entry.resourceUri.toString());
		}
	}
	entryDecorationsChanged.fire(undefined);
}

/** reveals and selects the entry of the code under the cursor (the innermost one), which grays out the unrelated ones */
async function locateInView(view: vscode.TreeView<Dependency>, data: { getChildren(): Dependency[] | undefined, refresh(force: boolean): Promise<void> }): Promise<Dependency | undefined> {
	const editor = vscode.window.activeTextEditor;
	if(!editor || !isRTypeLanguage(editor.document)) {
		void vscode.window.showInformationMessage('flowR: Open an R file to locate its code in the dependency view.');
		return undefined;
	}
	// a hidden view does not refresh, so it may still show another file or an older version
	if(shown.document !== editor.document || shown.version !== editor.document.version) {
		if(!view.visible) {
			await vscode.commands.executeCommand(`${FlowrDependencyViewId}.focus`);
		}
		await data.refresh(true);
	}
	const at = editor.selection.active;
	const uri = editor.document.uri.toString();
	// the innermost entry, preferring entries over the links listed below them
	const isLink = (e: Dependency) => e.iconPath instanceof vscode.ThemeIcon && (e.iconPath.id === 'link' || e.iconPath.id === 'indent') ? 1 : 0;
	const size = (e: Dependency) => e.target ? editor.document.offsetAt(e.target.range.end) - editor.document.offsetAt(e.target.range.start) : Infinity;
	const inFile = allEntries(data.getChildren() ?? []).filter(e => e.target?.uri.toString() === uri);
	const hit = inFile.filter(e => e.target?.range.contains(at)).sort((a, b) => isLink(a) - isLink(b) || size(a) - size(b))[0]
		?? inFile.filter(e => e.target?.range.start.line === at.line).sort((a, b) => isLink(a) - isLink(b))[0];
	if(!hit) {
		vscode.window.setStatusBarMessage(`flowR: No dependency in line ${at.line + 1}`, 3000);
		return undefined;
	}
	await view.reveal(hit, { select: true, focus: true, expand: true });
	return hit;
}

const NoFindingsId = 'no-findings';

/** the group of the categories without findings, collapsed below the others */
function noFindingsGroup(empty: Dependency[]): Dependency {
	const group = new Dependency({ label: 'No findings', verb: '', category: 'library', categoryInfo: dependencyDisplayInfo.library, allInfos: [], children: empty, collapsibleState: vscode.TreeItemCollapsibleState.Collapsed });
	group.id = NoFindingsId;
	empty.forEach(e => e.setParent(group));
	group.description = `${empty.length} empty ${empty.length === 1 ? 'category' : 'categories'}`;
	group.tooltip = `Nothing found in this file, or disabled: ${empty.map(e => e.label as string).join(', ')}`;
	group.iconPath = new vscode.ThemeIcon('circle-slash', new vscode.ThemeColor('disabledForeground'));
	group.resourceUri = vscode.Uri.from({ scheme: GrayedScheme, path: `/${NoFindingsId}` });
	return group;
}

/** long paths are shortened to their (middle-shortened) file name, see {@link shortenPath} */
function displayLabel(e: DependencyInfo, name: string): string {
	return plotLabels.has(e) || typeof e.value !== 'string' || e.value === Unknown ? name : shortenPath(name).label;
}

const NoDataFlow = new Set<DependencyCategoryName>(['library', 'remote', 'source']);

/** adds the variables the data comes from and goes to: `filter(df) → small`, `data.csv → raw`, `small → out.csv` */
function withDataFlow(category: DependencyCategoryName, e: DependencyInfo, label: string, ast: NormalizedAst | undefined): string {
	if(NoDataFlow.has(category) || plotLabels.has(e)) {
		return label;
	}
	const { inputs, output } = dataFlowOf(ast, e);
	const input = inputs.join(', ');
	const value = typeof e.value === 'string' && e.value !== Unknown;
	if(value) {
		return `${input ? `${input} → ` : ''}${label}${output ? ` → ${output}` : ''}`;
	}
	const call = input ? `${label}(${input})` : label;
	return output ? `${call} → ${output}` : call;
}

function withNodeId(infos: DependencyInfo[]) {
	return infos.filter(info => isNotUndefined(info.nodeId)) as (DependencyInfo & Required<Pick<DependencyInfo, 'nodeId'>>)[];
}

function makeGroupedElements(locationMap: LocationMapQueryResult, elementsToShow: DependencyInfo[], allInfos: DependencyInfo[], verb: string, category: DependencyCategoryName, categoryInfo: DependencyCategoryInfo, dfi?: DataflowInformation, ast?: NormalizedAst, libraryVersions?: Map<string, LibraryVersionInfo>): Dependency[] {
	/* first group by name */
	const grouped = new Map<string, DependencyInfo[]>();
	for(const e of withNodeId(elementsToShow).toSorted((a, b) => compareByLocation(locationMap, a.nodeId, b.nodeId))) {
		const name = unknownGuardedName(e);
		if(!grouped.has(name)) {
			grouped.set(name, []);
		}
		grouped.get(name)?.push(e);
	}
	const flow = (e: DependencyInfo, label: string) => withDataFlow(category, e, label, ast);
	return Array.from(grouped.entries()).map(([name, group]) => {
		if(group.length === 1) {
			return new Dependency({ label: flow(group[0], displayLabel(group[0], name)), info: group[0], locationMap, verb, dfi, ast, category, categoryInfo, allInfos, libraryVersions });
		}
		const byValue = group[0].value !== undefined && group[0].value !== Unknown && !plotLabels.has(group[0]);
		const res = new Dependency({
			label:    displayLabel(group[0], name),
			verb,
			icon:     new vscode.ThemeIcon('folder', categoryColor(category)),
			tooltip:  name,
			children: group.map(e => new Dependency({
				verb,
				// the group already names the dataset or package, so its entries name how it is used
				label: flow(e, byValue ? usageName(e, ast) : unknownGuardedName(e)),
				info:  e,
				dfi, ast, category, categoryInfo, allInfos, locationMap, libraryVersions
			})),
			dfi, ast, category, categoryInfo, allInfos, locationMap, libraryVersions
		});
		res.children?.forEach(c => c.setParent(res));
		return res;
	});
}

function compareByLocation(locationMap: LocationMapQueryResult, aNode: NodeId, bNode: NodeId): number {
	const a = locationMap?.map.ids[aNode]?.[1];
	const b = locationMap?.map.ids[bNode]?.[1];
	if(a && b) {
		return a[0] - b[0] || a[1] - b[1];
	} else if(a) {
		return -1;
	}
	return b ? 1 : 0;
}
