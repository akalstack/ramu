/** Text as a person reads it on screen: lowercase, spaces collapsed, with where each character came from. */
export interface ReadText {
  text: string
  /** The place in the source of each character of `text`. */
  at: number[]
}

/** How far a link or a run of code is looked for after its first character. */
const MARK_REACH = 4000
const WORD = /[\p{L}\p{N}]/u
const lower = (character: string) => {
  const small = character.toLowerCase()
  return small.length === character.length ? small : character
}

/** What a message reads as once its Markdown is drawn: no marks, link targets, pictures or fences. */
export function readMarkdown(source: string): ReadText {
  let text = ''
  const at: number[] = []
  const put = (index: number) => {
    const character = source[index]!
    if (/\s/.test(character)) {
      if (!text || text.endsWith(' ')) return
      text += ' '
    } else text += lower(character)
    at.push(index)
  }
  const inline = (from: number, to: number) => {
    /** What follows a mark, as far as one could reach: a line can be a whole file. */
    const ahead = (index: number) => source.slice(index, Math.min(to, index + MARK_REACH))
    for (let index = from; index < to; index++) {
      const character = source[index]!
      if (character === '\\' && index + 1 < to && /[!-/:-@[-`{-~]/.test(source[index + 1]!)) {
        put(++index)
        continue
      }
      if (character === '`') {
        const run = /^`+/.exec(ahead(index))![0].length
        const mark = '`'.repeat(run)
        const line = ahead(index)
        let end = line.indexOf(mark, run)
        // A longer run of ticks is not the end of this one.
        while (end >= 0 && line[end + run] === '`')
          end = line.indexOf(mark, end + /^`+/.exec(line.slice(end))![0].length)
        if (end >= 0) {
          for (let inside = run; inside < end; inside++) put(index + inside)
          index += end + run - 1
          continue
        }
      }
      if (character === '[' || (character === '!' && source[index + 1] === '[')) {
        const picture = character === '!'
        const link =
          /^!?\[((?:[^[\]\\]|\\.|\[[^\]]*\])*)\]\((?:<[^>\n]*>|(?:[^()\s\\]|\\.|\([^()\s]*\))*)(?:\s+["'(][^\n]*?["')])?\)/.exec(
            ahead(index),
          )
        if (link) {
          if (!picture) inline(index + 1, index + 1 + link[1]!.length)
          index += link[0].length - 1
          continue
        }
      }
      if (character === '<') {
        const auto = /^<([a-z][a-z\d+.-]*:[^\s<>]*)>/i.exec(ahead(index))
        if (auto) {
          for (let inside = index + 1; inside <= auto[1]!.length + index; inside++) put(inside)
          index += auto[0].length - 1
          continue
        }
      }
      if (character === '*' || character === '_' || character === '~') {
        const run = ahead(index).match(character === '*' ? /^\*+/ : character === '_' ? /^_+/ : /^~+/)![0].length
        const before = index > from ? source[index - 1]! : ' '
        const after = index + run < to ? source[index + run]! : ' '
        const loose = /\s/.test(before) && /\s/.test(after)
        const inWord = character === '_' && WORD.test(before) && WORD.test(after)
        if (!loose && !inWord && (character !== '~' || run === 2)) {
          index += run - 1
          continue
        }
        for (let kept = 0; kept < run; kept++) put(index + kept)
        index += run - 1
        continue
      }
      put(index)
    }
  }
  let fence: string | null = null
  for (let start = 0; start <= source.length;) {
    const newline = source.indexOf('\n', start)
    const end = newline < 0 ? source.length : newline
    const line = source.slice(start, end)
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (fence !== null) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && !line.trim().slice(mark.length).trim())
        fence = null
      else for (let index = start; index < end; index++) put(index)
    } else if (mark && !(mark.startsWith('`') && line.trim().slice(mark.length).includes('`'))) fence = mark
    else if (!/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line)) {
      const lead = /^(?:\s*>)*\s*(?:#{1,6}\s+|(?:[-*+]|\d{1,9}[.)])\s+(?:\[[ xX]\]\s+)?)?/.exec(line)![0].length
      if (/^\s*\|.*\|\s*$/.test(line)) {
        // Each cell reads as a word of its own.
        let from = start + lead
        for (let index = from; index <= end; index++)
          if (index === end || (source[index] === '|' && source[index - 1] !== '\\')) {
            inline(from, index)
            if (index < end && text && !text.endsWith(' ')) {
              text += ' '
              at.push(index)
            }
            from = index + 1
          }
      } else inline(start + lead, end)
    }
    if (newline < 0) break
    put(newline)
    start = newline + 1
  }
  return { text, at }
}

/** Text drawn as it was written. */
export function readPlain(source: string): ReadText {
  let text = ''
  const at: number[] = []
  for (let index = 0; index < source.length; index++) {
    const character = source[index]!
    if (/\s/.test(character)) {
      if (!text || text.endsWith(' ')) continue
      text += ' '
    } else text += lower(character)
    at.push(index)
  }
  return { text, at }
}

/** What is looked for, as `ReadText` holds it. */
export const readNeedle = (query: string): string => readPlain(query.trim()).text.trim()

/** Where `needle` (from `readNeedle`) stands in `text`, one after another. */
export function occurrencesIn(text: string, needle: string): number[] {
  const found: number[] = []
  if (!needle) return found
  for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + needle.length)) found.push(at)
  return found
}

/** The places in `source` of each occurrence of `query`, as it reads on screen: the first character's to the last's. */
export function occurrencesOf(source: string, query: string, markdown = true): number[][] {
  const { text, at } = markdown ? readMarkdown(source) : readPlain(source)
  const needle = readNeedle(query)
  return occurrencesIn(text, needle).map((from) => at.slice(from, from + needle.length))
}
