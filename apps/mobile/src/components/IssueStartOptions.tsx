import { useState } from 'react'
import { useRouter } from 'expo-router'
import { briefText, issueHome, projectIssue, startedWork } from '@ramu/shared/issueStart'
import type { IssueRow, IssueThreadLink } from '@ramu/shared/issues'
import { useSay } from '../i18n'
import { Copy, ListChecks, NewThreadGlyph, Pencil, ProjectGlyph, ThreadGlyph } from '../icons'
import { copyText } from '../runtime/feedback'
import { issueFrom, issueHosts, projectIssues, useIssueProjects } from '../runtime/issueProject'
import { issueProjectHost, noteOpenedChat } from '../runtime/newChat'
import { scoped, useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { STANDALONE } from '../runtime/types'
import { useInAppChat } from './ChatsSection'
import { SheetOption } from './SheetOptions'

/**
 * Every way to work on an issue, as on the desktop: the project or thread already on it first, else Start project,
 * which writes the brief on the New project page and sends nothing. A thread starts only in a repository known to be
 * the issue's, or one picked next. `later` closes the sheet, then runs what opens another screen.
 */
export function IssueStartOptions({ row, later }: { row: IssueRow; later: (run: () => void) => void }) {
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  const [busy, setBusy] = useState(false)
  const { issue } = row
  const projectHost = issueProjectHost(store, useIssueProjects(store, useInAppChat()))
  const target = projectHost ?? row.host
  const home = issueHome(row, target, issueHosts(store))
  const thread =
    home.kind === 'here'
      ? { host: target, project: home.project }
      : home.kind === 'elsewhere' && !projectHost
        ? home
        : null
  const online = store.isOnline(row.host) && store.isOnline(target)
  const hostOf = (link: IssueThreadLink) => link.host ?? row.host
  const first = startedWork(
    issue.threads,
    (link) => !!store.chats.find((chat) => chat.computerId === hostOf(link) && chat.taskId === link.taskId)?.doneAt,
  )
  const work = first ? [first, ...issue.threads.filter((link) => link !== first)] : []
  const withBrief = async (run: (brief: string) => void) => {
    if (busy) return
    setBusy(true)
    try {
      run((await store.invoke(row.host, 'issues.brief', issue.id)).prompt)
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error))
    }
    setBusy(false)
  }
  /** `whole` puts all of the brief in the message box, to be changed there. */
  const startProject = (whole = false) =>
    withBrief((brief) => {
      projectIssues.set(target, projectIssue(row, whole ? briefText(brief) : brief, projectIssues.get(target)))
      noteOpenedChat(store, { host: target, missed: null, standIn: false })
      later(() => router.push({ pathname: '/new-chat', params: { host: target } }))
    })
  const startThread = (host: string, projectId: string, plan = false) =>
    later(() =>
      router.push({
        pathname: '/new',
        params: { computer: host, project: projectId, ...issueFrom(row, host), ...(plan ? { plan: '1' } : {}) },
      }),
    )
  return (
    <>
      {work.map((link) => (
        <SheetOption
          key={`${hostOf(link)}:${link.taskId}`}
          icon={link.project ? ProjectGlyph : ThreadGlyph}
          title={link.project ? say('Open project') : say('Open thread')}
          help={link.title}
          onPress={() =>
            later(() =>
              router.push({ pathname: '/chat/[id]', params: { id: store.resolveChat(hostOf(link), link.taskId) } }),
            )
          }
        />
      ))}
      {projectHost ? (
        <SheetOption
          icon={ProjectGlyph}
          title={first ? say('Start another project') : say('Start project')}
          disabled={!online || busy}
          onPress={() => void startProject()}
        />
      ) : null}
      {thread ? (
        <>
          <SheetOption
            icon={NewThreadGlyph}
            title={first && !projectHost ? say('Start another thread') : say('Start thread')}
            help={thread.project.name}
            disabled={!online}
            onPress={() => startThread(thread.host, scoped(thread.host, thread.project.id))}
          />
          <SheetOption
            icon={ListChecks}
            title={say('Start with plan first')}
            disabled={!online}
            onPress={() => startThread(thread.host, scoped(thread.host, thread.project.id), true)}
          />
        </>
      ) : null}
      {projectHost ? (
        <SheetOption
          icon={Pencil}
          title={say('Edit brief…')}
          disabled={!online || busy}
          onPress={() => void startProject(true)}
        />
      ) : null}
      <SheetOption
        icon={Copy}
        title={say('Copy prompt')}
        disabled={!online || busy}
        onPress={() => void withBrief((brief) => void copyText(briefText(brief)))}
      />
      <SheetOption
        icon={NewThreadGlyph}
        title={thread ? say('Start in another repository') : say('Start in a repository')}
        help={say('Choose its repository next')}
        disabled={!online}
        onPress={() => startThread(target, STANDALONE)}
      />
    </>
  )
}
