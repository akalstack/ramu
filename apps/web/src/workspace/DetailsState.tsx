import { NEXT_ACTION_LABELS } from '@ramu/shared/chat/threadLifecycle'
import { statusKind, threadStatus } from '@ramu/shared/chat/threadStatus'
import type { Task } from '@ramu/shared/types'
import { OWN_FOLDER_REPO } from '@ramu/shared/workspace/terminalPlaces'
import { isConversation } from '@ramu/shared/chat/conversations'
import { StatusGlyph } from '@/components/status-glyph'
import { TONE_TEXT } from '@/components/tone'
import { Copy, Ellipsis, FolderOpen, SquareTerminal, type LucideIcon } from '@/icons'
import { notifyError } from '../chat/Notifications'
import { useViewOnly } from '../composer/useViewOnly'
import { t, useLanguage } from '../i18n'
import { copyText } from '../ipc'
import { errorText } from '../lib/errors'
import { revealLabel } from '../lib/systemNames'
import { Menu, type MenuEntry } from '../Menu'
import { useHost } from './HostProvider'
import { lifecycleLabel } from './lifecycleLabel'
import { useOwnFolder } from './ProjectPlace'
import { useSummaryActions } from './summaryPane'
import { Row } from './summaryParts'
import { useNextStep } from './ThreadProgress'
import { useWorkspace } from './workspace'

/** How a project or thread stands, in the words of its row and card, the step the person takes next, and the rest behind ⋯. */
export function DetailsState({ task }: { task: Task }) {
  useLanguage()
  const viewOnly = useViewOnly()
  const { closePopover } = useSummaryActions(task.id)
  const { next, busy, act } = useNextStep(task, viewOnly)
  const status = threadStatus(task, false, task.goalState)
  const label = lifecycleLabel(task)
  return (
    <>
      <Row
        icon={<StatusGlyph status={status ? statusKind(status) : 'idle'} goal={status?.kind === 'goal'} label={null} />}
        value={<DetailsMenu task={task} viewOnly={viewOnly} />}
      >
        <span className={`min-w-0 truncate ${label ? TONE_TEXT[label.tone] : 'text-muted-foreground'}`}>
          {label?.text ?? t('Not started')}
        </span>
      </Row>
      {next && (
        <Row
          icon={<span className="size-4 flex-none" />}
          disabled={busy}
          onClick={(event) => {
            act(event.currentTarget)
            closePopover()
          }}
        >
          <span className="min-w-0 truncate font-medium">{t(NEXT_ACTION_LABELS[next])}</span>
        </Row>
      )}
    </>
  )
}

/** What the title's own menu does not have: where it works, and its id. */
function DetailsMenu({ task, viewOnly }: { task: Task; viewOnly: boolean }) {
  useLanguage()
  const ws = useWorkspace()
  const { isLocal, invoke } = useHost()
  const { closePopover } = useSummaryActions(task.id)
  const project = isConversation(task)
  const { folder } = useOwnFolder(task)
  const bindings = ws.bindings[task.id] ?? []
  const place = project ? bindings.find((binding) => binding.repoId === OWN_FOLDER_REPO) : bindings[0]
  const path = folder?.path ?? place?.cwd
  const there = project ? folder?.state === 'ready' : !!place
  const item = (key: string, Icon: LucideIcon, label: string, run: () => unknown): MenuEntry => ({
    key,
    label: (
      <>
        <Icon size={14} /> {label}
      </>
    ),
    onSelect: () => void Promise.resolve(run()).catch((error: unknown) => notifyError(errorText(error), label)),
  })
  return (
    <Menu
      variant="ghost"
      label={t('More actions')}
      align="end"
      className="-mr-1.5 size-6 flex-none p-0"
      icon={<Ellipsis className="size-4" aria-hidden="true" />}
      items={[
        // A viewer is refused the files by the host.
        ...(viewOnly
          ? []
          : [
              item('terminal', SquareTerminal, t('Open terminal here'), () => {
                closePopover()
                ws.openView(task.id, { kind: 'terminal' })
              }),
              ...(isLocal && there
                ? [
                    item('reveal', FolderOpen, revealLabel(), () =>
                      invoke('files.reveal', task.id, place?.repoId ?? OWN_FOLDER_REPO, ''),
                    ),
                  ]
                : []),
            ]),
        ...(path ? [item('copy-path', Copy, t('Copy path'), () => copyText(path))] : []),
        item('copy-id', Copy, project ? t('Copy project ID') : t('Copy thread ID'), () => copyText(task.id)),
      ]}
    />
  )
}
