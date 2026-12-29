import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Alert, Linking, View } from 'react-native'
import { useRouter } from 'expo-router'
import type { ActionPlace } from '@ramu/shared/types'
import {
  actionLook,
  actionOpened,
  actionProgress,
  actionRowFits,
  sendAction,
  subscribeActions,
} from '@ramu/shared/chat/answerRow'
import { ACTION_CANT, ACTION_DONE } from '@ramu/shared/chat/questions'
import type { RowActionRequest } from '@ramu/shared/chat/threadRowView'
import { ExternalLink, Globe, Monitor, Settings, Smartphone } from '../icons'
import { useSay } from '../i18n'
import { settingsRouteFor } from '../runtime/settingsModel'
import { actionPlaceStep, stepLeavesSheet, type ThreadViewer } from '../runtime/actionPlace'
import { afterDismissals } from '../runtime/presentation'
import { font, space } from '../theme'
import { useReadingScale } from '../runtime/useReadingScale'
import { Button, T, tap } from './ui'
import { hostSettingsLink } from '../runtime/hostSettingsLink'
import { useStore } from '../runtime/store'

/**
 * Opens the thread's browser (on `tabId` when given), computer or test device viewer; set by the chat screen that holds
 * them.
 */
export const OpenThreadViewer = createContext<((viewer: ThreadViewer, tabId?: string) => void) | null>(null)

/** Closes the sheet a request is answered in, so a place it names can open over the thread. */
export const LeaveSheet = createContext<(() => void) | undefined>(undefined)

const ICONS = { url: ExternalLink, browser: Globe, computer: Monitor, device: Smartphone, settings: Settings }

/** A `request_action` question's answers reach the agent in English, and read in the person's language. */
const actionAnswerLabel = (label: string, say: (key: string) => string) =>
  label === ACTION_DONE ? say('Done') : label === ACTION_CANT ? say("I can't") : label

/**
 * Takes the person where a thread asked them to act, labeled by the agent (Sign in, Open checkout). Inside a sheet,
 * `LeaveSheet` closes it first: iOS shows no viewer over an open sheet, so the place opens once the sheet has gone.
 */
export function ActionPlaceButton({
  place,
  computerId,
  main,
  onOpened,
}: {
  place: ActionPlace
  /** The host of the thread that asks, whose Settings a settings place opens. */
  computerId: string
  /** Going there is the next step, so the button stands out. */
  main: boolean
  onOpened: () => void
}) {
  const router = useRouter()
  const say = useSay()
  const store = useStore()
  const openViewer = useContext(OpenThreadViewer)
  const onLeave = useContext(LeaveSheet)
  const [opening, setOpening] = useState(false)
  // The place still opens when the closing sheet takes this button with it; only the busy state is dropped.
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const step = actionPlaceStep(place, {
    viewerHere: !!openViewer,
    // Desktop section ids the phone keeps elsewhere or under another page still open the right place.
    knownSection: (id) => settingsRouteFor(id).kind !== 'menu',
  })
  const go = () => {
    switch (step.kind) {
      case 'link':
        return void Linking.openURL(step.url).catch(() => Alert.alert(say('Could not open {0}', { 0: step.url })))
      case 'settings':
        if (step.section) return router.push(hostSettingsLink(store, computerId, step.section))
        if (store.selected !== computerId) store.select(computerId)
        return router.navigate('/settings')
      case 'viewer':
        return openViewer?.(step.viewer, step.tabId)
      case 'unavailable':
        // An alert shows over a sheet, where a toast would sit unseen under it.
        return Alert.alert(say(step.reason))
    }
  }
  const open = () => {
    if (opening) return
    tap()
    if (step.kind !== 'unavailable') onOpened()
    if (!onLeave || !stepLeavesSheet(step)) return go()
    setOpening(true)
    onLeave()
    afterDismissals(() => {
      if (mounted.current) setOpening(false)
      go()
    })
  }
  return (
    <Button
      kind={main ? 'primary' : 'secondary'}
      size="sm"
      icon={ICONS[place.kind]}
      title={place.label}
      oneLine
      busy={opening}
      onPress={open}
      style={{ flexShrink: 1 }}
    />
  )
}

const LOOK = { main: 'primary', plain: 'secondary', quiet: 'ghost' } as const

/**
 * A request to act, wherever it shows: where to go and its answers in one row, each sent at once. A long label shortens
 * first; where large text leaves it no room, the answers go under it together. What stands out moves without anything
 * changing size.
 */
export function ActionAnswers({ request, computerId }: { request: RowActionRequest; computerId: string }) {
  const say = useSay()
  const store = useStore()
  const scale = useReadingScale()
  const { opened, sending, error } = useSyncExternalStore(subscribeActions, () => actionProgress(request.requestId))
  const labels = request.answers.map((answer) =>
    sending === answer ? say('Sending…') : actionAnswerLabel(answer, say),
  )
  const place = (
    <ActionPlaceButton
      place={request.place}
      computerId={computerId}
      main={!opened}
      onOpened={() => actionOpened(request.requestId)}
    />
  )
  const answers = request.answers.map((answer, index) => (
    <Button
      key={answer}
      kind={LOOK[actionLook(answer, opened)]}
      size="sm"
      title={labels[index]!}
      disabled={sending !== null || !store.isOnline(computerId)}
      onPress={() => {
        tap()
        void sendAction(request.requestId, answer, async () => {
          await store.invoke(computerId, 'agent.replyQuestion', request.sessionId, request.requestId, {
            [request.key]: answer,
          })
          void store.refresh(computerId).catch(() => {})
        })
      }}
    />
  ))
  // Half the gap reaches each button's touch area to 44pt without it covering the one beside it.
  const row = { flexDirection: 'row', alignItems: 'center', gap: space.m } as const
  return (
    <View style={{ gap: space.s, paddingVertical: space.xs }}>
      {actionRowFits(labels, scale) ? (
        <View style={row}>
          {place}
          {answers}
        </View>
      ) : (
        <View style={{ gap: space.m }}>
          <View style={row}>{place}</View>
          <View style={{ ...row, flexWrap: 'wrap' }}>{answers}</View>
        </View>
      )}
      {error ? (
        <T size={font.caption} tone="bad" accessibilityRole="alert">
          {say(error)}
        </T>
      ) : null}
    </View>
  )
}
