import { ListSkeleton } from './Skeleton'
import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import {
  FINISH_LINE_LABEL,
  SETTING_SOURCE_LABEL,
  deliverySummary,
  shipExplanation,
  shipOptionRow,
  shipOptionsFor,
  type FinishLine,
  type ShipOptions,
} from '@ramu/shared/ship'
import { fullSuiteChoices, type FullSuitePlace } from '@ramu/shared/landing'
import { FLAKY_SHOWN, flakyTestRow } from '@ramu/shared/flakyTests'
import { PRE_LAND_REVIEW_HELP, PRE_LAND_REVIEW_TITLE } from '@ramu/shared/landingReview'
import type { ShipProjectStatus } from '@ramu/shared/types/ship'
import { ago, useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, space } from '../theme'
import { DeliveryInsightsView } from './DeliveryInsightsView'
import { FinishLinePicker } from './FinishLinePicker'
import { ProjectScope } from './ProjectScope'
import { Button, Chip, Sheet, T, Toggle } from './ui'

/**
 * A project's delivery settings on the phone, from its project menu: how far shipping carries a thread's change, whether
 * Ramu ships each finished thread by itself, and what it may do on the way. Only the options the chosen finish line
 * reaches are shown. Every project has one, live app or not.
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
  const runtime = useRef(store)
  runtime.current = store
  const [ship, setShip] = useState<ShipProjectStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [scope, setScope] = useState<'you' | 'project'>('you')
  const [busy, setBusy] = useState(false)
  // What the person just picked, shown with its description until the host answers.
  const [picked, setPicked] = useState<{ finishLine?: FinishLine; fullSuite?: FullSuitePlace }>({})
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

  const writable = online && !busy && !viewOnly
  const change = useCallback(
    (call: () => Promise<ShipProjectStatus>) => {
      if (busy || viewOnly || !runtime.current.isOnline(hostId)) return
      setBusy(true)
      void call()
        .then(setShip, showError)
        .finally(() => {
          setPicked({})
          setBusy(false)
        })
    },
    [busy, viewOnly, hostId],
  )
  // Picking the suggested line follows the suggestion again, so it moves with the repository.
  const setFinishLine = (line: FinishLine, suggested: FinishLine) => {
    if (!writable) return
    setPicked({ finishLine: line })
    change(() => runtime.current.invoke(hostId, 'ship.setFinishLine', projectId, line === suggested ? null : line))
  }
  const setOption = (option: keyof ShipOptions, on: boolean) =>
    change(() => runtime.current.invoke(hostId, 'ship.setOptions', projectId, { [option]: on }))
  const setFullSuite = (place: FullSuitePlace, value: FullSuitePlace | null) => {
    if (!writable) return
    setPicked({ fullSuite: place })
    change(() => runtime.current.invoke(hostId, 'ship.setFullSuite', projectId, value))
  }
  const setReview = (on: boolean) =>
    change(() => runtime.current.invoke(hostId, 'ship.setPreLandReview', projectId, on))
  const chooseRecommended = (keep: boolean) =>
    change(() =>
      runtime.current.invoke(
        hostId,
        'ship.setDelivery',
        projectId,
        keep || !ship ? null : { finishLine: ship.recommended.finishLine, options: ship.recommended.options },
      ),
    )

  const optionRow = (option: keyof ShipOptions) => {
    if (!ship) return null
    const row = shipOptionRow(ship, option, say)
    return (
      <View key={option} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.m }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <T size={font.control}>
            {row.title}
            {row.source ? <T size={font.caption} tone="text3">{` · ${row.source}`}</T> : null}
          </T>
          <T size={font.caption} tone="text2">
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
  }
  const summary = ship?.delivery ? deliverySummary(ship.delivery, say) : null
  return (
    <Sheet open={open} onClose={onClose} title={say('Delivery · {0}', { 0: projectName })}>
      <View style={{ padding: space.m, gap: space.s }}>
        {!online ? <T tone="text2">{say('Reconnect to see this project’s deployments.')}</T> : null}
        {error ? <T tone="bad">{error}</T> : null}
        {online && !ship && !error ? <ListSkeleton rows={2} /> : null}
        {ship?.project?.length ? (
          <View style={{ flexDirection: 'row', gap: space.xs }} accessibilityLabel={say('Settings scope')}>
            <Chip small label={say('Just me')} selected={scope === 'you'} onPress={() => setScope('you')} />
            <Chip
              small
              label={say('Project (ramu.json)')}
              selected={scope === 'project'}
              onPress={() => setScope('project')}
            />
          </View>
        ) : null}
        {ship && scope === 'project' ? (
          <ProjectScope
            hostId={hostId}
            projectId={projectId}
            status={ship}
            disabled={!online || viewOnly}
            viewOnly={viewOnly}
            onSaved={setShip}
          />
        ) : null}
        {ship && scope === 'you' && !ship.decided ? (
          <View style={{ gap: space.xs }}>
            <T size={font.control}>
              {say('Recommended: {0}', { 0: say(FINISH_LINE_LABEL[ship.recommended.finishLine]) })}
            </T>
            <T size={font.caption} tone="text2">
              {say(ship.recommended.reason)}
            </T>
            <View style={{ flexDirection: 'row', gap: space.s }}>
              <Button title={say('Use recommended')} disabled={!writable} onPress={() => chooseRecommended(false)} />
              <Button
                kind="secondary"
                title={say('Keep as is')}
                disabled={!writable}
                onPress={() => chooseRecommended(true)}
              />
            </View>
          </View>
        ) : null}
        {ship && scope === 'you' ? (
          <>
            {/* Whether Ramu delivers by itself comes first: it decides whether the rest happens without asking. */}
            {optionRow('autoShip')}
            {summary ? (
              <View style={{ gap: 2 }} accessibilityLiveRegion="polite">
                <T size={font.caption} tone="text2">
                  {say('Deliver does')}
                </T>
                <T size={font.control}>
                  {summary.label}
                  <T size={font.caption} tone="text3">{` · ${summary.source}`}</T>
                </T>
                {summary.overridden ? (
                  <T size={font.caption} tone="need">
                    {summary.overridden}
                  </T>
                ) : null}
              </View>
            ) : null}
            <FinishLinePicker
              value={picked.finishLine ?? ship.delivery?.chosen?.finishLine ?? ship.finishLine}
              marked={ship.suggested}
              markLabel={say('Suggested')}
              description={shipExplanation(ship, say, picked.finishLine ?? ship.delivery?.chosen?.finishLine)}
              disabled={!writable}
              onChange={(line) => setFinishLine(line, ship.suggested)}
            />
            {shipOptionsFor(ship.finishLine)
              .filter((option) => option !== 'autoShip')
              .map(optionRow)}
            {ship.finishLine === 'main' ? (
              <>
                <T size={font.caption} tone="text2">
                  {say('Full suite before main')}
                </T>
                <View
                  style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}
                  accessibilityLabel={say('Full suite before main')}
                  pointerEvents={writable ? 'auto' : 'none'}
                >
                  {fullSuiteChoices(ship, say, picked.fullSuite).choices.map((choice) => (
                    <Chip
                      key={choice.place}
                      small
                      label={choice.tag ? `${choice.label} · ${choice.tag}` : choice.label}
                      selected={choice.selected}
                      onPress={() => setFullSuite(choice.place, choice.value)}
                    />
                  ))}
                </View>
                <T size={font.caption} tone="text2">
                  {fullSuiteChoices(ship, say, picked.fullSuite).help}
                </T>
                {ship.preLandReview !== undefined ? (
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.m }}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <T size={font.control}>
                        {say(PRE_LAND_REVIEW_TITLE)}
                        {ship.sources ? (
                          <T size={font.caption} tone="text3">
                            {` · ${say(SETTING_SOURCE_LABEL[ship.sources.preLandReview])}`}
                          </T>
                        ) : null}
                      </T>
                      <T size={font.caption} tone="text2">
                        {say(PRE_LAND_REVIEW_HELP)}
                      </T>
                    </View>
                    <Toggle
                      accessibilityLabel={say(PRE_LAND_REVIEW_TITLE)}
                      value={ship.preLandReview}
                      disabled={!writable}
                      onValueChange={setReview}
                    />
                  </View>
                ) : null}
                {open && online ? <DeliveryInsightsView hostId={hostId} projectId={projectId} /> : null}
                {ship.flakyTests?.length ? (
                  <View style={{ gap: space.xs }} accessibilityLabel={say('Flaky tests')}>
                    <T size={font.caption} tone="text2">
                      {say('Flaky tests')}
                    </T>
                    <T size={font.caption} tone="text3">
                      {say('Failed while landing, then passed when Ramu ran them again, so the work landed.')}
                    </T>
                    {ship.flakyTests.slice(0, FLAKY_SHOWN).map((test) => {
                      const row = flakyTestRow(test, say, ago)
                      return (
                        <View key={`${test.repo}\0${test.name}`}>
                          <T size={font.caption} mono numberOfLines={1} copyable={row.title}>
                            {row.title}
                          </T>
                          <T size={font.caption} tone="text3">
                            {row.meta}
                          </T>
                        </View>
                      )
                    })}
                  </View>
                ) : null}
              </>
            ) : null}
          </>
        ) : null}
      </View>
    </Sheet>
  )
}
