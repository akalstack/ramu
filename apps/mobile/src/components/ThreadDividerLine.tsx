import { Fragment, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import type { ThreadDivider } from '@ramu/shared/chat/threadDivider'
import { font, space, transcriptRow as ROW, useTheme } from '../theme'
import { Markdown } from './Markdown'
import { Collapse, Disclosure } from './Motion'
import { useRememberedOpen } from './openRows'
import { ProviderIcon } from './Logos'
import { T, tap } from './ui'

/**
 * Something that happened to the thread: a thin line across the conversation with a few quiet words in its middle, where
 * the agent's own work is a row with a mark. The words are cut before the lines go. A tap shows what there is to read
 * about it and the way back.
 */
export function ThreadDividerLine({
  divider,
  note,
  memoryKey,
  action,
  children,
}: {
  divider: ThreadDivider
  note?: string
  memoryKey: string
  /** The way back, shown by a tap. */
  action?: ReactNode
  /** Always under the line. */
  children?: ReactNode
}) {
  const { c } = useTheme()
  const [open, setOpen] = useRememberedOpen(memoryKey)
  const more = divider.facts.length > 0 || !!divider.summary
  const opens = more || !!action
  const text = note ? `${divider.text} · ${note}` : divider.text
  const line = { height: 1, minWidth: space.xl, flexGrow: 1, flexShrink: 0, flexBasis: 0, backgroundColor: c.line }
  return (
    <View>
      <Pressable
        accessible
        accessibilityRole={opens ? 'button' : 'text'}
        accessibilityLabel={text}
        accessibilityState={opens ? { expanded: open } : undefined}
        disabled={!opens}
        onPress={() => {
          tap()
          setOpen(!open)
        }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: ROW.quiet }}
      >
        <View style={line} />
        <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1, gap: space.xs }}>
          <T
            size={font.caption}
            tone="text2"
            numberOfLines={1}
            style={{ flexShrink: 1, fontVariant: ['tabular-nums'] }}
          >
            {divider.parts.map((part, index) => (
              <Fragment key={index}>
                {index ? ' · ' : ''}
                {part.map((word, at) => (
                  <Fragment key={at}>
                    {at ? ' ' : ''}
                    {word.provider ? <ProviderIcon provider={word.provider} size={12} /> : null}
                    {word.provider ? ' ' : ''}
                    {word.text}
                  </Fragment>
                ))}
              </Fragment>
            ))}
            {note ? ` · ${note}` : ''}
          </T>
          {more ? <Disclosure open={open} size={11} color={c.text3} /> : null}
        </View>
        <View style={line} />
      </Pressable>
      {opens ? (
        <Collapse open={open}>
          <View style={{ gap: space.s, alignItems: 'center' }}>
            {divider.facts.map((fact) => (
              <T key={fact} size={font.caption} tone="text2" style={{ textAlign: 'center' }}>
                {fact}
              </T>
            ))}
            {divider.summary ? (
              <View style={{ alignSelf: 'stretch' }}>
                <Markdown text={divider.summary} />
              </View>
            ) : null}
            {action}
          </View>
        </Collapse>
      ) : null}
      {children}
    </View>
  )
}
