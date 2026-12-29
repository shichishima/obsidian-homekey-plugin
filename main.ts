import { Editor, MarkdownView, Plugin } from 'obsidian';
import { HomekeySettingTab } from './settingsTab';
import { BLOCKS } from './commandDefs';
import { DisplacedCommand } from './types';

export interface HomekeySettings {
	blockOpen: Record<string, boolean>;
	individualShown: boolean;
	displacedShown: boolean;
	displaced: DisplacedCommand[];
}

const DEFAULT_SETTINGS: HomekeySettings = {
	blockOpen: {},
	individualShown: false,
	displacedShown: true,
	displaced: [],
};

export default class HomekeyActionPlugin extends Plugin {
	settings: HomekeySettings;

	async onload() {
		await this.loadSettings();

		this.addCommand({
			id: 'normal-homekey',
			name: 'Normal (consider indents / lists / task lists)',
			editorCallback: (editor: Editor, _: MarkdownView) => {
				this.beginingOfLine(editor, false)
			}
		});

		this.addCommand({
			id: 'advanced-homekey',
			name: 'Advanced (+ headings)',
			editorCallback: (editor: Editor, _: MarkdownView) => {
				this.beginingOfLine(editor, true)
			}
		});

		this.addSettingTab(new HomekeySettingTab(this.app, this));
	}

	onunload() {

	}

	async loadSettings() {
		const data = (await this.loadData()) as Partial<HomekeySettings> | null;
		this.settings = Object.assign({}, DEFAULT_SETTINGS, data, {
			blockOpen: Object.assign({}, data?.blockOpen),
			displaced: data?.displaced ? [...data.displaced] : [],
		});
		for (const block of BLOCKS) {
			if (!(block.block in this.settings.blockOpen)) {
				this.settings.blockOpen[block.block] = block.defaultOpen;
			}
		}
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	beginingOfLine(editor: Editor, isAdvanced: boolean) {
		const cursor = editor.getCursor()
		if (cursor.ch == 0) return;

		const line = editor.getLine(cursor.line)

		let result = null
		if (isAdvanced) {
			// Headings
			// # or ## or... ###### (heading 1 to 6)
			result = line.match(/^#{1,6}\s/)

			if (result === null) {
				// Footnotes
				// [^1]: (not only number)
				result = line.match(/^\[\^.+\]:\s*/)
			}
		}

		if (result === null) {
			// Ordered lists
			// 1. or 1)
			result = line.match(/^\s*\d+[\.\)]\s/)
		}
		if (result === null) {
			// Quotes
			// >
			result = line.match(/^\s*>\s*/)
		}
		if (result === null) {
			// Indents, Unordered lists, Task lists
			// -     or *     or +
			// - [ ] or * [ ] or + [ ]
			result = line.match(/^\s*([-+*]\s(\[.\]\s)?)?/)
		}
		if (result !== null && result[0].length < cursor.ch) {
			editor.setCursor({ line: cursor.line, ch: result[0].length })
		} else {
			editor.setCursor({ line: cursor.line, ch: 0 })
		}
	}
}
