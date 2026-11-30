import type { CfgSimplificationPassName } from '@eagleoutice/flowr/control-flow/cfg-simplification';
import { CfgSimplificationPasses } from '@eagleoutice/flowr/control-flow/cfg-simplification';
import { DiagramSettingsKeys } from '../../settings';
import type * as vscode from 'vscode';
import { getFlowrSession } from '../../extension';
import { cellDiagram, fileDiagram } from '../../cell-order';

export enum FlowrDiagramType {
	Dataflow = 'flowr-dataflow',
	Controlflow = 'flowr-cfg',
	Ast = 'flowr-ast',
	CallGraph = 'flowr-call-graph',
	CellGraph = 'flowr-cell-graph',
	CellOrders = 'flowr-cell-orders',
	FileGraph = 'flowr-file-graph',
	FileOrders = 'flowr-file-orders',
}

export interface DiagramDefinition<Options extends DiagramOptions> {
	/** The title displayed on the tab of the panel */
	title:            string;
	/** The generated options at the bottom of the diagram panel */
	options:          Options;
	/** The url to open when clicking the Documentation button in the header */
	documentationUrl: string;
	/** The command used to open the panel by the user */
	command:          string;
	/** String that is displayed over the progress bar */
	verb:             string;
	/** Retrieves the mermaid diagram as a string */
	retrieve:         (options: Options, editor: vscode.TextEditor) => Promise<string>;
}

export type DiagramSelectionMode = 'highlight' | 'hide';

export interface DiagramOptionsBase<T> {
	type:         string
	key:          DiagramSettingsKeys
	default:      T
	currentValue: T
}

export interface DiagramOptionsCheckbox<T = string> extends DiagramOptionsBase<boolean> {
	type:        'checkbox'
	displayText: string
	/** If set, it will be used to set the value in a set references by {@link key} in vscode's settings.json */
	keyInSet:    T | undefined
}

export interface DiagramOptionsDropdown<T = string> extends DiagramOptionsBase<T> {
	type:   'dropdown'
	values: {
		value:       T
		displayText: string
	}[]
}

export type DiagramOption = DiagramOptionsCheckbox | DiagramOptionsDropdown;

export type DiagramOptions = Record<string, DiagramOption>;

export const DefaultDiagramOptions = {
	mode: {
		type:   'dropdown',
		key:    DiagramSettingsKeys.Mode,
		values: [
			{ value: 'highlight', displayText: 'Highlight selection' },
			{ value: 'hide',      displayText: 'Only show selection' }
		],
		default:      'hide',
		currentValue: 'hide'
	} as DiagramOptionsDropdown<DiagramSelectionMode>,
	sync: {
		type:         'checkbox',
		key:          DiagramSettingsKeys.Sync,
		displayText:  'Sync with selection',
		default:      true,
		currentValue: true,
	} as DiagramOptionsCheckbox,
} satisfies DiagramOptions;

export const DFGDiagramOptions = {
	// Default options for mode and sync
	...DefaultDiagramOptions,
	simplifyDfg: {
		type:         'checkbox',
		key:          DiagramSettingsKeys.SimplifyDfg,
		displayText:  'Simplify',
		default:      true,
		currentValue: true
	} as DiagramOptionsCheckbox,
} satisfies DiagramOptions;

export const CFGDiagramOptions = {
	// Default options for mode and sync
	...DefaultDiagramOptions,
	simplifyCfg: {
		type:         'checkbox',
		key:          DiagramSettingsKeys.SimplifyCfg,
		displayText:  'Simplify',
		default:      true,
		currentValue: true
	} as DiagramOptionsCheckbox,
	// Checkboxes for each simplification pass
	...(Object.fromEntries(Object.keys(CfgSimplificationPasses).map(v => [v, {
		type:         'checkbox',
		key:          DiagramSettingsKeys.SimplificationPasses,
		displayText:  v,
		default:      true,
		currentValue: true,
		keyInSet:     v
	}])) as { [K in CfgSimplificationPassName]: DiagramOptionsCheckbox<CfgSimplificationPassName> })
} satisfies DiagramOptions;

