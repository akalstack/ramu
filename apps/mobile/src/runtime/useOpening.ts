import { startTransition, useEffect, useState } from 'react'
import { Platform } from 'react-native'
import { useNavigation } from 'expo-router'
import { screenSlide } from './screenSlide'

type SlideEvents = {
  addListener(event: 'transitionEnd', run: (event: { data?: { closing?: boolean } }) => void): () => void
}

/**
 * Whether a heavy screen may draw its content. The slide of a new screen starts once React has drawn its first pass, so
 * that pass draws only the page and its header (`false`). The content follows at once in small slices, which leave room
 * for a tap or Back in between.
 */
export function useOpening(whole: boolean): boolean {
  // How the screen opened, which never changes afterwards.
  const [atOnce] = useState(whole)
  const [drawn, setDrawn] = useState(atOnce)
  const navigation = useNavigation() as unknown as SlideEvents
  useEffect(() => {
    if (atOnce) return
    // A browser shows the screen with no slide to wait for.
    if (Platform.OS !== 'web') screenSlide.start()
    startTransition(() => setDrawn(true))
    const off = navigation.addListener('transitionEnd', (event) => {
      if (!event.data?.closing) screenSlide.end()
    })
    return () => {
      off()
      screenSlide.end()
    }
  }, [atOnce, navigation])
  return drawn
}
