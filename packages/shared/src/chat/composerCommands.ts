/**
 * Every slash command a composer offers, on the desktop and the phone. The pickers write their commands with
 * `slashCommand`, so a command offered anywhere is in this list, and the draft shows each of them as a chip.
 */
export const COMPOSER_COMMANDS = [
  'new',
  'goal',
  'secret',
  'mcp',
  'clear',
  'compact',
  'aside',
  'btw',
  'changes',
  'routine',
  'routines',
  'settings',
  'remember',
  'forget',
  'memory',
  'learn',
] as const
export type ComposerCommand = (typeof COMPOSER_COMMANDS)[number]

/** A command as it is written: `/goal`, or `/goal pause` with its argument. */
export type CommandLabel = `/${ComposerCommand}` | `/${ComposerCommand} ${string}`
export const slashCommand = (name: ComposerCommand, argument?: string): CommandLabel =>
  argument ? `/${name} ${argument}` : `/${name}`

/** A known command at the start of a draft, complete once whitespace or the end follows it. */
export const COMMAND_AT_START = new RegExp(
  `^/(?:${[...COMPOSER_COMMANDS].sort((a, b) => b.length - a.length).join('|')})(?=\\s|$)`,
)
