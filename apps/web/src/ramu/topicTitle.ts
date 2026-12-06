/** A topic's name from a message: its first few words, as a starting point the person edits. */
export function topicTitleFrom(text: string): string {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').slice(0, 5).join(' ')
  const clipped = words.length > 60 ? words.slice(0, 60).trimEnd() : words
  return clipped.charAt(0).toUpperCase() + clipped.slice(1)
}
