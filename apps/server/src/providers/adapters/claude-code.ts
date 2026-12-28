import { constants, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { defineAdapter, npmLatest, runCli, selfUpdate } from '../adapter'
import { claudePlan } from '../usage'

/** Claude Code's own config home for the default account, where your user-level settings, skills and rules live. */
export const claudeConfigHome = (env: NodeJS.ProcessEnv = process.env) =>
  env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')

/**
 * A Claude session lives in its login's config folder: the transcript under `projects/<folder>/<id>.jsonl`, with its
 * sub-agent transcripts and saved tool results beside it in `<id>/`, and its file snapshots in `file-history/<id>`.
 * Another login resumes it once those are copied into its own folder under the same names.
 */
export function claudeSessionCopy(sessionId: string, from: NodeJS.ProcessEnv, to: NodeJS.ProcessEnv) {
  const source = claudeConfigHome(from),
    target = claudeConfigHome(to)
  if (source === target || !/^[\w-]+$/.test(sessionId)) return null
  let folders: string[]
  try {
    folders = readdirSync(join(source, 'projects'))
  } catch {
    return null
  }
  const folder = folders.find((name) => existsSync(join(source, 'projects', name, `${sessionId}.jsonl`)))
  if (!folder) return null
  const paths = [
    join('projects', folder, `${sessionId}.jsonl`),
    join('projects', folder, sessionId),
    join('file-history', sessionId),
  ]
  return () => {
    for (const path of paths)
      if (existsSync(join(source, path)))
        cpSync(join(source, path), join(target, path), { recursive: true, force: true })
  }
}

/** Longest folder name Claude Code keeps a working folder's sessions under before it shortens the name with a hash. */
const CLAUDE_PROJECT_NAME = 200

/** The folder under `projects/` holding the sessions of `cwd`: each character but a letter or digit is a dash. */
export const claudeProjectFolder = (cwd: string): string | null => {
  const name = cwd.replace(/[^a-zA-Z0-9]/g, '-')
  return name.length <= CLAUDE_PROJECT_NAME ? name : null
}

/**
 * Claude Code resumes only the sessions of the folder it runs in, so a session of a renamed folder is copied under the
 * new folder's name: its transcript and the sub-agent transcripts and tool results beside it. The originals stay.
 * False when either folder's name is one Claude shortens or the session is not there.
 */
export function claudeSessionFollow(sessionId: string, from: string, to: string, env: NodeJS.ProcessEnv): boolean {
  const source = claudeProjectFolder(from),
    target = claudeProjectFolder(to)
  if (!source || !target || !/^[\w-]+$/.test(sessionId)) return false
  const projects = join(claudeConfigHome(env), 'projects')
  if (!existsSync(join(projects, source, `${sessionId}.jsonl`))) return false
  if (source === target) return true
  mkdirSync(join(projects, target), { recursive: true })
  for (const name of [`${sessionId}.jsonl`, sessionId])
    if (existsSync(join(projects, source, name)))
      cpSync(join(projects, source, name), join(projects, target, name), {
        recursive: true,
        force: true,
        // Shares the blocks where the disk can: a renamed repository takes every session of its threads along.
        mode: constants.COPYFILE_FICLONE,
      })
  return true
}

/**
 * The login's account and organization UUIDs, and its email, as Claude Code keeps them beside its config. One person
 * signed in to two organizations (a personal plan and a team) has one account UUID but a quota per organization, so the
 * key names both and Plan usage lists each login instead of merging them into one.
 */
export function claudeAccount(env: NodeJS.ProcessEnv): { accountKey?: string; email?: string; tier?: string } {
  try {
    const file = claudeConfigFile(env)
    const account = JSON.parse(readFileSync(file, 'utf8'))?.oauthAccount
    // `auth status` says only `max` or `team`; the account's rate limit tier (`default_claude_max_20x`) tells Max from
    // Ultra, and its seat tier (`team_standard`, `team_premium`) tells a Team or Enterprise seat's type.
    const tier =
      /max_(5x|20x)/.exec(String(account?.organizationRateLimitTier ?? ''))?.[0] ??
      /^(team|enterprise)_(standard|premium)$/.exec(String(account?.seatTier ?? '').toLowerCase())?.[0]
    return {
      ...(typeof account?.accountUuid === 'string' && account.accountUuid
        ? {
            accountKey:
              typeof account.organizationUuid === 'string' && account.organizationUuid
                ? `${account.accountUuid}:${account.organizationUuid}`
                : account.accountUuid,
          }
        : {}),
      ...(typeof account?.emailAddress === 'string' && account.emailAddress ? { email: account.emailAddress } : {}),
      ...(tier ? { tier } : {}),
    }
  } catch {
    return {}
  }
}

const claudeConfigFile = (env: NodeJS.ProcessEnv) =>
  env.CLAUDE_CONFIG_DIR ? join(env.CLAUDE_CONFIG_DIR, '.claude.json') : join(homedir(), '.claude.json')

/** Delays before `claudeAccount` is read again while a sign-in is still saving its profile. */
export const CLAUDE_PROFILE_RETRY_MS = [300, 700, 1500]

/**
 * `claude auth login` stores the credentials first and the account's profile (email, UUIDs) a moment later, most
 * visibly after a pasted code. A read in between says signed in with nobody behind it. When the config file was just
 * written, ask again a few times, briefly, instead of reporting an anonymous login that stays so until the next check.
 */
export async function claudeAccountSettled(
  env: NodeJS.ProcessEnv,
  delays: readonly number[] = CLAUDE_PROFILE_RETRY_MS,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
) {
  let account = claudeAccount(env)
  for (const delay of delays) {
    if (account.email || account.accountKey) break
    let recent = false
    try {
      recent = Date.now() - statSync(claudeConfigFile(env)).mtimeMs < 2 * 60_000
    } catch {}
    if (!recent) break
    await sleep(delay)
    account = claudeAccount(env)
  }
  return account
}

export const claudeCodeAdapter = defineAdapter({
  id: 'claude-code',
  browser: { integratedTools: true, providerBrowser: true, canSuppressNative: false },
  selectionTransition: { type: 'restart-and-resume' },
  binaryEnvVar: 'RAMU_CLAUDE_BIN',
  executableNames: () => ['claude'],
  accountEnv: (root) => ({ CLAUDE_CONFIG_DIR: root }),
  accountClearedEnv: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN'],
  copySession: claudeSessionCopy,
  followFolder: claudeSessionFollow,
  /** A Claude account keeps your user-level settings, skills, agents and rules by linking them in; credentials and history stay its own. */
  prepareAccount(root) {
    const shared = claudeConfigHome()
    for (const name of ['settings.json', 'CLAUDE.md', 'skills', 'agents', 'commands', 'rules']) {
      const source = join(shared, name),
        target = join(root, name)
      if (existsSync(source) && !existsSync(target) && shared !== root)
        try {
          symlinkSync(source, target)
        } catch {}
    }
  },
  setup: () => ({
    docsUrl: 'https://code.claude.com/docs/en/setup',
    installCommand:
      process.platform === 'win32'
        ? 'irm https://claude.ai/install.ps1 | iex'
        : 'curl -fsSL https://claude.ai/install.sh | bash',
    updateCommand: 'claude update',
    setupCommand: 'claude',
    setupNote:
      'Install Claude Code and run it in a terminal to sign in. Ramu uses your installed CLI through the Claude Agent SDK; select its executable path if automatic detection does not find it.',
  }),
  latestRelease: npmLatest(() => '@anthropic-ai/claude-code'),
  async signInState(binary, env) {
    const { out } = await runCli(binary, ['auth', 'status'], env)
    try {
      const status = JSON.parse(out)
      const { tier, ...account } =
        status.authMethod === 'api_key' || !status.loggedIn
          ? {}
          : status.email
            ? claudeAccount(env)
            : await claudeAccountSettled(env)
      return status.loggedIn
        ? {
            // An API key login has no person behind it to match across hosts.
            ...account,
            signedIn: true,
            ...(typeof status.authMethod === 'string' ? { detail: status.authMethod } : {}),
            ...(status.authMethod === 'api_key' ? { apiKey: true } : {}),
            ...(typeof status.email === 'string' && status.email ? { email: status.email } : {}),
            ...(typeof status.subscriptionType === 'string' && status.subscriptionType
              ? { plan: claudePlan(status.subscriptionType, tier) }
              : {}),
          }
        : { signedIn: false }
    } catch {
      return { signedIn: false }
    }
  },
  loginArgs: ['auth', 'login'],
  native: {
    advisor: true,
    toolSearch: true,
    blockingQuestions: true,
    backgroundCommands: true,
    // The Agent tool takes a model family, not a full model id.
    subagentModel: (modelId) =>
      /\b(opus|sonnet|haiku)\b/i.exec(modelId.replace(/[-_[\]]/g, ' '))?.[1]?.toLowerCase() ?? null,
  },
  // A local plugin adds the export as `ramu-managed:<skill>` without touching ~/.claude or the project.
  skillsLaunch: (exportDir) => ({ plugins: [exportDir] }),
  updatePlan: selfUpdate(['update']),
})
