import { App, Hotkey, PluginSettingTab, Setting, SettingDefinitionItem } from 'obsidian';
import type HomekeyActionPlugin from './main';
import { BLOCKS, COMMANDS } from './commandDefs';
import { BlockMeta, CommandDef, DisplacedCommand, HotkeyManager, HotkeySettingTab, ObsidianInternals } from './types';
import { bakedToHotkey, formatHotkey, hotkeyId, resolveHotkeyMod } from './hotkeyUtils';

type Action = 'none' | 'done' | 'set' | 'override';
type StatusKind = 'none' | 'custom' | 'set' | 'available' | 'used-light' | 'used-strong' | 'conflict';

interface StatusResult {
	kind: StatusKind;
	conflictIds: string[];
	action: Action;
	current: Hotkey[];
}

interface CommandState extends StatusResult {
	def: CommandDef;
	fullId: string;
}

export class HomekeySettingTab extends PluginSettingTab {
	plugin: HomekeyActionPlugin;

	constructor(app: App, plugin: HomekeyActionPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	// Obsidian 1.13+'s declarative settings API: if this returns a non-empty
	// array, Obsidian's core renders from it (and indexes it for settings
	// search) and never calls display(). display() below stays as the
	// fallback for pre-1.13 hosts, which don't call this method at all.
	getSettingDefinitions(): SettingDefinitionItem[] {
		return [
			{
				name: 'Hotkey Preset Assistant',
				render: (setting: Setting) => {
					// setting.settingEl is a standard Setting row (.setting-item),
					// which lays its children out as a flex row by default. Our
					// own content (command blocks, displaced block) assumes normal
					// block stacking, so force it back to block layout (see
					// styles.css's .hka-settings-root).
					setting.settingEl.addClass('hka-settings-root');
					renderHotkeyPresetAssistant(setting.settingEl, this.plugin);
				},
			},
		];
	}

	display(): void {
		renderHotkeyPresetAssistant(this.containerEl, this.plugin);
	}
}

// -------------------------------------------------------------------------
// Rendering entry point. Holds its own reference to containerEl so every
// action (Set / Override / Apply recommended / Restore / heading toggle)
// can rebuild the screen itself, without depending on the host plugin
// calling display() again.
// -------------------------------------------------------------------------

export function renderHotkeyPresetAssistant(containerEl: HTMLElement, plugin: HomekeyActionPlugin): void {
	const internals = plugin.app as unknown as ObsidianInternals;

	const rerender = () => {
		const scrollTop = containerEl.scrollTop;
		containerEl.empty();
		build();
		containerEl.scrollTop = scrollTop;
	};

	function build() {
		const hm = internals.hotkeyManager;
		hm.bake();

		cleanupDisplaced(plugin, hm);

		const reverseMap = buildReverseMap(hm);

		for (const block of BLOCKS) {
			renderBlock(containerEl, block, plugin, internals, hm, reverseMap, rerender);
		}

		renderDisplaced(containerEl, plugin, internals, hm, rerender);
	}

	// Obsidian calls PluginSettingTab.display() every time this tab becomes
	// active again (not just once), so the container must be cleared on
	// every entry here too — not only inside rerender()'s own action-driven
	// rebuilds — or repeated visits pile up duplicate blocks.
	containerEl.empty();
	build();
}

// -------------------------------------------------------------------------
// Current hotkey state
// -------------------------------------------------------------------------

function buildReverseMap(hm: HotkeyManager): Map<string, string[]> {
	const map = new Map<string, string[]>();
	for (let i = 0; i < hm.bakedIds.length; i++) {
		const commandId = hm.bakedIds[i];
		const hotkey = bakedToHotkey(hm.bakedHotkeys[i]);
		const id = hotkeyId(hotkey);
		const arr = map.get(id);
		if (arr) arr.push(commandId);
		else map.set(id, [commandId]);
	}
	return map;
}

function effectiveHotkeys(hm: HotkeyManager, commandId: string): Hotkey[] {
	const result: Hotkey[] = [];
	for (let i = 0; i < hm.bakedIds.length; i++) {
		if (hm.bakedIds[i] === commandId) {
			result.push(bakedToHotkey(hm.bakedHotkeys[i]));
		}
	}
	return result;
}

function isRegistered(internals: ObsidianInternals, fullId: string): boolean {
	const registered = internals.commands?.commands;
	return !registered || fullId in registered;
}

function findConflicts(
	hotkey: Hotkey,
	selfFullId: string,
	reverseMap: Map<string, string[]>,
	internals: ObsidianInternals,
): string[] {
	const ids = reverseMap.get(hotkeyId(hotkey)) ?? [];
	return ids.filter((id) => id !== selfFullId && isRegistered(internals, id));
}

function unionConflicts(
	hotkeys: Hotkey[],
	selfFullId: string,
	reverseMap: Map<string, string[]>,
	internals: ObsidianInternals,
): string[] {
	const set = new Set<string>();
	for (const h of hotkeys) {
		for (const id of findConflicts(h, selfFullId, reverseMap, internals)) set.add(id);
	}
	return [...set];
}

function getCommandName(internals: ObsidianInternals, fullId: string): string {
	return internals.commands?.commands?.[fullId]?.name ?? fullId;
}

function fullIdOf(plugin: HomekeyActionPlugin, def: CommandDef): string {
	return def.fullId ?? `${plugin.manifest.id}:${def.id}`;
}

// -------------------------------------------------------------------------
// Status / Action decision logic
// -------------------------------------------------------------------------

function computeCommandStatus(
	def: CommandDef,
	fullId: string,
	hm: HotkeyManager,
	reverseMap: Map<string, string[]>,
	internals: ObsidianInternals,
): StatusResult {
	const current = effectiveHotkeys(hm, fullId);

	if (def.recommended === null) {
		if (current.length > 0) {
			const conflictIds = unionConflicts(current, fullId, reverseMap, internals);
			if (conflictIds.length > 0) return { kind: 'conflict', conflictIds, action: 'done', current };
			return { kind: 'custom', conflictIds: [], action: 'done', current };
		}
		return { kind: 'none', conflictIds: [], action: 'none', current };
	}

	const resolvedRecommended = resolveHotkeyMod(def.recommended);
	const recId = hotkeyId(resolvedRecommended);
	const hasRecommended = current.some((h) => hotkeyId(h) === recId);

	if (hasRecommended) {
		const conflictIds = findConflicts(resolvedRecommended, fullId, reverseMap, internals);
		if (conflictIds.length > 0) return { kind: 'conflict', conflictIds, action: 'done', current };
		return { kind: 'set', conflictIds: [], action: 'done', current };
	}

	if (current.length > 0) {
		const conflictIds = unionConflicts(current, fullId, reverseMap, internals);
		if (conflictIds.length > 0) return { kind: 'conflict', conflictIds, action: 'done', current };
		return { kind: 'custom', conflictIds: [], action: 'done', current };
	}

	const conflictIds = findConflicts(resolvedRecommended, fullId, reverseMap, internals);
	if (conflictIds.length >= 2) return { kind: 'conflict', conflictIds, action: 'override', current };
	if (conflictIds.length === 1) {
		const otherCount = effectiveHotkeys(hm, conflictIds[0]).length;
		return { kind: otherCount >= 2 ? 'used-strong' : 'used-light', conflictIds, action: 'override', current };
	}
	return { kind: 'available', conflictIds: [], action: 'set', current };
}

// -------------------------------------------------------------------------
// Navigation to Obsidian's standard Hotkeys settings screen
// -------------------------------------------------------------------------

function navigateToHotkeys(internals: ObsidianInternals, run: (tab: HotkeySettingTab) => void): void {
	internals.setting.open();
	const tab = internals.setting.openTabById('hotkeys');
	if (!tab) return;
	window.setTimeout(() => run(tab), 0);
}

function navigateByName(internals: ObsidianInternals, name: string): void {
	navigateToHotkeys(internals, (tab) => {
		tab.searchComponent?.setValue(name);
		tab.searchComponent?.inputEl?.dispatchEvent(new Event('input'));
	});
}

function navigateByKey(internals: ObsidianInternals, hotkey: Hotkey): void {
	const resolved = resolveHotkeyMod(hotkey);
	navigateToHotkeys(internals, (tab) => {
		const filter = { modifiers: resolved.modifiers, key: resolved.key };
		if (tab.setActiveHotkeyFilter) tab.setActiveHotkeyFilter(filter);
		else tab.setHotkeyFilter?.(filter);
	});
}

// -------------------------------------------------------------------------
// Set / Override
// -------------------------------------------------------------------------

function applyRecommended(
	plugin: HomekeyActionPlugin,
	internals: ObsidianInternals,
	hm: HotkeyManager,
	state: CommandState,
): void {
	const recommended = resolveHotkeyMod(state.def.recommended as Hotkey);
	const recId = hotkeyId(recommended);

	for (const conflictId of state.conflictIds) {
		const conflictCurrent = effectiveHotkeys(hm, conflictId);
		const taken = conflictCurrent.find((h) => hotkeyId(h) === recId);
		if (!taken) continue;
		const remaining = conflictCurrent.filter((h) => h !== taken);
		hm.setHotkeys(conflictId, remaining);

		if (remaining.length === 0) {
			const alreadyDisplaced = plugin.settings.displaced.some(
				(d) => d.fullId === conflictId && hotkeyId(d.hotkey) === hotkeyId(taken),
			);
			if (!alreadyDisplaced) {
				plugin.settings.displaced.push({
					fullId: conflictId,
					commandName: getCommandName(internals, conflictId),
					hotkey: taken,
					byCommandId: state.def.id,
					byCommandName: state.def.name,
				});
			}
		}
	}

	const ownCurrent = effectiveHotkeys(hm, state.fullId);
	hm.setHotkeys(state.fullId, [...ownCurrent, recommended]);
}

function restoreDisplaced(
	plugin: HomekeyActionPlugin,
	hm: HotkeyManager,
	record: DisplacedCommand,
	rerender: () => void,
): void {
	const byFullId = `${plugin.manifest.id}:${record.byCommandId}`;
	const byCurrent = effectiveHotkeys(hm, byFullId);
	const byRemaining = byCurrent.filter((h) => hotkeyId(h) !== hotkeyId(record.hotkey));
	hm.setHotkeys(byFullId, byRemaining);

	const originalCurrent = effectiveHotkeys(hm, record.fullId);
	hm.setHotkeys(record.fullId, [...originalCurrent, record.hotkey]);

	plugin.settings.displaced = plugin.settings.displaced.filter((d) => d !== record);

	hm.bake();
	hm.save();
	void plugin.saveSettings();
	rerender();
}

function cleanupDisplaced(plugin: HomekeyActionPlugin, hm: HotkeyManager): void {
	const before = plugin.settings.displaced.length;
	plugin.settings.displaced = plugin.settings.displaced.filter(
		(d) => effectiveHotkeys(hm, d.fullId).length === 0,
	);
	if (plugin.settings.displaced.length !== before) {
		void plugin.saveSettings();
	}
}

// -------------------------------------------------------------------------
// DOM building blocks
// -------------------------------------------------------------------------

function appendKeyChip(container: HTMLElement, hotkey: Hotkey, internals: ObsidianInternals): void {
	const chip = container.createEl('kbd', { cls: 'hka-kbd hka-kbd-link', text: formatHotkey(hotkey) });
	chip.onclick = () => navigateByKey(internals, hotkey);
}

function appendNameLinks(container: HTMLElement, ids: string[], internals: ObsidianInternals): void {
	ids.forEach((id, idx) => {
		if (idx > 0) container.appendText(', ');
		const name = getCommandName(internals, id);
		const link = container.createSpan({ cls: 'hka-inline-link', text: name });
		link.onclick = () => navigateByName(internals, name);
	});
}

function renderCommandCell(td: HTMLElement, name: string, internals: ObsidianInternals): void {
	const link = td.createSpan({ cls: 'hka-cmd-link', text: name });
	link.onclick = () => navigateByName(internals, name);
}

function renderRecommendedCell(td: HTMLElement, def: CommandDef, internals: ObsidianInternals): void {
	if (def.recommended === null) {
		td.setText('—');
		td.addClass('hka-empty-dash');
		return;
	}
	appendKeyChip(td, def.recommended, internals);
}

function pickDisplayHotkeys(current: Hotkey[], recommended: Hotkey | null): { shown: Hotkey[]; moreCount: number } {
	const rest = [...current];
	const shown: Hotkey[] = [];
	if (recommended) {
		const recId = hotkeyId(resolveHotkeyMod(recommended));
		const idx = rest.findIndex((h) => hotkeyId(h) === recId);
		if (idx >= 0) shown.push(...rest.splice(idx, 1));
	}
	while (shown.length < 2 && rest.length > 0) {
		shown.push(rest.shift() as Hotkey);
	}
	return { shown, moreCount: rest.length };
}

function renderCurrentCell(
	td: HTMLElement,
	current: Hotkey[],
	recommended: Hotkey | null,
	commandName: string,
	internals: ObsidianInternals,
): void {
	if (current.length === 0) {
		td.setText('—');
		td.addClass('hka-empty-dash');
		return;
	}
	const { shown, moreCount } = pickDisplayHotkeys(current, recommended);
	const stack = td.createDiv({ cls: 'hka-key-stack' });
	for (const h of shown) appendKeyChip(stack, h, internals);
	if (moreCount > 0) {
		const more = stack.createSpan({ cls: 'hka-more-link', text: `+${moreCount} more` });
		more.onclick = () => navigateByName(internals, commandName);
	}
}

function renderStatusCell(td: HTMLElement, state: StatusResult, internals: ObsidianInternals): void {
	switch (state.kind) {
		case 'none':
			td.setText('—');
			td.addClass('hka-empty-dash');
			return;
		case 'custom':
			td.setText('🟢Custom');
			return;
		case 'set':
			td.setText('✅Set');
			return;
		case 'available':
			td.setText('🔵Available');
			return;
		case 'used-light':
			td.appendText('🟡Used: ');
			appendNameLinks(td, state.conflictIds, internals);
			return;
		case 'used-strong':
			td.appendText('🔵Used: ');
			appendNameLinks(td, state.conflictIds, internals);
			return;
		case 'conflict':
			td.appendText('🔴Conflict: ');
			appendNameLinks(td, state.conflictIds, internals);
			return;
	}
}

function renderIndividualCell(
	td: HTMLElement,
	state: CommandState,
	internals: ObsidianInternals,
	individualShown: boolean,
	onSetOverride: () => void,
): void {
	if (!individualShown) td.addClass('hka-vis-hidden');
	if (state.action === 'set') {
		const btn = td.createEl('button', { cls: 'hka-set-btn', text: 'Set' });
		btn.onclick = onSetOverride;
	} else if (state.action === 'override') {
		const btn = td.createEl('button', { cls: 'hka-set-btn', text: 'Override' });
		btn.onclick = onSetOverride;
	} else {
		const btn = td.createEl('button', { cls: 'hka-open-btn', text: 'Open →' });
		btn.onclick = () => navigateByName(internals, state.def.name);
	}
}

function renderHeading(
	containerEl: HTMLElement,
	text: string,
	isOpen: boolean,
	onToggle: () => void,
): HTMLElement {
	const row = containerEl.createDiv({ cls: 'hka-title-flex' });
	const toggle = row.createSpan({ cls: 'hka-block-toggle', text: isOpen ? '▼' : '▶' });
	const title = row.createSpan({ cls: 'hka-title-text', text });
	toggle.onclick = onToggle;
	title.onclick = onToggle;
	return row;
}

// -------------------------------------------------------------------------
// Command block
// -------------------------------------------------------------------------

function renderBlock(
	containerEl: HTMLElement,
	block: BlockMeta,
	plugin: HomekeyActionPlugin,
	internals: ObsidianInternals,
	hm: HotkeyManager,
	reverseMap: Map<string, string[]>,
	rerender: () => void,
): void {
	const blockCommands = COMMANDS.filter((c) => c.block === block.block);
	const isOpen = plugin.settings.blockOpen[block.block] ?? block.defaultOpen;

	const states: CommandState[] = blockCommands.map((def) => {
		const fullId = fullIdOf(plugin, def);
		const status = computeCommandStatus(def, fullId, hm, reverseMap, internals);
		return { def, fullId, ...status };
	});

	const headingRow = renderHeading(containerEl, block.heading, isOpen, () => {
		plugin.settings.blockOpen[block.block] = !isOpen;
		void plugin.saveSettings();
		rerender();
	});

	const hasRecommended = blockCommands.some((c) => c.recommended !== null);
	if (hasRecommended) {
		const applyBtn = headingRow.createEl('button', { cls: 'hka-apply-btn', text: 'Apply recommended' });
		applyBtn.disabled = states.every((s) => s.action === 'done' || s.action === 'none');
		applyBtn.onclick = () => {
			for (const s of states) {
				if (s.action === 'set' || s.action === 'override') {
					applyRecommended(plugin, internals, hm, s);
					hm.bake();
				}
			}
			hm.save();
			void plugin.saveSettings();
			rerender();
		};
	}

	if (!isOpen) return;

	const table = containerEl.createEl('table', { cls: 'hka-table' });
	const headRow = table.createEl('thead').createEl('tr');
	headRow.createEl('th', { text: 'Command', cls: 'hka-col-header hka-col-header-first' });
	headRow.createEl('th', { text: 'Recommended Hotkey', cls: 'hka-col-header' });
	headRow.createEl('th', { text: 'Current Hotkey', cls: 'hka-col-header' });
	headRow.createEl('th', { text: 'Status', cls: 'hka-col-header' });
	const individualShown = plugin.settings.individualShown;
	const individualTh = headRow.createEl('th', {
		cls: 'hka-col-header hka-col-header-action',
		text: `${individualShown ? '▼' : '▶'}Individual`,
	});
	individualTh.onclick = () => {
		plugin.settings.individualShown = !individualShown;
		void plugin.saveSettings();
		rerender();
	};

	const tbody = table.createEl('tbody');
	for (const state of states) {
		const row = tbody.createEl('tr', { cls: 'hka-row-thin' });
		renderCommandCell(row.createEl('td', { cls: 'hka-cell-name' }), state.def.name, internals);
		renderRecommendedCell(row.createEl('td', { cls: 'hka-cell-key' }), state.def, internals);
		renderCurrentCell(
			row.createEl('td', { cls: 'hka-cell-key' }),
			state.current,
			state.def.recommended,
			state.def.name,
			internals,
		);
		renderStatusCell(row.createEl('td', { cls: 'hka-cell-status' }), state, internals);
		renderIndividualCell(row.createEl('td', { cls: 'hka-cell-action' }), state, internals, individualShown, () => {
			applyRecommended(plugin, internals, hm, state);
			hm.bake();
			hm.save();
			void plugin.saveSettings();
			rerender();
		});
	}
}

// -------------------------------------------------------------------------
// Displaced commands block
// -------------------------------------------------------------------------

function renderDisplaced(
	containerEl: HTMLElement,
	plugin: HomekeyActionPlugin,
	internals: ObsidianInternals,
	hm: HotkeyManager,
	rerender: () => void,
): void {
	const isOpen = plugin.settings.displacedShown;
	renderHeading(containerEl, 'Displaced commands', isOpen, () => {
		plugin.settings.displacedShown = !isOpen;
		void plugin.saveSettings();
		rerender();
	});

	if (!isOpen) return;

	const table = containerEl.createEl('table', { cls: 'hka-disp-table' });
	const headRow = table.createEl('thead').createEl('tr');
	headRow.createEl('th', { text: 'Command', cls: 'hka-col-header hka-col-header-first' });
	headRow.createEl('th', { text: '', cls: 'hka-col-header' });
	headRow.createEl('th', { text: 'Hotkey', cls: 'hka-col-header' });
	headRow.createEl('th', { text: 'Displaced by', cls: 'hka-col-header' });
	headRow.createEl('th', { text: '', cls: 'hka-col-header' });

	const tbody = table.createEl('tbody');

	if (plugin.settings.displaced.length === 0) {
		const row = tbody.createEl('tr');
		const cell = row.createEl('td', { text: 'No displaced commands.', cls: 'hka-no-displaced' });
		cell.colSpan = 5;
		return;
	}

	for (const record of plugin.settings.displaced) {
		const row = tbody.createEl('tr', { cls: 'hka-row-thin' });

		const nameCell = row.createEl('td', { cls: 'hka-cell-name' });
		const nameLink = nameCell.createSpan({ cls: 'hka-cmd-link', text: record.commandName });
		nameLink.onclick = () => navigateByName(internals, record.commandName);

		const assignCell = row.createEl('td', { cls: 'hka-cell-action' });
		const assignBtn = assignCell.createEl('button', { cls: 'hka-restore-btn', text: 'Assign' });
		assignBtn.onclick = () => navigateByName(internals, record.commandName);

		const keyCell = row.createEl('td', { cls: 'hka-cell-key' });
		appendKeyChip(keyCell, record.hotkey, internals);

		const byCell = row.createEl('td', { cls: 'hka-cell-name' });
		const byLink = byCell.createSpan({ cls: 'hka-cmd-link', text: record.byCommandName });
		byLink.onclick = () => navigateByName(internals, record.byCommandName);

		const restoreCell = row.createEl('td', { cls: 'hka-cell-action' });
		const restoreBtn = restoreCell.createEl('button', { cls: 'hka-restore-btn', text: 'Restore' });
		restoreBtn.onclick = () => restoreDisplaced(plugin, hm, record, rerender);
	}
}
