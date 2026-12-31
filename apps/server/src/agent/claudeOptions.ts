import { SYSTEM_PROMPT_DYNAMIC_BOUNDARY, type CanUseTool, type Options } from '@anthropic-ai/claude-agent-sdk'
import type { AgentSessionInfo, AppPreferences, McpConnection } from '@ramu/shared/types'
import { ACCOUNT_PRIVACY_PREAMBLE } from './agentInstructions'
import { askerGuidance, ASKER_TOOLS, REPOSITORY_SERVER } from './askerLimit'
import { HELPER_PROMPT, helperPromptTail } from './guidance'
import { claudeMcpServers, claudeMcpEnvironment } from '../providers/claudeMcp'
import { providerAdapter } from '../providers/adapters'
import { providerEnvironment } from '../providers/providerBinaries'
import { baseMode } from './settings'
import { sharedSessionServers } from './projectSetup'
import { EXTERNAL_MCP_SERVER } from '../connectors/mcp/sessionTools'

/** Servers shared through Agent setup that this Claude account does not already load from its own configuration. */
function claudeSharedServers(
  s: { cwd: string; additionalDirs: string[]; covers: string[] },
  configDirs: string[] = [],
  env: NodeJS.ProcessEnv,
  projectId?: string,
): NonNullable<Options['mcpServers']> {
  const dirs = [...new Set([s.cwd, ...s.additionalDirs, ...s.covers, ...configDirs])]
  return Object.fromEntries(
    sharedSessionServers(dirs, 'claude-code', env, { projectId }).map((server) => [
      server.name,
      server.transport.type === 'http'
        ? { type: 'http' as const, url: server.transport.url, headers: server.headers }
        : { command: server.transport.command, args: server.transport.args, env: server.env },
    ]),
  )
}

/**
 * A helper's system prompt as blocks: the fixed opening, the boundary that ends what Claude may cache across sessions,
 * then what varies. A warm spare is started with the first two and gets the rest when it is claimed.
 */
export function helperSystemPrompt(instructions: string): string[] {
  const tail = helperPromptTail(instructions)
  return [HELPER_PROMPT, SYSTEM_PROMPT_DYNAMIC_BOUNDARY, ...(tail ? [tail] : [])]
}

/**
 * Claude options for a one-off answer with no chat behind it (a title, a branch name, a commit message, a suggested next
 * message, memory upkeep). Each used to load the person's hooks, plugins, MCP servers and claude.ai connectors, and left a
 * transcript in the login's `projects` folder: thousands of files nobody resumes. Claude Code's safe mode leaves those
 * customizations out while its sign-in, keychain and `CLAUDE_CONFIG_DIR` still apply, unlike `--bare`, which reads only
 * an API key. The settings and strict MCP list keep the same promise on a Claude Code that predates safe mode.
 */
export function claudeOneOffOptions({
  cwd,
  accountId,
  abort,
  model,
  effort,
}: {
  cwd: string
  accountId: string
  abort: AbortController
  model?: string
  effort?: string | null
}): Options {
  return {
    cwd,
    // What this writes is saved or published (memories, titles, commit messages), and Claude Code adds the login's email.
    systemPrompt: ACCOUNT_PRIVACY_PREAMBLE,
    tools: [],
    maxTurns: 1,
    abortController: abort,
    permissionMode: 'default',
    persistSession: false,
    mcpServers: {},
    strictMcpConfig: true,
    settings: {
      // Claude Code's own advisor from the user's settings is never consulted for this.
      advisorModel: '',
      disableAllHooks: true,
      disableClaudeAiConnectors: true,
      autoMemoryEnabled: false,
    },
    canUseTool: async () => ({ behavior: 'deny', message: 'A one-off answer cannot use tools' }),
    env: {
      // The chosen login, so moving to another login at a limit really runs there.
      ...providerEnvironment('claude-code', undefined, accountId, cwd),
      CLAUDE_CODE_SAFE_MODE: '1',
      ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
      CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1',
    },
    ...(model ? { model } : {}),
    ...(effort ? { effort: effort as Options['effort'] } : {}),
  }
}

