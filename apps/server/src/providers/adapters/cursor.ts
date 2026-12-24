import { join } from 'node:path'
import { defineAdapter } from '../adapter'
import { cursorPlanRefused, cursorSdkVersion, loadCursorSdk } from '../cursor'
import { storedCursorKey } from '../cursorAuth'

/**
 * What Grok Build says about a key when asked who it belongs to. It refuses some plans in other apps, even locally, with
 * `plan_required` ("not available for free users", whatever the plan); an expired or revoked key is rejected. Any other
 * failure (offline, a team key without a user) says nothing about the login, so it is left as it is.
 */
export async function cursorKeyState(me: () => Promise<unknown>): Promise<'ok' | 'refused' | 'rejected' | 'unknown'> {
  try {
    await me()
    return 'ok'
  } catch (error) {
    const { name, status } = error as { name?: unknown; status?: unknown }
    if (cursorPlanRefused(error)) return 'refused'
    if (name === 'AuthenticationError' || status === 401) return 'rejected'
    return 'unknown'
  }
}
const PRICING = 'https://grok.com/pricing'

const updatesWithRamu = (): never => {
  throw new Error('Grok Build is part of Ramu and updates with it.')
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
  }),
  accountClearedEnv: ['CURSOR_API_KEY', 'CURSOR_AUTH_TOKEN'],
  // Logins are saved in files, never the macOS Keychain, so Ramu never needs Keychain permission.
  extendEnvironment: (env) => ({ AGENT_CLI_CREDENTIAL_STORE: 'file', ...env }),
  bundledVersion: cursorSdkVersion,
  setup: () => ({
    docsUrl: 'https://docs.grok.com/build/overview',
    installCommand: null,
    updateCommand: null,
    setupCommand: null,
    setupNote: 'Included with Ramu. Sign in with Login (opens your browser) or set CURSOR_API_KEY.',
  }),
  latestRelease: async () => updatesWithRamu(),
  // The SDK takes an API key or its own stored login. A sign-in made in Grok Build's own apps does not carry over.
  async signInState(_binary, env) {
    try {
      const { Cursor, FileCredentialStore } = await loadCursorSdk()
      const check = (apiKey: string) => cursorKeyState(() => Cursor.me({ apiKey }))
      const unpaid = { planRefused: true, upgradeUrl: PRICING }
      if (env.CURSOR_API_KEY) {
        const state = await check(env.CURSOR_API_KEY)
        if (state === 'rejected') return { signedIn: false, detail: 'API key rejected' }
        return { signedIn: true, detail: 'API key', apiKey: true, ...(state === 'refused' ? unpaid : {}) }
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
        ...(state === 'refused' ? unpaid : {}),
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
