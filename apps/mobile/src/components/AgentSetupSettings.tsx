import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, View } from 'react-native'
import { translate } from '@ramu/shared/i18n'
import { providerName } from '@ramu/shared/providers/providers'
import { setupFromText, setupReachText, type ProjectSetup, type McpConnectorManagement } from '@ramu/shared/mcp'
import type { Memory } from '@ramu/shared/types'
import { isPersonal, personalMemoryPlan, type HostMemories } from '@ramu/shared/personalMemory'
import { matchesWords, searchWords } from '@ramu/shared/listView'
import { useStore } from '../runtime/store'
import { font, space, useTheme } from '../theme'
import { BottomSearch } from './BottomSearch'
import { Button, Card, Chip, Divider, Row, SectionLabel, T } from './ui'
import { EXTENSION_ROW_INSET, ExtensionIcon } from './ExtensionIcon'
import { RowLabel } from './SettingRows'

const STATUS_LABEL: Record<McpConnectorManagement['connections'][number]['status'], string> = {
  disabled: 'Off',
  'not-connected': 'Not connected',
  connecting: 'Connecting',
  connected: 'Connected',
  failed: 'Failed',
  unsupported: 'Unsupported',
  'sign-in-required': 'Sign-in required',
  'insufficient-permission': 'Insufficient permission',
}

/** The host project id behind a phone project id (`<host>:<project>`). */
const hostProjectId = (id: string) => id.slice(id.indexOf(':') + 1)

/**
 * What agents on a host start with beyond the prompt, as on the desktop's Agent setup: for every project or one of them,
 * the MCP servers and skills agents get and who has each. Sharing, adding servers, signing in and approving tools stay on
 * the host, which holds the credentials.
 */
