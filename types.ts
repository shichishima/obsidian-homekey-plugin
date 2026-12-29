import { Hotkey } from 'obsidian';

// --- Hotkey Preset Assistant: own data definitions ---------------------

export interface CommandDef {
	block: string;                // Block identifier. Definitions sharing the same value are grouped into one table
	id: string;                   // The command's local ID
	name: string;                 // Display name (shown in the Command column)
	recommended: Hotkey | null;   // Recommended hotkey. If null, excluded from "Apply recommended"
	fullId?: string;               // Fully-qualified ID. Defaults to `${pluginId}:${id}` if omitted
}

export interface BlockMeta {
	block: string;
	heading: string;
	defaultOpen: boolean;
}

export interface DisplacedCommand {
	fullId: string;        // Full ID of the command that lost its hotkey
	commandName: string;   // That command's display name
	hotkey: Hotkey;        // The hotkey that was taken away
	byCommandId: string;   // Local ID of the command that took it (our own CommandDef.id)
	byCommandName: string; // That command's display name
}

// --- Private, undocumented Obsidian APIs --------------------------------
// obsidian.d.ts has no type definitions for these. Obsidian version updates
// may change this internal behavior.

export interface HotkeyManager {
	bake(): void;
	save(): void;
	bakedIds: string[];
	bakedHotkeys: { modifiers: string; key: string }[];
	setHotkeys(commandId: string, hotkeys: Hotkey[]): void;
}

export interface HotkeySettingTab {
	searchComponent?: { setValue(v: string): void; inputEl?: HTMLInputElement };
	setActiveHotkeyFilter?(filter: { modifiers: string[]; key: string }): void; // Obsidian 1.13+
	setHotkeyFilter?(filter: { modifiers: string[]; key: string }): void;       // Obsidian 1.12
}

export interface ObsidianInternals {
	hotkeyManager: HotkeyManager;
	commands?: { commands: Record<string, { name: string }> };
	setting: {
		open(): void;
		openTabById(id: string): HotkeySettingTab | null;
	};
}
