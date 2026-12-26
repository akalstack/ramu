import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { X } from '@/icons'
import { serverAddress, RECOMMENDED_MCP_SERVERS } from '@ramu/shared/mcpCatalog'
import {
  CATEGORY_LABEL,
  PLUGIN_CATEGORIES,
  type InstalledPlugin,
  type PluginCategory,
  type PluginListing,
} from '@ramu/shared/plugins'
import { installAsk, PluginReviews, type ReviewAsk } from '@ramu/shared/pluginReviews'
import { pluginUseOf, pluginUseSummary } from '@ramu/shared/pluginUse'
import { claudeCodeRows, type ClaudeCodePlugins } from '@ramu/shared/claudeCodePlugins'
import {
  claudeCodePluginRemoval,
  claudeCodeWithout,
  listingsWithout,
  pluginRemoval,
  type PluginRemoval,
} from '@ramu/shared/pluginRemoval'
import type { ConnectorListing, InstalledConnector } from '@ramu/shared/builtInConnectors'
import type { DirectorySkill, ManagedSkill, Project } from '@ramu/shared/types'
import { LoadingLine } from '@/components/loading-line'
import { Button } from '@/components/desktop-button'
import { Badge } from '@/components/ui/badge'
import { ChipMenu } from '@/components/chip-menu'
import { ClearFilters, RefreshButton, ToolbarFilter } from '@/components/page-header'
import { ChoiceChip, ChoiceChips } from '@/components/choice-group'
import { useHost, useHostConnection } from '../workspace/HostProvider'
import { useHostPreferences } from '../connectors/hostLogins'
import { useHostRuntime } from '../workspace/workspace'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { ExtensionGrid, ExtensionItem, Quiet, SectionTitle, ToolSettingsHeader } from '../connectors/parts'
import {
  addConnector,
  addRecommendedServer,
  openToolSettings,
  reviewSkillInstall,
  type ToolSettingsSection,
} from '../connectors/openToolSettings'
import {
  BROWSE_KIND_LABEL,
  BROWSE_KINDS,
  browseCounts,
  browseItems,
  filterBrowse,
  type BrowseItem,
  type BrowseKind,
} from '@ramu/shared/browseCatalog'
import { PluginDetail } from './PluginDetail'
import { PluginReviewDialog } from './PluginReviewDialog'
import { shownOrigin } from '@ramu/shared/pluginOrigin'
import { TrustBadge } from './TrustBadge'
import { ClaudeCodeGroup } from './ClaudeCodeGroup'
import { PluginRemoveDialog, pluginRowMenu } from './PluginRemoveDialog'
import { onHostChanges } from '../workspace/hostChanges'

type Suggestion = PluginListing & { file: string; projectId: string; projectName: string }

/**
 * Customize → Browse: one catalogue of what agents can be given (plugins, connectors, MCP servers and skills) with one
 * search, kinds and categories. Plugins install here through their permission screen; the rest open their own section's
 * add flow, so each thing is added the one way it always is.
 */
