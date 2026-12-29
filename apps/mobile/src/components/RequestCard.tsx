import { useContext, type ReactNode } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { ChevronRight } from '../icons'
import { font, radius, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { CutText } from './CutText'
import { Button, Card, SmallButtons, T, tap, type Icon } from './ui'
import { GalleryItem } from './ImageGallery'
import { useRememberedOpen } from './openRows'
import { ProviderIcon } from './Logos'
import { useRowResize } from './useRowResize'
import type { AgentProvider } from '@ramu/shared/types'

/** The surface of a card that asks, the same as a transcript row's that does, with one padding on every side. */
export function AskCard({ children, gap }: { children: ReactNode; gap: number }) {
  const { c } = useTheme()
  return <Card style={{ padding: space.m, gap, borderWidth: 1, borderColor: c.line2 }}>{children}</Card>
}

/**
 * The answers to what is asked, in one row of small buttons; they wrap when large text leaves no room for one line. A
 * form's sit at its end with the one that sends it last; with `start` they sit under the words, the main one first.
 */
export function AskActions({ children, start = false }: { children: ReactNode; start?: boolean }) {
  return (
    <SmallButtons.Provider value>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          // Half the gap reaches each button's touch area to 44pt without it covering the one beside it.
          gap: space.m,
          paddingVertical: space.xs,
          justifyContent: start ? 'flex-start' : 'flex-end',
        }}
      >
        {children}
      </View>
    </SmallButtons.Provider>
  )
}

/** An approval's answers, the same in the thread, its sheet, Needs you and a notification. */
export function ApprovalAnswers({
  item,
  onAllow,
  onAlways,
  onDeny,
  disabled,
  allowDisabled,
  children,
}: {
  item: { inThread?: boolean; productionDeploy?: boolean }
  onAllow: () => void
  onAlways: () => void
  onDeny: () => void
  disabled?: boolean
  /** Holds only Allow once, until the person has checked what goes out. */
  allowDisabled?: boolean
  /** Quieter choices after Deny. */
  children?: ReactNode
}) {
  const say = useSay()
  return (
    <AskActions start>
      <Button
        title={say('Allow once')}
        accessibilityLabel={`${say('Allow once')}. ${say('Applies to this request only.')}`}
        decision="allow"
        disabled={disabled || allowDisabled}
        onPress={onAllow}
      />
      {item.inThread ? (
        <Button
          kind="secondary"
          title={say(item.productionDeploy ? 'Allow production deploys in this thread' : 'Always in this thread')}
          decision="allow"
          disabled={disabled}
          onPress={onAlways}
        />
      ) : null}
      <Button kind="secondary" title={say('Deny')} decision="deny" disabled={disabled} onPress={onDeny} />
      {children}
    </AskActions>
  )
}

/**
 * As on the desktop, the layout every card that asks the person something uses: an icon and a plain question, the
 * item's own name in bold, small fact chips, a short summary, the full request behind Show details, then the actions,
 * the primary one first.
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
    <AskCard gap={space.s + 2}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.s }}>
        <I size={16} color={c.text2} strokeWidth={1.8} style={{ marginTop: 2 }} />
        <T size={font.control} tone="text2" accessibilityRole="header" style={{ flex: 1, minWidth: 0 }}>
          {question}
        </T>
      </View>
      {subject ? (
        <CutText size={font.body} weight="600" lines={3}>
          {subject}
        </CutText>
      ) : null}
      {facts ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs + 2 }}>{facts}</View> : null}
      {children}
      {details}
      <View style={{ gap: space.s }}>{actions}</View>
    </AskCard>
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
  const row = useContext(GalleryItem)
  const [open, setOpen] = useRememberedOpen(row && `details:${row}`)
  useRowResize(open)
  return (
    <View style={{ gap: space.xs + 2 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        // A caption line, reaching the touch target.
        hitSlop={{ top: 14, bottom: 14, left: 8, right: 8 }}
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
