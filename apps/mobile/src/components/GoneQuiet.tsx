import { useState } from 'react'
import { Linking, View } from 'react-native'
import { quietReasonText, ruleText, type GoneQuietItem, type QuietSnapshot } from '@ramu/shared/goneQuiet'
import { Sparkles } from '../icons'
import { useSay } from '../i18n'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, useTheme } from '../theme'
import { Section } from './NeedsYouParts'
import { useOpenThread } from './paneContext'
import { Button, Divider, Row, T, tap, ROW_DIVIDER } from './ui'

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

/** A gone quiet item's step: mail and a pull request open where the reply or review happens; a thread opens itself. */
export function QuietActions({ host, item, acted }: { host: string; item: GoneQuietItem; acted: () => void }) {
  const say = useSay()
  const store = useStore()
  const openThread = useOpenThread()
  const open = () => {
    acted()
    if (item.url && item.kind !== 'thread') void Linking.openURL(item.url).catch(showError)
    else if (item.taskId) openThread(store.resolveChat(host, item.taskId))
  }
  if (!item.url && !item.taskId) return null
  return (
    <View style={{ flexDirection: 'row' }}>
      <Button
        title={
          item.kind === 'mail'
            ? say('Open the conversation')
            : item.kind === 'pull-request'
              ? say('Open the review')
              : say('Open thread')
        }
        onPress={open}
      />
    </View>
  )
}

/**
 * Learned's rules from every host the phone reaches, each with Undo: what Ramu learned when the person kept putting the
 * same kind of thing in Later, and the rules the older Not urgent made.
 */
export function LearnedRules({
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
    <Section title={say('Rules')} count={rules.length}>
      <View>
        {rules.map(({ computerId, rule }, index) => {
          const line = ruleText(rule)
          const viewer = store.computers.find((pc) => pc.id === computerId)?.access === 'viewer'
          return (
            <View key={`${computerId}:${rule.id}`}>
              {index ? <Divider {...ROW_DIVIDER} /> : null}
              <Row disabled style={{ paddingVertical: 11 }}>
                <Sparkles size={16} color={c.text2} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T size={font.cardTitle} weight="500" numberOfLines={3}>
                    {say(line.text, line.values)}
                  </T>
                  <T size={font.caption} tone="text2" numberOfLines={1}>
                    {[
                      rule.laterCount
                        ? say('You put this in Later {0} times', { 0: rule.laterCount })
                        : say('You marked this not urgent before'),
                      hostName(computerId),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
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
                        .forgetRule(computerId, rule.id)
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
