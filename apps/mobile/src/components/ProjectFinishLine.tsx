import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import {
  FINISH_LINE_LABEL,
  reachableFinishLines,
  shipExplanation,
  shipOptionRow,
  shipOptionsFor,
  type FinishLine,
  type ShipOptions,
} from '@ramu/shared/ship'
import type { ShipProjectStatus } from '@ramu/shared/types/ship'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, space, useTheme } from '../theme'
import { Chip, Sheet, T, Toggle } from './ui'

/**
 * A project's finish line on the phone, from its project menu: how far an agent asked to ship carries a change on its
 * own. Every project has one, live app or not.
 */
export function ProjectFinishLine({
  hostId,
  projectId,
  projectName,
  open,
  onClose,
}: {
  hostId: string
  projectId: string
  projectName: string
  open: boolean
  onClose: () => void
}) {
  const store = useStore()
  const say = useSay()
  const { c } = useTheme()
  const runtime = useRef(store)
  runtime.current = store
  const [ship, setShip] = useState<ShipProjectStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const online = store.isOnline(hostId)
  const viewOnly = store.computers.find((host) => host.id === hostId)?.access === 'viewer'

  useEffect(() => {
    if (!open || !online) return
    let current = true
    runtime.current.invoke(hostId, 'ship.project', projectId).then(
      (value) => current && setShip(value),
      (reason: unknown) => current && setError(reason instanceof Error ? reason.message : String(reason)),
    )
    return () => {
      current = false
    }
  }, [open, online, hostId, projectId])

  const change = useCallback(
    (call: () => Promise<ShipProjectStatus>) => {
      if (busy || viewOnly || !runtime.current.isOnline(hostId)) return
      setBusy(true)
      void call()
        .then(setShip, showError)
        .finally(() => setBusy(false))
    },
    [busy, viewOnly, hostId],
  )
  const setFinishLine = (line: FinishLine | null) =>
    change(() => runtime.current.invoke(hostId, 'ship.setFinishLine', projectId, line))
  const setOption = (option: keyof ShipOptions, on: boolean) =>
    change(() => runtime.current.invoke(hostId, 'ship.setOptions', projectId, { [option]: on }))

  return (
    <Sheet open={open} onClose={onClose} title={say('Finish line · {0}', { 0: projectName })}>
      <View style={{ padding: space.m, gap: space.s }}>
        {!online ? <T tone="muted">{say('Reconnect to see this project’s deployments.')}</T> : null}
        {error ? <T tone="bad">{error}</T> : null}
        {online && !ship && !error ? <ActivityIndicator color={c.accent} /> : null}
        {ship ? (
          <>
            <View
              style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}
              accessibilityLabel={say('Finish line')}
              pointerEvents={online && !busy && !viewOnly ? 'auto' : 'none'}
            >
              <Chip
                small
                label={say('Suggested: {0}', { 0: say(FINISH_LINE_LABEL[ship.suggested]) })}
                selected={ship.chosen === null}
                onPress={() => setFinishLine(null)}
              />
              {reachableFinishLines(ship).map((line) => (
                <Chip
                  key={line}
                  small
                  label={say(FINISH_LINE_LABEL[line])}
                  selected={ship.chosen === line}
                  onPress={() => setFinishLine(line)}
                />
              ))}
            </View>
            {shipExplanation(ship, say).map((line) => (
              <T key={line} size={font.caption} tone="muted">
                {line}
              </T>
            ))}
            {shipOptionsFor(ship.finishLine).map((option) => {
              const row = shipOptionRow(ship, option, say)
              return (
                <View key={option} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.m }}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <T size={font.control}>{row.title}</T>
                    <T size={font.caption} tone="muted">
                      {row.help}
                    </T>
                  </View>
                  <Toggle
                    accessibilityLabel={row.title}
                    value={row.on}
                    disabled={busy || !online || viewOnly || row.locked}
                    onValueChange={(on) => setOption(option, on)}
                  />
                </View>
              )
            })}
          </>
        ) : null}
      </View>
    </Sheet>
  )
}
