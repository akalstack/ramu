import { useState, type ReactNode } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { ChevronRight } from '../icons'
import { font, radius, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { Card, T, tap, type Icon } from './ui'
import { ProviderIcon } from './Logos'
import type { AgentProvider } from '@ramu/shared/types'

/**
 * As on the desktop, the layout every card that asks the person something uses: an icon and a plain question, the
 * item's own name in bold, small fact chips, a short summary, the full request behind Show details, then the actions,
 * the primary one first. Once answered, `RequestDone` replaces it with one line.
 */
export function RequestCard({
  icon: I,
  question,
  subject,
  facts,
  children,
  details,
  actions,
}: {
  icon: Icon
  question: string
  subject?: string | null
  facts?: ReactNode
  children?: ReactNode
  details?: ReactNode
  actions: ReactNode
}) {
  const { c } = useTheme()
  return (
    <Card style={{ padding: space.m, gap: space.s + 2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.s }}>
        <I size={16} color={c.text2} strokeWidth={1.8} style={{ marginTop: 2 }} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <T size={font.control} tone="text2" accessibilityRole="header">
            {question}
          </T>
          {subject ? (
            <T size={font.body} weight="600" numberOfLines={3}>
              {subject}
            </T>
          ) : null}
        </View>
      </View>
      {facts ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs + 2 }}>{facts}</View> : null}
      {children}
      {details}
      <View style={{ gap: space.s }}>{actions}</View>
    </Card>
  )
}

/** One fact about the request as a small chip: the project, the checkout, the model. */
/** `provider` shows that provider's logo in place of the icon, for a model fact. */
export function FactChip({ icon: I, label, provider }: { icon: Icon; label: string; provider?: AgentProvider }) {
  const { c } = useTheme()
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        maxWidth: '100%',
        paddingHorizontal: space.s,
        paddingVertical: 2,
        borderRadius: radius.full,
        backgroundColor: c.fill,
      }}
    >
      {provider ? <ProviderIcon provider={provider} size={11} /> : <I size={11} color={c.text2} />}
      <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
        {label}
      </T>
    </View>
  )
}

/** A command or other code: monospace, wrapped. */
export function RequestCode({ children }: { children: string }) {
  const { c } = useTheme()
  return (
    <View
      style={{ backgroundColor: c.code, borderRadius: radius.s, paddingHorizontal: space.s + 2, paddingVertical: 6 }}
    >
      <T size={font.control} mono tone="text2" copyable={children}>
        {children}
      </T>
    </View>
  )
}

/** The full request behind a quiet Show details toggle, scrolling when it is long. */
export function RequestDetails({ children }: { children: ReactNode }) {
  const say = useSay()
  const { c } = useTheme()
  const [open, setOpen] = useState(false)
  return (
    <View style={{ gap: space.xs + 2 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        hitSlop={8}
        onPress={() => {
          tap()
          setOpen(!open)
        }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}
      >
        <ChevronRight size={13} color={c.text2} style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }} />
        <T size={font.caption} tone="text2">
          {say(open ? 'Hide details' : 'Show details')}
        </T>
      </Pressable>
      {open ? (
        <ScrollView
          nestedScrollEnabled
          style={{ maxHeight: 360, borderRadius: radius.s, backgroundColor: c.fill }}
          contentContainerStyle={{ padding: space.s + 2 }}
        >
          {children}
        </ScrollView>
      ) : null}
    </View>
  )
}

/** A request once answered: one quiet line, with any follow-up action. */
export function RequestDone({ icon, text, action }: { icon: ReactNode; text: string; action?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', gap: space.s, alignItems: 'center' }} accessibilityRole="text">
      {icon}
      <T size={font.control} tone="text2" numberOfLines={1} style={{ flex: 1 }}>
        {text}
      </T>
      {action}
    </View>
  )
}
