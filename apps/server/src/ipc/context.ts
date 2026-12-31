import { dirname, join } from 'node:path'
import { openDesktopToInstall } from '../openDesktop'
import { defaultUserData } from '../config'
import { forgeChoiceOf } from '@ramu/shared/identities'
import { fileURLToPath } from 'node:url'
import { DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
import type { AgentProvider, AppPreferences, FileContext, UsageReading, ModelPreferences } from '@ramu/shared/types'
import { AGENT_PROVIDERS, providerAccountRows, type ProviderConfiguration } from '@ramu/shared/providers/providers'
import { withContext as withFileContext } from '../context'
import { HostFolders } from '../remote/hostFolders'
import { ActivityService } from '../background/activity'
import { ProviderService } from '../providers/providers'
import { KeepAwakeService } from '../background/keepAwake'
import { AttachmentStore } from '../attachments'
import { AppUpdateService, desktopAppOf, startingAppUpdates } from '../background/appUpdates'
import { HostUpdater, isSupervised, npmInstall, npmPackage, runCommand, sourceCheckout } from '../background/hostUpdate'
import { ModelNews } from '../providers/modelNews'
import { CATALOG_REFRESH_MS } from '../agent/catalogService'
import { ModelSignalSource } from '../providers/modelSignals'
import { runtimeVersion } from '../build'
import { configureProviderAccounts } from '../providers/providerBinaries'
import { UsageService } from '../providers/usage'
import { ProviderEnvironmentStore } from '../providers/environmentStore'
import { ProviderApiKeyStore } from '../providers/apiKeyStore'
import { ForgeAccountStore } from '../workspace/forgeAccounts'
import { BitbucketCredentials, configureBitbucketCredentials } from '../workspace/forge/bitbucketCredentials'
import { AzureCredentials, configureAzureCredentials } from '../workspace/forge/azureCredentials'
import { GitlabCredentials, configureGitlabCredentials } from '../workspace/forge/gitlabCredentials'
import { configureForgeAccounts } from '../workspace/forge'
import { hostCloneTransports } from '../remote/cloneCredentials'
import { ACCOUNT_USAGE_INTERVAL_MS, AccountUsage } from '../providers/accountUsage'
import { onAcpPlanChange } from '../providers/acp'
import { codexUsage } from '../providers/codex'
import { antigravityUsage } from '../providers/antigravityUsage'
import type { Workspace } from '../workspace/workspace'
import { channelThreadKey } from '../workspace/channelThreads'
import { KeyedLock } from './keyedLock'
import { FileWatchers } from './watchers'
import { startedThreadRules } from '@ramu/shared/startedThreads'
import { appPreferences } from './preferences'
import { LOGIN_SEEN_KEY } from '../background/signedOutLogins'
import type { HandlerContext, RuntimeHost, Services } from './types'

/** Builds the services and helpers every handler group shares, and wires them into the agent service. */
export function createHandlerContext(host: RuntimeHost, services: Services): HandlerContext {
  const { workspace, agents, memory, learning } = services
  let forgeAccountsRef: ForgeAccountStore | null = null
  const hostFolders = new HostFolders(
    () => workspace.listProjects().flatMap((p) => (p.root ? [p.root] : [])),
    undefined,
    undefined,
    undefined,
    hostCloneTransports(
      {
        get: (key, fallback) => workspace.getAppState(key, fallback),
        set: (key, value) => workspace.setAppState(key, value),
      },
      () => forgeAccountsRef,
    ),
  )
  const activity = new ActivityService((items) => host.send('activity:changed', items))
  configureProviderAccounts(join(host.userData, 'provider-accounts'))
  const environment = new ProviderEnvironmentStore(
    (key, fallback) => workspace.getAppState(key, fallback),
    (key, value) => workspace.setAppState(key, value),
  )
  // Loaded before threads resume; a locked credential store is reported in Settings and retried there.
  void environment.load().catch(() => {})
  // A host built without the agent service (a test of the handlers) has no thread to tell.
  if (agents) agents.takeHeldClaudeTokens = () => environment.takeHeldNotice()
  const apiKeys = new ProviderApiKeyStore(
    (key, fallback) => workspace.getAppState(key, fallback),
    (key, value) => workspace.setAppState(key, value),
  )
  // Like the environment above: a locked credential store is reported where the keys are managed, not at startup.
  void apiKeys.load().catch(() => {})
  const forgeAccounts = new ForgeAccountStore(
    (key, fallback) => workspace.getAppState(key, fallback),
    (key, value) => workspace.setAppState(key, value),
    undefined,
    undefined,
    undefined,
    ({ removedId, disabledId }) => {
      const id = removedId ?? disabledId
      if (id) services.pullRequestWatches?.stopForConnection(id)
      // Another account can see other pull requests.
      services.pullRequestIndex?.announce()
    },
  )
  const identities = services.identities
  if (identities) {
    forgeAccounts.identityChoice = (origin, owner, repo) =>
      owner && repo ? identities.forgeChoice(origin, owner, repo) : null
    // Tokens of GitHub connections put in an identity, by project, for the environment of that project's processes.
    const refreshTokens = async () => {
      const tokens = new Map<string, string>()
      for (const project of identities.projects()) {
        const own = identities.ownAccount(project.projectId, 'forge:github:any')
        const choice = own ? forgeChoiceOf(own) : null
        if (!choice || choice.startsWith('cli')) continue
        const token = await forgeAccounts.tokenFor(choice).catch(() => null)
        if (token) tokens.set(project.projectId, token)
      }
      identities.setForgeTokens(tokens)
    }
    void refreshTokens()
    setInterval(() => void refreshTokens(), 60_000).unref()
  }
  configureForgeAccounts(forgeAccounts)
  forgeAccountsRef = forgeAccounts
  const bitbucket = new BitbucketCredentials(
    (key, fallback) => workspace.getAppState(key, fallback),
    (key, value) => workspace.setAppState(key, value),
  )
  configureBitbucketCredentials(bitbucket)
  const azure = new AzureCredentials(
    (key, fallback) => workspace.getAppState(key, fallback),
    (key, value) => workspace.setAppState(key, value),
  )
  configureAzureCredentials(azure)
  const gitlab = new GitlabCredentials(
    (key, fallback) => workspace.getAppState(key, fallback),
    (key, value) => workspace.setAppState(key, value),
  )
  configureGitlabCredentials(gitlab)
  // A checkout's calls use the account its project's identity may use: a work repository uses the work account.
  if (identities)
    for (const store of [bitbucket, azure, gitlab]) store.forIdentity = (cwd, keys) => identities.forCheckout(cwd, keys)
  const storedPreferences = () => workspace.getAppState<Partial<AppPreferences>>('app-preferences', {})
  // A chat app's thread also has the skills kept to that app.
  const threadTarget = (taskId: string) => {
    // A context before any thread exists has none to name.
    const last = agents?.list(taskId).at(-1)
    return last ? { provider: last.provider, accountId: last.settings.accountId ?? 'default' } : undefined
  }
  const managedSkills = (taskId: string) =>
    learning?.catalog(
      workspace.projectIdOf(taskId),
      workspace.getAppState<{ id?: string } | null>(channelThreadKey(taskId), null)?.id ?? null,
      threadTarget(taskId),
    ) ?? []
  // Memories that match the message ride along with it, so recall does not depend on the agent thinking to search.
  const memoryHint = (ws: Workspace, taskId: string, prompt: string) => {
    try {
      return memory?.relevant(ws.projectIdOf(taskId), prompt, memory.contextOf(taskId)) ?? ''
    } catch {
      return ''
    }
  }
  // A linked thread that lives on another host comes with that host's name, so the agent does not look for it here.
  const linkedThreads = async (prompt: string) =>
    (await services.linkedThreads?.hint(prompt, (id) => workspace.tasksById([id]).length > 0)) ?? ''
  const withContext = async (ws: Workspace, taskId: string, prompt: string, context?: FileContext[]) =>
    withFileContext(
      ws,
      taskId,
      prompt,
      context,
      managedSkills(taskId),
      [memoryHint(ws, taskId, prompt), await linkedThreads(prompt)].filter(Boolean).join('\n'),
    )
  const providers = new ProviderService(
    () => ({ ...DEFAULT_APP_PREFERENCES, ...storedPreferences() }),
    (key, fallback) => workspace.getAppState(key, fallback),
    (key, value) => workspace.setAppState(key, value),
    (statuses) => host.send('providers:updates', statuses),
    activity,
  )
  const awake = new KeepAwakeService(
    () => storedPreferences().keepAwake ?? false,
    process.platform,
    undefined,
    () => (agents?.counts().running ?? 0) > 0,
  )
  const attachmentStore = new AttachmentStore(join(host.userData, 'attachments'))
  const desktopApp = desktopAppOf(process.env, process.execPath, process.platform)
  const updates = new AppUpdateService(
    host.userData,
    runtimeVersion(process.argv[1] ?? ''),
    () => ({ ...DEFAULT_APP_PREFERENCES, ...storedPreferences() }),
    (state) => host.send('updates:changed', state),
    // Until a desktop app reports in, the app this service belongs to is expected to install from
    // its platform's update file, unless a package manager owns it or it is an unpacked Linux ZIP.
    startingAppUpdates(process.platform, desktopApp),
  )
  host.desktopApp?.onInstalled?.((app) => updates.installedApp(app))
  const hostUpdates = new HostUpdater({
    status: async () => updates.status(),
    check: () => updates.check(),
    // Downloading a desktop app this host cannot install only fills its disk.
    download: () =>
      updates.canInstall()
        ? updates.download()
        : Promise.reject(
            new Error('Ramu on this host cannot install updates itself. Install the release from GitHub there.'),
          ),
    desktopAttached: () => host.desktopApp?.attached() === true,
    canInstall: () => updates.canInstall(),
    installKind: () => updates.installKind(),
    installOnDesktop: (version) =>
      host.desktopApp ? host.desktopApp.installUpdate(version) : Promise.reject(new Error('No desktop app here')),
    // A service a packaged app started knows that app (its executable, or its AppImage); opened with this flag it
    // installs what was downloaded. An app a package manager owns, or an unpacked ZIP, installs nothing itself. The
    // restarted app opens the usual data folder, so a service on another one leaves its app alone.
    ...(desktopApp && host.userData === defaultUserData() && startingAppUpdates(process.platform, desktopApp).installs
      ? {
          openDesktopToInstall: (whenIdle) =>
            openDesktopToInstall(desktopApp, ['--install-update', ...(whenIdle ? ['--when-idle'] : [])], host.userData),
        }
      : {}),
    sourceRoot: sourceCheckout(dirname(fileURLToPath(import.meta.url))),
    npmPackage: npmPackage(dirname(fileURLToPath(import.meta.url))),
    npmInstall: npmInstall(dirname(fileURLToPath(import.meta.url))),
    run: runCommand,
    supervised: isSupervised(),
    restartService: () => host.restartService?.(),
  })
  host.desktopApp?.onInstallReport?.((report) => hostUpdates.desktopReported(report))
  host.desktopApp?.whileClosed?.((idle) =>
    updates.autoUpdates() ? hostUpdates.installWhenIdle(idle) : Promise.resolve(true),
  )

  const usage = new UsageService(
    () => workspace.getAppState<UsageReading[]>('usage-limits', []),
    (readings) => workspace.setAppState('usage-limits', readings),
    (readings) => host.send('usage:changed', readings),
    (provider, accountId) => providerAccountRows(loadPreferences().providerBinaries, provider).includes(accountId),
  )
  // Read every enabled login on demand and on a timer, only through each provider's own runtime. Both are read even with
  // one login: their own readings only arrive while they run, and a lone login need not be the default one.
  const accountUsage = new AccountUsage(
    (readings, read) => usage.update(readings, read),
    () => loadPreferences().providerBinaries,
    {
      'claude-code': (account) => (agents ? agents.claudeAccountUsage(account) : Promise.resolve([])),
      codex: (account) => codexUsage(account),
      antigravity: (account) => antigravityUsage(account),
    },
    ['codex', 'claude-code', 'antigravity'],
  )
  const usageConfigurationChanged = () => {
    accountUsage.forgetAll()
    void accountUsage.refresh().catch(() => {})
  }
  const loadPreferences = (): AppPreferences => {
    const saved = storedPreferences()
    return appPreferences.parse({
      ...DEFAULT_APP_PREFERENCES,
      ...saved,
      // Settings saved before Models for started threads keep their Balance across providers choice.
      startedThreads: startedThreadRules(saved),
    })
  }
  const savePreferences = (preferences: AppPreferences, models?: ModelPreferences) => {
    if (workspace.settingsStore) workspace.settingsStore.set(preferences, models)
    else {
      workspace.setAppState('app-preferences', preferences)
      if (models) workspace.setAppState('model-preferences', models)
    }
    if (models) host.send('settings:models', models)
    preferencesChanged(preferences)
  }
  let catalogConfiguration = JSON.stringify(loadPreferences().providerBinaries)
  /** A login removed from Ramu leaves every server's login choice, with its approvals. */
  const dropRemovedLogins = (preferences: AppPreferences) => {
    const known = (provider: AgentProvider) => providerAccountRows(preferences.providerBinaries, provider)
    try {
      services.getMcpConnector?.().keepLogins(known)
    } catch {
      // Unreadable MCP connector configuration is reported in Customize; it must not stop a settings change.
    }
    try {
      services.plugins?.keepLogins(known)
    } catch {
      // Must not stop a settings change.
    }
  }
  const preferencesChanged = (preferences: AppPreferences) => {
    const nextConfiguration = JSON.stringify(preferences.providerBinaries)
    const catalogChanged = nextConfiguration !== catalogConfiguration
    const changedProviders: AgentProvider[] = []
    if (catalogChanged) {
      // A provider whose logins changed now offers what its new login allows, which is not news.
      const before = (JSON.parse(catalogConfiguration) ?? {}) as ProviderConfiguration
      const after = preferences.providerBinaries ?? {}
      for (const provider of AGENT_PROVIDERS)
        if (JSON.stringify(before[provider]) !== JSON.stringify(after[provider])) {
          changedProviders.push(provider)
          agents.modelNews?.accessChanged(provider)
        }
    }
    catalogConfiguration = nextConfiguration
    if (catalogChanged) dropRemovedLogins(preferences)
    host.send('settings:changed', preferences)
    providers.settingsChanged()
    awake.settingsChanged()
    host.send('usage:changed', usage.list())
    updates.settingsChanged()
    services.telemetry?.settingsChanged()
    // Ordinary preference saves must not launch provider discovery for the returned settings snapshot.
    if (catalogChanged) {
      agents.invalidateCatalog(...changedProviders)
      // A login added, removed or switched, or a provider turned on: its gauges are read now, not at the next poll.
      usageConfigurationChanged()
    }
    agents.goalsSettingsChanged()
    memory?.settingsChanged()
    // Raising the agent or heavy-command limit wakes waiting work immediately instead of waiting for the next tick.
    services.commandQueue?.pump()
    services.admission?.pump()
    learning?.settingsChanged()
  }
  // Logins may have been removed from the settings file while the service was off. Without saved logins there is
  // nothing to compare with, and a choice must not be lost to settings that could not be read.
  if (workspace.getAppState<Partial<AppPreferences>>('app-preferences', {}).providerBinaries)
    dropRemovedLogins(loadPreferences())
  workspace.settingsStore?.subscribe(() => {
    preferencesChanged(loadPreferences())
    host.send('settings:models', workspace.settingsStore!.models())
  })

  // Plan usage only arrives while a provider runs, so poll it too; each read is throttled per login.
  const refreshUsage = () => void accountUsage.refresh().catch(() => {})
  setTimeout(refreshUsage, 15_000).unref()
  setInterval(refreshUsage, ACCOUNT_USAGE_INTERVAL_MS).unref()
  // Chores' trash older than 30 days is emptied a few times a day; threads are cleaned up in the cleanup handlers.
  const sweepTrash = () =>
    void Promise.resolve()
      .then(() => workspace.trash.sweep())
      .catch((error: unknown) => console.error('Emptying old chore trash:', error))
  setTimeout(sweepTrash, 30_000).unref()
  setInterval(sweepTrash, 6 * 3_600_000).unref()
  if (agents) {
    agents.usage = usage
    agents.preferences = loadPreferences
    const signals = new ModelSignalSource(
      join(host.userData, 'model-signals.json'),
      () => loadPreferences().modelCatalogLookups !== false,
    )
    agents.modelSignals = () => signals.current()
    agents.modelNews = new ModelNews({
      get: (key, fallback) => workspace.getAppState(key, fallback),
      set: (key, value) => workspace.setAppState(key, value),
    })
    // Keep checking providers while the background service stays up, so newly released models are noticed without a restart.
    setInterval(() => void agents.catalog(true).catch(() => {}), CATALOG_REFRESH_MS).unref()
    // Which logins run on an API key is read with their usage, so a fallback decides on current sign-ins.
    agents.refreshAccountUsage = (provider) =>
      Promise.all([accountUsage.refresh(provider), providers.accountLogins().catch(() => undefined)]).then(() => {})
    agents.apiKeyLogins = () => providers.apiKeyLogins()
    agents.signedOutLogins = () => providers.signedOutLogins()
    agents.signedInLogins = () => providers.signedInLogins()
    agents.accountLogins = () => providers.accountLogins()
    // An upgrade or downgrade changes which models a login offers and how its usage is counted: read both again now.
    const planChanged = (provider: AgentProvider, accountId: string) => {
      agents.modelNews?.accessChanged(provider)
      agents.invalidateCatalog(provider)
      accountUsage.forget(provider, accountId)
      void accountUsage.refresh(provider).catch(() => {})
    }
    providers.onPlanChange = planChanged
    // Another account behind a login reads its plan, models and usage afresh, and every device names it again.
    providers.onLoginChange = (provider, accountId) => {
      // Threads that stopped on this login before now no longer say that it needs signing in.
      workspace.setAppState(LOGIN_SEEN_KEY, {
        ...workspace.getAppState<Record<string, number>>(LOGIN_SEEN_KEY, {}),
        [`${provider}:${accountId}`]: Date.now(),
      })
      planChanged(provider, accountId)
      host.send('logins:changed', {})
    }
    onAcpPlanChange(planChanged)
    agents.onContext = (sessionId, context) => host.send('context:changed', { sessionId, context })
  }

  return {
    ...services,
    host,
    lock: new KeyedLock(),
    watchers: new FileWatchers((channel, payload) => host.send(channel, payload)),
    hostFolders,
    activity,
    providers,
    awake,
    attachmentStore,
    updates,
    hostUpdates,
    usage,
    accountUsage,
    usageConfigurationChanged,
    environment,
    apiKeys,
    forgeAccounts,
    bitbucket,
    azure,
    gitlab,
    loadPreferences,
    savePreferences,
    storedPreferences,
    managedSkills,
    withContext,
    cwdOf: (taskId, repoId) => workspace.getBinding(taskId, repoId).cwd,
    gitCwdOf: (taskId, repoId) => {
      const binding = workspace.getBinding(taskId, repoId)
      if (binding.folderOnly) throw new Error('Thread files are not a Git repository')
      return binding.cwd
    },
  }
}
