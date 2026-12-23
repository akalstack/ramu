import { useEffect, useMemo, useState } from 'react'
import { Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import { startedState } from '@ramu/shared/chat/threadCard'
import { foldFinished, touchedByProject, type TouchedProjects as Touched } from '@ramu/shared/chat/touchedProjects'
import { NO_PROJECT } from '@ramu/shared/types'
import { GitBranch, GitPullRequest } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { font, space, useTheme } from '../theme'
import { ReviewChanges } from './ReviewChanges'
import { StatusGlyph } from './StatusGlyph'
import { GroupLabel, Row, T } from './ui'
import { useKeptState } from '../runtime/keptState'

/**
 * What a chat's threads did, in the chat's own Explorer: the projects it started threads in, each thread with its
 * branch, how it stands and how many files it changed. A thread's files open read only in this same Explorer, its
 * changes and pull request in their own screens, and Open the thread stays for editing. A thread whose checkout is
 * gone is named once and not listed; a host that cannot answer shows nothing.
 */
export function TouchedProjects({ computerId, chatTaskId }: { computerId: string; chatTaskId: string }) {
  const say = useSay()
  const store = useStore()
  const [touched, setTouched] = useState<Touched | null>(null)
  const online = store.isOnline(computerId)
  const started = store.chats
    .filter(
      (chat) => chat.computerId === computerId && chat.startedFrom?.taskId === chatTaskId && !chat.startedFrom.host,
    )
    .map((chat) => chat.taskId)
    .sort()
    .join(',')
  useEffect(() => {
    if (!online) return
    let alive = true
    // An older host has no list: the section is then simply absent.
    store.invoke(computerId, 'chats.touched', chatTaskId).then(
      (value) => alive && setTouched(value),
      () => alive && setTouched(null),
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asks again when a thread is started; `store` is not stable
  }, [computerId, chatTaskId, online, started])
  const rows = useMemo(
    () =>
      (touched?.threads ?? []).flatMap((entry) => {
        const chat = store.chats.find((each) => each.computerId === computerId && each.taskId === entry.taskId)
        // A thread deleted since the list was read is simply gone.
        return chat ? [{ task: chat, checkouts: entry.checkouts }] : []
      }),
    [touched, store.chats, computerId],
  )
  if (!touched) return null
  const gone = touched.gone.length
  return (
    <View style={{ marginTop: space.m }}>
      <GroupLabel count={rows.length + touched.remote.length}>{say('Projects in this chat')}</GroupLabel>
      {!rows.length && !touched.remote.length && !gone ? (
        <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l, paddingVertical: space.s }}>
          {say('Threads this chat starts will show their project here.')}
        </T>
      ) : null}
      {touchedByProject(rows).map((group) => (
        <ProjectGroup
          key={group.projectId}
          computerId={computerId}
          projectId={group.projectId}
          threads={group.threads}
        />
      ))}
      {touched.remote.map((thread, index) => (
        <View key={thread.taskId ?? index} style={{ paddingHorizontal: space.l, paddingVertical: space.s }}>
          <T numberOfLines={1}>{thread.title}</T>
          <T size={font.caption} tone="text2" numberOfLines={2}>
            {thread.state === 'pending'
              ? say('Waiting for {0}', { '0': thread.hostName })
              : thread.state === 'failed'
                ? say('Did not start on {0}', { '0': thread.hostName })
                : say('On {0}. Open it there to browse its files.', { '0': thread.hostName })}
          </T>
        </View>
      ))}
      {gone > 0 ? (
        <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l, paddingVertical: space.s }}>
          {gone === 1
            ? say('1 thread no longer has a checkout, so it is not listed.')
            : say('{0} threads no longer have a checkout, so they are not listed.', { '0': gone })}
        </T>
      ) : null}
    </View>
  )
}

type Entry = { task: Chat; checkouts: Touched['threads'][number]['checkouts'] }

