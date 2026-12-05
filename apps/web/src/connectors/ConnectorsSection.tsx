import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, ChevronDown, RefreshCw, Server, Share2 } from '@/icons'
import {
  BUILT_IN_CONNECTOR_INDEX,
  CLAUDE_CONNECTOR_INDEX,
  isBuiltInConnector,
  DEFAULT_CONNECTOR_INDEX,
  listingMatches,
  type InstalledConnector,
  type ConnectorListing,
  type ConnectorReview,
  type ConnectorScope,
} from '@ramu/shared/connectors'
import type { PortableConnector, WaitingTool } from '@ramu/shared/toolSync'
import type { AgentProvider, Project } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Switch } from '@/components/ui/switch'
import { Input } from '@/components/ui/input'
import { Dialog, Menu } from '../Menu'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime } from '../workspace/workspace'
import { AccountSignIn, Credential, startAccountSignIn } from '../settings/Connectors'
import { takePendingConnectorSource } from '../settings/connectorLinks'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { ToolSettingsHeader, displayName, ExtensionGrid, ExtensionItem, Quiet, SectionTitle } from './parts'
import { ConnectorHeading, ConnectorParts, ConnectorSource } from './ConnectorParts'
import { openToolSettings } from './openToolSettings'
import { AvailableOn, mcpLogins, RemoveElsewhere, useRemoveElsewhere, useToolSync, WaitingTools } from './toolSync'
import { useAppSettings } from '../settings/AppSettings'
import { SafetyCheck } from './SafetyCheck'
import { EVERY_USE, UseFor, type UseChoice } from './UseFor'

/** A connector's scope as the place `UseFor` shows: '' for every project, `identity:<id>`, or a project id. */
const placeOf = (scope: ConnectorScope) =>
  scope.kind === 'all' ? '' : scope.kind === 'identity' ? `identity:${scope.identityId}` : scope.projectId
const scopeOf = (place: string): ConnectorScope =>
  place.startsWith('identity:')
    ? { kind: 'identity', identityId: place.slice(9) }
    : place
      ? { kind: 'project', projectId: place }
      : { kind: 'all' }

const matches = (connector: InstalledConnector, query: string) =>
  !query.trim() ||
  query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => `${connector.name} ${connector.contents.description}`.toLowerCase().includes(word))

/** What the other connector of a pair adds, by which side it is on. */
const companionText = (companion: { index: string }) =>
  companion.index === DEFAULT_CONNECTOR_INDEX
    ? t('Ramu’s connector for it: runs its CLI with your saved sign-in, or reads its data into dashboards.')
    : t('The service’s own connector: its skills teach agents the service in full, often with its MCP server.')

/** Cards Claude's directory shows before Show all. */
const CLAUDE_PAGE = 24

/** An index by the name people know it by. */
const indexLabel = (entry: { index: string; indexName: string }) =>
  entry.index === CLAUDE_CONNECTOR_INDEX
    ? t('Claude plugins')
    : entry.indexName === 'ramu-plugins'
      ? 'Ramu'
      : entry.indexName

/** A directory category, such as "development", as a label; the directory names them in English. */
const categoryLabel = (name: string) => name.charAt(0).toUpperCase() + name.slice(1)

