import { useState } from 'react'
import { Linking, View } from 'react-native'
import {
  quietReasonText,
  quietTargets,
  ruleText,
  type GoneQuietItem,
  type NotUrgentTarget,
  type QuietSnapshot,
} from '@ramu/shared/goneQuiet'
import { BellOff, GitPullRequest, Mail, MessageCircleQuestion } from '../icons'
import { useSay } from '../i18n'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, space, useTheme } from '../theme'
import { Section } from './NeedsYouParts'
import { useOpenThread } from './paneContext'
import { Button, Divider, ROW_INSET, Row, T, tap } from './ui'

type Say = ReturnType<typeof useSay>

/** A gone quiet item's reason and the day its wait began: “Waiting on review for 4 days · since 3 Dec”. */
export function quietWhy(item: GoneQuietItem, say: Say, language: string, now = Date.now()) {
  const reason = quietReasonText(item, now)
  const day = new Date(item.since).toLocaleDateString(language === 'id' ? 'id-ID' : 'en-US', {
    month: 'short',
    day: 'numeric',
  })
  return `${say(reason.text, reason.values)} · ${say('since {0}', { 0: day })}`
}

/** **Not urgent** on a Needs you row: hides it and what is like it for a while; Learned has its Undo. */
export function NotUrgentButton({
  host,
  target,
  disabled,
}: {
  host: string
  target: NotUrgentTarget | null
  disabled?: boolean
}) {
  const say = useSay()
  const auto = useBackgroundWork()
  const [busy, setBusy] = useState(false)
  if (!target) return null
  return (
    <Button
      kind="ghost"
      icon={BellOff}
      title={say('Not urgent')}
      accessibilityLabel={say('Not urgent. Hide this and wait longer before showing things like it.')}
      disabled={disabled || busy}
      onPress={() => {
        tap()
        setBusy(true)
        void auto
          .notUrgent(host, target)
          .catch(showError)
          .finally(() => setBusy(false))
      }}
    />
  )
}

const MARKS = { 'pull-request': GitPullRequest, mail: Mail, thread: MessageCircleQuestion } as const

/** Gone quiet on the phone: the same rows as the desktop, each with why, since when and Not urgent. */
export function GoneQuietSection({
  items,
  where,
}: {
  items: { computerId: string; item: GoneQuietItem }[]
  where: (computerId: string, item: GoneQuietItem) => string
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const openThread = useOpenThread()
  if (!items.length) return null
  const open = (computerId: string, item: GoneQuietItem) => {
    tap()
    // Mail and a pull request open where the reply or review happens; a thread opens itself.
    if (item.url && item.kind !== 'thread') void Linking.openURL(item.url).catch(showError)
    else if (item.taskId) openThread(store.resolveChat(computerId, item.taskId))
  }
  return (
    <Section title={say('Gone quiet')} count={items.length}>
      <View>
        {items.map(({ computerId, item }, index) => {
          const Icon = MARKS[item.kind]
          const viewer = store.computers.find((pc) => pc.id === computerId)?.access === 'viewer'
          return (
            <View key={`${computerId}:${item.id}`}>
              {index ? <Divider inset={ROW_INSET} /> : null}
              <Row onPress={() => open(computerId, item)} style={{ paddingTop: 11, paddingBottom: viewer ? 11 : 4 }}>
                <Icon size={16} color={c.text2} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T weight="500" numberOfLines={1}>
                    {item.title || say('(no subject)')}
                  </T>
                  <T size={font.control} tone="text2" numberOfLines={2}>
                    {[quietWhy(item, say, store.language), where(computerId, item)].filter(Boolean).join(' · ')}
                  </T>
                </View>
              </Row>
              {viewer ? null : (
                <View style={{ flexDirection: 'row', paddingLeft: ROW_INSET, paddingBottom: space.s }}>
                  <NotUrgentButton
                    host={computerId}
                    target={{ ...quietTargets(item)[0]!, ...(item.repo ? { label: item.repo } : {}) }}
                  />
                </View>
              )}
            </View>
          )
        })}
      </View>
    </Section>
  )
}

/** Learned's Not urgent rules, each with Undo, from every host the phone reaches. */
export function NotUrgentRules({
  hosts,
  hostName,
}: {
  hosts: { computerId: string; snapshot: QuietSnapshot }[]
  hostName: (computerId: string) => string | undefined
}) {
  const say = useSay()
  const { c } = useTheme()
  const auto = useBackgroundWork()
  const store = useStore()
  const [busy, setBusy] = useState(false)
  const rules = hosts
    .flatMap(({ computerId, snapshot }) => snapshot.rules.map((rule) => ({ computerId, rule })))
    .sort((a, b) => b.rule.updatedAt - a.rule.updatedAt)
  if (!rules.length) return null
  return (
    <Section title={say('Not urgent')} count={rules.length}>
      <View>
        {rules.map(({ computerId, rule }, index) => {
          const line = ruleText(rule)
          const viewer = store.computers.find((pc) => pc.id === computerId)?.access === 'viewer'
          return (
            <View key={`${computerId}:${rule.id}`}>
              {index ? <Divider inset={ROW_INSET} /> : null}
              <Row disabled style={{ paddingVertical: 11 }}>
                <BellOff size={16} color={c.text2} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T weight="500" numberOfLines={3}>
                    {say(line.text, line.values)}
                  </T>
                  <T size={font.caption} tone="text2" numberOfLines={1}>
                    {[say('You marked this not urgent'), hostName(computerId)].filter(Boolean).join(' · ')}
                  </T>
                </View>
                {viewer ? null : (
                  <Button
                    kind="secondary"
                    title={say('Undo')}
                    disabled={busy}
                    onPress={() => {
                      tap()
                      setBusy(true)
                      void auto
                        .undoNotUrgent(computerId, rule.id)
                        .catch(showError)
                        .finally(() => setBusy(false))
                    }}
                  />
                )}
              </Row>
            </View>
          )
        })}
      </View>
    </Section>
  )
}
