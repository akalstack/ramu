import { useContext, useEffect, useState, type ReactNode } from 'react'
import { Pressable } from 'react-native'
import { useSay } from '../i18n'
import { GalleryItem, useGallery } from './ImageGallery'
import { ImageViewer } from './ImageViewer'
import { tap } from './ui'

/**
 * An image that opens full screen when tapped, as Photos does, so a screenshot or diagram an agent shares can be read
 * on a phone. In a thread it opens with the thread's other images a swipe away. The thumbnail is whatever the caller
 * draws.
 */
export function ImagePreview({ uri, alt, children }: { uri: string; alt?: string; children: ReactNode }) {
  const say = useSay()
  const gallery = useGallery()
  const item = useContext(GalleryItem)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (gallery && item) gallery.register(item, uri, alt)
  }, [gallery, item, uri, alt])
  return (
    <>
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel={alt || say('Image')}
        accessibilityHint={say('Opens the image full screen')}
        onPress={() => {
          tap()
          if (gallery && item) gallery.open(uri)
          else setOpen(true)
        }}
      >
        {children}
      </Pressable>
      {open ? <ImageViewer images={[{ uri, alt }]} index={0} onClose={() => setOpen(false)} /> : null}
    </>
  )
}
