import { useEffect, useState } from 'react'
import type { ChannelEntry, RoutineDelivery } from '@ramu/shared/types'
import { Dropdown } from '../Menu'
import { invokerFor } from '../ipc'
import { t } from '../i18n'

/** Where a routine's message goes: to the person, or into one of the WhatsApp groups the host can post in. */
export function DeliveryField({
  hostId,
  value,
  onChange,
}: {
  hostId: string
  value: RoutineDelivery | undefined
  onChange: (value: RoutineDelivery | undefined) => void
}) {
  const [groups, setGroups] = useState<ChannelEntry[]>([])
  useEffect(() => {
    let disposed = false
    // A host without chat apps, or too old to list groups, offers only the person.
    void invokerFor(hostId)('channels.groupChats').then(
      (list) => {
        if (!disposed) setGroups(list)
      },
      () => {
        if (!disposed) setGroups([])
      },
    )
    return () => {
      disposed = true
    }
  }, [hostId])
  // The routine's own group stays listed while WhatsApp is away.
  const listed =
    value && !groups.some((group) => group.id === value.chatId)
      ? [{ id: value.chatId, name: value.name }, ...groups]
      : groups
  if (!listed.length) return null
  return (
    <label className="routine-wide col-span-full">
      {t('Send to')}
      <Dropdown
        label={t('Send to')}
        value={value?.chatId ?? ''}
        onChange={(chatId) => {
          const group = listed.find((entry) => entry.id === chatId)
          onChange(group && { kind: 'whatsapp', chatId: group.id, name: group.name })
        }}
        options={[
          { value: '', label: t('Me') },
          ...listed.map((group) => ({ value: group.id, label: `WhatsApp · ${group.name}` })),
        ]}
      />
    </label>
  )
}