/** Connectors: what is installed and what needs finishing, then what to add, Ramu's own first. */
export function ConnectorsSection({
  open: requested,
  install,
}: {
  open?: { id: string } | null
  /** A listed connector whose install review opens on arrival, asked for from elsewhere such as a thread's suggestion. */
  install?: { index: string; name: string; projectId?: string } | null
}) {
  useLanguage()
  const { invoke } = useHost()
  const { on } = useHostRuntime()
  const [installed, setInstalled] = useState<InstalledConnector[] | null>(null)
  const [listings, setListings] = useState<ConnectorListing[] | null>(null)
  const [projects, setProjects] = useState<Project[]>([])
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [review, setReview] = useState<ConnectorReview | null>(null)
  // The listing a review came from, so the same connector in another index can be reviewed instead.
  const [reviewing, setReviewing] = useState<ConnectorListing | null>(null)
  // Connectors installed earlier in a pair whose next step (a key, choosing MCP tools) waits until the companion's review closes.
  const [installedPair, setInstalledPair] = useState<InstalledConnector[]>([])
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState<'source' | 'index' | null>(null)
  const { status: sync } = useToolSync()
  const { preferences } = useAppSettings()
  // A connector another host sent: once installed here, its servers' tools are turned on as they are there.
  const [fromHost, setFromHost] = useState<PortableConnector | null>(null)
  // The identity a received connector belongs to on its other host, when this host has that identity too.
  const [identity, setIdentity] = useState<{ id: string; name: string } | null>(null)
  // The project here on the same remote as a received project connector's project there.
  const [projectScope, setProjectScope] = useState<string | null>(null)
  useEffect(() => {
    if (requested) setOpenId(requested.id)
  }, [requested])
  const load = useCallback(() => {
    void invoke('connectors.list').then(setInstalled, (reason) => setError(errorText(reason)))
    void invoke('connectors.browse').then(setListings, (reason) => setError(errorText(reason)))
  }, [invoke])
  useEffect(() => {
    load()
    void invoke('projects.list').then(setProjects, () => {})
    const offConnectors = on('connectors:changed', load)
    // An account sign-in finishes on the MCP connection the connector added.
    const offMcp = on('mcp:changed', load)
    return () => {
      offConnectors()
      offMcp()
    }
  }, [load, invoke, on])
  /** Runs one action; false when it failed, so a dialog that started it stays open with what was typed. */
  const act = async (key: string, work: () => Promise<unknown>) => {
    setBusy(key)
    setError(null)
    try {
      await work()
      return true
    } catch (reason) {
      setError(errorText(reason))
      return false
    } finally {
      setBusy(null)
    }
  }
  const stage = (key: string, input: Parameters<typeof invoke<'connectors.stage'>>[1]) =>
    act(key, async () => setReview(await invoke('connectors.stage', input)))
  /**
   * After installing: a key one of them asks for first, else choosing what the first MCP server's tools may do, since a
   * server is useful only once it is on and some of its tools should ask before they run.
   */
  const nextStep = (connectors: InstalledConnector[]) => {
    setInstalledPair([])
    // A suite's parts come on together once it is signed in, each with its safe defaults, and its card stays open.
    const suite = connectors.find(
      (connector) => connector.parts && connector.credentials.every((slot) => slot.state === 'saved'),
    )
    if (suite) {
      setOpenId(suite.id)
      void turnOnParts(suite).catch((reason) => setError(errorText(reason)))
      return
    }
    const needsKey = connectors.find((connector) => connector.credentials.some((slot) => slot.state !== 'saved'))
    const account = connectors.flatMap((connector) =>
      (connector.accounts ?? [])
        .filter((entry) => !entry.signedIn && entry.connectionId)
        .map((entry) => ({ connector, entry })),
    )[0]
    const server = connectors.flatMap((connector) => connector.mcpConnections)[0]
    if (needsKey) setOpenId(needsKey.id)
    else if (account) {
      // A service that signs in with its own account opens its sign-in page straight away, as a key would be asked for.
      setOpenId(account.connector.id)
      void startAccountSignIn(invoke, account.entry.connectionId!).catch((reason) => setError(errorText(reason)))
    } else if (server) openToolSettings('mcp', server.id)
  }
  /** The connector a review's connector pairs with, unless it is installed already. */
  const companionFor = (staged: ConnectorReview) => {
    const listing = listings?.find((entry) => entry.name === staged.contents.name)
    const companion = listing?.companion
    return companion && !installed?.some((connector) => connector.name === companion.name) ? companion : null
  }
  /** The same review an install from here opens: through its index when this host has it, else from its commit. */
  const reviewWaiting = (entry: WaitingTool) => {
    const tool = entry.tool as PortableConnector
    const here = installed?.find((connector) => connector.name === tool.name)
    const listing = listings?.find((item) => item.name === tool.name && item.index === tool.index)
    setFromHost(tool)
    setProjectScope(entry.projectId ?? null)
    setReviewing(listing ?? null)
    void act(entry.key, async () => {
      const owner = tool.identityId
        ? (await invoke('identities.get')).settings.identities.find((item) => item.id === tool.identityId)
        : undefined
      setIdentity(owner ? { id: owner.id, name: owner.name } : null)
      setReview(
        here
          ? await invoke('connectors.updateReview', here.id, tool.commit ?? undefined)
          : await invoke(
              'connectors.stage',
              listing
                ? { source: listing.name, index: listing.index, ...(tool.commit ? { commit: tool.commit } : {}) }
                : {
                    source: tool.location,
                    ...(tool.commit ? { ref: tool.commit } : {}),
                    ...(tool.path ? { path: tool.path } : {}),
                  },
            ),
      )
    })
  }
  /**
   * Turns on a suite's parts that are on but were never turned on for this computer's logins, with each tool's default:
   * reading runs, everything else asks. A part turned on before keeps the person's choices.
   */
  const turnOnParts = async (connector: InstalledConnector, only?: string) => {
    const status = await invoke('mcpConnectors.status')
    for (const part of connector.parts ?? []) {
      if (!part.connectionId || (only ? part.server !== only : !part.on)) continue
      const entry = status.connections.find((item) => item.connection.id === part.connectionId)
      if (!entry || entry.granted?.length) continue
      const logins = mcpLogins(preferences, entry.connection)
      if (logins.length) await invoke('mcpConnectors.turnOn', part.connectionId, logins)
    }
    load()
  }
  /** Turns on a received connector's servers with the tools its other host has on, the rest off. */
  const turnOnAsThere = async (connector: InstalledConnector, tool: PortableConnector) => {
    const servers = connector.mcpConnections.filter((server) => tool.servers[server.name])
    if (!servers.length) return
    const status = await invoke('mcpConnectors.status')
    for (const server of servers) {
      const connection = status.connections.find((entry) => entry.connection.id === server.id)?.connection
      const logins = connection ? mcpLogins(preferences, connection) : []
      // A server that needs its key or a sign-in first is turned on from its card once that is done.
      if (logins.length)
        await invoke('mcpConnectors.turnOn', server.id, logins, tool.servers[server.name], 'off').catch(() => {})
    }
  }
  // A built-in connector being signed in to: once its key is saved, its next step (an account sign-in, then its tools)
  // follows as after an install.
  const [following, setFollowing] = useState<string | null>(null)
  useEffect(() => {
    const connector = following ? installed?.find((entry) => entry.id === following) : undefined
    if (!connector || connector.credentials.some((slot) => slot.state !== 'saved')) return
    setFollowing(null)
    nextStep([connector])
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the list each save reloads
  }, [installed, following])
  /** Ramu's built-in connectors need no review: added at once, they open on their sign-in. */
  const signInBuiltIn = (name: string) => {
    if (!isBuiltInConnector(name)) return
    void act(`listing:${name}`, async () => {
      const connector = await invoke('connectors.addBuiltIn', name)
      load()
      setOpenId(connector.id)
      setFollowing(connector.id)
    })
  }
  const openListing = (listing: ConnectorListing) => {
    if (listing.index === BUILT_IN_CONNECTOR_INDEX) return signInBuiltIn(listing.name)
    setReviewing(listing)
    void stage(`listing:${listing.name}`, { source: listing.name, index: listing.index })
  }
  useEffect(() => {
    if (install?.index === BUILT_IN_CONNECTOR_INDEX) {
      const added = installed?.find((entry) => entry.source.kind === 'built-in' && entry.name === install.name)
      if (added) setOpenId(added.id)
      else signInBuiltIn(install.name)
    } else if (install) void stage(`listing:${install.name}`, { source: install.name, index: install.index })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- opens once for each request
  }, [install])
  // A getramu.dev install link that arrived before this opened goes straight to its review.
  const [link] = useState(takePendingConnectorSource)
  useEffect(() => {
    if (link) void stage('link', { source: link.source, ...(link.index ? { index: link.index } : {}) })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the link the page opened with
  }, [link])
  const shown = (installed ?? []).filter((connector) => matches(connector, query))
  const needsSetup = shown.filter(
    (connector) =>
      connector.credentials.some((slot) => slot.state !== 'saved') ||
      (connector.accounts ?? []).some((account) => !account.signedIn),
  )
  const ready = shown.filter((connector) => !needsSetup.includes(connector))
  const available = useMemo(
    () => (listings ?? []).filter((listing) => !listing.installed && listingMatches(listing, query)),
    [listings, query],
  )
  const recommended = available.filter((listing) => listing.byRamu)
  const claude = available.filter((listing) => !listing.byRamu && listing.index === CLAUDE_CONNECTOR_INDEX)
  const others = available.filter((listing) => !listing.byRamu && listing.index !== CLAUDE_CONNECTOR_INDEX)
  // Claude's directory is long: a category narrows it, and a page of cards shows until the person asks for the rest.
  const [category, setCategory] = useState('')
  const [allClaude, setAllClaude] = useState(false)
  const categories = useMemo(() => {
    const counts = new Map<string, number>()
    for (const listing of claude)
      if (listing.category) counts.set(listing.category, (counts.get(listing.category) ?? 0) + 1)
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name)
  }, [claude])
  const inCategory = claude.filter((listing) => !category || listing.category === category)
  const claudeShown = allClaude || query ? inCategory : inCategory.slice(0, CLAUDE_PAGE)
  const open = installed?.find((connector) => connector.id === openId) ?? null
  const installedItem = (connector: InstalledConnector, setup: boolean) => (
    <ExtensionItem
      key={connector.id}
      name={connector.name}
      picture={connector.picture}
      subtitle={connector.contents.description || connector.source.location}
      muted={!connector.enabled}
      badge={
        <>
          {connector.source.kind === 'development' && <Badge variant="outline">{t('Development')}</Badge>}
          {connector.update && <Badge variant="secondary">{t('Update')}</Badge>}
          {!connector.enabled && <Badge variant="outline">{t('Off')}</Badge>}
        </>
      }
      onOpen={() => setOpenId(connector.id)}
      action={
        setup ? (
          <Button size="sm" variant="secondary" onClick={() => setOpenId(connector.id)}>
            {t('Finish setup')}
          </Button>
        ) : undefined
      }
    />
  )
  const listingItem = (listing: ConnectorListing) => (
    <ExtensionItem
      key={`${listing.index}:${listing.name}`}
      name={listing.name}
      picture={listing.picture}
      subtitle={listing.description}
      badge={
        listing.alternatives.length ? (
          <Badge variant="outline" title={listing.alternatives.map((entry) => entry.indexName).join(', ')}>
            {t('Also in {0}', { '0': indexLabel(listing.alternatives[0]!) })}
          </Badge>
        ) : undefined
      }
      onOpen={() => openListing(listing)}
      action={
        <Button
          size="sm"
          variant="secondary"
          aria-label={
            listing.index === BUILT_IN_CONNECTOR_INDEX
              ? t('Sign in to {name}', { name: displayName(listing.name) })
              : t('Install {name}', { name: listing.name })
          }
          disabled={busy !== null}
          onClick={() => openListing(listing)}
        >
          {busy === `listing:${listing.name}` && <RefreshCw size={13} className="animate-spin" aria-hidden />}
          {listing.index === BUILT_IN_CONNECTOR_INDEX ? t('Sign in') : t('Install')}
        </Button>
      }
    />
  )
  return (
    <div className="flex flex-col">
      <ToolSettingsHeader
        title={t('Connectors')}
        description={t(
          'Add a service to every agent in one install: its skills, MCP servers, sign-in and safe commands.',
        )}
        query={query}
        onQuery={setQuery}
        placeholder={t('Search connectors')}
        actions={
          <>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t('Check for updates')}
              title={t('Check for updates')}
              disabled={busy !== null}
              onClick={() => void act('updates', async () => setInstalled(await invoke('connectors.checkUpdates')))}
            >
              <RefreshCw size={15} className={busy === 'updates' ? 'animate-spin' : undefined} />
            </Button>
            <Menu
              standard
              label={t('Add')}
              icon={
                <>
                  {t('Add')}
                  <ChevronDown size={13} />
                </>
              }
              className="h-8 gap-1 rounded-(--radius-s) bg-fill px-3 text-control text-foreground hover:bg-fill-hover"
              align="end"
              items={[
                { key: 'source', label: t('From a GitHub address or folder…'), onSelect: () => setAdding('source') },
                { key: 'index', label: t('Add a connector index…'), onSelect: () => setAdding('index') },
              ]}
            />
          </>
        }
      />
      {error && <Quiet alert>{error}</Quiet>}
      {!installed || !listings ? (
        <Quiet>{t('Loading connectors…')}</Quiet>
      ) : (
        <>
          <WaitingTools
            kind="plugin"
            status={sync}
            busy={busy}
            onReview={reviewWaiting}
            onRemove={(entry) => {
              const here = installed.find((connector) => connector.name === entry.tool.name)
              if (here) void act(entry.key, () => invoke('connectors.remove', here.id).then(load))
            }}
          />
          {needsSetup.length > 0 && (
            <>
              <SectionTitle title={t('Needs setup')} help={t('Add the key each one asks for and it is ready.')} />
              <ExtensionGrid label={t('Needs setup')}>
                {needsSetup.map((connector) => installedItem(connector, true))}
              </ExtensionGrid>
            </>
          )}
          <SectionTitle title={t('Installed')} count={ready.length} />
          {ready.length ? (
            <ExtensionGrid label={t('Installed')}>
              {ready.map((connector) => installedItem(connector, false))}
            </ExtensionGrid>
          ) : (
            <Quiet>{query ? t('No added connector matches.') : t('Nothing installed yet. Pick one below.')}</Quiet>
          )}
          {recommended.length > 0 && (
            <>
              <SectionTitle title={t('Recommended')} help={t('Made and signed by Ramu.')} />
              <ExtensionGrid label={t('Recommended')}>{recommended.map(listingItem)}</ExtensionGrid>
            </>
          )}
          {claude.length > 0 && (
            <>
              <SectionTitle
                title={t('Claude plugins')}
                count={inCategory.length}
                help={t(
                  'Claude’s connector directory. Ramu uses their skills, MCP servers, agents and slash commands.',
                )}
              />
              {categories.length > 1 && (
                <div role="group" aria-label={t('Category')} className="mb-2 flex flex-wrap gap-1">
                  {['', ...categories].map((name) => (
                    <Button
                      key={name || 'all'}
                      size="sm"
                      variant="ghost"
                      aria-pressed={category === name}
                      className="h-7 rounded-full border border-line px-2.5 text-caption text-muted-foreground aria-pressed:bg-fill aria-pressed:text-foreground"
                      onClick={() => setCategory(name)}
                    >
                      {name ? categoryLabel(name) : t('All')}
                    </Button>
                  ))}
                </div>
              )}
              <ExtensionGrid label={t('Claude plugins')}>{claudeShown.map(listingItem)}</ExtensionGrid>
              {claudeShown.length < inCategory.length && (
                <Button size="sm" variant="ghost" className="mt-2 self-start" onClick={() => setAllClaude(true)}>
                  {t('Show all {0}', { '0': inCategory.length })}
                </Button>
              )}
            </>
          )}
          {others.length > 0 && (
            <>
              <SectionTitle title={t('More connectors')} help={t('From the other indexes you added.')} />
              <ExtensionGrid label={t('More connectors')}>{others.map(listingItem)}</ExtensionGrid>
            </>
          )}
          {query && !shown.length && !available.length && (
            <Quiet>
              {t('No connector matches "{0}". Try fewer words, or add one from its GitHub address.', { '0': query })}
            </Quiet>
          )}
        </>
      )}
      {review && (
        <InstallReview
          review={review}
          alternatives={
            reviewing && reviewing.name === review.contents.name
              ? [
                  { index: reviewing.index, indexName: reviewing.indexName, source: reviewing.source },
                  ...reviewing.alternatives,
                ].filter((entry) => entry.index !== review.source.index)
              : []
          }
          onAlternative={(entry) => {
            void invoke('connectors.cancel', review.stageId).catch(() => {})
            setReview(null)
            void stage(`listing:${review.contents.name}`, { source: review.contents.name, index: entry.index })
          }}
          projects={projects}
          identity={fromHost?.name === review.contents.name ? identity : null}
          projectId={
            fromHost?.name === review.contents.name
              ? projectScope
              : install?.name === review.contents.name
                ? (install.projectId ?? null)
                : null
          }
          busy={busy === 'confirm'}
          companion={companionFor(review)}
          onCancel={() => {
            void invoke('connectors.cancel', review.stageId).catch(() => {})
            setReview(null)
            setFromHost(null)
            setIdentity(null)
            nextStep(installedPair)
          }}
          onConfirm={(options, withCompanion) =>
            void act('confirm', async () => {
              const connector = await invoke('connectors.confirm', review.stageId, options)
              setReview(null)
              if (fromHost?.name === connector.name) await turnOnAsThere(connector, fromHost)
              setFromHost(null)
              setIdentity(null)
              load()
              const companion = companionFor(review)
              if (withCompanion && companion) {
                // The pair installs in one go: the companion's own review next, then the first step either needs.
                setInstalledPair([...installedPair, connector])
                void stage(`listing:${companion.name}`, { source: companion.name, index: companion.index })
              } else nextStep([...installedPair, connector])
            })
          }
        />
      )}
      {open && (
        <ConnectorDetail
          connector={open}
          sync={sync}
          projects={projects}
          busy={busy}
          onChanged={load}
          onClose={() => setOpenId(null)}
          onUpdate={() => void act('update', async () => setReview(await invoke('connectors.updateReview', open.id)))}
          onToggle={(enabled) => void act('toggle', () => invoke('connectors.setEnabled', open.id, enabled).then(load))}
          onPart={(server, on) =>
            void act(`part:${server}`, async () => {
              const connector = await invoke('connectors.setPart', open.id, server, on)
              if (on) await turnOnParts(connector, server)
              else load()
            })
          }
          onUse={(use) =>
            void act('use', () =>
              invoke('connectors.setUse', open.id, { scope: scopeOf(use.place), providers: use.providers }).then(load),
            )
          }
          onRemove={() =>
            void act('remove', async () => {
              await invoke('connectors.remove', open.id)
              setOpenId(null)
              load()
            })
          }
          onShare={() => act('share', () => invoke('connectors.share', open.id))}
          onCompanion={(companion) => {
            setOpenId(null)
            void stage(`listing:${companion.name}`, { source: companion.name, index: companion.index })
          }}
        />
      )}
      {adding && (
        <AddSource
          kind={adding}
          busy={busy !== null}
          error={error}
          onCancel={() => {
            setAdding(null)
            setError(null)
          }}
          onSubmit={(value) =>
            adding === 'source'
              ? void stage('source', { source: value }).then((done) => done && setAdding(null))
              : void act('index', async () => {
                  await invoke('connectors.addIndex', value)
                  setAdding(null)
                  load()
                })
          }
        />
      )}
    </div>
  )
}

