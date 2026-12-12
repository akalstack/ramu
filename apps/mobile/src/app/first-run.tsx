import { useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import {
  clockText,
  FIRST_RUN_TARGET_MS,
  FIRST_THREAD_PROMPT,
  FIRST_THREAD_TITLE,
  type FirstRunStep,
  type FirstRunView,
} from '@ramu/shared/firstRun'
import { connectedCount, providerName, type ProviderStatus } from '@ramu/shared/providers/providers'
import type { RecentRepository } from '@ramu/shared/workspace/hostFolders'
import type { Project } from '@ramu/shared/types'
import { Check, FolderGit2, FolderPlus, Plug } from '../icons'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { useSay } from '../i18n'
import { font, space, useTheme } from '../theme'
import { Header, PageScrollView, Screen } from '../components/Screen'
import { GroupRow } from '../components/ListRow'
import { Button, InsetGroup, T, TextField } from '../components/ui'

const STEP_NAMES: Record<FirstRunStep, string> = {
  provider: 'Connect a provider',
  projects: 'Add projects',
  thread: 'Start your first thread',
}

/**
 * The host's first run from the phone: the same three steps the computer shows (connect a provider, add projects, start
 * the first thread), each done, skipped or next, with the time each took. The host keeps the record, so a step done on
 * either device shows done on both.
 */
export default function FirstRun() {
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  const { c } = useTheme()
  const params = useLocalSearchParams<{ computer?: string }>()
  const computerId = params.computer ?? store.selected ?? ''
  const [view, setView] = useState<FirstRunView | null>(null)
  const [statuses, setStatuses] = useState<ProviderStatus[] | null>(null)
  const [projects, setProjects] = useState<Project[]>([])
  const [recent, setRecent] = useState<RecentRepository[] | null>(null)
  const [projectPick, setProjectPick] = useState<string | null>(null)
  const [prompt, setPrompt] = useState(() => say(FIRST_THREAD_PROMPT))
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    if (!computerId) return
    const report = (e: unknown) => showError(String(e instanceof Error ? e.message : e))
    store.invoke(computerId, 'firstRun.get').then(setView, report)
    store.invoke(computerId, 'providers.status').then(setStatuses, () => setStatuses([]))
    store.invoke(computerId, 'projects.list').then(setProjects, report)
    store.invoke(computerId, 'folders.recentRepositories').then(setRecent, () => setRecent([]))
  }, [computerId, store])
  // Back from the folder picker or a sign-in, the steps read the host again.
  useFocusEffect(load)
  useEffect(() => setPrompt(say(FIRST_THREAD_PROMPT)), [say])

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    try {
      await work()
    } catch (e) {
      showError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const mark = (step: FirstRunStep, skipped = false) =>
    run(async () => setView(await store.invoke(computerId, 'firstRun.mark', step, skipped)))
  const finish = () =>
    run(async () => {
      await store.invoke(computerId, 'firstRun.finish')
      if (router.canGoBack()) router.back()
      else router.replace('/')
    })
  const add = (repo: RecentRepository) =>
    run(async () => {
      await store.invoke(computerId, 'folders.addProject', repo.path)
      await store.refresh(computerId)
      setProjects(await store.invoke(computerId, 'projects.list'))
      setView(await store.invoke(computerId, 'firstRun.get'))
    })
  const projectId =
    projectPick && projects.some((project) => project.id === projectPick) ? projectPick : (projects[0]?.id ?? null)
  const start = () =>
    run(async () => {
      if (!projectId || !prompt.trim()) return
      const { task } = await store.invoke(
        computerId,
        'thread.begin',
        { projectId, title: say(FIRST_THREAD_TITLE), mode: 'current' },
        undefined,
        prompt.trim(),
        undefined,
        [],
        [],
      )
      setView(await store.invoke(computerId, 'firstRun.mark', 'thread'))
      await store.refresh(computerId, true)
      router.push({ pathname: '/chat/[id]', params: { id: store.resolveChat(computerId, task.id) } })
    })

  const stateOf = (step: FirstRunStep) => view?.steps.find((entry) => entry.step === step)
  const status = (step: FirstRunStep) => {
    const entry = stateOf(step)
    if (!entry) return ''
    if (entry.state === 'done') return entry.ms === null ? say('Done') : say('Done in {0}', { 0: clockText(entry.ms) })
    if (entry.state === 'skipped') return say('Skipped')
    return entry.state === 'current' ? say('Next') : say('Later')
  }
  const open = (step: FirstRunStep) => {
    const state = stateOf(step)?.state
    return state === 'current' || state === 'skipped'
  }
  const connected = statuses?.filter((entry) => entry.installed && entry.enabled) ?? []
  const roots = new Set(projects.flatMap((project) => (project.root ? [project.root] : [])))
  const total = view?.totalMs ?? null

  const section = (step: FirstRunStep) => (
    <View style={{ gap: space.xs, paddingHorizontal: space.l }}>
      <T accessibilityRole="header" size={font.control} weight="600">
        {say(STEP_NAMES[step])}
      </T>
      <T size={font.caption} tone={stateOf(step)?.state === 'done' ? 'ok' : 'text2'}>
        {status(step)}
      </T>
    </View>
  )
  const skip = (step: FirstRunStep) =>
    open(step) && stateOf(step)?.state !== 'skipped' ? (
      <Button
        kind="link"
        size="sm"
        title={say('Skip this step')}
        disabled={busy}
        onPress={() => void mark(step, true)}
      />
    ) : null

  return (
    <Screen>
      <Header modal title={say('Getting started')} />
      <PageScrollView
        fullWidth
        contentContainerStyle={{ paddingTop: space.m, paddingBottom: space.xl * 2, gap: space.l }}
      >
        {total !== null ? (
          <T style={{ paddingHorizontal: space.l }} accessibilityRole="text">
            {total <= FIRST_RUN_TARGET_MS
              ? say('Set up in {0}, under five minutes.', { 0: clockText(total) })
              : say('Set up in {0}.', { 0: clockText(total) })}
          </T>
        ) : (
          <T tone="text2" style={{ paddingHorizontal: space.l }}>
            {say('About five minutes')}
          </T>
        )}

        {section('provider')}
        <InsetGroup>
          {statuses === null ? (
            <GroupRow icon={Plug} title={say('Looking for installed agents…')} />
          ) : (
            connected.map((entry) => (
              <GroupRow
                key={entry.provider}
                icon={Plug}
                title={providerName(entry.provider)}
                detail={entry.signIn?.default?.signedIn === false ? say('Not signed in') : say('Signed in')}
                meta={entry.signIn?.default?.signedIn === false ? null : <Check size={16} color={c.ok} />}
              />
            ))
          )}
          {statuses !== null && connectedCount(statuses) === 0 ? (
            <GroupRow
              icon={Plug}
              title={say('Sign in to an agent')}
              onPress={() => router.push({ pathname: '/settings/[section]', params: { section: 'account' } })}
            />
          ) : null}
        </InsetGroup>
        {skip('provider')}

        {section('projects')}
        <InsetGroup>
          {projects.slice(0, 5).map((project) => (
            <GroupRow key={project.id} icon={FolderGit2} title={project.name} meta={<Check size={16} color={c.ok} />} />
          ))}
          {(recent ?? [])
            .filter((repo) => !roots.has(repo.path))
            .slice(0, 8)
            .map((repo) => (
              <GroupRow
                key={repo.path}
                icon={FolderGit2}
                title={repo.name}
                detail={repo.path}
                action={
                  <Button
                    size="sm"
                    kind="secondary"
                    title={say('Add')}
                    accessibilityLabel={say('Add {0}', { 0: repo.name })}
                    disabled={busy}
                    onPress={() => void add(repo)}
                  />
                }
              />
            ))}
          <GroupRow
            icon={FolderPlus}
            title={say('Add folder or clone…')}
            onPress={() => router.push({ pathname: '/folders', params: { computer: computerId } })}
          />
        </InsetGroup>
        {open('projects') && projects.length > 0 ? (
          <View style={{ paddingHorizontal: space.l }}>
            <Button title={say('Continue')} disabled={busy} onPress={() => void mark('projects')} />
          </View>
        ) : null}
        {skip('projects')}

        {section('thread')}
        {projects.length > 0 ? (
          <>
            <InsetGroup>
              {projects.slice(0, 5).map((project) => (
                <GroupRow
                  key={project.id}
                  icon={FolderGit2}
                  title={project.name}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: project.id === projectId }}
                  meta={project.id === projectId ? <Check size={16} color={c.accent} /> : null}
                  onPress={() => setProjectPick(project.id)}
                />
              ))}
            </InsetGroup>
            <View style={{ paddingHorizontal: space.l, gap: space.s }}>
              <TextField label={say('First message')} multiline value={prompt} onChangeText={setPrompt} />
              <Button
                title={say('Start thread')}
                busy={busy}
                disabled={!projectId || !prompt.trim()}
                onPress={() => void start()}
              />
            </View>
          </>
        ) : (
          <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l }}>
            {say('Add a project first, or skip this step and start a thread without one.')}
          </T>
        )}
        {skip('thread')}

        <View style={{ paddingHorizontal: space.l }}>
          <Button
            kind="secondary"
            title={view?.needed ? say('Skip setup') : say('Done')}
            onPress={() => void finish()}
          />
        </View>
        <T size={font.caption} tone="text3" style={{ paddingHorizontal: space.l }}>
          {say('Step times stay on your computer.')}
        </T>
      </PageScrollView>
    </Screen>
  )
}
