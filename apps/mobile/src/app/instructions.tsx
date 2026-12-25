import { useEffect, useState } from 'react'
import { Platform, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { CHAT_INSTRUCTIONS_MAX, type InstructionsView } from '@ramu/shared/chat/chatInstructions'
import { useSay } from '../i18n'
import { space } from '../theme'
import { useStoreFields } from '../runtime/store'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from '../components/Screen'
import { Button, T, TextField } from '../components/ui'

/** Text typed and not yet saved, kept while the app is open so leaving the screen loses nothing. */
const drafts = new Map<string, string>()

/**
 * A chat's standing instructions, edited as on the desktop, or the ones a thread started with, to read. Opened from the
 * chat's menu and details.
 */
export default function InstructionsScreen() {
  const say = useSay()
  const router = useRouter()
  const edge = useScrolledUnderBar()
  const params = useLocalSearchParams<{ host: string; thread: string; readOnly?: string }>()
  const { computers, invoke, refresh, language } = useStoreFields((store) => ({
    computers: store.computers,
    invoke: store.invoke,
    refresh: store.refresh,
    language: store.language,
  }))
  const computer = computers.find((pc) => pc.id === params.host)
  const readOnly = params.readOnly === '1' || computer?.access === 'viewer'
  const online = computer?.status === 'online'
  const key = `${params.host}:${params.thread}`
  const [view, setView] = useState<InstructionsView | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    void invoke(params.host, 'chats.instructions', params.thread).then(
      (next) => {
        if (!live) return
        setView(next)
        setText(drafts.get(`${params.host}:${params.thread}`) ?? next.text)
      },
      (reason: unknown) => live && setError(reason instanceof Error ? reason.message : String(reason)),
    )
    return () => {
      live = false
    }
  }, [invoke, params.host, params.thread, online])

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await invoke(params.host, 'chats.setInstructions', params.thread, text)
      drafts.delete(key)
      void refresh(params.host)
      router.back()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
      setBusy(false)
    }
  }
  const changed = view?.updatedAt
    ? new Date(view.updatedAt).toLocaleString(language === 'id' ? 'id-ID' : undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : null

  return (
    <Screen>
      <Header large scrollEdge collapsed={edge.scrolled} title={say('Project instructions')} />
      <PageScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: Platform.OS === 'android' ? 96 : space.xl * 2, gap: space.m }}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
      >
        <LargeTitle>{say('Project instructions')}</LargeTitle>
        <T tone="text2" style={{ paddingHorizontal: space.l }}>
          {view?.from
            ? view.from.host
              ? say('This thread started with these from the project “{0}” on {1}.', {
                  0: view.from.chat,
                  1: view.from.host,
                })
              : say('This thread started with these from the project “{0}”.', { 0: view.from.chat })
            : say('Applies from the project’s next turn and to threads it starts from now on.')}
        </T>
        <View style={{ paddingHorizontal: space.l, gap: space.s }}>
          <TextField
            multiline
            value={text}
            editable={!readOnly && !!view}
            maxLength={CHAT_INSTRUCTIONS_MAX}
            placeholder={view && !readOnly ? say('How this project and its threads should work') : undefined}
            accessibilityLabel={say('Project instructions')}
            style={{ minHeight: 220, textAlignVertical: 'top' }}
            onChangeText={(next) => {
              setText(next)
              drafts.set(key, next)
            }}
            error={error ?? undefined}
          />
          {!readOnly && changed ? (
            <T tone="text2">
              {view?.by === 'agent'
                ? say('Changed by Ramu · {0}', { 0: changed })
                : say('Changed by you · {0}', { 0: changed })}
            </T>
          ) : null}
        </View>
        {readOnly ? null : (
          <View style={{ paddingHorizontal: space.l }}>
            <Button
              title={say('Save')}
              disabled={!view || !online || text.trim() === view.text}
              busy={busy}
              onPress={() => void save()}
            />
          </View>
        )}
      </PageScrollView>
    </Screen>
  )
}
