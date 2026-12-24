// The phone's first step in a new routine, as on the desktop: start blank or from a template. A few usable ones are
// chips; **All templates** opens the whole list with a search, where one missing a connector opens its setup.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import type { InstalledConnector } from '@ramu/shared/builtInConnectors'
import { CONNECT_LABELS, routineStarts, startStanding, type RoutineStart } from '@ramu/shared/routineStarts'
import type { RoutineTemplate } from '@ramu/shared/routineTemplates'
import type { TriggerNeed, TriggerState } from '@ramu/shared/routineTriggers'
import { Zap } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { space } from '../theme'
import { Field } from './RoutineFields'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, Chip, Sheet, T, TextField } from './ui'
import { afterDismissals } from '../runtime/presentation'
import { hostSettingsLink } from '../runtime/hostSettingsLink'

/** How many templates sit beside **Blank** before the rest wait behind **All templates**. */
const QUICK = 3

/** The host's templates and which connectors it has; a list that cannot be read leaves Ramu's ready-made ones. */
export function useRoutineStarts(computerId: string, online: boolean) {
  const store = useStore()
  const [templates, setTemplates] = useState<RoutineTemplate[]>([])
  const [connected, setConnected] = useState<InstalledConnector[] | null>(null)
  useEffect(() => {
    if (!online) return
    let alive = true
    store.invoke(computerId, 'routines.templates').then(
      (next) => alive && setTemplates(next ?? []),
      () => alive && setTemplates([]),
    )
    store.invoke(computerId, 'connectors.list').then(
      (next) => alive && setConnected(next ?? null),
      () => alive && setConnected(null),
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [computerId, online]; the store's invoke is a new function each render
  }, [computerId, online])
  return { starts: routineStarts(templates), connected }
}

export function TemplateField({
  computerId,
  starts,
  states,
  connected,
  selected,
  onPick,
}: {
  computerId: string
  starts: RoutineStart[]
  states: Record<TriggerNeed, TriggerState> | null
  connected: InstalledConnector[] | null
  /** The applied template's id; null is **Blank**. */
  selected: string | null
  onPick: (start: RoutineStart | null) => void
}) {
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const label = (start: RoutineStart) => (start.plugin ? start.label : say(start.label))
  const standing = starts.map((start) => ({ start, standing: startStanding(start, states, connected) }))
  const quick = standing
    .filter((entry) => entry.standing.state === 'ready')
    .slice(0, QUICK)
    .map((entry) => entry.start)
  const chosen = starts.find((start) => start.id === selected)
  if (chosen && !quick.some((start) => start.id === chosen.id)) quick.push(chosen)
  const needle = query.trim().toLowerCase()
  const found = [
    ...standing.filter((entry) => entry.standing.state === 'ready'),
    ...standing.filter((entry) => entry.standing.state !== 'ready'),
  ].filter(
    ({ start }) =>
      !needle || `${label(start)} ${start.description ?? ''} ${start.prompt}`.toLowerCase().includes(needle),
  )
  const close = () => {
    setOpen(false)
    setQuery('')
  }
  return (
    <Field label={say('Start from a template')}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
        <Chip small label={say('Blank')} selected={!selected} onPress={() => onPick(null)} />
        {quick.map((start) => (
          <Chip
            key={start.id}
            small
            maxLabelWidth={220}
            label={label(start)}
            selected={selected === start.id}
            onPress={() => (selected === start.id ? undefined : onPick(start))}
          />
        ))}
      </View>
      <Button
        kind="link"
        title={say('All templates')}
        onPress={() => setOpen(true)}
        style={{ alignSelf: 'flex-start' }}
      />
      <Sheet open={open} onClose={close} title={say('Start from a template')}>
        <View style={{ paddingHorizontal: space.l }}>
          <TextField value={query} onChangeText={setQuery} placeholder={say('Search templates')} />
        </View>
        {found.length ? (
          <SheetGroup>
            {found.map(({ start, standing }) => (
              <SheetOption
                key={start.id}
                icon={Zap}
                title={label(start)}
                help={
                  standing.state === 'ready'
                    ? start.plugin
                      ? start.description
                      : start.description && say(start.description)
                    : standing.state === 'not-watched'
                      ? say('Connected, but this host cannot watch it yet')
                      : standing.connector
                        ? say('Connect {0}', { 0: standing.connector[0]!.toUpperCase() + standing.connector.slice(1) })
                        : say(CONNECT_LABELS[start.needs!])
                }
                selected={selected === start.id}
                disabled={standing.state === 'not-watched'}
                onPress={() => {
                  close()
                  if (standing.state === 'connect')
                    afterDismissals(() => router.push(hostSettingsLink(store, computerId, 'connectors')))
                  else onPick(start)
                }}
              />
            ))}
          </SheetGroup>
        ) : (
          <T tone="text2" style={{ padding: space.l }}>
            {say('No template matches.')}
          </T>
        )}
      </Sheet>
    </Field>
  )
}