/** What building a chat's Claude options needs from the service. */
export interface ClaudeLaunch {
  session: AgentSessionInfo
  connection: McpConnection | undefined
  /** Claude Code's `advisorModel`: a model, '' to turn its advisor off for Ramu's, or undefined for the user's setting. */
  advisorModel: string | undefined
  abort: AbortController
  canUseTool: CanUseTool
  resume: string | null
  /** Resume `resume` as a new session cut at this message, leaving the original session as it was. */
  forkAt?: string
  preferences: (() => AppPreferences) | undefined
  /** Sub-agent hooks, set for main chats only. */
  hooks: Options['hooks'] | undefined
  /**
   * Keep the prompt cache for an hour instead of five minutes: for a thread that starts threads,
   * whose next turn comes when their reports arrive, long after a five-minute cache has gone and must be written again.
   */
  longCache?: boolean
}

/**
 * The SDK options for a thread that answers a **Can ask** sender: the tools of `askerLimit.ts` and the MCP servers and
 * repositories the owner picked for them, and nothing of the owner's setup (settings, instruction files, plugins, skills, connectors).
 */
export function claudeAskerOptions({
  session: s,
  connection,
  abort,
  canUseTool,
  resume,
  preferences,
  hooks,
  folder,
}: Pick<ClaudeLaunch, 'session' | 'connection' | 'abort' | 'canUseTool' | 'resume' | 'preferences' | 'hooks'> & {
  /** The only folder it may write in. */
  folder: string | null
}): Options {
  const env = providerEnvironment(
    'claude-code',
    preferences?.().providerBinaries,
    s.settings.accountId ?? 'default',
    s.cwd,
  )
  return {
    cwd: s.cwd,
    systemPrompt: askerGuidance(folder, !!connection?.repositoriesUrl),
    tools: folder ? ASKER_TOOLS : ASKER_TOOLS.filter((tool) => tool !== 'Write'),
    settingSources: [],
    strictMcpConfig: true,
    mcpServers: Object.fromEntries(
      [
        [EXTERNAL_MCP_SERVER, connection?.externalUrl] as const,
        [REPOSITORY_SERVER, connection?.repositoriesUrl] as const,
      ].flatMap(([name, url]) =>
        url ? [[name, { type: 'http' as const, url, headers: { Authorization: `Bearer ${connection!.token}` } }]] : [],
      ),
    ),
    settings: {
      showThinkingSummaries: true,
      fastMode: s.settings.serviceTier === 'fast',
      advisorModel: '',
      disableClaudeAiConnectors: true,
      autoMemoryEnabled: false,
    },
    abortController: abort,
    canUseTool,
    permissionMode: 'default',
    ...(s.settings.model ? { model: s.settings.model } : {}),
    ...(s.settings.effort
      ? {
          effort: s.settings.effort as Options['effort'],
          thinking: { type: 'adaptive' as const, display: 'summarized' as const },
        }
      : {}),
    ...(resume ? { resume } : {}),
    env: {
      ...claudeMcpEnvironment(env),
      // Its few tools are listed at once, since the tool that finds the others is not among them.
      ENABLE_TOOL_SEARCH: 'false',
      ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
      CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1',
      // Claude Code reads a file named with @ in a message before any tool call; here it stays text.
      CLAUDE_CODE_DISABLE_ATTACHMENTS: '1',
    },
    ...(hooks ? { hooks } : {}),
    includePartialMessages: true,
  }
}

