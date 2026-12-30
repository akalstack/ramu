import { useEffect, useState } from 'react'
import { Platform, View } from 'react-native'
import { Image } from 'expo-image'
import { useLocalSearchParams, useRouter } from 'expo-router'
import {
  PROBLEM_CATEGORIES,
  PROBLEM_CATEGORY_LABEL,
  PROBLEM_NOTE_MAX,
  PROBLEM_OUTBOX_MAX,
  problemBrief,
  type ProblemCategory,
} from '@ramu/shared/problems'
import { useSay } from '../i18n'
import { radius, space, useTheme } from '../theme'
import { useStoreFields } from '../runtime/store'
import { copyText } from '../runtime/feedback'
import { showToast } from '../runtime/toast'
import { openingTimes } from '../runtime/openingTimes'
import { phoneClient } from '../runtime/problemReports'
import { outboxReport } from '../runtime/sendJournal'
import { deliveryVisible } from '../runtime/transcript'
import { lastScreenshot, type Screenshot } from '../components/lastScreenshot'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from '../components/Screen'
import { Chips } from '../components/NeedsYouParts'
import { Button, InsetGroup, T, TextField, Toggle } from '../components/ui'
import { useHostChoice } from '../components/SettingsChrome'
import { OfflineNote } from '../components/HostUnreachable'

/**
 * Report a problem on the phone, as on the desktop: a one-line note sent with the keyboard's Send, a category, and the
 * last screenshot when there is a recent one. The host keeps it with its diagnostics; nothing is uploaded. Opened from
 * a thread's sheet (naming the thread) and from Settings.
 */
export default function ReportScreen() {
  const say = useSay()
  const { c } = useTheme()
  const router = useRouter()
  const edge = useScrolledUnderBar()
  const params = useLocalSearchParams<{ host?: string; thread?: string; title?: string }>()
  const { computers, invoke, outbox, chats } = useStoreFields((store) => ({
    computers: store.computers,
    invoke: store.invoke,
    outbox: store.outbox,
    chats: store.chats,
  }))
  const choice = useHostChoice(params.host)
  const computer = computers.find((pc) => pc.id === choice.host)
  const viewerOnly = computer?.access === 'viewer'
  const host = computer?.status === 'online' && !viewerOnly ? computer.id : undefined
  // A report about a thread goes to the host that runs it.
  const fixed = !!params.thread
  const [note, setNote] = useState('')
  const [category, setCategory] = useState<ProblemCategory>(params.thread ? 'stuck-thread' : 'other')
  const [attachThread, setAttachThread] = useState(true)
  const [shot, setShot] = useState<Screenshot | null>(null)
  const [attachShot, setAttachShot] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Only with access already given: the person asks for more with Find my last screenshot.
  useEffect(() => {
    void lastScreenshot(false).then(setShot, () => {})
  }, [])
  const ready = !!note.trim() && !!host && !busy

  const send = async () => {
    if (!ready || !host) return
    setBusy(true)
    setError(null)
    // Messages that never went out are a common report; the host keeps their states beside its own diagnostics.
    const waiting = outboxReport(
      outbox,
      (item) => {
        const chat = chats.find((entry) => entry.id === item.chatId)
        return !!chat && deliveryVisible(item, chat)
      },
      host,
      PROBLEM_OUTBOX_MAX,
    )
    // Numbers only: what a slow screen cost on this very phone, which no computer can measure.
    const openings = openingTimes.list()
    try {
      const entry = await invoke(host, 'problems.report', {
        note: note.trim(),
        category,
        ...(params.thread && attachThread ? { threadId: params.thread } : {}),
        ...(shot && attachShot ? { screenshot: { data: shot.data, type: shot.type } } : {}),
        client: phoneClient(),
        ...(waiting.length ? { outbox: waiting } : {}),
        ...(openings.length ? { openings: [...openings] } : {}),
      })
      router.back()
      showToast(say('Problem reported'), {
        label: say('Copy for an agent'),
        run: () =>
          void invoke(host, 'problems.read', entry.id).then(
            (problem) => copyText(problemBrief(problem)),
            () => {},
          ),
      })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
      setBusy(false)
    }
  }

  return (
    <Screen>
      <Header
        large
        scrollEdge
        collapsed={edge.scrolled}
        title={say('Report a problem')}
        subtitle={fixed ? undefined : choice.subtitle}
      />
      <PageScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: Platform.OS === 'android' ? 96 : space.xl * 2, gap: space.m }}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
      >
        <LargeTitle>{say('Report a problem')}</LargeTitle>
        <View style={{ paddingHorizontal: space.l }}>
          <TextField
            autoFocus
            value={note}
            maxLength={PROBLEM_NOTE_MAX}
            placeholder={say('What went wrong?')}
            accessibilityLabel={say('What went wrong?')}
            returnKeyType="send"
            submitBehavior="submit"
            onChangeText={setNote}
            onSubmitEditing={() => void send()}
            error={error ?? undefined}
          />
        </View>
        {computer && !host ? (
          <OfflineNote hostId={computer.id} style={{ paddingHorizontal: space.l }}>
            {viewerOnly ? say('This device has view-only access to this host.') : say('Host is offline')}
          </OfflineNote>
        ) : null}
        <Chips<ProblemCategory>
          value={category}
          onChange={setCategory}
          options={PROBLEM_CATEGORIES.map((key) => ({ key, label: say(PROBLEM_CATEGORY_LABEL[key]) }))}
        />
        <InsetGroup>
          {params.thread ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.l }}>
              <T style={{ flex: 1 }} numberOfLines={2}>
                {say('Attach “{0}” and its last turn', { 0: params.title ?? say('this thread') })}
              </T>
              <Toggle
                value={attachThread}
                onValueChange={setAttachThread}
                accessibilityLabel={say('Attach the thread')}
              />
            </View>
          ) : null}
          {shot ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.l }}>
              <Image
                source={{ uri: shot.uri }}
                style={{ width: 36, height: 64, borderRadius: radius.s, backgroundColor: c.fill }}
                contentFit="cover"
              />
              <T style={{ flex: 1 }}>{say('Attach your last screenshot')}</T>
              <Toggle
                value={attachShot}
                onValueChange={setAttachShot}
                accessibilityLabel={say('Attach your last screenshot')}
              />
            </View>
          ) : (
            <View style={{ padding: space.m }}>
              <Button
                kind="secondary"
                title={say('Find my last screenshot')}
                onPress={() => void lastScreenshot(true).then(setShot, () => {})}
              />
            </View>
          )}
        </InsetGroup>
        <T tone="text2" style={{ paddingHorizontal: space.l }}>
          {host
            ? say(
                'Versions, logs, resources, disk use and running threads are attached, with secrets removed. It stays on this host; nothing is uploaded.',
              )
            : say('Connect to a host you own to report a problem; it keeps the log.')}
        </T>
        <View style={{ paddingHorizontal: space.l }}>
          <Button title={say('Report')} disabled={!ready} busy={busy} onPress={() => void send()} />
        </View>
      </PageScrollView>
      {fixed ? null : choice.sheet}
    </Screen>
  )
}
