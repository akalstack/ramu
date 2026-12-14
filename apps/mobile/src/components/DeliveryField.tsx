import { useEffect, useState } from 'react'
import { MessagesSquare } from '../icons'
import type { ChannelEntry, HolidayNotice, RoutineDelivery } from '@ramu/shared/types'
import { HOLIDAY_NOTICES } from '@ramu/shared/routineTriggers'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { Field } from './RoutineFields'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, Sheet } from './ui'

/**
 * Where a routine's message goes: to the person, or into one of the WhatsApp groups the computer can post in. A group
 * can get the person's own message or a tanggal merah heads-up Ramu writes.
 */
export function DeliveryField({
  computerId,
  online,
  value,
  notice,
  onChange,
}: {
  computerId: string
  online: boolean
  value: RoutineDelivery | undefined
  notice: HolidayNotice | undefined
  onChange: (value: RoutineDelivery | undefined, notice: HolidayNotice | undefined) => void
}) {
  const say = useSay()
  const store = useStore()
  const [groups, setGroups] = useState<ChannelEntry[]>([])
  const [open, setOpen] = useState<'to' | 'what' | null>(null)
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
    // Only a group gets a heads-up Ramu writes.
    onChange(group && { kind: 'whatsapp', chatId: group.id, name: group.name }, group && notice)
    setOpen(null)
  }
  const pickWhat = (next?: HolidayNotice) => {
    onChange(value, next)
    setOpen(null)
  }
  const notices = Object.entries(HOLIDAY_NOTICES) as [HolidayNotice, string][]
  return (
    <>
      <Field label={say('Send to')}>
        <Button
          kind="link"
          title={value ? `WhatsApp · ${value.name}` : say('Me')}
          onPress={() => setOpen('to')}
          style={{ alignSelf: 'flex-start' }}
        />
        <Sheet open={open === 'to'} onClose={() => setOpen(null)} title={say('Send to')}>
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
      {value ? (
        <Field label={say('What to post')}>
          <Button
            kind="link"
            title={notice ? say(HOLIDAY_NOTICES[notice]) : say('My message')}
            onPress={() => setOpen('what')}
            style={{ alignSelf: 'flex-start' }}
          />
          <Sheet open={open === 'what'} onClose={() => setOpen(null)} title={say('What to post')}>
            <SheetGroup>
              <SheetOption
                icon={MessagesSquare}
                title={say('My message')}
                selected={!notice}
                onPress={() => pickWhat()}
              />
              {notices.map(([key, label]) => (
                <SheetOption
                  key={key}
                  icon={MessagesSquare}
                  title={say(label)}
                  selected={key === notice}
                  onPress={() => pickWhat(key)}
                />
              ))}
            </SheetGroup>
          </Sheet>
        </Field>
      ) : null}
    </>
  )
}