/** Everything a connector would add, before anything is saved, laid out the same as an installed connector's details. */
function InstallReview({
  review,
  alternatives,
  onAlternative,
  companion,
  projects,
  identity,
  projectId,
  busy,
  onConfirm,
  onCancel,
}: {
  review: ConnectorReview
  /** The same connector listed in other indexes. */
  alternatives: { index: string; indexName: string; source: string }[]
  onAlternative: (entry: { index: string; indexName: string; source: string }) => void
  /** The connector this one pairs with, offered for review straight after. */
  companion: { index: string; name: string } | null
  projects: Project[]
  /** The identity a connector from another host belongs to there, chosen first when this host has it. */
  identity?: { id: string; name: string } | null
  /** The project a connector from another host is for there, as the project on the same remote here. */
  projectId?: string | null
  busy: boolean
  onConfirm: (options: { scope: ConnectorScope; providers: AgentProvider[] }, withCompanion: boolean) => void
  onCancel: () => void
}) {
  useLanguage()
  const { contents, source } = review
  const [use, setUse] = useState<UseChoice>({
    ...EVERY_USE,
    place: identity ? `identity:${identity.id}` : (projectId ?? ''),
  })
  const [withCompanion, setWithCompanion] = useState(true)
  const scriptFiles = contents.skills.flatMap((skill) => skill.scripts.map((path) => `${skill.name}/${path}`))
  return (
    <Dialog
      title={
        review.replaces
          ? t('Update {name}', { name: displayName(contents.name) })
          : t('Install {name}', { name: displayName(contents.name) })
      }
      confirmLabel={review.replaces ? t('Update') : t('Install')}
      busy={busy}
      confirmDisabled={!!review.blocked}
      error={review.blocked}
      onCancel={onCancel}
      onConfirm={() => onConfirm({ scope: scopeOf(use.place), providers: use.providers }, withCompanion)}
    >
      <div className="flex min-w-0 flex-col gap-3">
        <ConnectorHeading contents={contents} source={source} byRamu={review.byRamu} />
        {review.changes.length > 0 && (
          <div className="rounded-(--radius-s) bg-fill p-2.5 text-caption">
            <span className="mb-1 block font-medium text-foreground">
              {review.needsApproval ? t('What changes (it asks for approval again)') : t('What changes')}
            </span>
            <ul className="m-0 pl-4 text-muted-foreground">
              {review.changes.map((change) => (
                <li key={change}>{change}</li>
              ))}
            </ul>
          </div>
        )}
        {!review.replaces && (
          <UseFor
            value={use}
            onChange={setUse}
            projects={projects}
            disabled={busy}
            places={
              identity ? [{ value: `identity:${identity.id}`, label: t('{0} projects', { 0: identity.name }) }] : []
            }
          />
        )}
        <SafetyCheck target={{ kind: 'plugin', stageId: review.stageId }} disabled={busy} />
        <ConnectorParts contents={contents} />
        {companion && (
          <label className="flex items-start gap-2 rounded-(--radius-s) bg-fill px-3 py-2 text-caption">
            <Checkbox checked={withCompanion} onCheckedChange={(value) => setWithCompanion(value === true)} />
            <span className="flex flex-col gap-0.5">
              <span className="text-control text-foreground">
                {t('Also review {0} next', { '0': displayName(companion.name) })}
              </span>
              <span className="text-muted-foreground">{companionText(companion)}</span>
            </span>
          </label>
        )}
        {alternatives.map((entry) => (
          <div
            key={entry.index}
            className="flex items-center justify-between gap-3 rounded-(--radius-s) bg-fill px-3 py-2 text-caption"
          >
            <span className="min-w-0 text-muted-foreground">
              {t('{0} also lists a connector with this name.', { '0': indexLabel(entry) })}
            </span>
            <Button
              size="sm"
              variant="ghost"
              className="flex-none"
              disabled={busy}
              onClick={() => onAlternative(entry)}
            >
              {t('Review that one')}
            </Button>
          </div>
        ))}
        {contents.problems.map((problem) => (
          <p key={`${problem.file}:${problem.message}`} role="alert" className="m-0 text-caption text-bad">
            {problem.file}: {problem.message}
          </p>
        ))}
        {scriptFiles.length > 0 && (
          <p className="m-0 text-caption text-muted-foreground">
            {t('Its skills come with the scripts they call. Ramu never runs them itself.')}
            <span className="block break-all">{scriptFiles.join(', ')}</span>
          </p>
        )}
        <ConnectorSource source={source} />
      </div>
    </Dialog>
  )
}