export function BrowseSection({
  plugin: asked,
  onTaken,
  onOpen,
}: {
  /** A plugin a link asked for: its details when installed, else its permission screen. */
  plugin: string | null
  /** Called once `plugin` is answered, so closing what it opened is final. */
  onTaken: () => void
  onOpen: (section: ToolSettingsSection) => void
}) {
  useLanguage()
  const { invoke } = useHost()
  const { offline } = useHostConnection()
  const { on } = useHostRuntime()
  const config = useHostPreferences().providerBinaries
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<BrowseKind>('all')
  const [category, setCategory] = useState<PluginCategory | 'all'>('all')
  const [listings, setListings] = useState<PluginListing[] | null>(null)
  const [installed, setInstalled] = useState<InstalledPlugin[]>([])
  const [connectors, setConnectors] = useState<ConnectorListing[]>([])
  const [addedConnectors, setAddedConnectors] = useState<InstalledConnector[]>([])
  const [servers, setServers] = useState<Map<string, string>>(new Map())
  const [skills, setSkills] = useState<DirectorySkill[]>([])
  const [ownSkills, setOwnSkills] = useState<ManagedSkill[]>([])
  const [projects, setProjects] = useState<Project[]>([])
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [review, setReview] = useState<ReviewAsk | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [removing, setRemoving] = useState<PluginRemoval | null>(null)
  /** Claude Code's own plugins; undefined until they are read, null where there are none to read. */
  const [claude, setClaude] = useState<ClaudeCodePlugins | null | undefined>(undefined)
  const reviews = useMemo(
    () =>
      new PluginReviews({
        read: (ask) => invoke(ask.method, ask.target),
        drop: (id) => void invoke('plugins.cancel', id).catch(() => {}),
      }),
    [invoke],
  )
  useEffect(() => () => reviews.clear(), [reviews])
  const fail = (reason: unknown) => setError(errorText(reason))
  const load = useCallback(
    (fresh = false) => {
      void invoke('plugins.listings', fresh).then(setListings, (reason) => {
        setListings([])
        setError(errorText(reason))
      })
      void invoke('plugins.installed').then(setInstalled, () => {})
      void invoke('claudePlugins.list').then(
        (state) => setClaude(state.available ? state : null),
        () => setClaude(null),
      )
      void invoke('connectors.available').then(setConnectors, () => {})
      void invoke('connectors.list').then(setAddedConnectors, () => {})
      void invoke('mcpConnectors.status').then(
        (status) =>
          setServers(
            new Map(
              status.connections.flatMap((entry) =>
                entry.connection.transport.type === 'http'
                  ? [[serverAddress(entry.connection.transport.url), entry.connection.id] as const]
                  : [],
              ),
            ),
          ),
        () => {},
      )
      void invoke('learning.get').then(
        (snapshot) => setOwnSkills(snapshot.skills),
        () => {},
      )
    },
    [invoke],
  )
  useEffect(() => {
    load()
    void invoke('skills.popular').then(setSkills, () => {})
    void invoke('projects.list').then(
      async (list) => {
        setProjects(list)
        // Offered once per project and plugin: the host remembers each dismissal and each offer it made.
        const found = await Promise.all(
          list.slice(0, 12).map((project) =>
            invoke('plugins.suggestions', project.id).then(
              (entries) => entries.map((entry) => ({ ...entry, projectId: project.id, projectName: project.name })),
              () => [] as Suggestion[],
            ),
          ),
        )
        setSuggestions(found.flat())
      },
      () => {},
    )
    const offs = [on('connectors:changed', () => load()), onHostChanges(on, [], load)]
    return () => offs.forEach((off) => off())
  }, [invoke, load, on])
  const items = useMemo(
    () =>
      browseItems({
        plugins: listings ?? [],
        connectors,
        installedConnectors: addedConnectors,
        servers: RECOMMENDED_MCP_SERVERS,
        serverAddresses: new Map(
          RECOMMENDED_MCP_SERVERS.flatMap((server) => {
            const id = servers.get(serverAddress(server.url))
            return id ? [[server.url, id] as const] : []
          }),
        ),
        skills,
        installedSkills: new Map(ownSkills.map((skill) => [skill.name, skill.id])),
      }),
    [listings, connectors, addedConnectors, servers, skills, ownSkills],
  )
  const shown = filterBrowse(items, { query, kind, category })
  const counts = browseCounts(items, { query, category })
  const names = useMemo(() => listings?.map((entry) => entry.name) ?? null, [listings])
  const askFor = (name: string) =>
    installAsk(
      name,
      listings?.find((entry) => entry.name === name),
    )
  const startInstall = (name: string) => setReview(askFor(name))
  const answered = useRef<string | null>(null)
  useEffect(() => {
    // Forgotten once answered, so asking for the same plugin again opens it again.
    if (!asked) answered.current = null
    if (!asked || listings === null || answered.current === asked) return
    answered.current = asked
    const have = installed.find((entry) => entry.name === asked)
    if (have) setOpenId(have.id)
    else startInstall(asked)
    onTaken()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- answers each link once, after the lists are read
  }, [asked, listings, installed])
  const openItem = (item: BrowseItem) => {
    if (item.kind === 'plugin') {
      const have = installed.find((entry) => entry.name === item.name)
      if (have) setOpenId(have.id)
      else if (!item.refusal) startInstall(item.name)
      return
    }
    if (item.kind === 'connector') {
      if (item.openId) openToolSettings('connectors', item.openId)
      else addConnector(item.name)
    } else if (item.kind === 'mcp') {
      if (item.openId) openToolSettings('mcp', item.openId)
      else addRecommendedServer(item.name)
    } else if (item.openId) openToolSettings('skills', item.openId)
    else if (item.source) reviewSkillInstall(item.source.repo, item.source.skill)
    onOpen(item.kind === 'skill' ? 'skills' : item.kind === 'mcp' ? 'mcp' : 'connectors')
  }
  const dismiss = (entry: Suggestion) => {
    setSuggestions((list) => list.filter((other) => other !== entry))
    void invoke('plugins.dismissSuggestion', entry.projectId, entry.name).catch(() => {})
  }
  const openPlugin = installed.find((entry) => entry.id === openId) ?? null
  const claudeRows = claude ? claudeCodeRows(claude, names) : null
  // A Claude Code plugin added for other providers is managed from the Claude Code group, not listed twice. One that
  // group does not show, because Claude Code lost it or signed out, is managed here.
  const mine = installed.filter(
    (entry) =>
      !entry.claudeCodeId ||
      (claude !== undefined && !claudeRows?.installed.some((plugin) => plugin.id === entry.claudeCodeId)),
  )
  // A search answers from the catalogue, so only what the catalogue no longer lists is added to its results.
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const mineShown = query
    ? mine.filter(
        (entry) =>
          !names?.includes(entry.name) &&
          words.every((word) => `${entry.name} ${entry.description}`.toLowerCase().includes(word)),
      )
    : mine
  /** What Claude Code has under a name only Ramu's own entry shows. */
  const claudeBehind = (name: string) => claudeRows?.behind.find((plugin) => plugin.name === name)
  /** A Claude Code plugin behind a copy goes with it, since nothing else here can remove it. */
  const removalOf = (plugin: InstalledPlugin) => {
    const behind = claudeRows?.behind.find((entry) => entry.id === plugin.claudeCodeId)
    return (behind && claudeCodePluginRemoval(behind, plugin)) ?? pluginRemoval(plugin)
  }
  const installedMenu = (plugin: InstalledPlugin) =>
    pluginRowMenu(
      plugin.name,
      () => setOpenId(plugin.id),
      () => setRemoving(removalOf(plugin)),
    )
  /** Opening a plugin the host refuses to install would show nothing, so it is not offered. */
  const opens = (item: BrowseItem) =>
    item.kind !== 'plugin' || !item.refusal || installed.some((entry) => entry.name === item.name)
  const catalogueMenu = (item: BrowseItem) => {
    if (item.kind !== 'plugin') return undefined
    const have = installed.find((entry) => entry.name === item.name)
    if (have) return installedMenu(have)
    const behind = claudeBehind(item.name)
    const removal = behind && claudeCodePluginRemoval(behind, null)
    return removal
      ? pluginRowMenu(item.name, opens(item) ? () => openItem(item) : undefined, () => setRemoving(removal))
      : undefined
  }
  const removed = (done: PluginRemoval) => {
    setInstalled((list) =>
      list.filter((entry) => entry.id !== done.target && (!entry.claudeCodeId || entry.claudeCodeId !== done.target)),
    )
    if (done.method === 'plugins.uninstall' || done.ramu.length) setListings((list) => listingsWithout(list, done.name))
    if (done.claudeCode) setClaude((state) => state && claudeCodeWithout(state, done))
    setRemoving(null)
    setOpenId(null)
    load()
  }
  const kindLabel = (item: BrowseItem) =>
    item.kind === 'plugin'
      ? t('Plugin')
      : item.kind === 'connector'
        ? t('Connector')
        : item.kind === 'mcp'
          ? t('MCP server')
          : t('Skill')
  return (
    <div className="flex flex-col">
      <ToolSettingsHeader
        title={t('Browse')}
        description={t(
          'Plugins, connectors, MCP servers and skills in one place. Install once and choose where each applies.',
        )}
        query={query}
        onQuery={setQuery}
        placeholder={t('Search plugins, connectors, servers and skills')}
        actions={
          <>
            <ToolbarFilter
              chosen={category !== 'all'}
              clearLabel={t('Clear {0} filter', { '0': t('Category') })}
              onClear={() => setCategory('all')}
            >
              <ChipMenu
                label={t('Category')}
                value={category}
                options={[
                  { value: 'all', label: t('Every category') },
                  ...PLUGIN_CATEGORIES.map((value) => ({ value, label: t(CATEGORY_LABEL[value]) })),
                ]}
                onChange={(value) => setCategory(value as PluginCategory | 'all')}
              />
            </ToolbarFilter>
            <ClearFilters
              count={[!!query.trim(), category !== 'all'].filter(Boolean).length}
              onClear={() => {
                setQuery('')
                setCategory('all')
              }}
            />
            <RefreshButton
              label={t('Check for updates')}
              busy={busy === 'refresh'}
              disabled={busy !== null}
              onClick={() => {
                setBusy('refresh')
                load(true)
                invoke('plugins.checkUpdates').then(
                  (list) => {
                    setInstalled(list)
                    setBusy(null)
                  },
                  (reason) => {
                    setBusy(null)
                    fail(reason)
                  },
                )
              }}
            />
          </>
        }
      />
      <ChoiceChips
        size="sm"
        aria-label={t('Kind')}
        value={[kind]}
        onValueChange={(values) => values[0] && setKind(values[0] as BrowseKind)}
      >
        {BROWSE_KINDS.map((value) => (
          <ChoiceChip key={value} value={value}>
            {t(BROWSE_KIND_LABEL[value])}
            {/* Not counted until the catalogue is read, rather than shown as none. */}
            {(listings !== null || (value !== 'all' && value !== 'plugin')) && (
              <span className="ml-1 text-muted-foreground tabular-nums">{counts[value]}</span>
            )}
          </ChoiceChip>
        ))}
      </ChoiceChips>
      {offline ? (
        <Quiet>{t('Reconnect to use these controls.')}</Quiet>
      ) : (
        <>
          {error && (
            <div className="flex items-center justify-between gap-2 px-2 py-2" role="alert">
              <span className="min-w-0 text-caption break-words text-bad">{error}</span>
              <Button
                size="xs"
                variant="secondary"
                onClick={() => {
                  setError(null)
                  setListings(null)
                  load(true)
                }}
              >
                {t('Try again')}
              </Button>
            </div>
          )}
          {suggestions.length > 0 && !query && (
            <>
              <SectionTitle title={t('Suggested for your repositories')} />
              <ExtensionGrid label={t('Suggested for your repositories')}>
                {suggestions.map((entry) => (
                  <ExtensionItem
                    key={`${entry.projectId}:${entry.name}`}
                    name={entry.name}
                    subtitle={t('{project} has {file}', { project: entry.projectName, file: entry.file })}
                    badge={<TrustBadge trust={entry.trust} />}
                    onOpen={() => startInstall(entry.name)}
                    onAhead={() => reviews.ahead(askFor(entry.name))}
                    action={
                      <>
                        <Button size="sm" variant="secondary" onClick={() => startInstall(entry.name)}>
                          {t('Review')}
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={t('Dismiss {name}', { name: entry.name })}
                          title={t('Dismiss')}
                          onClick={() => dismiss(entry)}
                        >
                          <X size={13} aria-hidden />
                        </Button>
                      </>
                    }
                  />
                ))}
              </ExtensionGrid>
            </>
          )}
          {mineShown.length > 0 && kind !== 'connector' && kind !== 'mcp' && kind !== 'skill' && (
            <>
              <SectionTitle title={t('Installed plugins')} count={mineShown.length} />
              <ExtensionGrid label={t('Installed plugins')}>
                {mineShown.map((entry) => (
                  <ExtensionItem
                    key={entry.id}
                    name={entry.name}
                    subtitle={pluginUseSummary(pluginUseOf(entry), config, projects, t)}
                    muted={!entry.enabled}
                    selected={entry.id === openId}
                    badge={
                      <span className="flex items-center gap-1.5">
                        {entry.update && <Badge variant="secondary">{t('Update')}</Badge>}
                        {!entry.enabled && <Badge variant="outline">{t('Off')}</Badge>}
                        <TrustBadge trust={entry.trust} origin={shownOrigin(entry.origin, entry.claudeCodeId)} />
                      </span>
                    }
                    onOpen={() => setOpenId(entry.id)}
                    menu={installedMenu(entry)}
                  />
                ))}
              </ExtensionGrid>
            </>
          )}
          {claude && kind !== 'connector' && kind !== 'mcp' && kind !== 'skill' && (
            <ClaudeCodeGroup
              state={claude}
              copies={installed}
              query={query}
              ramu={names}
              projects={projects}
              reviews={reviews}
              removing={!!removing}
              onRemove={setRemoving}
              load={load}
            />
          )}
          <SectionTitle title={query ? t('Results') : t('Catalogue')} count={shown.length} />
          {listings === null ? (
            <LoadingLine label={t('Loading the catalogue…')} />
          ) : shown.length === 0 ? (
            <Quiet>{query ? t('Nothing matches.') : t('Nothing in this category yet.')}</Quiet>
          ) : (
            <ExtensionGrid label={t('Catalogue')}>
              {shown.map((item) => (
                <ExtensionItem
                  key={item.key}
                  name={item.name}
                  // A plugin's name reads as words, as its suggestion and details show it.
                  title={item.kind === 'plugin' ? undefined : item.title}
                  subtitle={item.refusal ?? item.description}
                  muted={!!item.refusal}
                  badge={
                    <span className="flex items-center gap-1.5">
                      <span className="text-caption text-muted-foreground">{kindLabel(item)}</span>
                      {item.trust && <TrustBadge trust={item.trust} />}
                    </span>
                  }
                  onOpen={opens(item) ? () => openItem(item) : undefined}
                  menu={catalogueMenu(item)}
                  onAhead={
                    item.kind === 'plugin' && !item.installed && !item.refusal
                      ? () => reviews.ahead(askFor(item.name))
                      : undefined
                  }
                  action={
                    item.installed ? (
                      <Badge variant="outline">{t('Installed')}</Badge>
                    ) : item.refusal ? undefined : (
                      <Button
                        size="sm"
                        variant="secondary"
                        aria-label={t('Install {name}', { name: item.title })}
                        onClick={() => openItem(item)}
                      >
                        {item.kind === 'connector' ? t('Sign in') : item.kind === 'mcp' ? t('Add') : t('Install')}
                      </Button>
                    )
                  }
                />
              ))}
            </ExtensionGrid>
          )}
          {review && (
            <PluginReviewDialog
              key={review.key}
              ask={review}
              reviews={reviews}
              projects={projects}
              onCancel={() => setReview(null)}
              onDone={(plugin) => {
                setReview(null)
                if (plugin) setSuggestions((list) => list.filter((entry) => entry.name !== plugin.name))
                load()
                if (plugin) setOpenId(plugin.id)
              }}
            />
          )}
          {removing && (
            <PluginRemoveDialog
              removal={removing}
              onDone={() => removed(removing)}
              onCancel={() => setRemoving(null)}
            />
          )}
          {openPlugin && !review && !removing && (
            <PluginDetail
              plugin={openPlugin}
              projects={projects}
              reviews={reviews}
              onReview={setReview}
              onClose={() => setOpenId(null)}
              onRemove={() => setRemoving(removalOf(openPlugin))}
              onChanged={load}
            />
          )}
        </>
      )}
    </div>
  )
}
