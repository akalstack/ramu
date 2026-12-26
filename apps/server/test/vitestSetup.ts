import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach } from 'vitest'
import { launchCompatibility } from '../src/providers/launchCompatibility'

// A launch checks the provider's version before it starts. Tests use fake runners and must not spawn the real
// executables installed on a developer's machine, so the shared checker reads no version (Unverified, never blocked).
beforeEach(() => launchCompatibility.useProbe(async () => null))

/** A shell or agent a test started may write its last file while its folder goes, so the delete is tried again. */
const removeLater = (folder: string) =>
  afterAll(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))

// Ramu keeps worktrees, scratchpads and accounts under the home folder, and a run started from inside Ramu inherits
// where that Ramu lives. Tests get a home of their own and none of it.
const home = mkdtempSync(join(tmpdir(), 'ramu-home-'))
process.env.HOME = home
process.env.USERPROFILE = home
// Linux and Windows find app folders through these rather than through the home folder.
process.env.APPDATA = join(home, 'AppData', 'Roaming')
for (const name of [
  'XDG_CONFIG_HOME',
  'XDG_DATA_HOME',
  'RAMU_USER_DATA',
  'RAMU_WORKTREES',
  'RAMU_SOCKET',
  'RAMU_OWNER',
  'RAMU_DESKTOP_APP',
  // A thread's commits carry the person's name; a test's carry the one its repository sets.
  'GIT_AUTHOR_NAME',
  'GIT_AUTHOR_EMAIL',
  'GIT_COMMITTER_NAME',
  'GIT_COMMITTER_EMAIL',
])
  delete process.env[name]
removeLater(home)

// Threads with no project work in the Ramu folder; tests must never write to the person's real ~/Ramu.
const ramu = mkdtempSync(join(tmpdir(), 'ramu-folder-'))
process.env.RAMU_FOLDER = ramu
removeLater(ramu)

// Terminals start the person's login shell with this environment, and tests type fake secrets into them. An empty
// ZDOTDIR keeps their ~/.zshrc from pointing HISTFILE back at ~/.zsh_history; HISTFILE covers bash and /etc/zshrc.
const shellHome = mkdtempSync(join(tmpdir(), 'ramu-shell-'))
process.env.ZDOTDIR = shellHome
process.env.HISTFILE = join(shellHome, 'history')
removeLater(shellHome)