/** The SDK options for a chat's long-lived Claude query, always rooted in the session's binding cwd. */
export function claudeLaunchOptions({
  session: s,
  connection,
  advisorModel,
  abort,
  canUseTool,
  resume,
  forkAt,
  preferences,
  hooks,
  longCache,
}: ClaudeLaunch): Options {
  const env = providerEnvironment(
    'claude-code',
    preferences?.().providerBinaries,
    s.settings.accountId ?? 'default',
    s.cwd,
  )
  if (longCache) env.ENABLE_PROMPT_CACHING_1H = '1'
  const plugins = connection?.skillsDir
    ? (providerAdapter('claude-code').skillsLaunch?.(connection.skillsDir).plugins ?? [])
    : []
  const ramu: NonNullable<Options['mcpServers']> = connection
    ? {
        ramu: {
          type: 'http' as const,
          url: connection.url,
          headers: { Authorization: `Bearer ${connection.token}` },
        },
      }
    : {}
  return {
    cwd: s.cwd,
    ...(connection?.helper
      ? {
          // A short prompt of its own, cached across helpers up to the boundary; only Ramu's server, whatever the
          // user, project or plugins configure.
          systemPrompt: helperSystemPrompt(connection.instructions ?? HELPER_PROMPT),
          mcpServers: ramu,
          strictMcpConfig: true,
        }
      : connection
        ? {
            systemPrompt: {
              type: 'preset' as const,
              preset: 'claude_code' as const,
              append: connection.instructions!,
            },
          }
        : {}),
    ...(connection && !connection.helper
      ? {
          mcpServers: {
            ...(claudeMcpServers(s, connection.mcpConfigDirs, env) as NonNullable<Options['mcpServers']>),
            ...claudeSharedServers(s, connection.mcpConfigDirs, env, connection.sharingProjectId),
            ...(connection.externalUrl
              ? {
                  [EXTERNAL_MCP_SERVER]: {
                    type: 'http' as const,
                    url: connection.externalUrl,
                    headers: { Authorization: `Bearer ${connection.token}` },
                  },
                }
              : {}),
            ...ramu,
          },
        }
      : {}),
    settingSources: ['user', 'project', 'local'],
    ...(plugins.length ? { plugins: plugins.map((path) => ({ type: 'local' as const, path })) } : {}),
    // Overrides the user's settings. Newer Claude models omit thinking text unless summaries are requested, which
    // would leave the chat's thinking rows empty. `advisorModel` is Claude Code's own advisor on the configured model,
    // or off while Ramu's runs. Empty attribution keeps Claude Code's co-author trailer and footer out of commits
    // and pull requests.
    settings: {
      showThinkingSummaries: true,
      // The thread's own speed, so a fast mode saved in Claude Code's settings never decides it.
      fastMode: s.settings.serviceTier === 'fast',
      ...(advisorModel !== undefined ? { advisorModel } : {}),
      ...(preferences?.().removeAgentCredits !== false
        ? { attribution: { commit: '', pr: '', sessionUrl: false } }
        : {}),
      // With Ramu's memory on, Claude's own auto memory would tell the agent to keep notes in a folder only this login
      // reads, beside Ramu's instructions to save them where every provider and thread finds them.
      ...(connection && preferences?.().memory?.enabled !== false ? { autoMemoryEnabled: false } : {}),
    },
    ...(s.additionalDirs.length ? { additionalDirectories: s.additionalDirs } : {}),
    abortController: abort,
    canUseTool,
    permissionMode: baseMode(s.settings),
    // Ramu's ask_user serves every question, so the model has no second tool to pick for the same job.
    ...(connection?.replaceQuestions ? { disallowedTools: ['AskUserQuestion'] } : {}),
    ...(s.settings.access === 'full' ? { allowDangerouslySkipPermissions: true } : {}),
    ...(s.settings.model ? { model: s.settings.model } : {}),
    ...(s.settings.effort ? { effort: s.settings.effort as Options['effort'] } : {}),
    // Models with effort levels think adaptively but omit the text unless summaries are requested on the request itself;
    // the setting above does not reach headless sessions, which left Claude chats without thinking rows.
    ...(s.settings.effort ? { thinking: { type: 'adaptive' as const, display: 'summarized' as const } } : {}),
    ...(resume ? { resume } : {}),
    ...(resume && forkAt ? { forkSession: true, resumeSessionAt: forkAt } : {}),
    env: connection ? claudeMcpEnvironment(env) : env,
    ...(hooks ? { hooks } : {}),
    // Sub-agents get their own transcript and progress line in the chat.
    forwardSubagentText: true,
    // A one-line "what it is doing" for each sub-agent's row; the last tool name alone ("Bash") says too little.
    agentProgressSummaries: true,
    includePartialMessages: true,
  }
}