export const DiagramDefinitions = {
	[FlowrDiagramType.Dataflow]: {
		title:            'Dataflow Graph',
		options:          DFGDiagramOptions,
		documentationUrl: 'https://github.com/flowr-analysis/flowr/wiki/Dataflow-Graph',
		command:          'vscode-flowr.dataflow',
		verb:             'Creating Data Flow Graph...',
		retrieve:         async(options, editor) => {
			const session = await getFlowrSession();
			return await session.retrieveDataflowMermaid(editor.document, editor.selections, options.mode.currentValue, options.simplifyDfg.currentValue);
		}
	} satisfies DiagramDefinition<typeof DFGDiagramOptions>,
	[FlowrDiagramType.Controlflow]: {
		title:            'Control Flow Graph',
		options:          CFGDiagramOptions,
		documentationUrl: 'https://github.com/flowr-analysis/flowr/wiki/Control-Flow-Graph',
		command:          'vscode-flowr.cfg',
		verb:             'Creating Control Flow Graph...',
		retrieve:         async(options, editor) => {
			const session = await getFlowrSession();
			return await session.retrieveCfgMermaid(editor.document, editor.selections, options.mode.currentValue, options.simplifyCfg.currentValue, simplificationPassesFromOptions(options));
		}
	} satisfies DiagramDefinition<typeof CFGDiagramOptions>,
	[FlowrDiagramType.Ast]: {
		title:            'AST',
		options:          DefaultDiagramOptions,
		documentationUrl: 'https://github.com/flowr-analysis/flowr/wiki/Normalized-AST',
		command:          'vscode-flowr.ast',
		verb:             'Creating AST...',
		retrieve:         async(options, editor) => {
			const session = await getFlowrSession();
			return await session.retrieveAstMermaid(editor.document, editor.selections, options.mode.currentValue);
		}
	} satisfies DiagramDefinition<typeof DefaultDiagramOptions>,
	[FlowrDiagramType.CallGraph]: {
		title:            'Call Graph',
		options:          DefaultDiagramOptions,
		documentationUrl: 'https://github.com/flowr-analysis/flowr/wiki/Dataflow-Graph#perspectives-cg',
		command:          'vscode-flowr.call-graph',
		verb:             'Creating Call Graph...',
		retrieve:         async(options, editor) => {
			const session = await getFlowrSession();
			return await session.retrieveCallgraphMermaid(editor.document, editor.selections, options.mode.currentValue);
		}
	} satisfies DiagramDefinition<typeof DefaultDiagramOptions>,
	[FlowrDiagramType.CellGraph]: {
		title:            'Cell Dependency Graph',
		options:          { sync: DefaultDiagramOptions.sync },
		documentationUrl: 'https://github.com/flowr-analysis/flowr/wiki/[Linting Rule] Notebook Cell Order',
		command:          'vscode-flowr.cell-graph',
		verb:             'Creating Cell Dependency Graph...',
		retrieve:         (_options, editor) => cellDiagram(editor.document, 'graph')
	} satisfies DiagramDefinition<Pick<typeof DefaultDiagramOptions, 'sync'>>,
	[FlowrDiagramType.CellOrders]: {
		title:            'Cell Order Tree',
		options:          { sync: DefaultDiagramOptions.sync },
		documentationUrl: 'https://github.com/flowr-analysis/flowr/wiki/[Linting Rule] Notebook Cell Order',
		command:          'vscode-flowr.cell-orders',
		verb:             'Creating Cell Order Tree...',
		retrieve:         (_options, editor) => cellDiagram(editor.document, 'orders')
	} satisfies DiagramDefinition<Pick<typeof DefaultDiagramOptions, 'sync'>>,
	[FlowrDiagramType.FileGraph]: {
		title:            'File Dependency Graph',
		options:          {},
		documentationUrl: 'https://github.com/flowr-analysis/flowr/wiki/[Linting Rule] Project Entry Point',
		command:          'vscode-flowr.file-graph',
		verb:             'Creating File Dependency Graph...',
		retrieve:         (_options, editor) => fileDiagram(editor.document, 'graph')
	} satisfies DiagramDefinition<Record<string, never>>,
	[FlowrDiagramType.FileOrders]: {
		title:            'File Order Tree',
		options:          {},
		documentationUrl: 'https://github.com/flowr-analysis/flowr/wiki/[Linting Rule] Project Entry Point',
		command:          'vscode-flowr.file-orders',
		verb:             'Creating File Order Tree...',
		retrieve:         (_options, editor) => fileDiagram(editor.document, 'orders')
	} satisfies DiagramDefinition<Record<string, never>>
} as const satisfies Record<FlowrDiagramType, unknown>;

function simplificationPassesFromOptions(options: DiagramOptions): CfgSimplificationPassName[] {
	const passes: CfgSimplificationPassName[] = [];
	for(const pass of Object.keys(CfgSimplificationPasses) as CfgSimplificationPassName[]) {
		if(pass in options && options[pass as keyof DiagramOptions].currentValue) {
			passes.push(pass);
		}
	}
	return passes;
}
