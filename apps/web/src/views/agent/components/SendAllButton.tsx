import { useRef } from 'react'
import type { SendAllChoice, SendAllKind } from '@ramu/shared/chat/queueActions'
import { Button } from '@/components/desktop-button'
import { ChevronDown } from '@/icons'
import { Menu } from '../../../Menu'
import { t as translate } from '../../../i18n'

/**
 * Sends every message waiting in this conversation; words alone, so each message's own Send now stands out more. What
 * it does follows the turn (`sendAllChoice`), so a press does what the label said when it began.
 */
export function SendAllButton({
  choice,
  disabled,
  onSend,
}: {
  choice: SendAllChoice
  disabled?: boolean
  onSend: (kind: SendAllKind) => void
}) {
  const pressed = useRef<SendAllKind | null>(null)
  const begin = () => (pressed.current = choice.kind)
  const drop = () => (pressed.current = null)
  return (
    <Button
      variant="ghost"
      size="sm"
      className="font-normal text-muted-foreground"
      title={translate(choice.hint)}
      disabled={disabled}
      onPointerDown={begin}
      onPointerLeave={drop}
      onPointerCancel={drop}
      onKeyDown={begin}
      onBlur={drop}
      onClick={() => {
        const kind = pressed.current ?? choice.kind
        drop()
        onSend(kind)
      }}
    >
      {translate(choice.label)}
    </Button>
  )
}

/** The button with its other choice in a menu, whose place is kept when there is none so the button never moves. */
export function SendAllControl(props: Parameters<typeof SendAllButton>[0]) {
  const { more } = props.choice
  return (
    <div className="flex items-center justify-end">
      <SendAllButton {...props} />
      {more ? (
        <Menu
          variant="ghost"
          align="end"
          label={translate('More ways to send')}
          icon={<ChevronDown size={14} />}
          disabled={props.disabled}
          items={[
            {
              key: more.kind,
              label: translate(more.label),
              title: translate(more.hint),
              onSelect: () => props.onSend(more.kind),
            },
          ]}
        />
      ) : (
        <span className="size-(--action-size) flex-none" aria-hidden="true" />
      )}
    </div>
  )
}