export function AgentSetupSettings({ hostId }: { hostId: string }) {
  const store = useStore()
  const { c } = useTheme()
  const t = (text: string, values?: Record<string, string | number>) => translate(store.language, text, values)
  const online = store.isOnline(hostId)
  const projects = store.projects.filter((project) => project.computerId === hostId)
  // Every project unless one is picked, as on the desktop: a project is where its own servers and exceptions show.
  const [projectId, setProjectId] = useState<string | null>(null)
  const [setup, setSetup] = useState<ProjectSetup | null>(null)
  const [mcp, setMcp] = useState<McpConnectorManagement | null>(null)
  const [error, setError] = useState('')
  const runtime = useRef(store)
  runtime.current = store
  useEffect(() => {
    if (!online) return
    let active = true
    const read = () =>
      void runtime.current.invoke(hostId, 'mcpConnectors.status').then(
        (status) => active && setMcp(status),
        (reason: unknown) => active && setError(reason instanceof Error ? reason.message : String(reason)),
      )
    read()
    const unsubscribe = runtime.current.subscribe(hostId, (...[channel]) => {
      if (channel === 'mcp:changed') read()
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [hostId, online])
  useEffect(() => {
    setSetup(null)
    if (!online) return
    let active = true
    // The same inventory the desktop's Agent setup reads: who has each server and skill, and where it comes from.
    const read = () =>
      void runtime.current.invoke(hostId, 'projects.setup', projectId ? hostProjectId(projectId) : null).then(
        (next) => active && setSetup(next),
        () => active && setSetup({ projectId: null, roots: [], mcp: [], skills: [], diagnostics: [] }),
      )
    read()
    const unsubscribe = runtime.current.subscribe(hostId, (...[channel]) => {
      if (channel === 'mcp:changed') read()
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [hostId, online, projectId])
  const skills = setup ? [...setup.skills].sort((a, b) => a.name.localeCompare(b.name)) : null
  const exceptions = (count?: number) =>
    count ? t(count === 1 ? 'Different in 1 project' : 'Different in {count} projects', { count }) : null
  const transport = (server: ProjectSetup['mcp'][number]) =>
    server.transport.type === 'http'
      ? server.transport.url
      : [server.transport.command, ...server.transport.args].join(' ')
  return (
    <View style={{ gap: space.s, paddingBottom: space.l }}>
      {!online ? (
        <T tone="text2" style={{ paddingHorizontal: space.l }}>
          {t('Reconnect to use these controls.')}
        </T>
      ) : null}
      {error ? (
        <T tone="bad" style={{ paddingHorizontal: space.l }}>
          {error}
        </T>
      ) : null}
      {projects.length ? (
        <>
          <SectionLabel>{t('Applies to')}</SectionLabel>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s, paddingHorizontal: space.l }}>
            <Chip label={t('All projects')} selected={!projectId} small onPress={() => setProjectId(null)} />
            {projects.map((project) => (
              <Chip
                key={project.id}
                label={project.name}
                selected={project.id === projectId}
                small
                onPress={() => setProjectId(project.id)}
              />
            ))}
          </View>
        </>
      ) : null}
      <SectionLabel>{t('MCP servers')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        {setup === null && online ? <ActivityIndicator color={c.accent} style={{ padding: space.m }} /> : null}
        {setup && !setup.mcp.length ? (
          <Row style={{ paddingVertical: space.m }}>
            <RowLabel title={t('No MCP servers found yet.')} />
          </Row>
        ) : null}
        {setup?.mcp.map((server, index) => (
          <View key={`${server.key}:${index}`}>
            {index ? <Divider inset={EXTENSION_ROW_INSET} /> : null}
            <Row style={{ paddingVertical: space.m }}>
              <ExtensionIcon computerId={hostId} name={server.name} />
              <RowLabel
                title={server.name}
                help={[
                  transport(server),
                  setupReachText(server, t, providerName),
                  exceptions(server.exceptions),
                  server.scope === 'project' ? t('This project only') : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              />
            </Row>
          </View>
        ))}
      </Card>
      <T size={font.control} tone="text2" style={{ paddingHorizontal: space.l }}>
        {t('Change sharing in Settings → Connectors and skills on the host.')}
      </T>
      <SectionLabel>{t('Ramu connections')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        {!mcp && online && !error ? <ActivityIndicator color={c.accent} style={{ padding: space.m }} /> : null}
        {mcp && !mcp.connections.length && !mcp.providerManaged?.length ? (
          <Row style={{ paddingVertical: space.m }}>
            <RowLabel
              title={t('No shared servers yet')}
              help={t('Add one in Settings → Connectors and skills on the host.')}
            />
          </Row>
        ) : null}
        {mcp?.connections.map(({ connection, status, reason, toolCount, plugin }, index) => (
          <View key={connection.id}>
            {index ? <Divider inset={EXTENSION_ROW_INSET} /> : null}
            <Row style={{ paddingVertical: space.m }}>
              <ExtensionIcon computerId={hostId} name={connection.name} />
              <RowLabel
                title={connection.name}
                help={[
                  t(STATUS_LABEL[status]),
                  plugin ? t('From the {0} plugin', { 0: plugin.name }) : null,
                  toolCount != null ? t('{count} tools', { count: toolCount }) : null,
                  connection.providers.map(providerName).join(', '),
                  reason ?? null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              />
            </Row>
          </View>
        ))}
        {mcp?.providerManaged?.map((server, index) => (
          <View key={`${server.provider}:${server.name}:${index}`}>
            {index || mcp.connections.length ? <Divider inset={EXTENSION_ROW_INSET} /> : null}
            <Row style={{ paddingVertical: space.m }}>
              <ExtensionIcon computerId={hostId} name={server.name} />
              <RowLabel
                title={server.name}
                help={t('Only {provider} has it, from its own settings', { provider: providerName(server.provider) })}
              />
            </Row>
          </View>
        ))}
      </Card>
      <T size={font.control} tone="text2" style={{ paddingHorizontal: space.l }}>
        {t('Add servers, sign in and approve their tools on the host. It keeps the credentials.')}
      </T>
      <SectionLabel>{t('Skills')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        {skills === null && online ? <ActivityIndicator color={c.accent} style={{ padding: space.m }} /> : null}
        {skills && !skills.length ? (
          <Row style={{ paddingVertical: space.m }}>
            <RowLabel
              title={t('No skills found')}
              help={t('Skills in a project or your provider folders show here.')}
            />
          </Row>
        ) : null}
        {skills?.map((skill, index) => (
          <View key={`${skill.name}:${index}`}>
            {index ? <Divider inset={space.l} /> : null}
            <Row style={{ paddingVertical: space.m }}>
              <RowLabel
                title={skill.name}
                description={skill.description ?? ''}
                help={[
                  setupReachText(skill, t, providerName),
                  skill.sources.length ? t('From {places}', { places: setupFromText(skill.sources, t) }) : null,
                  exceptions(skill.exceptions),
                  skill.nameConflict ? t('Different content shares this name') : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              />
            </Row>
          </View>
        ))}
      </Card>
    </View>
  )
}

/** What agents remember on a host: search it, read an entry, and archive or restore it. */
export function MemoryList({ hostId }: { hostId: string }) {
  const store = useStore()
  const { c } = useTheme()
  const t = (text: string, values?: Record<string, string | number>) => translate(store.language, text, values)
  const online = store.isOnline(hostId)
  const owner = store.computers.find((computer) => computer.id === hostId)?.access !== 'viewer'
  const [memories, setMemories] = useState<Memory[] | null>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [archived, setArchived] = useState(false)
  const runtime = useRef(store)
  runtime.current = store
  const [reload, setReload] = useState(0)
  useEffect(() => {
    if (!online) return
    let active = true
    void runtime.current.invoke(hostId, 'memory.get').then(
      (snapshot) => active && setMemories(snapshot.memories),
      () => active && setMemories([]),
    )
    const unsubscribe = runtime.current.subscribe(hostId, (...[channel]) => {
      if (channel === 'memory:changed') setReload((value) => value + 1)
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [hostId, online, reload])
  const words = searchWords(query)
  const shown = (memories ?? [])
    .filter((memory) => (memory.status === 'archived') === archived)
    .filter((memory) => matchesWords(`${memory.title} ${memory.content} ${memory.tags.join(' ')}`, words))
    .sort((a, b) => b.importance - a.importance || a.title.localeCompare(b.title))
  /** A personal note archived or restored here is changed the same way on the person's other hosts that are online. */
  const spread = async () => {
    const live = runtime.current
    const online = live.computers.filter((computer) => live.isOnline(computer.id))
    if (online.length < 2) return
    const hosts = (
      await Promise.all(
        online.map((computer) =>
          live.invoke(computer.id, 'memory.get').then(
            (snapshot): HostMemories => ({ hostId: computer.id, memories: snapshot.memories }),
            () => null,
          ),
        ),
      )
    ).filter((entry): entry is HostMemories => !!entry)
    for (const delivery of personalMemoryPlan(hosts)) {
      const from = online.find((computer) => computer.id === delivery.from)?.name ?? delivery.from
      await live.invoke(delivery.to, 'memory.adopt', delivery.notes, from).catch(() => {})
    }
  }
  const act = (memory: Memory) => {
    const method = memory.status === 'archived' ? 'memory.restore' : 'memory.archive'
    void runtime.current.invoke(hostId, method, memory.id).then(
      () => {
        setReload((value) => value + 1)
        if (isPersonal(memory)) void spread().catch(() => {})
      },
      (reason: unknown) => Alert.alert(reason instanceof Error ? reason.message : String(reason)),
    )
  }
  return (
    <View style={{ gap: space.s, paddingBottom: space.l }}>
      <SectionLabel
        right={
          <Chip
            label={archived ? t('Archived') : t('Active')}
            small
            selected={archived}
            onPress={() => setArchived((value) => !value)}
          />
        }
      >
        {t('Memories')}
      </SectionLabel>
      <View style={{ paddingHorizontal: space.l }}>
        <BottomSearch value={query} onChangeText={setQuery} placeholder={t('Search memories')} />
      </View>
      <Card style={{ marginHorizontal: space.l }}>
        {memories === null && online ? <ActivityIndicator color={c.accent} style={{ padding: space.m }} /> : null}
        {memories && !shown.length ? (
          <Row style={{ paddingVertical: space.m }}>
            <RowLabel title={archived ? t('Nothing archived') : t('No memories yet')} />
          </Row>
        ) : null}
        {shown.slice(0, 100).map((memory, index) => (
          <View key={memory.id}>
            {index ? <Divider inset={space.l} /> : null}
            <Row
              style={{ paddingVertical: space.m, flexDirection: 'column', alignItems: 'stretch', gap: space.s }}
              onPress={() => setOpen((current) => (current === memory.id ? null : memory.id))}
              accessibilityState={{ expanded: open === memory.id }}
            >
              <RowLabel title={memory.title} help={memory.tags.length ? memory.tags.join(', ') : undefined} />
              {open === memory.id ? (
                <>
                  <T size={14} tone="text2" selectable>
                    {memory.content}
                  </T>
                  {owner ? (
                    <View style={{ flexDirection: 'row' }}>
                      <Button
                        kind="secondary"
                        title={memory.status === 'archived' ? t('Restore') : t('Archive')}
                        disabled={!online}
                        onPress={() => act(memory)}
                      />
                    </View>
                  ) : null}
                </>
              ) : null}
            </Row>
          </View>
        ))}
      </Card>
    </View>
  )
}
