import { LoadingLine } from './LoadingLine'
import { ActionError } from './Screen'
import { useEffect, useRef, useState } from 'react'
import { Alert, View } from 'react-native'
import { translate } from '@ramu/shared/i18n'
import { providerName } from '@ramu/shared/providers/providers'
import { setupFromText, setupReachText, type ProjectSetup, type McpConnectorManagement } from '@ramu/shared/mcp'
import type { Memory } from '@ramu/shared/types'
import { isPersonal, personalMemoryPlan, type HostMemories } from '@ramu/shared/personalMemory'
import { matchesWords, searchWords } from '@ramu/shared/listView'
import { administerRefusal, type AdministerBlock } from '@ramu/shared/devicePermissions'
import { messageOf, optimistic } from '../runtime/customize'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, space } from '../theme'
import { BottomSearch } from './BottomSearch'
import { Button, Card, Chip, Divider, Row, SectionLabel, T, Toggle } from './ui'
import { ExtensionIcon, EXTENSION_ROW_DIVIDER } from './ExtensionIcon'
import { RowLabel } from './SettingRows'
import { saysChanged } from '../runtime/hostSubscription'

/** The host project id behind a phone project id (`<host>:<project>`). */
const hostProjectId = (id: string) => id.slice(id.indexOf(':') + 1)

/**
 * What agents on a host find in their own config and folders, as on the desktop's Customize: for every project or one
 * of them, the MCP servers (`mcp`) or skills (`skills`) each agent declares, who has each, and a switch that shares one
 * with every provider and account. A switch moves at once and goes back with the reason if the host refuses.
 */
