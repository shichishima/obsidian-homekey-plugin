import { CommandDef, BlockMeta } from './types';

// Derived from this command definition YAML (see Hotkey Preset Assistant spec,
// "Preparing the command definition file"):
//
// hotkey-preset-assistant:
//   - block: homekey
//     heading: "HOME key actions"
//     defaultOpen: true
//     commands:
//       - { id: normal-homekey,   name: "Normal (consider indents / lists / task lists)" }
//       - { id: advanced-homekey, name: "Advanced (+ headings)", recommended: "Ctrl+A" }
//
// `advanced-homekey`'s recommended binding (Ctrl+A) matches the README's own
// "Tips: Overriding the HOME key" example. `normal-homekey` is left without a
// recommended hotkey since Normal/Advanced are alternatives the user picks
// between, per the README ("Please use either Normal or Advanced according
// to your preference").

export const BLOCKS: BlockMeta[] = [
	{ block: 'homekey', heading: 'HOME key actions', defaultOpen: true },
];

export const COMMANDS: CommandDef[] = [
	{
		block: 'homekey',
		id: 'normal-homekey',
		name: 'Normal (consider indents / lists / task lists)',
		recommended: null,
	},
	{
		block: 'homekey',
		id: 'advanced-homekey',
		name: 'Advanced (+ headings)',
		recommended: { modifiers: ['Ctrl'], key: 'A' },
	},
];
