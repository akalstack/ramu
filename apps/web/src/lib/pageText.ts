const BLOCKS = 'p, li, h1, h2, h3, h4, h5, h6, pre, blockquote, td, th, tr, div'

/** Text in the page as a person reads it (lowercase, spaces collapsed), with where each character stands. */
export interface PageText {
  text: string
  nodes: Text[]
  offsets: number[]
}

/** Reads what `roots` draw, one after another; nothing inside what `skip` matches. */
export function pageText(roots: Iterable<Element>, skip?: string): PageText {
  const page: PageText = { text: '', nodes: [], offsets: [] }
  const parts: string[] = []
  // A space first in the text is left out, as one after another space is.
  let spaced = true
  let block: Element | null = null
  const put = (character: string, node: Text, offset: number) => {
    parts.push(character)
    page.nodes.push(node)
    page.offsets.push(offset)
    spaced = character === ' '
  }
  for (const root of roots) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      if (skip && node.parentElement?.closest(skip)) continue
      // A new paragraph, item or cell reads as a new word even when the DOM puts no space between them.
      const owner = node.parentElement?.closest(BLOCKS) ?? null
      if (owner !== block && !spaced) put(' ', node, 0)
      block = owner
      const value = node.data
      for (let offset = 0; offset < value.length; offset++) {
        const character = value[offset]!
        if (/\s/.test(character)) {
          if (!spaced) put(' ', node, offset)
          continue
        }
        const small = character.toLowerCase()
        put(small.length === character.length ? small : character, node, offset)
      }
    }
  }
  page.text = parts.join('')
  return page
}

/** `length` characters of `page` from `at`, as a range over just them. */
export function pageRange(page: PageText, at: number, length: number): Range {
  const last = at + length - 1
  const end = page.nodes[last]!
  const range = document.createRange()
  range.setStart(page.nodes[at]!, page.offsets[at]!)
  range.setEnd(end, Math.min(page.offsets[last]! + 1, end.data.length))
  return range
}
