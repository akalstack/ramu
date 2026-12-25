import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Alert, View } from 'react-native'
import { useRouter } from 'expo-router'
import {
  FINISHED_WORK_CALLS,
  FINISHED_WORK_CHOICES,
  HOST_ONLY_PROJECT_SETTINGS,
  finishedWorkSource,
  type PhoneProjectSettingId,
  type ProjectSettingGroup,
} from '@ramu/shared/projectSettings'
import type { FinishedWork, ProjectFinishedWork, Repository } from '@ramu/shared/types'
import { moveProject } from '@ramu/shared/workspace/projectOrder'
import {
  ArrowDown,
  ArrowUp,
  Archive,
  Image,
  Link2,
  ListChecks,
  Pencil,
  Sparkles,
  Trash2,
  Unlink,
  UsersRound,
} from '../icons'
import { useSay } from '../i18n'
import { projectIdentity, useHostIdentities } from '../runtime/identities'
import { loadProjectIcons, hostProjectId } from '../runtime/projectIcons'
import { phoneProjectSettingGroups, projectWriteBlock } from '../runtime/projectSettingsModel'
import { pickFolder } from '../runtime/folderPick'
import { lacksMethod } from '../runtime/renameDraft'
import { useStore } from '../runtime/store'
import type { MobileProject } from '../runtime/types'
import { VIEW_ONLY_WRITE_NOTICE } from '../runtime/viewerAccess'
import { font, space } from '../theme'
import { LoadingLine } from './LoadingLine'
import { NameForm } from './NameForm'
import { ProjectCommandSettings } from './ProjectCommandSettings'
import { ProjectIcon } from './ProjectIcon'
import { ProjectIconSheet } from './ProjectIconSheet'
import { ProjectRoutingSettings } from './ProjectRoutingSettings'
import { SheetGroup, SheetOption } from './SheetOptions'
import { useBulkThreadActions } from './BulkThreadActions'
import { confirmDisconnect, readRepositoryUses } from './confirmDisconnect'
import { archivableChats, confirmRemoveProject } from './projectActionRuns'
import { Sheet, T } from './ui'
import { SheetSlot } from './SheetSlot'

type Finished =
  { state: 'loading' } | { state: 'ready'; value: ProjectFinishedWork } | { state: 'old' } | { state: 'error' }
type Open = 'name' | 'icon' | 'routing' | 'identity' | 'commands' | null

/**
 * One project's settings, from the same shared list as the desktop's project menu (`@ramu/shared/projectSettings`): what
 * a thread does with finished work, the project's names, icon, identity and saved commands, its repositories, and
 * archiving or removing it. They are kept on the project's host (saved commands, in the repository's ramu.json), so a
 * change here shows on every device. A host too old for a setting leaves that row out, one that is offline or
 * view-only shows them read only.
 */