/** An installed connector: its sign-in first when it still needs one, then what it adds and how to change it. */
function ConnectorDetail({
  connector,
  sync,
  projects,
  busy,
  onChanged,
  onClose,
  onUpdate,
  onToggle,
  onPart,
  onUse,
  onRemove,
  onShare,
  onCompanion,
}: {
  connector: InstalledConnector
  sync: ReturnType<typeof useToolSync>['status']
  projects: Project[]
  busy: string | null
  onChanged: () => void
  onClose: () => void
  onUpdate: () => void
  onToggle: (enabled: boolean) => void
  onPart: (server: string, on: boolean) => void
  onUse: (use: UseChoice) => void
  onRemove: () => void
  onShare: () => Promise<unknown>
  onCompanion: (companion: { index: string; name: string }) => void
}) {
  useLanguage()
  const [confirmRemove, setConfirmRemove] = useState(false)
  const elsewhere = useRemoveElsewhere(`plugin:${connector.name}`, sync)
  if (confirmRemove)
    return (
      <Dialog
        title={t('Remove {name}?', { name: displayName(connector.name) })}
        confirmLabel={t('Remove')}
        danger
        busy={busy === 'remove'}
        onCancel={() => setConfirmRemove(false)}
        onConfirm={() => void elsewhere.before().then(onRemove)}
      >
        <p className="m-0 text-control">
          {t('Its skills, MCP servers, rule and saved key go with it. Threads already running keep what they had.')}
        </p>
        <RemoveElsewhere control={elsewhere} />
      </Dialog>
    )
  return (
    <Dialog
      title={displayName(connector.name)}
      confirmLabel={t('Done')}
      cancellable={false}
      onConfirm={onClose}
      onCancel={onClose}
      footerLeading={
        <Button size="sm" variant="ghost" className="hover:text-bad" onClick={() => setConfirmRemove(true)}>
          {t('Remove')}
        </Button>
      }
    >
      <div className="flex min-w-0 flex-col gap-3">
        <ConnectorHeading contents={connector.contents} source={connector.source} byRamu={connector.byRamu} />
        <div className="flex items-center justify-between gap-3 rounded-(--radius-s) bg-fill px-3 py-2">
          <span className="flex flex-col">
            <span className="text-control text-foreground">{connector.enabled ? t('On') : t('Off')}</span>
            <span className="text-caption text-muted-foreground">
              {connector.enabled ? t('Agents use it in new turns.') : t('Agents do not get it until you turn it on.')}
            </span>
          </span>
          <Switch
            aria-label={t('Use {name}', { name: connector.name })}
            checked={connector.enabled}
            disabled={busy !== null}
            onCheckedChange={onToggle}
          />
        </div>
        {(connector.accounts ?? []).map((account) => (
          <AccountSignIn key={account.server} account={account} viewOnly={false} onChanged={onChanged} />
        ))}
        {connector.credentials.map((slot) => (
          <Credential key={slot.id} connector={connector} slot={slot} viewOnly={false} onChanged={onChanged} />
        ))}
        <UseFor
          value={{ providers: connector.providers, place: placeOf(connector.scope) }}
          onChange={onUse}
          projects={projects}
          disabled={busy !== null}
          places={
            connector.scope.kind === 'identity'
              ? [{ value: placeOf(connector.scope), label: t('One identity’s projects') }]
              : []
          }
        />
        <SafetyCheck target={{ kind: 'plugin', connectorId: connector.id }} disabled={busy !== null} />
        {connector.update && (
          <div className="flex items-center justify-between gap-3 rounded-(--radius-s) bg-fill px-3 py-2 text-caption">
            <span className="min-w-0 text-muted-foreground">{connector.update.changes.join('; ')}</span>
            <Button size="sm" variant="secondary" disabled={busy !== null} onClick={onUpdate}>
              {t('Review update')}
            </Button>
          </div>
        )}
        {connector.companion && (
          <div className="flex items-center justify-between gap-3 rounded-(--radius-s) bg-fill px-3 py-2 text-caption">
            <span className="flex min-w-0 flex-col">
              <span className="text-control text-foreground">
                {t('Pairs with {0}', { '0': displayName(connector.companion.name) })}
              </span>
              <span className="text-muted-foreground">{companionText(connector.companion)}</span>
            </span>
            {connector.companion.installed ? (
              <Check size={15} className="flex-none text-muted-foreground" aria-label={t('Installed')} />
            ) : (
              <Button
                size="sm"
                variant="secondary"
                className="flex-none"
                onClick={() => onCompanion(connector.companion!)}
              >
                {t('Review')}
              </Button>
            )}
          </div>
        )}
        {connector.parts ? (
          // One sign-in covers every part; each part is its own server, so turning one off takes only its tools.
          <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label={t('Its parts')}>
            {connector.parts.map((part) => (
              <li
                key={part.server}
                className="flex items-center justify-between gap-3 rounded-(--radius-s) bg-fill px-3 py-2 text-caption"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-control text-foreground">{part.label}</span>
                  <span className="text-muted-foreground">
                    {part.on
                      ? t('Choose which tools ask before they run')
                      : t('Off: threads and routines do not get its tools.')}
                  </span>
                </span>
                <span className="flex flex-none items-center gap-2">
                  {part.on && part.connectionId && (
                    <Button size="sm" variant="secondary" onClick={() => openToolSettings('mcp', part.connectionId!)}>
                      {t('Choose tools')}
                    </Button>
                  )}
                  <Switch
                    aria-label={t('Use {name}', { name: part.label })}
                    checked={part.on}
                    disabled={busy !== null || !connector.enabled}
                    onCheckedChange={(on) => onPart(part.server, on)}
                  />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          connector.mcpConnections.length > 0 && (
            // Each server's tools are chosen where every MCP server's are; this is the way there.
            <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label={t('Its MCP servers')}>
              {connector.mcpConnections.map((server) => (
                <li
                  key={server.id}
                  className="flex items-center justify-between gap-3 rounded-(--radius-s) bg-fill px-3 py-2 text-caption"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Server size={14} className="flex-none text-muted-foreground" aria-hidden />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-control text-foreground">{server.name}</span>
                      <span className="text-muted-foreground">{t('Choose which tools ask before they run')}</span>
                    </span>
                  </span>
                  <Button size="sm" variant="secondary" onClick={() => openToolSettings('mcp', server.id)}>
                    {t('Choose tools')}
                  </Button>
                </li>
              ))}
            </ul>
          )
        )}
        <AvailableOn toolKey={`plugin:${connector.name}`} status={sync} />
        <ConnectorParts contents={connector.contents} />
        <div className="flex items-center justify-between gap-2">
          <ConnectorSource source={connector.source} />
          {connector.source.kind === 'development' && (
            <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void onShare()}>
              <Share2 size={13} />
              {t('Share')}
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  )
}

function AddSource({
  kind,
  busy,
  error,
  onCancel,
  onSubmit,
}: {
  kind: 'source' | 'index'
  busy: boolean
  /** Why the last try failed, shown in the dialog so the address can be corrected without typing it again. */
  error: string | null
  onCancel: () => void
  onSubmit: (value: string) => void
}) {
  useLanguage()
  const [value, setValue] = useState('')
  return (
    <Dialog
      title={kind === 'source' ? t('Add a connector from its address') : t('Add a connector index')}
      confirmLabel={kind === 'source' ? t('Review') : t('Add')}
      busy={busy}
      confirmDisabled={!value.trim()}
      onCancel={onCancel}
      onConfirm={() => onSubmit(value.trim())}
    >
      <div className="flex flex-col gap-2">
        <Input
          autoFocus
          aria-label={kind === 'source' ? t('GitHub address or folder') : t('Index address')}
          placeholder={kind === 'source' ? 'github.com/acme/render-connector' : 'github.com/acme/connectors'}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        <p className="m-0 text-caption text-muted-foreground">
          {kind === 'source'
            ? t('Nothing is saved until you review what it adds.')
            : t('Its connectors appear under More connectors.')}
        </p>
        {error && <Quiet alert>{error}</Quiet>}
      </div>
    </Dialog>
  )
}
