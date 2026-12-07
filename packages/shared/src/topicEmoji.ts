/**
 * Emoji for what the person names and owns (topics, artifacts): the picker's choices, a suggestion read from a topic's
 * first message, and the name a topic starts with before the person or its first message names it.
 */

/** The picker's choices, a few rows per group; any other emoji can still be typed or pasted. */
export const EMOJI_GROUPS: { label: string; emoji: string[] }[] = [
  {
    label: 'Work',
    emoji: ['💬', '🚀', '🐛', '🧪', '🛠️', '🎨', '📝', '📦', '🔒', '📊', '🗄️', '⚙️', '🌐', '📱', '💻', '🤖'],
  },
  {
    label: 'Planning',
    emoji: ['📅', '✅', '🎯', '🧭', '💡', '🔎', '📌', '🗂️', '📈', '💳', '🧾', '✉️', '📣', '🤝', '🏁', '⏱️'],
  },
  {
    label: 'Things',
    emoji: ['🏠', '✈️', '🚚', '🛒', '🍳', '🎵', '🎮', '📚', '🎓', '🩺', '🌱', '🐾', '☕', '🎁', '🧳', '🏋️'],
  },
  {
    label: 'Marks',
    emoji: ['⭐', '🔥', '⚡', '❤️', '🌈', '🍀', '💎', '🧩', '🔔', '🧠', '👀', '✨', '🟣', '🟢', '🟠', '🔵'],
  },
]

/** Words a first message may use, and the emoji a topic about them gets. The first that matches wins. */
const SUGGESTIONS: [RegExp, string][] = [
  [/\b(bugs?|crash\w*|broken|errors?|fix\w*)\b/i, '🐛'],
  [/\b(release\w*|launch\w*|ship\w*|deploy\w*)\b/i, '🚀'],
  [/\b(tests?|testing|qa|e2e)\b/i, '🧪'],
  [/\b(design\w*|ui|ux|figma|mockups?|icons?|colou?rs?|theme\w*)\b/i, '🎨'],
  [/\b(docs?|documentation|guides?|readme|write|writing|blog|copy)\b/i, '📝'],
  [/\b(security|secrets?|auth\w*|login|password\w*|permissions?)\b/i, '🔒'],
  [/\b(phone|mobile|ios|android|app store)\b/i, '📱'],
  [/\b(data\w*|sql|database|db|migrations?|schema)\b/i, '🗄️'],
  [/\b(metrics?|analytics|dashboards?|reports?|charts?|stats)\b/i, '📊'],
  [/\b(billing|invoices?|payments?|pricing|budget|money|costs?)\b/i, '💳'],
  [/\b(email|mail|inbox)\b/i, '✉️'],
  [/\b(meetings?|calendar|schedul\w*|agenda)\b/i, '📅'],
  [/\b(research\w*|investigat\w*|explor\w*|compare|search)\b/i, '🔎'],
  [/\b(ideas?|brainstorm\w*)\b/i, '💡'],
  [/\b(plans?|planning|roadmap|goals?|okrs?)\b/i, '🎯'],
  [/\b(customers?|clients?|support|sales|partners?)\b/i, '🤝'],
  [/\b(marketing|launch posts?|social|announce\w*)\b/i, '📣'],
  [/\b(website|site|web|seo|domain)\b/i, '🌐'],
  [/\b(ai|agents?|models?|llm|prompts?)\b/i, '🤖'],
  [/\b(infra\w*|servers?|ci|pipelines?|docker|build\w*)\b/i, '🛠️'],
  [/\b(learn\w*|study|course|lessons?)\b/i, '📚'],
  [/\b(travel|trips?|flights?|holiday)\b/i, '✈️'],
  [/\b(shipping|delivery|parcels?|logistics)\b/i, '🚚'],
]

/** The emoji Ramu suggests for a topic from its first message; a speech bubble when nothing in it stands out. */
export function suggestTopicEmoji(text: string): string {
  for (const [words, emoji] of SUGGESTIONS) if (words.test(text)) return emoji
  return '💬'
}

const PLACEHOLDER = /^New topic(?: \d+)?$/

/** The name + New topic gives: "New topic", or "New topic 2" and up while that name is open. */
export function nextTopicName(open: readonly string[]): string {
  const taken = new Set(open)
  if (!taken.has('New topic')) return 'New topic'
  let n = 2
  while (taken.has(`New topic ${n}`)) n++
  return `New topic ${n}`
}

/** Whether a topic still has the name + New topic gave it, so its first message may name it. */
export const isPlaceholderTopicName = (title: string) => PLACEHOLDER.test(title.trim())

/** A topic's name read from its first message: its first line, cut at a word to fit a sidebar row. */
export function topicNameFrom(text: string, max = 48): string {
  const line =
    text
      .split('\n')
      .map((part) => part.trim())
      .find(Boolean) ?? ''
  const plain = line.replace(/\s+/g, ' ').replace(/[.!?:;,]+$/, '')
  if (plain.length <= max) return plain
  const cut = plain.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`
}
