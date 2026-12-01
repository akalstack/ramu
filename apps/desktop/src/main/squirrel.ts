import { win32 } from 'node:path'

/**
 * What Squirrel's Windows installer asks of the app when it runs it with `--squirrel-…`: add or update the Start menu
 * and desktop shortcuts on install and update, remove them on uninstall, then quit. Null for a normal launch (the
 * first run after install included), which opens the app as usual.
 */
export function squirrelEvent(
  argv: readonly string[],
  execPath: string,
): { quit: true; update?: { file: string; args: string[] } } | null {
  const event = argv[1]
  if (!event?.startsWith('--squirrel-') || event === '--squirrel-firstrun') return null
  // Update.exe sits one folder above the versioned app folder; it owns the shortcuts.
  const file = win32.join(win32.dirname(execPath), '..', 'Update.exe')
  const exe = win32.basename(execPath)
  if (event === '--squirrel-install' || event === '--squirrel-updated')
    return { quit: true, update: { file, args: ['--createShortcut', exe] } }
  if (event === '--squirrel-uninstall') return { quit: true, update: { file, args: ['--removeShortcut', exe] } }
  // --squirrel-obsolete: an older version being replaced has nothing to do.
  return { quit: true }
}
