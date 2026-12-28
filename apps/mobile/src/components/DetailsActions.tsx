import { threadChipSource } from '@ramu/shared/chat/linkChips'
import { isConversation } from '@ramu/shared/chat/conversations'
import { reportsBackTo } from '@ramu/shared/workspace/followTargets'
import { Copy, IdCard, Link2, MessageSquareOff, SlidersHorizontal, SquareTerminal } from '../icons'
import { useSay } from '../i18n'
import { copyText } from '../runtime/feedback'
import type { Chat } from '../runtime/types'
import { useOwnFolder } from './ProjectPlace'
import { SheetGroup, SheetOption } from './SheetOptions'

/** What ⋯ in the details of a project or thread opens: what the person does with it now and then, off its rows. */
export function DetailsActions({
  chat,
  viewOnly,
  onTerminal,
  onModel,
  onStopReporting,
}: {
  chat: Chat
  viewOnly?: boolean
  onTerminal: () => void
  /** Changes the model of a project and its threads. */
  onModel?: () => void
  onStopReporting?: () => void
}) {
  const say = useSay()
  const path = useOwnFolder(chat).folder?.path
  return (
    <>
      <SheetGroup>
        {/* A viewer is refused a terminal by the host. */}
        {viewOnly ? null : (
          <SheetOption key="terminal" icon={SquareTerminal} title={say('Open terminal here')} onPress={onTerminal} />
        )}
        {path ? (
          <SheetOption key="copy-path" icon={Copy} title={say('Copy path')} onPress={() => void copyText(path)} />
        ) : null}
        <SheetOption
          key="copy-link"
          icon={Link2}
          title={say('Copy link')}
          onPress={() => void copyText(threadChipSource(chat.title, chat.taskId))}
        />
        <SheetOption
          key="copy-id"
          icon={IdCard}
          title={isConversation(chat) ? say('Copy project ID') : say('Copy thread ID')}
          onPress={() => void copyText(chat.taskId)}
        />
      </SheetGroup>
      {onModel || onStopReporting ? (
        <SheetGroup>
          {onModel ? (
            <SheetOption
              key="change-model"
              icon={SlidersHorizontal}
              title={say('Change model for this project and its threads…')}
              onPress={onModel}
            />
          ) : null}
          {onStopReporting ? (
            <SheetOption
              key="stop-reporting"
              icon={MessageSquareOff}
              title={say('Stop reporting back')}
              help={say('Reports to {0}', {
                0: reportsBackTo(chat)
                  .map((entry) => entry.title ?? say('another thread'))
                  .join(', '),
              })}
              onPress={onStopReporting}
            />
          ) : null}
        </SheetGroup>
      ) : null}
    </>
  )
}
