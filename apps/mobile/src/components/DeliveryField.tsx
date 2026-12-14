import { useEffect, useState } from 'react'
import { MessagesSquare } from '../icons'
import type { ChannelEntry, RoutineDelivery } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { Field } from './RoutineFields'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, Sheet } from './ui'

/** Where a routine's message goes: to the person, or into one of the WhatsApp groups the computer can post in. */
export function DeliveryField({
  computerId,
  online,
  value,
  onChange,
}: {
  computerId: string
  online: boolean
  value: RoutineDelivery | undefined
  onChange: (value: RoutineDelivery | undefined) => void
}) {
  const say = useSay()
  const store = useStore()
  const [groups, setGroups] = useState<ChannelEntry[]>([])
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!online) return
    let alive = true
    // A computer without chat apps, or too old to list groups, offers only the person.
    store.invoke(computerId, 'channels.groupChats').then(
      (list) => {
        if (alive) setGroups(list)
      },
      () => {
        if (alive) setGroups([])
      },
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reads again only for another computer or once it is back
  }, [computerId, online])
  // The routine's own group stays listed while WhatsApp is away.
  const listed =
    value && !groups.some((group) => group.id === value.chatId)
      ? [{ id: value.chatId, name: value.name }, ...groups]
      : groups
  if (!listed.length) return null
  const pick = (group?: ChannelEntry) => {
    onChange(group && { kind: 'whatsapp', chatId: group.id, name: group.name })
    setOpen(false)
  }
  return (
    <Field label={say('Send to')}>
      <Button
        kind="link"
        title={value ? `WhatsApp · ${value.name}` : say('Me')}
        onPress={() => setOpen(true)}
        style={{ alignSelf: 'flex-start' }}
      />
      <Sheet open={open} onClose={() => setOpen(false)} title={say('Send to')}>
        <SheetGroup>
          <SheetOption icon={MessagesSquare} title={say('Me')} selected={!value} onPress={() => pick()} />
          {listed.map((group) => (
            <SheetOption
              key={group.id}
              icon={MessagesSquare}
              title={group.name}
              selected={group.id === value?.chatId}
              onPress={() => pick(group)}
            />
          ))}
        </SheetGroup>
      </Sheet>
    </Field>
  )
}
