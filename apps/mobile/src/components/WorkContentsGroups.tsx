import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import type { ArtifactInfo } from '@ramu/shared/artifacts'
import { isConversation } from '@ramu/shared/chat/conversations'
import { SUMMARY_SHOWN } from '@ramu/shared/chat/threadSummary'
import {
  FILES_THREADS,
  workArtifacts,
  workPullRequests,
  workRoutines,
  type ThreadFiles,
} from '@ramu/shared/chat/workContents'
import { taskPullRequestState } from '@ramu/shared/pullRequestState'
import type { Routine } from '@ramu/shared/types'
import { CalendarClock, ChevronDown, Ellipsis, GitPullRequest } from '../icons'
import { useSay } from '../i18n'
import { chatBoard } from '../runtime/chatBoards'
import { openPullRequestLink } from '../runtime/openPullRequest'
import { nextRunText } from '../runtime/routineModel'
import { useLatestStore, useStoreFields } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { control, font, space, useTheme } from '../theme'
import { StateBadge } from './PullRequestParts'
import { FoldingGroup, SheetOption } from './SheetOptions'
import { AttachmentTile } from './Transcript'
import { T } from './ui'

/**
 * What came of a chat and the threads it started, or of one thread, as the desktop's panel lists it beside the
 * conversation: pull requests, artifacts, the files the person added and routines. A thread's own pull request sits with
 * its changes instead. A part that is empty, or that an older host cannot tell, is left out.
 */
export function WorkContentsGroups({
  chat,
  onArtifact,
  leave,
}: {
  chat: Chat
  onArtifact?: (id: string) => void
  /** Closes the sheet, then goes where a row leads. */
  leave: (go: () => void) => void
}) {
  const say = useSay()
  const latest = useLatestStore()
  const router = useRouter()
  const { board, online, language } = useStoreFields((store) => ({
    board: chatBoard(store.chats, chat.id),
    online: store.isOnline(chat.computerId),
    language: store.language,
  }))
  const threads = useMemo(() => [chat, ...board.threads], [chat, board])
  const ids = threads
    .filter((thread) => thread.computerId === chat.computerId)
    .slice(0, FILES_THREADS)
    .map((thread) => thread.taskId)
    .join(',')
  const { files, artifacts, routines } = useHostContents(chat, ids, online)
  const pulls = useMemo(
    () => (isConversation(chat) ? workPullRequests(threads, (thread) => thread) : []),
    [chat, threads],
  )
  return (
    <>
      {pulls.length ? (
        <Group foldKey="info-pulls" title={say('Pull requests')}>
          {pulls.map(({ pullRequest, thread }) => (
            <SheetOption
              key={pullRequest.url}
              icon={GitPullRequest}
              title={`#${pullRequest.number} ${pullRequest.title}`}
              help={thread.id === chat.id ? undefined : thread.title}
              trailing={<StateBadge state={taskPullRequestState(pullRequest)} />}
              onPress={() =>
                leave(() => openPullRequestLink(latest(), router, thread.computerId, pullRequest.url, say))
              }
            />
          ))}
        </Group>
      ) : null}
      {artifacts.length ? (
        <Group foldKey="info-artifacts" title={say('Artifacts')}>
          {artifacts.map((artifact) => (
            <SheetOption
              key={artifact.id}
              leading={<T size={font.body}>{artifact.icon}</T>}
              title={artifact.title}
              onPress={onArtifact && (() => onArtifact(artifact.id))}
            />
          ))}
        </Group>
      ) : null}
      {files.added.length ? (
        <FoldingGroup foldKey="info-added" title={say('Added by you')}>
          <View key="files" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s, padding: space.m }}>
            {files.added.slice(0, FILES_SHOWN).map((file) => (
              <AttachmentTile key={file.id} file={file} computerId={chat.computerId} />
            ))}
          </View>
        </FoldingGroup>
      ) : null}
      {routines.length ? (
        <Group foldKey="info-routines" title={say('Routines')}>
          {routines.map((routine) => (
            <SheetOption
              key={routine.id}
              icon={CalendarClock}
              title={routine.name}
              help={nextRunText(routine, language)}
              onPress={() =>
                leave(() =>
                  router.push({ pathname: '/routines/[id]', params: { id: routine.id, computer: chat.computerId } }),
                )
              }
            />
          ))}
        </Group>
      ) : null}
    </>
  )
}

/** Each picture is fetched from the host, so a long history shows its latest files only. */
const FILES_SHOWN = 12

/** A part of the sheet: its first few rows, the rest behind View all. */
function Group({ foldKey, title, children }: { foldKey: string; title: string; children: ReactNode[] }) {
  const say = useSay()
  const { c } = useTheme()
  const [all, setAll] = useState(false)
  return (
    <FoldingGroup foldKey={foldKey} title={title}>
      {all ? children : children.slice(0, SUMMARY_SHOWN)}
      {!all && children.length > SUMMARY_SHOWN ? (
        <SheetOption
          key="all"
          icon={Ellipsis}
          title={say('View all')}
          trailing={<ChevronDown size={control.icon.default} color={c.text2} />}
          onPress={() => setAll(true)}
        />
      ) : null}
    </FoldingGroup>
  )
}

const NO_FILES: ThreadFiles = { added: [], sessions: {} }

/** What the chat's host says of these threads, read while the sheet is up and again when it changes there. */
function useHostContents(chat: Chat, ids: string, online: boolean) {
  const latest = useLatestStore()
  const { computerId, sessionId, taskId } = chat
  const [files, setFiles] = useState(NO_FILES)
  const [pages, setPages] = useState<ArtifactInfo[]>([])
  const [all, setAll] = useState<Routine[]>([])
  useEffect(() => {
    if (!online) return
    let current = true
    const keep =
      <V,>(set: (value: V) => void) =>
      (value: V) => {
        if (current) set(value)
      }
    const skip = () => undefined
    const { invoke, subscribe } = latest()
    const readPages = () => void invoke(computerId, 'artifacts.list').then(keep(setPages), skip)
    const readRoutines = () => void invoke(computerId, 'routines.list').then(keep(setAll), skip)
    void invoke(computerId, 'agent.files', ids.split(',')).then(keep(setFiles), skip)
    readPages()
    readRoutines()
    const off = subscribe(computerId, (...[channel, payload]) => {
      if (channel === 'artifacts:changed' && !(payload as { run?: unknown }).run) readPages()
      if (channel === 'background:changed') readRoutines()
    })
    return () => {
      current = false
      off()
    }
  }, [online, computerId, ids, latest])
  // Known without asking, so an older host still lists what this conversation made.
  const artifacts = useMemo(
    () => workArtifacts(pages, sessionId ? { ...files.sessions, [sessionId]: taskId } : files.sessions),
    [pages, files, sessionId, taskId],
  )
  const routines = useMemo(() => workRoutines(all, new Set(ids.split(','))), [all, ids])
  return { files, artifacts, routines }
}
