import { execFileSync } from 'node:child_process'
import { realpathSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { defineAdapter } from '../adapter'
import { cursorPlanRefused, cursorSdkVersion, loadCursorSdk } from '../cursor'
import { storedCursorKey } from '../cursorAuth'
import { grokLogin, usesGrokCommand } from '../grokCommand'

/**
 * What Grok Build says about a key when asked who it belongs to. On some plans it answers no account question
 * (`plan_required`), though threads still run on its Auto model; an expired or revoked key is rejected. Any other
 * failure (offline, a team key without a user) says nothing about the login, so it is left as it is.
 */
export async function cursorKeyState(me: () => Promise<unknown>): Promise<'ok' | 'limited' | 'rejected' | 'unknown'> {
  try {
    await me()
    return 'ok'
  } catch (error) {
    const { name, status } = error as { name?: unknown; status?: unknown }
    if (cursorPlanRefused(error)) return 'limited'
    if (name === 'AuthenticationError' || status === 401) return 'rejected'
    return 'unknown'
  }
}
const PRICING = 'https://grok.com/pricing'

const updatesWithRamu = (): never => {
  throw new Error('Grok Build is part of Ramu and updates with it.')
}

const unifiedClis = new Map<string, { stamp: string; unified: boolean }>()
/**
 * Whether a program found by name is the unified Grok Build command (2.x, from x.ai/cli/unified), the one with
 * `grok login` and `grok agent stdio`. Cursor's older CLI and xAI's standalone one (1.x) also go by `agent`, and `grok`
 * is other people's command name too, so the program itself is asked, once per file change.
 */
export function isUnifiedGrokCli(binary: string): boolean {
  let file: string
  let stamp: string
  try {
    file = realpathSync(binary)
    const info = statSync(file)
    stamp = `${info.size}:${info.mtimeMs}`
  } catch {
    return false
  }
  // The installer keeps the program under its own name behind the links, so this needs no process.
  if (basename(file).startsWith('agent-host')) return true
  const known = unifiedClis.get(binary)
  if (known?.stamp === stamp) return known.unified
  let says = ''
  try {
    says = execFileSync(binary, ['--version'], { timeout: 5000, encoding: 'utf8', windowsHide: true, stdio: 'pipe' })
  } catch {}
  const unified = /\[unified\]/.test(says)
  unifiedClis.set(binary, { stamp, unified })
  return unified
}

export const cursorAdapter = defineAdapter({
  id: 'cursor',
  browser: { integratedTools: true, providerBrowser: true, canSuppressNative: false },
  selectionTransition: { type: 'restart-and-resume' },
  binaryEnvVar: 'RAMU_CURSOR_BIN',
  // The SDK ships with Ramu, so no program is looked for.
  executableNames: () => [],
  accountEnv: (root) => ({
    CURSOR_CONFIG_DIR: root,
    // Where this account's SDK login is saved, so it never shares the default login.
    RAMU_CURSOR_SDK_DIR: join(root, 'sdk'),
    XDG_CONFIG_HOME: join(root, 'config'),
    XDG_DATA_HOME: join(root, 'data'),
    AGENT_CLI_CREDENTIAL_STORE: 'file',
    // Where `grok login` keeps this account.
    GROK_HOME: join(root, 'grok'),
  }),
  accountClearedEnv: ['CURSOR_API_KEY', 'CURSOR_AUTH_TOKEN', 'XAI_API_KEY'],
  // Logins are saved in files, never the macOS Keychain, so Ramu never needs Keychain permission.
  extendEnvironment: (env) => ({ AGENT_CLI_CREDENTIAL_STORE: 'file', ...env }),
  bundledVersion: cursorSdkVersion,
  setup: () => ({
    docsUrl: 'https://docs.grok.com/build/overview',
    installCommand: null,
    updateCommand: null,
    setupCommand: null,
    setupNote:
      'Included with Ramu. Choose Login to sign in with your browser, or with the grok command, or set CURSOR_API_KEY.',
  }),
  latestRelease: async () => updatesWithRamu(),
  // The SDK takes an API key or its own stored login. A sign-in made in Grok Build's own apps does not carry over; a
  // login the person signed in with the `grok` command here answers for itself.
  async signInState(_binary, env) {
    const grok = usesGrokCommand(env) && grokLogin(env)
    if (grok) return { signedIn: true, detail: grok.email ?? 'grok login', method: 'grok-command', ...grok }
    try {
      const { Cursor, FileCredentialStore } = await loadCursorSdk()
      const check = (apiKey: string) => cursorKeyState(() => Cursor.me({ apiKey }))
      const limited = { autoModelOnly: true, upgradeUrl: PRICING }
      if (env.CURSOR_API_KEY) {
        const state = await check(env.CURSOR_API_KEY)
        if (state === 'rejected') return { signedIn: false, detail: 'API key rejected' }
        return { signedIn: true, detail: 'API key', apiKey: true, ...(state === 'limited' ? limited : {}) }
      }
      const status = await Cursor.auth.status(
        env.RAMU_CURSOR_SDK_DIR ? { store: new FileCredentialStore(join(env.RAMU_CURSOR_SDK_DIR, 'auth.json')) } : {},
      )
      if (status.status !== 'logged-in') return { signedIn: false }
      // The saved key lasts about 90 days; past that, or once Grok Build rejects it, the login has to be done again.
      const key = storedCursorKey(env)
      const state = key ? await check(key) : 'rejected'
      if (state === 'rejected') return { signedIn: false, detail: 'Sign-in expired' }
      return {
        signedIn: true,
        ...(status.email ? { detail: status.email, email: String(status.email) } : {}),
        ...(state === 'limited' ? limited : {}),
      }
    } catch {
      return env.CURSOR_API_KEY ? { signedIn: true, detail: 'API key', apiKey: true } : { signedIn: false }
    }
  },
  loginArgs: null,
  // Each account saves its own login file; the default account uses the SDK's own location.
  async signIn({ env }) {
    const { Cursor, FileCredentialStore } = await loadCursorSdk()
    await Cursor.auth.login(
      env.RAMU_CURSOR_SDK_DIR ? { store: new FileCredentialStore(join(env.RAMU_CURSOR_SDK_DIR, 'auth.json')) } : {},
    )
  },
  // The agent scans `<workspace>/.cursor/skills` (and follows folder links there) and has no option for another folder.
  skillsLaunch: (_exportDir, cwd) => ({ linkDirs: cwd ? [join(cwd, '.cursor', 'skills')] : [] }),
  updatePlan: updatesWithRamu,
})
