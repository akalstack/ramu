import { useCallback, useEffect, useState } from 'react'
import { Alert, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { PROBLEM_CATEGORY_LABEL, problemBrief, problemClearingText, type ProblemSummary } from '@ramu/shared/problems'
import { isUnknownMethodError } from '@ramu/shared/unknownMethod'
import { ago, useSay } from '../i18n'
import { space } from '../theme'
import { useStoreFields } from '../runtime/store'
import { copyText, failed } from '../runtime/feedback'
import { useLoadState } from '../runtime/useLoadState'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from '../components/Screen'
import { LoadingLine } from '../components/LoadingLine'
import { StatusGlyph } from '../components/StatusGlyph'
import { Button, InsetGroup, T, TextField } from '../components/ui'
import { GroupRow } from '../components/ListRow'
import { CircleAlert, Plus } from '../icons'
import { FLOATING_ACTION_CLEARANCE, FloatingActionButton } from '../components/FloatingActionButton'
import { useHostChoice } from '../components/SettingsChrome'
import { PullRefresh } from '../components/PullRefresh'
import { useHostChanges } from '../runtime/useHostChanges'
import { usePaged } from '../components/usePaged'

/**
 * Settings › Problems on the phone: the host's problem log, newest first. A problem opens in place with Copy for an
 * agent, Mark fixed and Remove; its full diagnostics are read on the desktop or by an agent with problem_read. The
 * header clears the fixed ones or the whole log.
 */
export default function ProblemsScreen() {
  const params = useLocalSearchParams<{ host?: string }>()
  const choice = useHostChoice(params.host)
  // Keyed by host, so one host's log and open entry are never acted on as another's.
  return <ProblemLog key={choice.host} {...choice} />
}

function ProblemLog({ host: chosen, subtitle, sheet }: ReturnType<typeof useHostChoice>) {
  const say = useSay()
  const router = useRouter()
  const edge = useScrolledUnderBar()
  const { computers, invoke } = useStoreFields((store) => ({ computers: store.computers, invoke: store.invoke }))
  const computer = computers.find((pc) => pc.id === chosen)
  const host = computer?.status === 'online' && computer.access !== 'viewer' ? chosen : undefined
  const hostName = computer?.name ?? ''
  const [problems, setProblems] = useState<ProblemSummary[] | null>(null)
  const paged = usePaged(problems ?? [])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [fixedIn, setFixedIn] = useState('')
  const read = useCallback(() => {
    if (!host) return setLoading(false)
    setLoading(true)
    void invoke(host, 'problems.list')
      .then(
        (list) => {
          setProblems(list)
          setError(false)
        },
        () => setError(true),
      )
      .finally(() => setLoading(false))
  }, [host, invoke])
  useEffect(read, [read])
  // Agents note and fix problems during their turns, so the log is read again as a turn ends.
  useHostChanges(
    host,
    [],
    read,
    (channel, payload) => channel === 'agent:event' && payload.event.kind === 'state' && payload.event.state === 'idle',
  )
  const { state, slow, refreshing } = useLoadState({ hasData: problems !== null, loading, offline: !host, error })

  const setStatus = (entry: ProblemSummary) => {
    if (!host) return
    const call =
      entry.status === 'fixed'
        ? invoke(host, 'problems.setStatus', entry.id, 'open')
        : invoke(host, 'problems.setStatus', entry.id, 'fixed', fixedIn.trim())
    void call.then((changed) => {
      setProblems((list) => list?.map((item) => (item.id === changed.id ? changed : item)) ?? list)
      setOpen(null)
      setFixedIn('')
    }, failed)
  }
  const remove = (ids: string[]) => {
    if (!host) return
    void invoke(host, 'problems.remove', ids).then(
      (left) => {
        setProblems(left)
        setOpen(null)
        setFixedIn('')
      },
      (reason) =>
        failed(
          isUnknownMethodError(reason)
            ? new Error(say('Update Ramu on {0} to remove problems from its log.', { 0: hostName }))
            : reason,
        ),
    )
  }
  const askRemove = (entry: ProblemSummary) => {
    const text = problemClearingText({ what: 'one', ids: [entry.id] }, hostName, say)
    Alert.alert(text.title, text.detail, [
      { text: say('Cancel'), style: 'cancel' },
      { text: text.confirm, style: 'destructive', onPress: () => remove([entry.id]) },
    ])
  }
  // One question for both: how many each choice takes is on its button.
  const askClear = () => {
    const all = (problems ?? []).map((entry) => entry.id)
    const fixed = (problems ?? []).filter((entry) => entry.status === 'fixed').map((entry) => entry.id)
    const text = problemClearingText({ what: 'all', ids: all }, hostName, say)
    const some = fixed.length > 0 && fixed.length < all.length
    Alert.alert(some ? say('Clear problems on {0}?', { 0: hostName }) : text.title, text.detail, [
      { text: say('Cancel'), style: 'cancel' },
      ...(some
        ? [
            {
              text: say('Clear fixed ({0})', { 0: fixed.length }),
              style: 'destructive' as const,
              onPress: () => remove(fixed),
            },
          ]
        : []),
      {
        text: some ? say('Clear all ({0})', { 0: all.length }) : text.confirm,
        style: 'destructive',
        onPress: () => remove(all),
      },
    ])
  }
  const copy = (entry: ProblemSummary) =>
    host && void invoke(host, 'problems.read', entry.id).then((problem) => copyText(problemBrief(problem)), failed)

  return (
    <Screen>
      <Header
        large
        scrollEdge
        collapsed={edge.scrolled}
        title={say('Problems')}
        subtitle={subtitle}
        right={
          host && problems?.length ? (
            <Button kind="ghost" size="sm" title={say('Clear')} onPress={askClear} />
          ) : undefined
        }
      />
      <PageScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: FLOATING_ACTION_CLEARANCE, gap: space.m }}
        refreshControl={<PullRefresh refreshing={refreshing} onRefresh={read} />}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
      >
        <LargeTitle>{say('Problems')}</LargeTitle>
        {state === 'first-load' ? (
          slow ? (
            <LoadingLine label={say('Loading problems…')} />
          ) : null
        ) : state === 'offline' ? (
          <T tone="text2" style={{ paddingHorizontal: space.l }}>
            {say('Connect to a host you own to see its problem log.')}
          </T>
        ) : state === 'error' ? (
          <T tone="text2" style={{ paddingHorizontal: space.l }}>
            {say('Couldn’t read the problem log. This host may need an update.')}
          </T>
        ) : !problems?.length ? (
          <T tone="text2" style={{ paddingHorizontal: space.l }}>
            {say(
              'Nothing reported yet. Report a problem whenever you work around Ramu; crashes are added by themselves.',
            )}
          </T>
        ) : (
          <>
            <InsetGroup>
              {paged.shown.flatMap((entry) => [
                <GroupRow
                  key={entry.id}
                  icon={CircleAlert}
                  tone={entry.status === 'open' ? 'need' : undefined}
                  title={entry.note}
                  detail={[
                    say(PROBLEM_CATEGORY_LABEL[entry.category]),
                    entry.count > 1 ? `×${entry.count}` : '',
                    entry.status === 'fixed' ? say('Fixed') : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  meta={
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      {entry.status === 'fixed' ? <StatusGlyph status="done" size={14} /> : null}
                      <T tone="text3">{ago(entry.lastAt)}</T>
                    </View>
                  }
                  onPress={() => {
                    setFixedIn('')
                    setOpen(open === entry.id ? null : entry.id)
                  }}
                />,
                ...(open === entry.id
                  ? [
                      <View key={`${entry.id}:open`} style={{ padding: space.l, gap: space.m }}>
                        <T tone="text2">
                          {[
                            new Date(entry.at).toLocaleString(),
                            entry.threadTitle ? say('thread “{0}”', { 0: entry.threadTitle }) : '',
                            entry.fixedIn ? say('fixed in {0}', { 0: entry.fixedIn }) : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </T>
                        {entry.status === 'open' ? (
                          <TextField
                            value={fixedIn}
                            maxLength={500}
                            placeholder={say('Fixed in (commit or link)')}
                            accessibilityLabel={say('Fixed in (commit or link)')}
                            onChangeText={setFixedIn}
                          />
                        ) : null}
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
                          <Button
                            kind="secondary"
                            size="sm"
                            title={say('Copy for an agent')}
                            onPress={() => copy(entry)}
                          />
                          <Button
                            size="sm"
                            title={entry.status === 'fixed' ? say('Reopen') : say('Mark fixed')}
                            onPress={() => setStatus(entry)}
                          />
                          <Button kind="ghost" size="sm" title={say('Remove')} onPress={() => askRemove(entry)} />
                        </View>
                      </View>,
                    ]
                  : []),
              ])}
            </InsetGroup>
            {paged.more}
          </>
        )}
      </PageScrollView>
      {sheet}
      <FloatingActionButton
        everywhere
        overSystemBar
        extended
        collapsed={edge.scrolled}
        icon={Plus}
        label={say('Report a problem')}
        onPress={() => router.push({ pathname: '/report', params: host ? { host } : {} })}
      />
    </Screen>
  )
}
