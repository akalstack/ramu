import { createContext, useContext } from 'react'
import { Linking, View } from 'react-native'
import { useRouter } from 'expo-router'
import type { ActionPlace } from '@ramu/shared/types'
import { ACTION_CANT, ACTION_DONE } from '@ramu/shared/chat/questions'
import { ExternalLink, Globe, Monitor, Settings, Smartphone } from '../icons'
import { showError } from '../runtime/toast'
import { sectionById } from '../runtime/settingsModel'
import { Button } from './ui'

/** Opens the thread's browser, computer or test device viewer; set by the chat screen that holds them. */
export const OpenThreadViewer = createContext<((viewer: 'browser' | 'computer' | 'device') => void) | null>(null)

const ICONS = { url: ExternalLink, browser: Globe, computer: Monitor, device: Smartphone, settings: Settings }

/** A `request_action` question's answers reach the agent in English, and read in the person's language. */
export const actionAnswerLabel = (label: string, say: (key: string) => string) =>
  label === ACTION_DONE ? say('Done') : label === ACTION_CANT ? say("I can't") : label

/** Takes the person where a thread asked them to act, labeled by the agent (Sign in, Open checkout). */
export function ActionPlaceButton({ place }: { place: ActionPlace }) {
  const router = useRouter()
  const openViewer = useContext(OpenThreadViewer)
  const open = () => {
    if (place.kind === 'url') return void Linking.openURL(place.url).catch(showError)
    if (place.kind === 'settings') {
      const section = place.section && sectionById(place.section)
      if (section) router.push({ pathname: '/settings/[section]', params: { section: section.id } })
      else router.navigate('/more/settings')
      return
    }
    openViewer?.(place.kind)
  }
  // Outside a thread screen the viewers aren't there to open; the question still answers with Done or I can't.
  if (place.kind !== 'url' && place.kind !== 'settings' && !openViewer) return null
  return (
    <View style={{ flexDirection: 'row' }}>
      <Button kind="secondary" icon={ICONS[place.kind]} title={place.label} onPress={open} />
    </View>
  )
}
