import { Spinner } from './Spinner'
import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import {
  SHIP_OPTION_LABEL,
  deliverySetup,
  finishLineHelp,
  reachableFinishLines,
  recommendedFinishLine,
  type FinishLine,
} from '@ramu/shared/ship'
import type { ShipProjectStatus } from '@ramu/shared/types/ship'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, space, useTheme } from '../theme'
import { FinishLinePicker } from './FinishLinePicker'
import { Button, Sheet, T, Toggle } from './ui'

/**
 * How a project just added delivers finished work, with the same finish line picker as its Delivery sheet: Ramu's
 * recommendation comes selected, so Confirm keeps it. Closing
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
  const [picked, setPicked] = useState<FinishLine | null>(null)
  const [autoShip, setAutoShip] = useState(true)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!projectId) return
    let current = true
    setShip(null)
    setPicked(null)
    setAutoShip(true)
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

  const recommended = ship ? recommendedFinishLine(ship) : null
  const finishLine = picked ?? recommended
  const options = ship && finishLine ? deliverySetup(ship, finishLine, autoShip) : null
  const confirm = () => {
    if (!projectId || !finishLine || !options || busy) return
    setBusy(true)
    runtime.current
      .invoke(hostId, 'ship.setDelivery', projectId, { finishLine, options })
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
        {ship && recommended && finishLine && options ? (
          <>
            <FinishLinePicker
              value={finishLine}
              marked={recommended}
              markLabel={say('Recommended')}
              allowed={reachableFinishLines(ship)}
              description={[
                finishLineHelp(finishLine, options, say),
                ...(finishLine === ship.recommended.finishLine ? [say(ship.recommended.reason)] : []),
              ]}
              disabled={busy}
              onChange={setPicked}
            />
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.m }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <T size={font.control}>{say(SHIP_OPTION_LABEL.autoShip.title)}</T>
                <T size={font.caption} tone="text2">
                  {say(SHIP_OPTION_LABEL.autoShip.help)}
                </T>
              </View>
              <Toggle
                accessibilityLabel={say(SHIP_OPTION_LABEL.autoShip.title)}
                value={options.autoShip}
                disabled={busy || ship.forbidden.includes('autoShip')}
                onValueChange={setAutoShip}
              />
            </View>
          </>
        ) : null}
        {ship ? <Button title={say('Confirm')} disabled={busy} onPress={confirm} /> : null}
        {ship ? <Button kind="ghost" title={say('Not now')} disabled={busy} onPress={onDone} /> : null}
      </View>
    </Sheet>
  )
}
