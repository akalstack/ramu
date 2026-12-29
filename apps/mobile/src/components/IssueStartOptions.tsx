import { useState } from 'react'
import { useRouter } from 'expo-router'
import { briefText, issueHome, projectIssue, startedWork } from '@ramu/shared/issueStart'
import type { IssueRow, IssueThreadLink } from '@ramu/shared/issues'
import { useSay } from '../i18n'
import { Copy, ListChecks, NewThreadGlyph, Pencil, ProjectGlyph, ThreadGlyph, type LucideIcon } from '../icons'
import { copyText } from '../runtime/feedback'
import { issueWork, type IssueWork } from '../runtime/issueActions'
import { issueFrom, issueHosts, projectIssues, useIssueProjects } from '../runtime/issueProject'
import { issueProjectHost, noteOpenedChat } from '../runtime/newChat'
import { scoped, useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { STANDALONE } from '../runtime/types'
import { useInAppChat } from './ChatsSection'
import type { HeaderMenuAction } from './Screen'
import { SheetOption } from './SheetOptions'

export type IssueAction = {
  key: string
  icon: LucideIcon
  symbol: HeaderMenuAction['icon']
  title: string
  help?: string | undefined
  disabled: boolean
  run: () => void
}

/**
 * The ways to work on an issue, the main one first, for its page and its row's sheet. Start project writes the brief on
 * the New project page and sends nothing. `later` runs what opens another screen, once whatever is over this one closed.
 */
export function useIssueActions(row: IssueRow, later: (run: () => void) => void) {
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  const [busy, setBusy] = useState(false)
  const { issue } = row
  const projectHost = issueProjectHost(store, useIssueProjects(store, useInAppChat()))
  const target = projectHost ?? row.host
  const away = [row.host, target].find((host) => !store.isOnline(host)) ?? null
  const hostOf = (link: IssueThreadLink) => link.host ?? row.host
  const works = issueWork({
    row,
    projectHost,
    home: issueHome(row, target, issueHosts(store)),
    first: startedWork(
      issue.threads,
      (link) => !!store.chats.find((chat) => chat.computerId === hostOf(link) && chat.taskId === link.taskId)?.doneAt,
    ),
  })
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
    void withBrief((brief) => {
      projectIssues.set(target, projectIssue(row, whole ? briefText(brief) : brief, projectIssues.get(target)))
      noteOpenedChat(store, { host: target, standIn: false })
      later(() => router.push({ pathname: '/new-chat', params: { host: target } }))
    })
  const startThread = (host: string, projectId: string, plan = false) =>
    later(() =>
      router.push({
        pathname: '/new',
        params: { computer: host, project: projectId, ...issueFrom(row, host), ...(plan ? { plan: '1' } : {}) },
      }),
    )
  const offline = !!away
  const actionOf = (work: IssueWork): IssueAction => {
    switch (work.kind) {
      case 'open':
        return {
          key: `open:${hostOf(work.link)}:${work.link.taskId}`,
          icon: work.link.project ? ProjectGlyph : ThreadGlyph,
          symbol: 'bubble.left',
          title: work.link.project ? say('Open project') : say('Open thread'),
          help: work.link.title,
          disabled: false,
          run: () =>
            later(() =>
              router.push({
                pathname: '/chat/[id]',
                params: { id: store.resolveChat(hostOf(work.link), work.link.taskId) },
              }),
            ),
        }
      case 'project':
        return {
          key: 'project',
          icon: ProjectGlyph,
          symbol: 'plus.bubble',
          title: work.again ? say('Start another project') : say('Start project'),
          disabled: offline || busy,
          run: () => startProject(),
        }
      case 'thread':
      case 'plan':
        return {
          key: work.kind,
          icon: work.kind === 'plan' ? ListChecks : NewThreadGlyph,
          symbol: work.kind === 'plan' ? 'checklist' : 'square.and.pencil',
          title:
            work.kind === 'plan'
              ? say('Start with plan first')
              : work.again
                ? say('Start another thread')
                : say('Start thread'),
          help: work.kind === 'thread' ? work.project.name : undefined,
          disabled: offline,
          run: () => startThread(work.host, scoped(work.host, work.project.id), work.kind === 'plan'),
        }
      case 'edit-brief':
        return {
          key: work.kind,
          icon: Pencil,
          symbol: 'pencil',
          title: say('Edit brief…'),
          disabled: offline || busy,
          run: () => startProject(true),
        }
      case 'copy-prompt':
        return {
          key: work.kind,
          icon: Copy,
          symbol: 'doc.on.doc',
          title: say('Copy prompt'),
          disabled: offline || busy,
          run: () => void withBrief((brief) => void copyText(briefText(brief))),
        }
      case 'repository':
        return {
          key: work.kind,
          icon: NewThreadGlyph,
          symbol: 'folder',
          title: work.other ? say('Start in another repository') : say('Start in a repository'),
          help: say('Choose its repository next'),
          disabled: offline,
          run: () => startThread(target, STANDALONE),
        }
    }
  }
  return { actions: works.map(actionOf), busy, /** The host that must be back before work can start. */ away }
}

/** Every way to work on an issue, in its row's sheet. `later` closes the sheet, then runs what opens another screen. */
export function IssueStartOptions({ row, later }: { row: IssueRow; later: (run: () => void) => void }) {
  return useIssueActions(row, later).actions.map((action) => (
    <SheetOption
      key={action.key}
      icon={action.icon}
      title={action.title}
      help={action.help}
      disabled={action.disabled}
      onPress={action.run}
    />
  ))
}
