import { useState } from 'react'
import { useRouter } from 'expo-router'
import { Network, Plus, Settings } from '../icons'
import { counts } from '../runtime/hostCounts'
import { useStore } from '../runtime/store'
import { ago, useSay, useT } from '../i18n'
import { Chip, ConnectionDot } from './ui'
import { SheetGroup, SheetOption } from './SheetOptions'
import { afterDismissals } from '../runtime/presentation'
import { PickSheet } from './PickSheet'

type AllHosts = {
  all?: boolean
  onAll?: (all: boolean) => void
}

/**
 * The one host control every tab leads its chip row with: the host it shows (or All hosts) and its connection; tap to
 * switch hosts or pair another. `onAll` offers All hosts, for a list that can merge every host; without a paired host
 * the chip pairs one.
 */
export function HostChip({ all = false, onAll }: AllHosts) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <HostChipButton all={all} onAll={onAll} onOpen={() => setOpen(true)} />
      <HostSheet open={open} onClose={() => setOpen(false)} all={all} onAll={onAll} />
    </>
  )
}

/**
 * The chip alone, for a navigation bar: a native bar item cannot hold the sheet, so the screen draws `HostSheet` in its
 * body. `compact` fits beside a centred title.
 */
export function HostChipButton({
  all = false,
  onAll,
  onOpen,
  compact,
}: AllHosts & { onOpen: () => void; compact?: boolean }) {
  const t = useT()
  const router = useRouter()
  const store = useStore()
  const pc = store.computers.find((x) => x.id === store.selected)
  if (!store.computers.length)
    return <Chip label={t.pair} icon={Plus} small={compact} onPress={() => router.push('/welcome')} />
  const merged = all && !!onAll
  return (
    <Chip
      label={merged ? t.allHosts : (pc?.name ?? t.allHosts)}
      accessibilityLabel={t.homeFilterHost}
      icon={merged ? Network : undefined}
      status={merged ? undefined : pc?.status}
      chevron
      small={compact}
      maxLabelWidth={compact ? 84 : 150}
      onPress={onOpen}
    />
  )
}

/**
 * The hosts to switch between. A screen with a host choice of its own passes it as `value` and `onChoose`: the sheet
 * then marks and changes that, leaving the browsing host as it is, and drops hosts that no longer accept this phone.
 */
export function HostSheet({
  open,
  onClose,
  all = false,
  onAll,
  value,
  onChoose,
}: AllHosts & { open: boolean; onClose: () => void; value?: string; onChoose?: (host: string) => void }) {
  const t = useT()
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  const merged = all && !!onAll
  const choose = (run: () => void) => {
    run()
    onClose()
  }
  return (
    <PickSheet open={open} onClose={onClose} title={t.homeHost}>
      <SheetGroup>
        {onAll ? (
          <SheetOption icon={Network} title={t.allHosts} selected={merged} onPress={() => choose(() => onAll(true))} />
        ) : null}
        {store.computers
          .filter((x) => !onChoose || x.status !== 'revoked')
          .map((x) => {
            const n = counts(store.chats, x.id)
            return (
              <SheetOption
                key={x.id}
                icon={Network}
                title={x.name}
                help={[
                  x.status === 'online' || !x.lastSeen ? t[x.status] : `${t[x.status]} · ${ago(x.lastSeen)}`,
                  n.needsYou ? say(n.needsYou === 1 ? '1 needs you' : '{0} need you', { 0: n.needsYou }) : '',
                  n.running ? say('{0} working', { 0: n.running }) : '',
                  n.waiting ? say('{0} waiting', { 0: n.waiting }) : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
                trailing={<ConnectionDot status={x.status} />}
                selected={onChoose ? x.id === value : !merged && x.id === store.selected}
                onPress={() =>
                  choose(() => {
                    if (onChoose) return onChoose(x.id)
                    store.select(x.id)
                    onAll?.(false)
                  })
                }
              />
            )
          })}
      </SheetGroup>
      <SheetGroup>
        <SheetOption
          icon={Plus}
          title={t.pair}
          onPress={() => choose(() => afterDismissals(() => router.push('/pair')))}
        />
        <SheetOption
          icon={Settings}
          title={t.manageHosts}
          onPress={() =>
            choose(() =>
              afterDismissals(() => router.push({ pathname: '/settings/[section]', params: { section: 'remote' } })),
            )
          }
        />
      </SheetGroup>
    </PickSheet>
  )
}
