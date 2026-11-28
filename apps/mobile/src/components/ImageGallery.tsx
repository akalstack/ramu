import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { galleryOrder, type GalleryImage } from '../runtime/imageGallery'
import { ImageViewer } from './ImageViewer'

type Gallery = {
  /** An image drawn in a transcript item; it stays known after its row scrolls away. */
  register(item: string, uri: string, alt?: string): void
  /** Opens the viewer on this image, with the thread's others a swipe away. */
  open(uri: string): void
}

const GalleryContext = createContext<Gallery | null>(null)
/** The transcript item an image is drawn in, which places it in the thread's order. */
export const GalleryItem = createContext<string | undefined>(undefined)

export const useGallery = () => useContext(GalleryContext)

/**
 * The images of one thread for the full-screen viewer, in transcript order. `items` is the transcript's item ids as they
 * are now listed, so earlier turns loading in above keep every image where it belongs.
 */
export function ImageGalleryProvider({ items, children }: { items: readonly string[]; children: ReactNode }) {
  const known = useRef(new Map<string, { item: string; alt?: string; seq: number }>())
  const seq = useRef(0)
  const order = useRef(items)
  order.current = items
  const [viewing, setViewing] = useState<{ images: GalleryImage[]; index: number } | null>(null)
  const register = useCallback((item: string, uri: string, alt?: string) => {
    const previous = known.current.get(uri)
    if (previous?.item === item) return
    known.current.set(uri, { item, alt, seq: seq.current++ })
  }, [])
  const open = useCallback((uri: string) => {
    const rows = new Map(order.current.map((id, row) => [id, row]))
    const images = galleryOrder(
      [...known.current].flatMap(([image, entry]) => {
        const row = rows.get(entry.item)
        return row === undefined ? [] : [{ uri: image, alt: entry.alt, row, seq: entry.seq }]
      }),
    )
    const index = images.findIndex((image) => image.uri === uri)
    setViewing(index >= 0 ? { images, index } : { images: [{ uri, row: 0, seq: 0 }], index: 0 })
  }, [])
  const value = useMemo(() => ({ register, open }), [register, open])
  return (
    <GalleryContext.Provider value={value}>
      {children}
      {viewing ? <ImageViewer images={viewing.images} index={viewing.index} onClose={() => setViewing(null)} /> : null}
    </GalleryContext.Provider>
  )
}
