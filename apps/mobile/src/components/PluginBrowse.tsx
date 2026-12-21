import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import {
  BROWSE_KIND_LABEL,
  BROWSE_KINDS,
  browseCounts,
  browseItems,
  displayName,
  filterBrowse,
  type BrowseItem,
  type BrowseKind,
} from '@ramu/shared/browseCatalog'
import type { ConnectorListing, InstalledConnector } from '@ramu/shared/builtInConnectors'
import { RECOMMENDED_MCP_SERVERS, serverAddress } from '@ramu/shared/mcpCatalog'
import {
  CATEGORY_LABEL,
  PLUGIN_CATEGORIES,
  type InstalledPlugin,
  type PluginCategory,
  type PluginListing,
} from '@ramu/shared/plugins'
import { installAsk, PluginReviews, type ReviewAsk } from '@ramu/shared/pluginReviews'
import { pluginUseOf, pluginUseSummary } from '@ramu/shared/pluginUse'
import type { DirectorySkill, ManagedSkill, Project, SkillInstallPreview } from '@ramu/shared/types'
import { X } from '../icons'
import { useSay } from '../i18n'
import { messageOf } from '../runtime/customize'
import { useStore } from '../runtime/store'
import { font, space } from '../theme'
import { BottomSearch } from './BottomSearch'
import { ExtensionIcon, EXTENSION_ROW_DIVIDER } from './ExtensionIcon'
import { LoadingLine } from './LoadingLine'
import { PluginDetailBody, PluginListingBody, PluginReviewBody } from './PluginSheets'
import { ActionError } from './Screen'
import { RowLabel } from './SettingRows'
import { SheetGroup, SheetOption } from './SheetOptions'
import { SkillInstallSheet } from './SkillInstallSheet'
import { TrustPill } from './TrustPill'
import { ClaudeCodeRows } from './ClaudeCodeRows'
import { Button, Card, Chip, Divider, IconButton, Pill, Row, RowAction, SectionLabel, Sheet, T } from './ui'
import { saysChanged } from '../runtime/hostSubscription'

/** Where Browse sends the person for what another part of Customize adds or changes. */
export type CustomizeAsk =
  { section: 'connectors' | 'mcp' | 'skills'; open: string } | { section: 'connectors' | 'mcp'; add: string }

type Suggestion = PluginListing & { file: string; projectId: string; projectName: string }
type Open =
  | { kind: 'category' }
  | { kind: 'review'; ask: ReviewAsk }
  | { kind: 'plugin'; id: string }
  | { kind: 'listing'; name: string }

/** What another part of Customize answers for Browse: the thing to open, or one to add. */
export type CustomizeRequest = { ask: CustomizeAsk | null; onTaken: () => void }

/** Rows shown at once; the catalogue with its popular skills runs long. */
const PAGE = 40

const KIND_WORD: Record<BrowseItem['kind'], string> = {
  plugin: 'Plugin',
  connector: 'Connector',
  mcp: 'MCP server',
  skill: 'Skill',
}

/** One row of the catalogue: its mark, name, description and trust, with its one action beside it. */
export function CatalogRow({
  name,
  title,
  description,
  meta,
  trust,
  muted,
  onPress,
  onPressIn,
  action,
}: {
  name: string
  title: string
  description: string
  meta?: string
  trust?: PluginListing['trust']
  muted?: boolean
  onPress?: () => void
  onPressIn?: () => void
  action?: React.ReactNode
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: action ? space.l : 0 }}>
      <Row
        style={{ flex: 1, paddingVertical: space.m, opacity: muted ? 0.6 : 1 }}
        onPress={onPress}
        onPressIn={onPressIn}
      >
        <ExtensionIcon name={name} />
        <View style={{ flex: 1, gap: 3 }}>
          <T numberOfLines={1}>{title}</T>
          {description ? (
            <T size={font.caption} tone="text2" numberOfLines={2}>
              {description}
            </T>
          ) : null}
          {meta || trust ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.s }}>
              {meta ? (
                <T size={font.micro} tone="text2">
                  {meta}
                </T>
              ) : null}
              {trust ? <TrustPill trust={trust} /> : null}
            </View>
          ) : null}
        </View>
      </Row>
      {action}
    </View>
  )
}

export function Rows({ children }: { children: React.ReactNode[] }) {
  return (
    <Card style={{ marginHorizontal: space.l }}>
      {children.map((child, index) => (
        <View key={index}>
          {index ? <Divider {...EXTENSION_ROW_DIVIDER} /> : null}
          {child}
        </View>
      ))}
    </Card>
  )
}

/**
 * Customize → Browse on the phone, as on the desktop: one catalogue of plugins, connectors, MCP servers and skills with
 * one search, kinds and categories. Plugins install, update and uninstall here through their permission screen; a
 * connector or server opens its own part of Customize, so each thing is added the one way it always is.
 */
