import { useMemo } from 'react'
import type { ProseDensity } from '@ramu/shared/prose'
import { Pressable, View } from 'react-native'
import { forgeSegments, type ForgeSegment } from '../runtime/forgeMarkdown'
import { font, radius, space, useTheme } from '../theme'
import { translate } from '@ramu/shared/i18n'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { Markdown } from './Markdown'
import { Disclosure } from './Motion'
import { T, tap } from './ui'
import { useKeptState } from '../runtime/keptState'

/** A <details> fold: closed unless the author opened it, as GitHub shows it, with its body read the same way. */
function Fold({
  name,
  segment,
  density,
}: {
  name: string
  segment: Extract<ForgeSegment, { kind: 'details' }>
  density: ProseDensity
}) {
  const say = useSay()
  const { c } = useTheme()
  const [open, setOpen] = useKeptState(`details:${name}`, segment.open)
  return (
    <View style={{ borderRadius: radius.s, backgroundColor: c.fill, paddingHorizontal: space.m }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        hitSlop={4}
        onPress={() => {
          tap()
          setOpen((value) => !value)
        }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 36 }}
      >
        <Disclosure open={open} size={13} color={c.text2} />
        <T size={font.control} weight="500" tone="text2" style={{ flex: 1 }}>
          {segment.summary || say('Details')}
        </T>
      </Pressable>
      {open ? (
        <View style={{ paddingBottom: space.s }}>
          <PullRequestMarkdown name={name} text={segment.body} density={density} />
        </View>
      ) : null}
    </View>
  )
}

/**
 * A pull request's description or comment as the hosting service shows it: GitHub-flavored Markdown, its HTML drawn as
 * the same Markdown, hidden comments left out, <details> folded, and suggestions shown as the lines they add.
 */
export function PullRequestMarkdown({
  name,
  text,
  density = 'compact',
}: {
  /** Names what the text belongs to, so its folds stay as the person left them. */
  name: string
  text: string
  /** A comment reads as a card; a description, which is the page's main text, as a reply. */
  density?: ProseDensity
}) {
  const { language } = useStore()
  const segments = useMemo(() => forgeSegments(text, (key) => translate(language, key)), [text, language])
  // A fold goes by its title, and by which of those with the same title it is.
  const titles = new Map<string, number>()
  const foldName = (summary: string) => {
    const nth = titles.get(summary) ?? 0
    titles.set(summary, nth + 1)
    return `${name}/${summary}:${nth}`
  }
  return (
    <View style={{ gap: space.s }}>
      {segments.map((segment, index) =>
        segment.kind === 'markdown' ? (
          <Markdown key={index} text={segment.text} density={density} />
        ) : (
          <Fold key={index} name={foldName(segment.summary)} segment={segment} density={density} />
        ),
      )}
    </View>
  )
}
