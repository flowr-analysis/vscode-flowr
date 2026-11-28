import type { AsyncOrSync } from 'ts-essentials';
import type { RefresherConfigKeys } from './settings';
import { Settings, getConfig } from './settings';
import * as vscode from 'vscode';


type Callback<T> = () => AsyncOrSync<T>;

export interface ConfigurableRefresherConstructor {
	/**
	 * The name of the refresher instance (will show up in console output)
	 */
	name: string;
	/**
	 * The keys that are used to configure the refresher by the user,
	 * or to fix the values to be used
	 */
	keys:              RefresherConfigKeys & { type?: undefined } | {
		type:          'fixed';
		updateType:    RefreshType;
		adaptiveBreak: number;
		interval:      number;
	}
	/**
	 * The function that should be called, when the content should be updated
	 * according to the policy configured by the config
	 */
	refreshCallback:        Callback<void>;
	/**
	 * (optional) The function that should be called, when the config changes
	 */
	configChangedCallback?: Callback<void>;
	/**
	 * (optional) The function that should be called, when the user opens a non supported file
	 * (i.e. not an R file), and the content should be cleared
	 */
	clearCallback?:         Callback<void>;
	/**
	 * (optional) The refresher will call this function before running the actual refreshCallback.
	 * If this function returns true, the refreshCallback will be executed.
	 */
	shouldUpdateHook?:      (doc: vscode.TextDocument) => boolean;
	/**
	 * Logging output channel
	 */
	output:                 vscode.OutputChannel;
}

export const enum RefreshType {
	Never = 'never',
	Interval = 'interval',
	Adaptive = 'adaptive',
	OnSave = 'on save',
	OnChange = 'on change'
}

/**
 * Document Language ids that the refresher will trigger on
 */
export const RLanguageIds = ['r', 'rmd', 'quarto', 'qmd', 'rsweave'];

/**
 * Runs a callback based on a configurable refresh policy.
 * The callback can be called based on an interval
 */
/** debounce (ms) for refreshing a large document in adaptive mode after the last edit */
const AdaptiveLargeDocDebounceMs = 1200;

export class ConfigurableRefresher {
	private activeInterval:                   NodeJS.Timeout | undefined;
	private activeDisposable:                 vscode.Disposable | undefined;
	private debounceTimer:                    NodeJS.Timeout | undefined;
	private disposables:                      vscode.Disposable[] = [];
	private readonly spec:                    ConfigurableRefresherConstructor;
	private lastRefreshedDocument?:           string;
	private static documentChangedDisposable: vscode.Disposable | undefined;
	private static onChangeRefreshers:        ConfigurableRefresher[] = [];


	constructor(c: ConfigurableRefresherConstructor) {
		this.spec = c;

		this.disposables.push(vscode.workspace.onDidChangeConfiguration(e => {
			if(!e.affectsConfiguration(Settings.Category)) {
				return;
			}
			this.runConfigChangedCallback();
			this.update();
			this.runRefreshCallback();
		}));

		this.disposables.push(vscode.window.onDidChangeActiveTextEditor(_ => {
			// re-arm adaptive mode for the new editor's size (other modes don't depend on it)
			if(this.currentUpdateType() === RefreshType.Adaptive) {
				this.update();
			}
			this.runRefreshCallback();
		}));

		this.update();
	}

	public forceRefresh() {
		void this.spec.refreshCallback();
	}

	public dispose() {
		ConfigurableRefresher.unregisterRefresherForOnChanged(this);
		clearInterval(this.activeInterval);
		clearTimeout(this.debounceTimer);
		this.activeDisposable?.dispose();

		for(const d of this.disposables) {
			d.dispose();
		}
	}

	/** the currently configured refresh policy (either fixed by the spec or read from the user's settings) */
	private currentUpdateType(): RefreshType {
		return this.spec.keys.type ? this.spec.keys.updateType : getConfig().get<RefreshType>(this.spec.keys.updateType, RefreshType.Never);
	}

	/** run the refresh callback after {@link AdaptiveLargeDocDebounceMs}, coalescing rapid successive edits */
	private scheduleDebouncedRefresh() {
		clearTimeout(this.debounceTimer);
		this.debounceTimer = setTimeout(() => this.runRefreshCallback(), AdaptiveLargeDocDebounceMs);
	}

	/**
	 * Gets called immediatly before running the refreshCallback to avoid unnecessary updates.
	 * Can be overriden by {@link ConfigurableRefresherConstructor.shouldUpdateHook}
	 */
	private shouldUpdate(): boolean {
		const document = vscode.window.activeTextEditor?.document;
		if(!document) {
			return false;
		}

		// optionaly, run specified hook instead of default behaviour
		if(this.spec.shouldUpdateHook) {
			return this.spec.shouldUpdateHook(document);
		}

		// dedupe on document *identity* and version: the same unchanged document never re-triggers (editor
		// transitions can re-fire events for it), while switching to a different R document always does
		const key = `${document.uri.toString()}@${document.version}`;
		const update = this.lastRefreshedDocument !== key;
		this.lastRefreshedDocument = key;
		return update;
	}

