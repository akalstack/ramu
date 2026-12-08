import { Spinner } from './Spinner'
import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { deliveryChoices } from '@ramu/shared/ship'
import type { ShipProjectStatus } from '@ramu/shared/types/ship'
import { Check } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, space, useTheme } from '../theme'
import { Button, Row, Sheet, T } from './ui'

/**
 * How a project just added delivers finished work: Ramu's recommendation comes selected, so Confirm keeps it. Closing
 * leaves the project as it was, shipping only when asked, and its Delivery menu offers the choice again.
 */
export function DeliveryChoice({
  hostId,
  projectId,
  projectName,
  onDone,
}: {
  hostId: string
  projectId: string | null
  projectName: string
  onDone: () => void
}) {
  const store = useStore()
  const say = useSay()
  const { c } = useTheme()
  const runtime = useRef(store)
  runtime.current = store
  const [ship, setShip] = useState<ShipProjectStatus | null>(null)
  const [picked, setPicked] = useState(0)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!projectId) return
    let current = true
    setShip(null)
    setPicked(0)
    runtime.current.invoke(hostId, 'ship.project', projectId).then(
      (value) => {
        if (!current) return
        // A project someone already chose for keeps its choice; there is nothing to ask.
        if (value.decided) onDone()
        else setShip(value)
      },
      () => current && onDone(),
    )
    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asks once per project added; onDone is the caller's close
  }, [hostId, projectId])

  const choices = ship ? deliveryChoices(ship, say) : []
  const confirm = () => {
    const choice = choices[picked]
    if (!projectId || !choice || busy) return
    setBusy(true)
    runtime.current
      .invoke(hostId, 'ship.setDelivery', projectId, { finishLine: choice.finishLine, options: choice.options })
      .then(onDone, showError)
      .finally(() => setBusy(false))
  }

  return (
    <Sheet open={!!projectId} onClose={onDone} title={say('Delivery · {0}', { 0: projectName })}>
      <View style={{ padding: space.m, gap: space.s }}>
        <T size={font.caption} tone="text2">
          {say('How should finished work in this project be delivered? You can change this later in Delivery….')}
        </T>
        {!ship ? <Spinner color={c.accent} /> : null}
        {choices.map((choice, index) => (
          <Row
            key={choice.label}
            accessibilityRole="radio"
            accessibilityState={{ selected: picked === index }}
            onPress={() => setPicked(index)}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <T size={font.control} weight={picked === index ? '600' : undefined}>
                {choice.label}
              </T>
              <T size={font.caption} tone="text2">
                {choice.description}
              </T>
            </View>
            {picked === index ? <Check size={18} color={c.accent} /> : null}
          </Row>
        ))}
        {ship ? <Button title={say('Confirm')} disabled={busy} onPress={confirm} /> : null}
        {ship ? <Button kind="ghost" title={say('Not now')} disabled={busy} onPress={onDone} /> : null}
      </View>
    </Sheet>
  )
}