export function PluginBrowse({
  hostId,
  canAdminister,
  canWriteSkills,
  onOpen,
}: {
  hostId: string
  /** Whether the host lets this device install, change and remove plugins and connections. */
  canAdminister: boolean
  canWriteSkills: boolean
  onOpen: (ask: CustomizeAsk) => void
}) {
  const say = useSay()
  const store = useStore()
  const online = store.isOnline(hostId)
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<BrowseKind>('all')
  const [category, setCategory] = useState<PluginCategory | 'all'>('all')
  const [limit, setLimit] = useState(PAGE)
  const [listings, setListings] = useState<PluginListing[] | null>(null)
  const [installed, setInstalled] = useState<InstalledPlugin[]>([])
  const [connectors, setConnectors] = useState<ConnectorListing[]>([])
  const [added, setAdded] = useState<InstalledConnector[]>([])
  const [servers, setServers] = useState<Map<string, string>>(new Map())
  const [skills, setSkills] = useState<DirectorySkill[]>([])
  const [ownSkills, setOwnSkills] = useState<ManagedSkill[]>([])
  const [projects, setProjects] = useState<Project[]>([])
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [open, setOpen] = useState<Open | null>(null)
  const [preview, setPreview] = useState<SkillInstallPreview | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const runtime = useRef(store)
  runtime.current = store
  const reviews = useMemo(
    () =>
      new PluginReviews({
        read: (ask) => runtime.current.invoke(hostId, ask.method, ask.target),
        drop: (id) => void runtime.current.invoke(hostId, 'plugins.cancel', id).catch(() => {}),
      }),
    [hostId],
  )
  useEffect(() => () => reviews.clear(), [reviews])
  const fail = (reason: unknown) => setError(messageOf(reason))
  const load = useCallback(
    (fresh = false) => {
      const { invoke } = runtime.current
      void invoke(hostId, 'plugins.listings', fresh).then(setListings, (reason: unknown) => {
        setListings([])
        setError(messageOf(reason))
      })
      void invoke(hostId, 'plugins.installed').then(setInstalled, () => {})
      void invoke(hostId, 'connectors.available').then(setConnectors, () => {})
      void invoke(hostId, 'connectors.list').then(setAdded, () => {})
      void invoke(hostId, 'mcpConnectors.status').then(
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
      void invoke(hostId, 'learning.get').then(
        (snapshot) => setOwnSkills(snapshot.skills),
        () => {},
      )
    },
    [hostId],
  )
  useEffect(() => {
    if (!online) return
    const { invoke, subscribe } = runtime.current
    load()
    void invoke(hostId, 'skills.popular').then(setSkills, () => {})
    void invoke(hostId, 'projects.list').then(
      async (list) => {
        setProjects(list)
        // Offered once per project and plugin: the host remembers each dismissal and each offer it made.
        const found = await Promise.all(
          list.slice(0, 12).map((project) =>
            invoke(hostId, 'plugins.suggestions', project.id).then(
              (entries) => entries.map((entry) => ({ ...entry, projectId: project.id, projectName: project.name })),
              () => [],
            ),
          ),
        )
        setSuggestions(found.flat())
      },
      () => {},
    )
    return subscribe(hostId, (...[channel]) => {
      if (saysChanged(channel, 'connectors:changed', 'mcp:changed', 'memory:changed')) load()
    })
  }, [hostId, online, load])
  if (!online)
    return (
      <T tone="text2" style={{ paddingHorizontal: space.l, paddingTop: space.l }}>
        {say('Reconnect to use these controls.')}
      </T>
    )

  const items = browseItems({
    plugins: listings ?? [],
    connectors,
    installedConnectors: added,
    servers: RECOMMENDED_MCP_SERVERS,
    serverAddresses: new Map(
      RECOMMENDED_MCP_SERVERS.flatMap((server) => {
        const id = servers.get(serverAddress(server.url))
        return id ? [[server.url, id] as const] : []
      }),
    ),
    skills,
    installedSkills: new Map(ownSkills.map((skill) => [skill.name, skill.id])),
  })
  const shown = filterBrowse(items, { query, kind, category })
  const counts = browseCounts(items, { query, category })
  const openPlugin = (name: string) => {
    const have = installed.find((entry) => entry.name === name)
    if (have) return setOpen({ kind: 'plugin', id: have.id })
    const listing = listings?.find((entry) => entry.name === name)
    if (canAdminister && !listing?.refusal) setOpen({ kind: 'review', ask: installAsk(name, listing) })
    else if (listing) setOpen({ kind: 'listing', name })
  }
  /** Reads a plugin's permissions as the finger goes down, before the tap opens them. */
  const ahead = (name: string) => {
    const listing = listings?.find((entry) => entry.name === name)
    if (canAdminister && listing && !listing.installed && !listing.refusal) reviews.ahead(installAsk(name, listing))
  }
  const stageSkill = (item: BrowseItem) => {
    if (busy || !item.source) return
    setBusy(item.key)
    setError('')
    void store
      .invoke(hostId, 'skills.stage', { source: item.source.repo, skill: item.source.skill, projectId: null })
      .then(setPreview, fail)
      .finally(() => setBusy(null))
  }
  /** What tapping a row does, or nothing when this device may only look. */
  const openItem = (item: BrowseItem): (() => void) | undefined => {
    if (item.kind === 'plugin') return () => openPlugin(item.name)
    if (item.openId) {
      const section = item.kind === 'connector' ? 'connectors' : item.kind === 'mcp' ? 'mcp' : 'skills'
      return () => onOpen({ section, open: item.openId! })
    }
    if (item.kind === 'skill') return canWriteSkills ? () => stageSkill(item) : undefined
    const section = item.kind === 'connector' ? 'connectors' : 'mcp'
    return canAdminister ? () => onOpen({ section, add: item.name }) : undefined
  }
  const action = (item: BrowseItem) => {
    if (item.installed) return <Pill>{say('Installed')}</Pill>
    const may = item.kind === 'skill' ? canWriteSkills : canAdminister
    const press = openItem(item)
    if (!may || !press || item.refusal) return undefined
    const working = busy === item.key
    const label = item.kind === 'connector' ? say('Sign in') : item.kind === 'mcp' ? say('Add') : say('Install')
    return (
      <RowAction
        label={working ? say('Reading…') : label}
        onPress={press}
        onPressIn={item.kind === 'plugin' ? () => ahead(item.name) : undefined}
      />
    )
  }
  const dismiss = (entry: Suggestion) => {
    setSuggestions((list) => list.filter((other) => other !== entry))
    void store.invoke(hostId, 'plugins.dismissSuggestion', entry.projectId, entry.name).catch(() => {})
  }
  const checkUpdates = () => {
    setBusy('refresh')
    setError('')
    load(true)
    void store.invoke(hostId, 'plugins.checkUpdates').then(
      (list) => {
        setInstalled(list)
        setBusy(null)
      },
      (reason: unknown) => {
        setBusy(null)
        fail(reason)
      },
    )
  }
  const close = () => setOpen(null)
  // A Claude Code plugin added for other providers is managed from the Claude Code rows, not listed twice.
  const mine = installed.filter((entry) => !entry.claudeCodeId)
  const openInstalled = open?.kind === 'plugin' ? installed.find((entry) => entry.id === open.id) : undefined
  const openListing = open?.kind === 'listing' ? listings?.find((entry) => entry.name === open.name) : undefined
  const title =
    open?.kind === 'category'
      ? say('Category')
      : open?.kind === 'review'
        ? open.ask.kind === 'update'
          ? say('Update {name}', { name: displayName(open.ask.name) })
          : say('Install {name}', { name: displayName(open.ask.name) })
        : displayName(openInstalled?.name ?? openListing?.name ?? '')
  const filter = <T,>(set: (value: T) => void, value: T) => {
    set(value)
    setLimit(PAGE)
  }
  return (
    <View style={{ paddingTop: space.s }}>
      <BottomSearch
        inputOnly
        value={query}
        onChangeText={(text) => filter(setQuery, text)}
        placeholder={say('Search plugins, connectors, servers and skills')}
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s, paddingHorizontal: space.l }}>
        {BROWSE_KINDS.map((value) => (
          <Chip
            key={value}
            small
            label={say(BROWSE_KIND_LABEL[value])}
            count={counts[value]}
            selected={kind === value}
            onPress={() => filter(setKind, value)}
          />
        ))}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, padding: space.l, paddingBottom: 0 }}>
        <Chip
          small
          chevron
          label={category === 'all' ? say('Every category') : say(CATEGORY_LABEL[category])}
          selected={category !== 'all'}
          onPress={() => setOpen({ kind: 'category' })}
        />
        <View style={{ flex: 1 }} />
        {canAdminister ? (
          <Button
            kind="ghost"
            size="sm"
            title={say('Check for updates')}
            busy={busy === 'refresh'}
            disabled={busy !== null}
            onPress={checkUpdates}
          />
        ) : null}
      </View>
      {error ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.s,
            paddingHorizontal: space.l,
            paddingTop: space.s,
          }}
        >
          <ActionError style={{ flex: 1 }}>{error}</ActionError>
          <Button
            size="sm"
            kind="secondary"
            title={say('Try again')}
            onPress={() => {
              setError('')
              setListings(null)
              load(true)
            }}
          />
        </View>
      ) : null}
      {suggestions.length && !query ? (
        <>
          <SectionLabel>{say('Suggested for your projects')}</SectionLabel>
          <Rows>
            {suggestions.map((entry) => (
              <CatalogRow
                key={`${entry.projectId}:${entry.name}`}
                name={entry.name}
                title={displayName(entry.name)}
                description={say('{project} has {file}', { project: entry.projectName, file: entry.file })}
                trust={entry.trust}
                onPress={() => openPlugin(entry.name)}
                onPressIn={() => ahead(entry.name)}
                action={
                  <IconButton
                    icon={X}
                    label={say('Dismiss {name}', { name: displayName(entry.name) })}
                    onPress={() => dismiss(entry)}
                  />
                }
              />
            ))}
          </Rows>
        </>
      ) : null}
      {mine.length && !query && (kind === 'all' || kind === 'plugin') ? (
        <>
          <SectionLabel>{say('Installed plugins')}</SectionLabel>
          <Rows>
            {mine.map((entry) => (
              <CatalogRow
                key={entry.id}
                name={entry.name}
                title={displayName(entry.name)}
                description={pluginUseSummary(
                  pluginUseOf(entry),
                  store.appPreferences[hostId]?.providerBinaries,
                  projects,
                  say,
                )}
                meta={[entry.enabled ? '' : say('Off'), entry.update ? say('Update') : ''].filter(Boolean).join(' · ')}
                trust={entry.trust}
                muted={!entry.enabled}
                onPress={() => setOpen({ kind: 'plugin', id: entry.id })}
              />
            ))}
          </Rows>
        </>
      ) : null}
      {kind === 'all' || kind === 'plugin' ? (
        <ClaudeCodeRows
          hostId={hostId}
          canAdminister={canAdminister}
          query={query}
          ramu={listings?.map((entry) => entry.name) ?? null}
          projects={projects}
          installedPlugins={installed}
          reviews={reviews}
        />
      ) : null}
      <SectionLabel>{query ? say('Results') : say('Catalogue')}</SectionLabel>
      {listings === null ? (
        <LoadingLine />
      ) : shown.length === 0 ? (
        <Card style={{ marginHorizontal: space.l }}>
          <Row style={{ paddingVertical: space.m }}>
            <RowLabel title={query ? say('Nothing matches.') : say('Nothing in this category yet.')} />
          </Row>
        </Card>
      ) : (
        <Rows>
          {shown.slice(0, limit).map((item) => (
            <CatalogRow
              key={item.key}
              name={item.name}
              title={item.kind === 'plugin' ? displayName(item.name) : item.title}
              description={item.refusal ?? (item.kind === 'mcp' ? say(item.description) : item.description)}
              meta={say(KIND_WORD[item.kind])}
              trust={item.trust}
              muted={!!item.refusal}
              onPress={openItem(item)}
              onPressIn={item.kind === 'plugin' ? () => ahead(item.name) : undefined}
              action={action(item)}
            />
          ))}
        </Rows>
      )}
      {shown.length > limit ? (
        <View style={{ alignItems: 'center', paddingTop: space.s }}>
          <Button kind="ghost" title={say('Show more')} onPress={() => setLimit(limit + PAGE)} />
        </View>
      ) : null}
      <Sheet open={!!open} onClose={close} title={title}>
        {open?.kind === 'category' ? (
          <SheetGroup>
            {(['all', ...PLUGIN_CATEGORIES] as const).map((value) => (
              <SheetOption
                key={value}
                title={value === 'all' ? say('Every category') : say(CATEGORY_LABEL[value])}
                selected={category === value}
                onPress={() => {
                  filter(setCategory, value)
                  setOpen(null)
                }}
              />
            ))}
          </SheetGroup>
        ) : open?.kind === 'review' ? (
          <PluginReviewBody
            key={open.ask.key}
            hostId={hostId}
            ask={open.ask}
            reviews={reviews}
            projects={projects}
            onDone={(plugin) => {
              if (plugin) {
                setSuggestions((list) => list.filter((entry) => entry.name !== plugin.name))
                setInstalled((list) => [...list.filter((entry) => entry.id !== plugin.id), plugin])
                setOpen({ kind: 'plugin', id: plugin.id })
              } else setOpen(null)
              load()
            }}
          />
        ) : openInstalled ? (
          <PluginDetailBody
            key={openInstalled.id}
            hostId={hostId}
            plugin={openInstalled}
            projects={projects}
            canAdminister={canAdminister}
            onReview={(ask) => setOpen({ kind: 'review', ask })}
            onChanged={(plugin) => {
              if (plugin) setInstalled((list) => list.map((entry) => (entry.id === plugin.id ? plugin : entry)))
              else setOpen(null)
              load()
            }}
          />
        ) : openListing ? (
          <PluginListingBody listing={openListing} />
        ) : null}
      </Sheet>
      <SkillInstallSheet hostId={hostId} preview={preview} onClose={() => setPreview(null)} onInstalled={load} />
    </View>
  )
}