	private runRefreshCallback() {
		const document = vscode.window.activeTextEditor?.document;
		if(!document) {
			// editor transitions (preview-tab replacement, open/close churn) briefly report *no* active editor;
			// resetting the dedupe state here would double-count the refresh once the same R editor re-fires
			void this.spec.clearCallback?.();
			return false;
		}
		if(!isRTypeLanguage(document)) {
			this.lastRefreshedDocument = undefined;
			void this.spec.clearCallback?.();
			return false;
		}

		if(this.shouldUpdate()) {
			void this.spec.refreshCallback();
		}
	}

	private runConfigChangedCallback() {
		void this.spec.configChangedCallback?.();
	}

	// If we have to run checks on every keystroke, we don't want to repeat the checks for all refreshers!
	private static onTextDocumentChanged(e: vscode.TextDocumentChangeEvent) {
		if(!isChangeRelevant(e)) {
			return;
		}

		for(const refresher of ConfigurableRefresher.onChangeRefreshers) {
			refresher.runRefreshCallback();
		}
	}

	private static unregisterRefresherForOnChanged(refresher: ConfigurableRefresher) {
		const idx = this.onChangeRefreshers.indexOf(refresher);
		if(idx !== -1) {
			this.onChangeRefreshers.splice(idx, 1);
		}

		if(this.onChangeRefreshers.length === 0) {
			this.documentChangedDisposable?.dispose();
			this.documentChangedDisposable = undefined;
		}
	}

	private static registerRefresherForOnChanged(refresher: ConfigurableRefresher) {
		if(!ConfigurableRefresher.documentChangedDisposable) {
			ConfigurableRefresher.documentChangedDisposable = vscode.workspace.onDidChangeTextDocument((e) => {
				ConfigurableRefresher.onTextDocumentChanged(e);
			});
		}

		this.onChangeRefreshers.push(refresher);
	}

	private update() {
		this.spec.output.append(`[${this.spec.name}] Updating Configuration`);

		if(this.activeInterval) {
			clearInterval(this.activeInterval);
			this.activeInterval = undefined;
		}
		if(this.activeDisposable) {
			this.activeDisposable.dispose();
			this.activeDisposable = undefined;
		}
		clearTimeout(this.debounceTimer);
		this.debounceTimer = undefined;

		ConfigurableRefresher.unregisterRefresherForOnChanged(this);

		switch(this.currentUpdateType()) {
			case 'never': break;
			case 'interval': {
				this.activeInterval = setInterval(() => this.runRefreshCallback(), this.spec.keys.type ? this.spec.keys.interval : getConfig().get<number>(this.spec.keys.interval, 10) * 1000);
				break;
			}
			case 'adaptive': {
				const breakOff = this.spec.keys.type ? this.spec.keys.adaptiveBreak : getConfig().get<number>(this.spec.keys.adaptiveBreak, 5000);
				if(getActiveEditorCharLength() > breakOff) {
					this.activeInterval = setInterval(() => this.runRefreshCallback(), this.spec.keys.type ? this.spec.keys.interval : getConfig().get<number>(this.spec.keys.interval, 10) * 1000);
					this.activeDisposable = vscode.workspace.onDidChangeTextDocument(e => {
						if(getActiveEditorCharLength() <= breakOff) {
							this.update();
						} else if(isChangeRelevant(e)) {
							// debounce so large-doc edits still refresh without analysing every keystroke
							this.scheduleDebouncedRefresh();
						}
					});
				} else {
					this.activeDisposable = vscode.workspace.onDidChangeTextDocument(e => {
						if(isChangeRelevant(e)) {
							this.runRefreshCallback();
						}

						if(getActiveEditorCharLength() > breakOff) {
							this.update();
						}
					});
				}
				break;
			}
			case 'on save':
				this.activeDisposable = vscode.workspace.onWillSaveTextDocument(() => this.runRefreshCallback());
				break;
			case 'on change':
				ConfigurableRefresher.registerRefresherForOnChanged(this);
				break;
			default:
				this.spec.output.appendLine(`[${this.spec.name}] Invalid update type: ${this.spec.keys.type ? this.spec.keys.updateType : getConfig().get<string>(this.spec.keys.updateType)}`);
		}
	}
}

function getActiveEditorCharLength() {
	return vscode.window.activeTextEditor?.document.getText().length ?? 0;
}

function isChangeRelevant(e: vscode.TextDocumentChangeEvent): boolean {
	return e.contentChanges.length > 0
		   && isRTypeLanguage(vscode.window.activeTextEditor?.document)
		   && e.document === vscode.window.activeTextEditor?.document
		   && e.document.version >= (vscode.window.activeTextEditor?.document.version ?? 0);
}


/** whether the document is an R-family language document (type guard) */
export function isRTypeLanguage(doc?: vscode.TextDocument): doc is vscode.TextDocument {
	return !!doc && RLanguageIds.includes(doc.languageId);
}
