/**
 * What a person typed to add a host: `user@host`, a name from their SSH config or a WSL distribution (`wsl:Ubuntu`)
 * connects without a code; anything else is a pairing link or an address that needs one.
 */
export function isSshTarget(text: string, aliases: readonly string[]): boolean {
  const value = text.trim()
  if (!value || /\s/.test(value)) return false
  // A name this computer offers, which includes a WSL distribution written `wsl:Ubuntu`, though it reads like a link.
  if (aliases.includes(value)) return true
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return false
  return /^[^@/:]+@[^@/:]+$/.test(value)
}