export function AgentSetupSettings({ hostId, kind }: { hostId: string; kind: 'mcp' | 'skills' }) {
  const store = useStore()
  const t = (text: string, values?: Record<string, string | number>) => translate(store.language, text, values)
  const online = store.isOnline(hostId)
  const projects = store.projects.filter((project) => project.computerId === hostId)
  // Every project unless one is picked, as on the desktop: a project is where its own servers and exceptions show.
  const [projectId, setProjectId] = useState<string | null>(null)
  const [setup, setSetup] = useState<ProjectSetup | null>(null)
  const [mcp, setMcp] = useState<
    (McpConnectorManagement & { canAdminister: boolean; administerBlock?: AdministerBlock }) | null
  >(null)
  const [error, setError] = useState('')
  const [flips, setFlips] = useState<Record<string, boolean>>({})
  const runtime = useRef(store)
  runtime.current = store
  useEffect(() => {
    if (!online) return
    let active = true
    const read = () =>
      void runtime.current.invoke(hostId, 'mcpConnectors.status').then(
        (status) => {
          if (!active) return
          setMcp(status)
          setError('')
        },
        (reason: unknown) => active && setError(messageOf(reason)),
      )
    read()
    const unsubscribe = runtime.current.subscribe(hostId, (...[channel]) => {
      if (saysChanged(channel, 'mcp:changed')) read()
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [hostId, online])
  const [reads, setReads] = useState(0)
  // Another project's inventory starts from a spinner; a reread after a switch keeps the list in place.
  const choose = (id: string | null) => {
    setSetup(null)
    setProjectId(id)
  }
  useEffect(() => {
    if (!online) return
    let active = true
    // The same inventory the desktop's Customize reads: who has each server and skill, and where it comes from.
    const read = () =>
      void runtime.current.invoke(hostId, 'projects.setup', projectId ? hostProjectId(projectId) : null).then(
        (next) => {
          if (!active) return
          setSetup(next)
          setFlips({})
        },
        () => active && setSetup({ projectId: null, roots: [], mcp: [], skills: [], diagnostics: [] }),
      )
    read()
    const unsubscribe = runtime.current.subscribe(hostId, (...[channel]) => {
      if (saysChanged(channel, 'mcp:changed')) read()
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [hostId, online, projectId, reads])
  const canAdminister = mcp?.canAdminister === true
  const share = (key: string, shared: boolean, save: () => Promise<unknown>) =>
    void optimistic({
      apply: () => setFlips((all) => ({ ...all, [key]: shared })),
      revert: () => setFlips(({ [key]: _gone, ...rest }) => rest),
      save: async () => {
        await save()
        setReads((value) => value + 1)
      },
      failed: (reason) =>
        showError(`${t('Could not save')}: ${messageOf(reason)}`, {
          again: true,
        }),
    })
  const scope = projectId ? hostProjectId(projectId) : undefined
  const skills = setup ? [...setup.skills].sort((a, b) => a.name.localeCompare(b.name)) : null
  const exceptions = (count?: number) =>
    count ? t(count === 1 ? 'Different in 1 project' : 'Different in {count} projects', { count }) : null
  const transport = (server: ProjectSetup['mcp'][number]) =>
    server.transport.type === 'http'
      ? server.transport.url
      : [server.transport.command, ...server.transport.args].join(' ')
  const shareToggle = (
    item: Pick<ProjectSetup['skills'][number], 'name' | 'shared' | 'shareBlocked' | 'nativeProviders'>,
    key: string,
    save: (shared: boolean) => Promise<unknown>,
  ) => (
    <Toggle
      accessibilityLabel={t('Share {name} with every provider and account', { name: item.name })}
      value={flips[key] ?? item.shared}
      disabled={!canAdminister || !!item.shareBlocked || !item.nativeProviders.length}
      onValueChange={(shared) => share(key, shared, () => save(shared))}
    />
  )
  return (
    <View style={{ gap: space.s, paddingBottom: space.l }}>
      {!online ? (
        <T tone="text2" style={{ paddingHorizontal: space.l }}>
          {t('Reconnect to use these controls.')}
        </T>
      ) : null}
      <SectionLabel>{kind === 'mcp' ? t('In your agents’ config') : t('In your agents’ folders')}</SectionLabel>
      <T size={font.control} tone="text2" style={{ paddingHorizontal: space.l }}>
        {kind === 'mcp'
          ? t(
              'Servers each agent declares in its own files and in your projects. Sharing one gives it to every provider and account; new threads pick it up.',
            )
          : t(
              'Skills in each agent’s own folders and in your projects. Sharing one copies it to every provider and account that lacks it; the original files stay unchanged.',
            )}
      </T>
      {/* Sharing a skill takes more than changing one; for servers, Customize says so above its list. */}
      {kind === 'skills' && mcp && !canAdminister && store.mayUse(hostId, 'settings') ? (
        <T size={font.control} tone="text2" style={{ paddingHorizontal: space.l }}>
          {t(administerRefusal(mcp.administerBlock))}
        </T>
      ) : null}
      {error ? <ActionError style={{ paddingHorizontal: space.l }}>{error}</ActionError> : null}
      {projects.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s, paddingHorizontal: space.l }}>
          <Chip label={t('All projects')} selected={!projectId} small onPress={() => choose(null)} />
          {projects.map((project) => (
            <Chip
              key={project.id}
              label={project.name}
              selected={project.id === projectId}
              small
              onPress={() => choose(project.id)}
            />
          ))}
        </View>
      ) : null}
      {kind === 'mcp' ? (
        <Card style={{ marginHorizontal: space.l }}>
          {setup === null && online ? <LoadingLine /> : null}
          {setup && !setup.mcp.length && !mcp?.providerManaged?.length ? (
            <Row style={{ paddingVertical: space.m }}>
              <RowLabel title={t('No MCP servers found yet.')} />
            </Row>
          ) : null}
          {setup?.mcp.map((server, index) => (
            <View key={`${server.key}:${index}`}>
              {index ? <Divider {...EXTENSION_ROW_DIVIDER} /> : null}
              <Row style={{ paddingVertical: space.m }}>
                <ExtensionIcon name={server.name} />
                <RowLabel
                  title={server.name}
                  help={[
                    transport(server),
                    setupReachText(server, t, providerName),
                    exceptions(server.exceptions),
                    server.scope === 'project' ? t('This project only') : null,
                    server.managedConnectionId ? t('Connected through Ramu') : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                />
                {shareToggle(server, `mcp:${server.key}`, (shared) =>
                  runtime.current.invoke(hostId, 'mcpConnectors.share', server.key, shared, scope),
                )}
              </Row>
            </View>
          ))}
          {mcp?.providerManaged?.map((server, index) => (
            <View key={`${server.provider}:${server.name}:${index}`}>
              {index || setup?.mcp.length ? <Divider {...EXTENSION_ROW_DIVIDER} /> : null}
              <Row style={{ paddingVertical: space.m }}>
                <ExtensionIcon name={server.name} />
                <RowLabel
                  title={server.name}
                  help={t('Only {provider} has it, from its own settings', { provider: providerName(server.provider) })}
                />
              </Row>
            </View>
          ))}
        </Card>
      ) : (
        <Card style={{ marginHorizontal: space.l }}>
          {skills === null && online ? <LoadingLine /> : null}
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
                {shareToggle(skill, `skill:${skill.name}`, (shared) =>
                  runtime.current.invoke(hostId, 'skills.share', skill.name, shared, scope),
                )}
              </Row>
            </View>
          ))}
        </Card>
      )}
    </View>
  )
}

/** What agents remember on a host: search it, read an entry, and archive or restore it. */
export function MemoryList({ hostId }: { hostId: string }) {
  const store = useStore()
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
      if (saysChanged(channel, 'memory:changed')) setReload((value) => value + 1)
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
      (reason: unknown) => Alert.alert(messageOf(reason)),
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
        {memories === null && online ? <LoadingLine /> : null}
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
                  <T size={font.body} tone="text2" selectable>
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
