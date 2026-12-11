import type { PickedElement } from '../browserPick'
import type { Attachment } from '../types/agent'

/**
 * An element picked in the browser, going out with a message. The person sees a chip naming it; the agent reads its
 * details in a tagged block after the message, and its cropped picture as an ordinary image attachment.
 */
export interface ElementAttachment extends PickedElement {
  id: string
  /** Its picture, sent as an image attachment with the message and removed with the chip. */
  image?: Attachment
}

/** At most this many elements wait in one message box; a new one replaces the oldest. */
const ELEMENT_ATTACHMENTS_MAX = 6

const TAG = 'picked-element'

const fileName = (source: string) =>
  source
    .replace(/:\d+(?::\d+)?$/, '')
    .split(/[\\/]/)
    .pop() || source

/** A chip's name: the element, then the file or component that renders it, else the site. */
export function elementAttachmentLabel(item: Pick<PickedElement, 'label' | 'component' | 'url'>): string {
  const where = item.component?.source
    ? fileName(item.component.source)
    : (item.component?.name ??
      (() => {
        try {
          return new URL(item.url).host
        } catch {
          return ''
        }
      })())
  return where ? `${item.label} · ${where}` : item.label
}

/** Adds an element; picking the same element on the same page again keeps the newer one. */
export function addElementAttachment(current: ElementAttachment[], next: ElementAttachment): ElementAttachment[] {
  const others = current.filter((item) => item.url !== next.url || item.selector !== next.selector)
  return [...others, next].slice(-ELEMENT_ATTACHMENTS_MAX)
}

/** What the agent reads: the details as JSON, without the composer-only ids. */
export function elementAttachmentBlock(items: ElementAttachment[]): string {
  return items
    .map(({ id: _id, image: _image, ...element }) => {
      // `<\/` is the same JSON string, and keeps markup in the element from ending the block early.
      const body = JSON.stringify(element, null, 1).replaceAll('</', '<\\/')
      return `<${TAG} selector=${JSON.stringify(element.selector)}>\n${body}\n</${TAG}>`
    })
    .join('\n')
}

const SENT = new RegExp(`<${TAG} selector="(?:[^"\\\\\\n]|\\\\.)*">\\n([\\s\\S]*?)\\n</${TAG}>`, 'g')

/** The elements a sent message carried, for showing them under it. */
export function sentElementAttachments(text: string): PickedElement[] {
  return [...text.matchAll(SENT)].flatMap((match) => {
    try {
      const value = JSON.parse(match[1]!) as unknown
      return isPickedElement(value) ? [value] : []
    } catch {
      return []
    }
  })
}

function isPickedElement(value: unknown): value is PickedElement {
  if (!value || typeof value !== 'object') return false
  const item = value as Partial<PickedElement>
  return (
    typeof item.url === 'string' &&
    typeof item.label === 'string' &&
    typeof item.selector === 'string' &&
    typeof item.html === 'string' &&
    typeof item.tag === 'string' &&
    !!item.box &&
    typeof item.box === 'object' &&
    !!item.styles &&
    typeof item.styles === 'object'
  )
}

export function isElementAttachmentList(value: unknown): value is ElementAttachment[] {
  return (
    Array.isArray(value) &&
    value.every((item) => isPickedElement(item) && typeof (item as ElementAttachment).id === 'string')
  )
}
