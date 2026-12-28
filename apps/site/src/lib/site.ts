// The desktop's own marks, bundled at build time so the site never keeps copies that drift, for dark and light pages.
import antigravityLogo from '../../../web/src/assets/providers/antigravity.svg?url'
import claudeLogo from '../../../web/src/assets/providers/claude.svg?url'
import grokBuildLogo from '../../../web/src/assets/providers/grok-build-dark.svg?url'
import grokBuildLight from '../../../web/src/assets/providers/grok-build.svg?url'
import openaiLogo from '../../../web/src/assets/providers/openai-dark.svg?url'
import openaiLight from '../../../web/src/assets/providers/openai.svg?url'
import opencodeLogo from '../../../web/src/assets/providers/opencode-dark.svg?url'
import opencodeLight from '../../../web/src/assets/providers/opencode.svg?url'

export const REPO = 'https://github.com/akalstack/ramu'
export const AKALSTACK = 'https://akalstack.com'
export const RELEASES = `${REPO}/releases`
export const DOCS = '/docs'
/** The one place for questions, ideas and feedback; the app's Help menu opens it too. */
export const FEEDBACK = `${REPO}/discussions`
export const MOBILE_SETUP = `${REPO}/blob/main/apps/mobile/README.md`

/* The phone app's store pages. Each badge is the store's own artwork, unchanged. The App Store's address comes from the
   numeric Apple ID that App Store Connect gave the app. Google Play's public page opens only for testers until the app
   leaves closed testing, so Android gets its own steps instead of a badge. */
const PACKAGE = 'com.akalstack.ramu'
const APPLE_ID = '6836786013'
export const STORES = [
  {
    label: 'Download on the App Store',
    badge: '/badges/app-store.svg',
    width: 120,
    href: `https://apps.apple.com/app/id${APPLE_ID}`,
  },
]

/* Google Play has the Android app in closed testing: joining the Google Group lets an account opt in on Play, and
   only then does the store page offer the install. */
export const ANDROID_TESTERS_GROUP = 'https://groups.google.com/g/akalstack-ramu'
export const ANDROID_TESTING_OPT_IN = `https://play.google.com/apps/testing/${PACKAGE}`
export const ANDROID_STORE_PAGE = `https://play.google.com/store/apps/details?id=${PACKAGE}`

export type Provider = { id: string; name: string; logo: string; logoLight?: string; signIn: string }

export const PROVIDERS: Provider[] = [
  { id: 'claude', name: 'Claude Code', logo: claudeLogo, signIn: 'Install Claude Code and sign in' },
  { id: 'codex', name: 'Codex', logo: openaiLogo, logoLight: openaiLight, signIn: 'Install Codex and sign in' },
  {
    id: 'opencode',
    name: 'OpenCode',
    logo: opencodeLogo,
    logoLight: opencodeLight,
    signIn: 'Connect your model provider',
  },
  {
    id: 'cursor',
    name: 'Grok Build',
    logo: grokBuildLogo,
    logoLight: grokBuildLight,
    signIn: 'Log in, or use a Grok Build API key',
  },
  {
    id: 'antigravity',
    name: 'Antigravity',
    logo: antigravityLogo,
    signIn: 'Ramu installs it, then sign in with Google',
  },
]
