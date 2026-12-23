import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { Alert, Linking, View } from 'react-native'
import { useRouter } from 'expo-router'
import type { ActionPlace } from '@ramu/shared/types'
import { ACTION_CANT, ACTION_DONE } from '@ramu/shared/chat/questions'
import { ExternalLink, Globe, Monitor, Settings, Smartphone } from '../icons'
import { useSay } from '../i18n'
import { settingsRouteFor } from '../runtime/settingsModel'
import { actionPlaceStep, stepLeavesSheet, type ThreadViewer } from '../runtime/actionPlace'
import { afterDismissals } from '../runtime/presentation'
import { Button } from './ui'
import { hostSettingsLink } from '../runtime/hostSettingsLink'
import { useStore } from '../runtime/store'

/**
 * Opens the thread's browser (on `tabId` when given), computer or test device viewer; set by the chat screen that holds
 * them.
 */
export const OpenThreadViewer = createContext<((viewer: ThreadViewer, tabId?: string) => void) | null>(null)

const ICONS = { url: ExternalLink, browser: Globe, computer: Monitor, device: Smartphone, settings: Settings }

/** A `request_action` question's answers reach the agent in English, and read in the person's language. */
export const actionAnswerLabel = (label: string, say: (key: string) => string) =>
  label === ACTION_DONE ? say('Done') : label === ACTION_CANT ? say("I can't") : label

/**
 * Takes the person where a thread asked them to act, labeled by the agent (Sign in, Open checkout). Inside a sheet,
 * `onLeave` closes it first: iOS shows no viewer over an open sheet, so the place opens once the sheet has gone. Away
 * from the thread, `openThread` opens it with the viewer up.
 */
export function ActionPlaceButton({
  place,
  computerId,
  onLeave,
  openThread,
}: {
  place: ActionPlace
  /** The host of the thread that asks, whose Settings a settings place opens. */
  computerId: string
  onLeave?: () => void
  openThread?: (viewer: ThreadViewer, tabId?: string) => void
}) {
  const router = useRouter()
  const say = useSay()
  const store = useStore()
  const openViewer = useContext(OpenThreadViewer)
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
    threadReachable: !!openThread,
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
      case 'thread':
        return openThread?.(step.viewer, step.tabId)
      case 'unavailable':
        // An alert shows over a sheet, where a toast would sit unseen under it.
        return Alert.alert(say(step.reason))
    }
  }
  const open = () => {
    if (opening) return
    if (!onLeave || !stepLeavesSheet(step)) return go()
    setOpening(true)
    onLeave()
    afterDismissals(() => {
      if (mounted.current) setOpening(false)
      go()
    })
  }
  return (
    <View style={{ flexDirection: 'row' }}>
      <Button kind="secondary" icon={ICONS[place.kind]} title={place.label} busy={opening} onPress={open} />
    </View>
  )
}
