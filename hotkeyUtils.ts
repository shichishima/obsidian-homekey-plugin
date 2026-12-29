import { Hotkey, Modifier, Platform } from 'obsidian';

/**
 * `Mod` is a special modifier that Obsidian maps to the platform-specific
 * key (Ctrl on Windows/Linux, Cmd on macOS). `bakedHotkeys` (produced by
 * `hotkeyManager.bake()`) always has `Mod` already resolved; our own
 * `recommended` definitions (and hotkeys.json) may still contain the
 * literal string `Mod`. Resolve before comparing, or conflicts involving
 * `Mod` are silently missed.
 */
export function resolveModifier(mod: Modifier): Modifier {
	if (mod === 'Mod') return Platform.isMacOS ? 'Meta' : 'Ctrl';
	return mod;
}

export function resolveHotkeyMod(hotkey: Hotkey): Hotkey {
	return { modifiers: hotkey.modifiers.map(resolveModifier), key: hotkey.key };
}

/** `bakedHotkeys[].modifiers` is a comma-separated string, not an array. */
export function bakedModifiersToArray(modifiers: string): Modifier[] {
	return modifiers
		.split(',')
		.map((m) => m.trim())
		.filter((m) => m.length > 0) as Modifier[];
}

export function bakedToHotkey(baked: { modifiers: string; key: string }): Hotkey {
	return { modifiers: bakedModifiersToArray(baked.modifiers), key: baked.key };
}

/** Order-independent identity for a hotkey, for Map keys / equality checks. */
export function hotkeyId(hotkey: Hotkey): string {
	return [...hotkey.modifiers].sort().join(',') + '|' + hotkey.key;
}

const MAC_MODIFIER_SYMBOLS: Partial<Record<Modifier, string>> = {
	Mod: '⌘',
	Meta: '⌘',
	Ctrl: '⌃',
	Alt: '⌥',
	Shift: '⇧',
};

const MAC_KEY_SYMBOLS: Record<string, string> = {
	ArrowUp: '↑',
	ArrowDown: '↓',
	ArrowLeft: '←',
	ArrowRight: '→',
	Backspace: '⌫',
	Delete: '⌦',
	Enter: '↵',
	Tab: '⇥',
	Escape: '⎋',
};

const WIN_MODIFIER_WORDS: Partial<Record<Modifier, string>> = {
	Mod: 'Ctrl',
	Meta: 'Win',
	Ctrl: 'Ctrl',
	Alt: 'Alt',
	Shift: 'Shift',
};

const WIN_KEY_WORDS: Record<string, string> = {
	ArrowUp: '↑',
	ArrowDown: '↓',
	ArrowLeft: '←',
	ArrowRight: '→',
};

// Mod -> Ctrl -> Alt -> Shift -> Meta -> regular key, on both platforms.
const MODIFIER_ORDER: Modifier[] = ['Mod', 'Ctrl', 'Alt', 'Shift', 'Meta'];

/** OS-dependent key-chip text: symbols joined tight on macOS, words joined with "+" elsewhere. */
export function formatHotkey(hotkey: Hotkey): string {
	const ordered = MODIFIER_ORDER.filter((m) => hotkey.modifiers.includes(m));
	if (Platform.isMacOS) {
		const modStr = ordered.map((m) => MAC_MODIFIER_SYMBOLS[m] ?? m).join('');
		const keyStr = MAC_KEY_SYMBOLS[hotkey.key] ?? hotkey.key;
		return modStr ? `${modStr} ${keyStr}` : keyStr;
	}
	const modWords = ordered.map((m) => WIN_MODIFIER_WORDS[m] ?? m);
	const keyStr = WIN_KEY_WORDS[hotkey.key] ?? hotkey.key;
	return [...modWords, keyStr].join('+');
}