export function ProjectSettingsPage({ project, onGone }: { project: MobileProject; onGone: () => void }) {
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  const bulk = useBulkThreadActions()
  const host = store.computers.find((entry) => entry.id === project.computerId)
  const block = projectWriteBlock(host)
  const raw = hostProjectId(project.computerId, project.id)
  const hostProjects = store.projects
    .filter((entry) => entry.computerId === project.computerId)
    .map((entry) => hostProjectId(entry.computerId, entry.id))
  const identities = useHostIdentities(project.computerId)
  const identity = projectIdentity(identities, project.id)
  const archivable = archivableChats(store.chats, project)
  const [open, setOpen] = useState<Open>(null)
  const [finished, setFinished] = useState<Finished>({ state: 'loading' })
  const [saving, setSaving] = useState(false)
  const [repos, setRepos] = useState<Repository[] | null>(null)
  const latest = useRef({ store, block })
  latest.current = { store, block }
  const online = block !== 'offline'

  // Repositories first: a project with none has nothing a thread could finish, so the desktop shows no choice there either.
  const hasRepos = project.repos.length > 0
  useEffect(() => {
    if (!online || !hasRepos) return
    let alive = true
    store.invoke(project.computerId, FINISHED_WORK_CALLS[0], raw).then(
      (value) => alive && setFinished({ state: 'ready', value }),
      (error: unknown) => alive && setFinished({ state: lacksMethod(error) ? 'old' : 'error' }),
    )
    return () => {
      alive = false
    }
    // The page reads again when its project or host changes, not on every store update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.computerId, raw, online, hasRepos])

  const readRepos = useCallback(() => {
    if (!latest.current.store.isOnline(project.computerId)) return
    latest.current.store.invoke(project.computerId, 'repos.list', raw).then(setRepos, () => setRepos(null))
  }, [project.computerId, raw])
  useEffect(readRepos, [readRepos, project.repos.length])

  const failure = (title: string) => (error: unknown) =>
    Alert.alert(say(title), error instanceof Error ? error.message : String(error))
  // A change goes to the host once, and only while this phone may still write there.
  const write = async (title: string, change: () => Promise<unknown>) => {
    if (latest.current.block) return false
    try {
      await change()
      await latest.current.store.refresh(project.computerId)
      return true
    } catch (error) {
      failure(title)(error)
      return false
    }
  }

  const choose = async (choice: FinishedWork) => {
    if (saving || latest.current.block) return
    setSaving(true)
    try {
      const value = await store.invoke(project.computerId, FINISHED_WORK_CALLS[1], raw, choice)
      setFinished({ state: 'ready', value })
    } catch (error) {
      failure('Finished work')(error)
    } finally {
      setSaving(false)
    }
  }

  const connect = () => {
    if (block) return
    void pickFolder(() =>
      router.push({
        pathname: '/folders',
        params: { purpose: 'parent', ...(project.root ? { start: project.root } : {}), computer: project.computerId },
      }),
    ).then((dir) => {
      if (dir)
        void write('Connect a repository…', () => store.invoke(project.computerId, 'repos.add', raw, dir)).then(
          (done) => done && readRepos(),
        )
    })
  }

  const disconnect = async (repo: Repository) => {
    if (latest.current.block) return
    const invoke = latest.current.store.invoke
    try {
      const detach = await confirmDisconnect(
        () => readRepositoryUses(invoke, project.computerId, repo.id),
        say,
        repo.name,
        (taskId) =>
          router.push({
            pathname: '/chat/[id]',
            params: { id: latest.current.store.resolveChat(project.computerId, taskId) },
          }),
      )
      if (!detach) return
      const done = await write('Repositories', () =>
        detach.length
          ? invoke(project.computerId, 'repos.remove', repo.id, { detach })
          : invoke(project.computerId, 'repos.remove', repo.id),
      )
      if (done) readRepos()
    } catch (error) {
      failure('Repositories')(error)
    }
  }

  const rows: Record<PhoneProjectSettingId, ReactNode> = {
    'finished-work': hasRepos ? (
      <FinishedWorkRows
        finished={finished}
        saving={saving}
        blocked={block !== null}
        onChoose={(choice) => void choose(choice)}
        hostName={host?.name ?? ''}
      />
    ) : null,
    name: (
      <SheetOption
        icon={Pencil}
        title={say('Rename')}
        help={project.name}
        disabled={block !== null}
        onPress={() => setOpen('name')}
      />
    ),
    icon: (
      <SheetOption icon={Image} title={say('Change icon…')} disabled={block !== null} onPress={() => setOpen('icon')} />
    ),
    routing: (
      <SheetOption
        icon={Sparkles}
        title={say('Names for Choose for me…')}
        help={[...(project.aliases ?? []), project.description ?? ''].filter(Boolean).join(' · ') || undefined}
        disabled={block !== null}
        onPress={() => setOpen('routing')}
      />
    ),
    identity:
      identity && identities ? (
        <SheetOption
          icon={UsersRound}
          title={say('Identity')}
          help={identities.settings.identities.find((entry) => entry.id === identity.identityId)?.name}
          disabled={block !== null}
          onPress={() => setOpen('identity')}
        />
      ) : null,
    order: (
      <>
        {([-1, 1] as const).map((by) => {
          const order = moveProject(hostProjects, raw, by)
          return order ? (
            <SheetOption
              key={by}
              icon={by < 0 ? ArrowUp : ArrowDown}
              title={say(by < 0 ? 'Move up' : 'Move down')}
              disabled={block !== null}
              onPress={() =>
                void write('Could not update repository', () => store.reorderProjects(project.computerId, order))
              }
            />
          ) : null
        })}
      </>
    ),
    commands: (
      <SheetOption
        icon={ListChecks}
        title={say('Saved commands…')}
        help={say('Shared ones are kept in the repository’s ramu.json; the rest stay on {0}.', {
          0: host?.name ?? say('this host'),
        })}
        disabled={block !== null}
        onPress={() => setOpen('commands')}
      />
    ),
    repositories: (
      <>
        {(repos ?? []).map((repo) => (
          <SheetOption
            key={repo.id}
            icon={Link2}
            title={repo.name}
            help={repo.root}
            disabled={block !== null || (repos?.length ?? 0) < 2}
            trailing={(repos?.length ?? 0) > 1 ? <T tone="text2">{say('Disconnect')}</T> : null}
            onPress={() => void disconnect(repo)}
          />
        ))}
        <SheetOption icon={Link2} title={say('Connect a repository…')} disabled={block !== null} onPress={connect} />
      </>
    ),
    archive: archivable.length ? (
      <SheetOption
        icon={Archive}
        title={say('Archive threads')}
        help={say(archivable.length === 1 ? '1 open thread' : '{0} open threads', { 0: archivable.length })}
        disabled={block !== null}
        onPress={() => void bulk.archive(archivable)}
      />
    ) : null,
    remove: (
      <SheetOption
        icon={Trash2}
        danger
        title={say('Remove repository…')}
        disabled={block !== null}
        onPress={() =>
          confirmRemoveProject(
            say,
            project.name,
            () =>
              void write('Could not update repository', () =>
                store.invoke(project.computerId, 'projects.remove', raw, { deleteThreads: true }),
              ).then((done) => done && onGone()),
          )
        }
      />
    ),
  }
  // A host too old to know a setting leaves its row out rather than showing one that fails.
  const groups = phoneProjectSettingGroups((id) => !(id === 'finished-work' && finished.state === 'old'))
  const footers: Partial<Record<ProjectSettingGroup, string>> = {
    Identity: say('Saved on {0}, so every device shows it.', { 0: host?.name ?? say('this host') }),
  }
  const leftOut = HOST_ONLY_PROJECT_SETTINGS.map((entry) => say(entry.label)).join(', ')
  return (
    <View style={{ gap: space.m }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.l }}>
        <ProjectIcon project={project} size={36} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <T weight="600" numberOfLines={1}>
            {project.name}
          </T>
          <T size={font.caption} tone="text2" numberOfLines={1}>
            {project.root ?? say('No folder')}
          </T>
        </View>
      </View>
      {block === 'viewer' ? (
        <T tone="text2" style={{ paddingHorizontal: space.l }}>
          {VIEW_ONLY_WRITE_NOTICE[store.language]}
        </T>
      ) : null}
      {block === 'offline' ? (
        <T tone="text2" style={{ paddingHorizontal: space.l }}>
          {say('Reconnect to use these controls.')}
        </T>
      ) : null}
      {groups.map(({ group, ids }) => {
        const visible = ids.filter((id) => rows[id] !== null)
        if (!visible.length) return null
        return (
          <SheetGroup key={group} title={say(group)} footer={footers[group]}>
            {visible.map((id) => (
              <View key={id}>{rows[id]}</View>
            ))}
          </SheetGroup>
        )
      })}
      <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l }}>
        {say('On the host only: {0}.', { 0: leftOut })}
      </T>

      <SheetSlot>
        {open === 'name' ? (
          <Sheet open title={say('Rename repository')} onClose={() => setOpen(null)}>
            <NameForm
              current={project.name}
              label={say('Repository name')}
              placeholder={say('Repository name')}
              disabled={block !== null}
              onSave={async (next) => {
                if (latest.current.block) throw new Error(say('Host is offline'))
                await store.invoke(project.computerId, 'projects.rename', raw, next)
                await store.refresh(project.computerId)
                setOpen(null)
              }}
              onCancel={() => setOpen(null)}
            />
          </Sheet>
        ) : null}
      </SheetSlot>
      <SheetSlot>
        {open === 'icon' ? (
          <ProjectIconSheet
            key={project.id}
            project={project}
            open
            readOnly={block === 'viewer'}
            onClose={() => {
              setOpen(null)
              void loadProjectIcons(store, project.computerId, true)
            }}
          />
        ) : null}
      </SheetSlot>
      <SheetSlot>
        {open === 'routing' ? (
          <ProjectRoutingSettings key={project.id} project={project} onClose={() => setOpen(null)} />
        ) : null}
      </SheetSlot>
      <SheetSlot>
        {open === 'commands' ? (
          <ProjectCommandSettings
            key={project.id}
            hostId={project.computerId}
            projectId={raw}
            projectName={project.name}
            open
            onClose={() => setOpen(null)}
          />
        ) : null}
      </SheetSlot>
      <SheetSlot>
        {open === 'identity' && identity && identities ? (
          <Sheet open title={say('Identity')} onClose={() => setOpen(null)}>
            <SheetGroup>
              {identities.settings.identities.map((entry) => (
                <SheetOption
                  key={entry.id}
                  icon={UsersRound}
                  title={entry.name}
                  selected={entry.id === identity.identityId}
                  disabled={block !== null}
                  onPress={() => {
                    setOpen(null)
                    void write('Identity', () => store.invoke(project.computerId, 'identities.pin', raw, entry.id))
                  }}
                />
              ))}
              {identity.reason === 'pinned' ? (
                <SheetOption
                  icon={Unlink}
                  title={say('Follow its rules')}
                  disabled={block !== null}
                  onPress={() => {
                    setOpen(null)
                    void write('Identity', () => store.invoke(project.computerId, 'identities.pin', raw, null))
                  }}
                />
              ) : null}
            </SheetGroup>
          </Sheet>
        ) : null}
      </SheetSlot>
    </View>
  )
}

/** The choice of what a finished code change becomes, marked Default while the project has made none of its own. */
function FinishedWorkRows({
  finished,
  saving,
  blocked,
  hostName,
  onChoose,
}: {
  finished: Finished
  saving: boolean
  blocked: boolean
  hostName: string
  onChoose: (choice: FinishedWork) => void
}) {
  const say = useSay()
  if (finished.state === 'loading') return <LoadingLine label={say('Loading…')} />
  if (finished.state === 'error')
    return (
      <T tone="text2" style={{ padding: space.l }}>
        {say('Couldn’t read this setting from {0}.', { 0: hostName })}
      </T>
    )
  if (finished.state === 'old') return null
  const { value, own } = finishedWorkSource(finished.value)
  return (
    <>
      {FINISHED_WORK_CHOICES.map((choice) => (
        <SheetOption
          key={choice.value}
          title={say(choice.label)}
          help={[say(choice.help), choice.value === value && !own ? say('Default') : ''].filter(Boolean).join(' · ')}
          selected={choice.value === value}
          disabled={blocked || saving}
          onPress={() => onChoose(choice.value)}
        />
      ))}
    </>
  )
}