function ProjectGroup({ computerId, projectId, threads }: { computerId: string; projectId: string; threads: Entry[] }) {
  const say = useSay()
  const store = useStore()
  const [showDone, setShowDone] = useKeptState(`touched-done:${computerId}:${projectId}`, false)
  const name =
    projectId === NO_PROJECT
      ? say('No project')
      : (store.projects.find((project) => project.id === projectId)?.name ?? '')
  const { open, done } = foldFinished(threads, ({ task }) => !!task.doneAt || task.status === 'archived')
  return (
    <View>
      <T size={font.caption} weight="600" tone="text2" style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
        {name}
      </T>
      {(showDone ? [...open, ...done] : open).map((entry) => (
        <ThreadRow key={entry.task.id} computerId={computerId} entry={entry} />
      ))}
      {done.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setShowDone(!showDone)}
          style={{ paddingHorizontal: space.l, paddingVertical: space.s }}
        >
          <T size={font.control} tone="accent">
            {showDone ? say('Hide finished') : say('Show {0} finished', { '0': done.length })}
          </T>
        </Pressable>
      ) : null}
    </View>
  )
}

/** The files a thread changed, read once its row is on screen. */
function useChangedFiles(computerId: string, taskId: string, online: boolean) {
  const store = useStore()
  const [count, setCount] = useState<number | null>(null)
  useEffect(() => {
    if (!online) return
    let alive = true
    void (async () => {
      let total = 0
      for (const binding of await store.invoke(computerId, 'tasks.bindings', taskId)) {
        if (binding.setupState !== 'ready' || binding.folderOnly) continue
        total += (await store.invoke(computerId, 'git.status', taskId, binding.repoId)).entries.length
      }
      if (alive) setCount(total)
    })().catch(() => {})
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per thread; `store` is not stable
  }, [computerId, taskId, online])
  return count
}

function ThreadRow({ computerId, entry }: { computerId: string; entry: Entry }) {
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  const { c } = useTheme()
  const { task, checkouts } = entry
  const online = store.isOnline(computerId)
  const changed = useChangedFiles(computerId, task.taskId, online)
  const state = startedState({}, task, task.goal ?? task.goalState)
  const stateLabel = state.label
    ? say(state.label, state.values)
    : task.status === 'archived'
      ? say('Archived')
      : say('Idle')
  const branch = checkouts.find((checkout) => checkout.branch)?.branch ?? null
  const id = store.resolveChat(computerId, task.taskId)
  return (
    <View>
      <Row
        onPress={() =>
          router.push({
            pathname: '/explorer',
            params: { computer: computerId, ctx: task.taskId, readOnly: '1' },
          })
        }
        accessibilityLabel={`${task.title}. ${say('Browse the files of {0} here, read only', { '0': task.title })}`}
        style={{ gap: space.s }}
      >
        <StatusGlyph status={state.glyph} label={null} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <T numberOfLines={1}>{task.title}</T>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
            {branch ? (
              <>
                <GitBranch size={12} color={c.text2} />
                <T mono size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
                  {branch}
                </T>
              </>
            ) : null}
            {stateLabel ? (
              <T size={font.caption} tone="text2">
                {stateLabel}
              </T>
            ) : null}
            {changed ? (
              <T size={font.caption} tone="text2">
                {changed === 1 ? say('1 file changed') : say('{0} files changed', { '0': changed })}
              </T>
            ) : null}
          </View>
        </View>
      </Row>
      <View
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingLeft: space.l, flexWrap: 'wrap' }}
      >
        <ReviewChanges thread={task} />
        {task.pullRequest ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${say('Pull request')} #${task.pullRequest.number}`}
            onPress={() => router.push({ pathname: '/chat/[id]/pull-requests', params: { id } })}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, paddingHorizontal: space.s }}
          >
            <GitPullRequest size={13} color={c.text2} />
            <T size={font.control} weight="500" tone="text2">
              #{task.pullRequest.number}
            </T>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/chat/[id]', params: { id } })}
          style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: space.s }}
        >
          <T size={font.control} weight="500" tone="accent">
            {say('Open the thread')}
          </T>
        </Pressable>
      </View>
    </View>
  )
}
