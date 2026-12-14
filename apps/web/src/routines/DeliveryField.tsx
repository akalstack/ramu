import { useEffect, useState } from 'react'
import type { ChannelEntry, HolidayNotice, RoutineDelivery } from '@ramu/shared/types'
import { HOLIDAY_NOTICES } from '@ramu/shared/routineTriggers'
import { Dropdown } from '../Menu'
import { invokerFor } from '../ipc'
import { t } from '../i18n'

/**
 * Where a routine's message goes: to the person, or into one of the WhatsApp groups the host can post in. A group can
 * get the person's own message or a tanggal merah heads-up Ramu writes.
 */
export function DeliveryField({
  hostId,
  value,
  notice,
  onChange,
}: {
  hostId: string
  value: RoutineDelivery | undefined
  notice: HolidayNotice | undefined
  onChange: (value: RoutineDelivery | undefined, notice: HolidayNotice | undefined) => void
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
    <>
      <label className="routine-wide col-span-full">
        {t('Send to')}
        <Dropdown
          label={t('Send to')}
          value={value?.chatId ?? ''}
          onChange={(chatId) => {
            const group = listed.find((entry) => entry.id === chatId)
            // Only a group gets a heads-up Ramu writes.
            onChange(group && { kind: 'whatsapp', chatId: group.id, name: group.name }, group && notice)
          }}
          options={[
            { value: '', label: t('Me') },
            ...listed.map((group) => ({ value: group.id, label: `WhatsApp · ${group.name}` })),
          ]}
        />
      </label>
      {value && (
        <label className="routine-wide col-span-full">
          {t('What to post')}
          <Dropdown
            label={t('What to post')}
            value={notice ?? ''}
            onChange={(next) => onChange(value, (next || undefined) as HolidayNotice | undefined)}
            options={[
              { value: '', label: t('My message') },
              ...Object.entries(HOLIDAY_NOTICES).map(([key, label]) => ({ value: key, label: t(label) })),
            ]}
          />
        </label>
      )}
    </>
  )
}
