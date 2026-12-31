import { shareFile } from './interactiveShare'
import { ArtifactKindMark, HOST_SHARE_LABELS, kindLabel, SHARE_LABELS } from './ArtifactKindMark'
import {
  hostExportFormats,
  interactiveExport,
  kindExports,
  type ExportedFile,
  type HostExportFormat,
} from '@ramu/shared/interactiveExport'
import { artifactKind } from '@ramu/shared/artifacts'
import { interactiveVersions, canCopyInteractiveState } from '@ramu/shared/interactiveVersions'
import { InteractiveVisibility, ThreadRows } from './InteractiveVisibility'
import { AWAY_SOUND_MS } from '../runtime/frameSound'
import { translate } from '@ramu/shared/i18n'
import { font, space, useTheme } from '../theme'
import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { AppState, Image, Platform, Pressable, ScrollView, View } from 'react-native'
import { Expand, MoreHorizontal } from '../icons'
import { useRouter } from 'expo-router'
import type { InteractiveDocument, InteractiveReference } from '@ramu/shared/interactive'
import { interactiveFollowup, interactiveHtml, readInteractiveState } from '@ramu/shared/interactive'
import { interactiveStorage } from '@ramu/shared/interactiveStorage'
import type { InteractiveUpdate } from '@ramu/shared/interactiveRevisions'
import { interactiveThemeVariables } from '@ramu/shared/interactiveTheme'
import { claimInteractive } from '@ramu/shared/interactiveLease'
import { contentStorage } from '../storage'
import { useStore } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { SheetSlot } from './SheetSlot'
import { InteractiveCompare } from './InteractiveCompare'
import { Button, Card, IconButton, Row, Sheet, T } from './ui'
import { useRememberedOpen } from './openRows'
import InteractiveFrame from './InteractiveFrame'
import { afterDismissals } from '../runtime/presentation'
import { SidewaysScroll } from './SidewaysScroll'
import { useRowResize } from './useRowResize'
const noRows = () => () => {}
/** An action in the content menu, drawn as a settings row. */
function ContentAction({ title, disabled, onPress }: Parameters<typeof Button>[0]) {
  return (
    <Row
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
    >
      <T tone={disabled ? 'text2' : 'text'} style={{ flex: 1 }}>
        {title}
      </T>
    </Row>
  )
}

export function InteractiveDocumentCard({
  reference,
  chat,
  onAsk,
  older = false,
  onVersions,
  previous,
  update,
}: {
  reference: InteractiveReference
  onVersions?(): void
  /** Opened from the list of versions beside its newest card. */
  older?: boolean
  chat: Chat
  onAsk(text: string): void
  previous?: InteractiveReference
  update?: InteractiveUpdate
}) {
  const visible = useContext(InteractiveVisibility)
  const store = useStore()
  const { invoke } = store
  const online = store.isOnline(chat.computerId)
  const t = useCallback((text: string) => translate(store.language, text), [store.language])
  const { c, scheme } = useTheme()
  const theme = useMemo(
    () =>
      interactiveThemeVariables({
        scheme,
        background: c.window,
        foreground: c.text,
        muted: c.text2,
        primary: c.accent,
        surface: c.raised2,
        surfaceRaised: c.sunken,
        codeBackground: c.code,
        button: c.primary,
        buttonForeground: c.primaryInk,
        success: c.ok,
        warning: c.need,
        danger: c.bad,
      }),
    [c, scheme],
  )
  const cache = useMemo(() => interactiveStorage(contentStorage, chat.computerId), [chat.computerId])
  const [document, setDocument] = useState<InteractiveDocument | null>(() =>
    cache.document(reference.id, reference.version),
  )
  const pending = useRef<{ id: string; run: () => void; timer: ReturnType<typeof setTimeout> } | null>(null)
  const sequence = useRef(0)
  const [snapshot, setSnapshot] = useState('')
  const state = useRef(cache.state(reference.id, reference.version))
  const [carried, setCarried] = useState<{ moved: boolean; from: number } | null>(null)
  // A new version takes the values entered in the one it replaced once, when their meaning is declared the same.
  useEffect(() => {
    if (!previous || state.current) return
    const flag = `ramu.interactive.carried.${chat.computerId}.${reference.id}:${reference.version}`
    try {
      if (contentStorage.getItem(flag)) return
      contentStorage.setItem(flag, '1')
    } catch {
      return
    }
    const saved = cache.state(previous.id, previous.version)
    if (!saved) return
    if (canCopyInteractiveState(previous, reference)) {
      state.current = saved
      cache.saveState(reference.id, reference.version, saved)
      setCarried({ moved: true, from: previous.version })
      setGeneration((n) => n + 1)
    } else setCarried({ moved: false, from: previous.version })
  }, [previous, reference, cache, chat.computerId])
  const [sharing, setSharing] = useState(false)
  const [error, setError] = useState('')
  const [failed, setFailed] = useState(false)
  const [evicted, setEvicted] = useState(false)
  const [foreground, setForeground] = useState(
    AppState.currentState !== 'background' && AppState.currentState !== 'inactive',
  )
  const [mode, setMode] = useState<'preview' | 'code'>('preview')
  const [file, setFile] = useState(0)
  const [actionsOpen, setActionsOpen] = useState(false)
  const [comparing, setComparing] = useState(false)
  const router = useRouter()
  // Whether this document is kept as a page, asked when the actions open rather than for every card.
  const [kept, setKept] = useState<boolean | null>(null)
  useEffect(() => {
    if (!actionsOpen || kept !== null) return
    void invoke(chat.computerId, 'artifacts.exists', reference.id).then(setKept, () => setKept(false))
  }, [actionsOpen, kept, invoke, chat.computerId, reference.id])
  const openPage = () => {
    setActionsOpen(false)
    afterDismissals(() =>
      router.push({ pathname: '/artifact/[computer]/[id]', params: { computer: chat.computerId, id: reference.id } }),
    )
  }
  const [expanded, setExpanded] = useState(false)
  const rows = useContext(ThreadRows)
  const inThread = useSyncExternalStore(rows?.subscribe ?? noRows, () => rows?.showing() ?? false)
  const currentInstance = useRef('')
  // The page that is sounding, by its instance: a reloaded page is silent.
  const [sounding, setSounding] = useState('')
  // Scrolled away in the open thread, a card the person started keeps playing for a while.
  const held = !visible && !expanded && inThread && !!sounding && sounding === currentInstance.current
  useEffect(() => {
    if (!held) return
    const timer = setTimeout(() => setSounding(''), AWAY_SOUND_MS)
    return () => clearTimeout(timer)
  }, [held])
  const live = !!document && (visible || expanded || held) && foreground && !failed && !evicted && mode === 'preview'
  const [generation, setGeneration] = useState(0)
  const [height, setHeight] = useState(400)
  // A resumed native WebView must receive the latest declared state, not the first mount's HTML.
  const activeView = (visible || expanded || held) && foreground
  const lifecycle = useRef({ active: activeView, revision: 0 })
  if (activeView !== lifecycle.current.active) {
    lifecycle.current.active = activeView
    lifecycle.current.revision++
  }
  const instance = `${reference.id}:${reference.version}:${generation}:${lifecycle.current.revision}`
  currentInstance.current = instance
  const currentTheme = useRef(theme)
  currentTheme.current = theme
  const html = useMemo(
    () =>
      document
        ? interactiveHtml(document.html, instance, state.current, currentTheme.current, document.reference.network)
        : '',
    [document, instance],
  )
  useEffect(() => {
    let cancelled = false
    void invoke(chat.computerId, 'interactive.get', reference.sessionId, reference.id, reference.version)
      .then((value) => {
        if (!cancelled) {
          cache.saveDocument(value)
          setDocument(value)
          setError('')
        }
      })
      .catch(() => {
        if (!cancelled) setError(t('Host unavailable. Reconnect to load content.'))
      })
    return () => {
      cancelled = true
    }
  }, [invoke, chat.computerId, reference.sessionId, reference.id, reference.version, cache, online, t])
  const sounds = sounding === instance
  // Starting a sound claims the card's place again, so it is the last of the cards to stop for another one.
  useEffect(() => {
    if (!live) return
    return claimInteractive(() => {
      setEvicted(true)
      setSounding('')
    }, 3)
  }, [live, sounds])
  useEffect(() => {
    if (visible) setEvicted(false)
  }, [visible])
  useEffect(() => {
    const sub = AppState.addEventListener('change', (value) => {
      if (value !== 'inactive') setForeground(value === 'active')
    })
    return () => sub.remove()
  }, [])
  const stop = useCallback(() => {
    if (currentInstance.current === instance) setFailed(true)
  }, [instance])
  const receive = useCallback(
    (value: unknown) => {
      if (!value || typeof value !== 'object') return
      const m = value as {
        ramuInteractive?: number
        instance?: string
        type?: string
        value?: unknown
        requestId?: string
      }
      if (m.ramuInteractive !== 1 || m.instance !== instance || currentInstance.current !== instance) return
      if (m.type === 'state') {
        const next = readInteractiveState(m.value)
        if (next) {
          state.current = next
          cache.saveState(reference.id, reference.version, next)
          if (pending.current && m.requestId === pending.current.id) {
            const action = pending.current
            pending.current = null
            clearTimeout(action.timer)
            action.run()
          }
        }
      }
      if (m.type === 'sound') setSounding(m.value === true ? instance : '')
      if (m.type === 'height' && typeof m.value === 'number' && Number.isFinite(m.value))
        setHeight(Math.max(120, Math.min(2000, m.value)))
      if (m.type === 'error') {
        setError(t('An interaction failed. Ask the agent to revise this version.'))
        setFailed(true)
      }
    },
    [instance, reference, cache, t],
  )
  const capture = (run: () => void) => {
    if (!live) {
      run()
      return
    }
    if (pending.current) clearTimeout(pending.current.timer)
    const id = `${instance}:${++sequence.current}`
    const timer = setTimeout(() => {
      pending.current = null
      setError(t('Could not read the current values. Try again.'))
    }, 1500)
    pending.current = { id, run, timer }
    setSnapshot(id)
  }
  useEffect(
    () => () => {
      if (pending.current) clearTimeout(pending.current.timer)
      pending.current = null
    },
    [instance],
  )
  const open = () => {
    setError('')
    setGeneration((n) => n + 1)
    setFailed(false)
    setEvicted(false)
  }
  const send = (file: ExportedFile) => {
    setSharing(true)
    void shareFile(file)
      .catch(() => setError(t('Could not share this content. Try again.')))
      .finally(() => setSharing(false))
  }
  // The host makes these (and keeps them with the version), so the share sheet opens once the file arrives.
  const shareMade = (format: HostExportFormat) => {
    setSharing(true)
    void invoke(chat.computerId, 'interactive.export', reference.sessionId, reference.id, reference.version, format)
      .then(shareFile)
      .catch(() => setError(t('Could not share this content. Try again.')))
      .finally(() => setSharing(false))
  }
  const share = (raw = false) => {
    const run = () => {
      if (!document || sharing) return
      const exported = interactiveExport(document, state.current, raw, theme)
      send({ name: exported.name, content: exported.html, mimeType: exported.mimeType })
    }
    if (raw) run()
    else capture(run)
  }
  const frame =
    live && document ? (
      <InteractiveFrame
        html={html}
        snapshot={snapshot}
        title={reference.title}
        origin={reference.id}
        instance={instance}
        height={height}
        theme={theme}
        onMessage={receive}
        onStop={stop}
      />
    ) : null
  const files = document?.files?.length ? document.files : [{ path: 'index.html', content: document?.html ?? '' }]
  const source = files[file] ?? files[0]!
  const content =
    mode === 'code' ? (
      <View style={{ gap: 8 }}>
        {files.length > 1 && (
          <SidewaysScroll contentContainerStyle={{ gap: 8 }}>
            {files.map((entry, index) => (
              <Button
                size="sm"
                key={entry.path}
                title={entry.path}
                kind={source.path === entry.path ? 'secondary' : 'ghost'}
                accessibilityLabel={source.path === entry.path ? `${entry.path} · ${t('Current file')}` : entry.path}
                onPress={() => setFile(index)}
              />
            ))}
          </SidewaysScroll>
        )}
        <T tone="text2">{source.path}</T>
        <ScrollView
          nestedScrollEnabled
          style={{ maxHeight: 500, backgroundColor: c.code }}
          contentContainerStyle={{ padding: 12 }}
        >
          <T mono copyable={source.encoding === 'base64' ? undefined : source.content}>
            {source.encoding === 'base64' ? t('Binary file') : source.content}
          </T>
        </ScrollView>
      </View>
    ) : (
      frame
    )
  const kind = artifactKind(reference.kind)
  const expand = () =>
    capture(() => {
      setExpanded(true)
      setGeneration((n) => n + 1)
    })
  return (
    <View style={{ marginVertical: 12, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <ArtifactKindMark kind={kind} color={c.text2} />
        {/* The title opens the content too, so the largest part of the header does what people expect of it. */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={reference.title}
          accessibilityHint={t('Expand')}
          accessibilityState={{ disabled: !document }}
          disabled={!document}
          onPress={expand}
          style={({ pressed }) => ({ flex: 1, minWidth: 0, opacity: pressed ? 0.6 : 1 })}
        >
          <T size={font.cardTitle} weight="600" numberOfLines={1}>
            {reference.title}
          </T>
          <T size={font.caption} tone="text2" numberOfLines={1}>
            {[
              t(kindLabel(kind)),
              `v${reference.version}`,
              ...(update?.state === 'updating' ? [t('Updating…')] : []),
            ].join(' · ')}
          </T>
        </Pressable>
        <IconButton icon={Expand} label={t('Expand')} disabled={!document} onPress={expand} />
        <IconButton icon={MoreHorizontal} label={t('Content actions')} onPress={() => setActionsOpen(true)} />
      </View>
      {reference.changes ? (
        <T tone="text2">
          {translate(store.language, 'Updated · v{version}', { version: reference.version })} · {reference.changes}
        </T>
      ) : null}
      {update?.state === 'failed' ? (
        <T tone="text2">
          {translate(store.language, 'The latest revision did not publish, so this version is unchanged: {detail}', {
            detail: update.detail,
          })}
        </T>
      ) : null}
      {carried ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <T tone="text2" style={{ flex: 1 }}>
            {carried.moved
              ? translate(store.language, 'Your values from v{version} carried over.', { version: carried.from })
              : translate(
                  store.language,
                  'Values from v{version} could not carry over because this version changed what they mean.',
                  { version: carried.from },
                )}
          </T>
          {carried.moved ? (
            <Button
              size="sm"
              kind="ghost"
              title={t('Undo')}
              onPress={() => {
                setCarried(null)
                state.current = null
                cache.saveState(reference.id, reference.version, null)
                setGeneration((n) => n + 1)
              }}
            />
          ) : (
            <Button size="sm" kind="ghost" title={t('Dismiss')} onPress={() => setCarried(null)} />
          )}
        </View>
      ) : null}
      {!document && !error ? <T tone="text2">{t('Loading content…')}</T> : null}
      {error ? (
        <T tone="text2">
          {error}
          {document ? t(' Saved content is available.') : ''}
        </T>
      ) : null}
      {mode === 'preview' && (failed || evicted) && document ? (
        <View style={{ gap: 8 }}>
          <T tone="text2">
            {failed
              ? t('Content stopped. Reload to try again.')
              : t('Other content is running. Reload to use this card.')}
          </T>
          <Button size="sm" title={t('Reload')} onPress={open} />
        </View>
      ) : null}
      {mode === 'preview' && document?.preview && (failed || evicted || (Platform.OS === 'web' && !live)) ? (
        <Image source={{ uri: document.preview }} resizeMode="contain" style={{ height: 260, width: '100%' }} />
      ) : null}
      {!expanded && mode === 'preview' && !live && !failed && !evicted && document ? (
        <View style={{ height, backgroundColor: c.window }} />
      ) : null}
      {!expanded && content}
      <SheetSlot>
        {comparing && previous ? (
          <InteractiveCompare
            computerId={chat.computerId}
            previous={previous}
            current={reference}
            document={document}
            onClose={() => setComparing(false)}
          />
        ) : null}
      </SheetSlot>
      <Sheet open={actionsOpen} onClose={() => setActionsOpen(false)} presentation="screen" title={reference.title}>
        <View style={{ padding: space.l, gap: space.m }}>
          <Card>
            {kept ? (
              <ContentAction title={t('Open')} onPress={openPage} />
            ) : kept === false && !older ? (
              <ContentAction
                title={t('Keep as artifact')}
                onPress={() =>
                  void invoke(chat.computerId, 'artifacts.keep', reference.sessionId, reference.id).then(
                    () => openPage(),
                    (e) => setError(e instanceof Error ? e.message : String(e)),
                  )
                }
              />
            ) : null}
            <ContentAction
              title={t('Ask about this')}
              onPress={() =>
                capture(() => {
                  setActionsOpen(false)
                  onAsk(interactiveFollowup(reference, state.current))
                })
              }
            />
          </Card>
          <Card>
            {previous ? (
              <ContentAction
                title={t('Compare')}
                disabled={!document}
                onPress={() => {
                  setActionsOpen(false)
                  setComparing(true)
                }}
              />
            ) : null}
            <ContentAction
              title={mode === 'preview' ? t('View code') : t('View preview')}
              disabled={!document}
              onPress={() =>
                capture(() => {
                  setActionsOpen(false)
                  setMode(mode === 'preview' ? 'code' : 'preview')
                  setGeneration((n) => n + 1)
                })
              }
            />
            {/* A Page's controls keep their values on the device, so there is something to reset. */}
            {kind === 'page' ? (
              <ContentAction
                title={t('Reset')}
                onPress={() => {
                  setActionsOpen(false)
                  state.current = null
                  cache.saveState(reference.id, reference.version, null)
                  setGeneration((n) => n + 1)
                  setError('')
                  setFailed(false)
                  setEvicted(false)
                }}
              />
            ) : null}
            {onVersions ? (
              <ContentAction
                title={t('Versions')}
                onPress={() => {
                  setActionsOpen(false)
                  onVersions()
                }}
              />
            ) : null}
          </Card>
          <Card>
            {reference.kind ? (
              <View style={{ gap: 0 }}>
                {(document ? kindExports(document, theme) : []).map(({ format, file }) => (
                  <ContentAction
                    key={format}
                    title={t(SHARE_LABELS[format])}
                    disabled={sharing}
                    onPress={() => send(file)}
                  />
                ))}
              </View>
            ) : (
              <View style={{ gap: 0 }}>
                <ContentAction title={t('Share HTML')} disabled={!document || sharing} onPress={() => share()} />
                <ContentAction title={t('Share source')} disabled={!document || sharing} onPress={() => share(true)} />
              </View>
            )}
            {online && (
              <View style={{ gap: 0 }}>
                {hostExportFormats(kind).map((format) => (
                  <ContentAction
                    key={format}
                    title={t(HOST_SHARE_LABELS[format])}
                    disabled={sharing}
                    onPress={() => shareMade(format)}
                  />
                ))}
              </View>
            )}
          </Card>
        </View>
      </Sheet>
      <Sheet
        presentation="screen"
        open={expanded}
        title={reference.title}
        onClose={() => {
          capture(() => {
            setExpanded(false)
            setGeneration((n) => n + 1)
          })
        }}
      >
        {expanded && content}
      </Sheet>
    </View>
  )
}

/** A revision viewer is separate from the immutable card in the original turn. */
function InteractiveContentBrowser({
  reference,
  chat,
  onAsk,
  previous,
  update,
}: {
  reference: InteractiveReference
  chat: Chat
  onAsk(text: string): void
  previous?: InteractiveReference
  update?: InteractiveUpdate
}) {
  const store = useStore(),
    { invoke } = store
  const t = (text: string) => translate(store.language, text)
  const [versions, setVersions] = useState<InteractiveReference[] | null>(null)
  const [selected, setSelected] = useState<InteractiveReference | null>(null)
  const [error, setError] = useState('')
  const browse = async () => {
    try {
      setVersions(
        interactiveVersions(reference, await invoke(chat.computerId, 'interactive.list', reference.sessionId)),
      )
      setError('')
    } catch {
      setVersions(interactiveVersions(reference, interactiveStorage(contentStorage, chat.computerId).references()))
      setError(t('Host unavailable. Showing cached versions.'))
    }
  }
  return (
    <View style={{ gap: 8 }}>
      <InteractiveDocumentCard
        key={`${reference.id}:${reference.version}`}
        reference={reference}
        chat={chat}
        onAsk={onAsk}
        onVersions={() => void browse()}
        previous={previous}
        update={update}
      />
      {versions && (
        <View style={{ gap: 8 }}>
          <T weight="600">{t('Content versions')}</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {versions.map((version) => (
              <Button
                key={version.version}
                title={`v${version.version}${version.version === reference.version ? ' · ' + t('This turn') : ''}`}
                onPress={() => setSelected(version)}
              />
            ))}
            <Button
              title={t('Close')}
              onPress={() => {
                setVersions(null)
                setSelected(null)
              }}
            />
          </View>
          {error ? <T tone="text2">{error}</T> : null}
          {selected && selected.version !== reference.version && (
            <InteractiveDocumentCard
              key={`${selected.id}:${selected.version}`}
              reference={selected}
              older
              chat={chat}
              onAsk={onAsk}
            />
          )}
        </View>
      )}
    </View>
  )
}

/** An older version, collapsed in its place: what replaced it, Go to latest, and a read-only look with Restore. */
export function InteractiveOlderVersion({
  reference,
  replacedBy,
  chat,
  readOnly,
  onLatest,
}: {
  reference: InteractiveReference
  replacedBy: { version: number; changes?: string }
  chat: Chat
  readOnly?: boolean
  onLatest(): void
}) {
  const store = useStore()
  const { invoke, language } = store
  const t = (text: string) => translate(store.language, text)
  const [open, setOpen] = useRememberedOpen(`version:${reference.id}:${reference.version}`)
  const [preview, setPreview] = useState<string | null>(null)
  useRowResize(`${open}:${!!preview}`, open)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open || preview) return
    let cancelled = false
    void invoke(chat.computerId, 'interactive.get', reference.sessionId, reference.id, reference.version)
      .then((value) => !cancelled && setPreview(value.preview))
      .catch(() => !cancelled && setError(translate(language, 'Host unavailable. Reconnect to load content.')))
    return () => {
      cancelled = true
    }
  }, [open, preview, invoke, language, chat.computerId, reference.sessionId, reference.id, reference.version])
  return (
    <View style={{ paddingVertical: space.xs, gap: 6 }}>
      <T tone="text2" numberOfLines={1}>
        {reference.title}
      </T>
      <T tone="text2" numberOfLines={2}>
        {translate(store.language, 'v{version} · replaced by v{latest}', {
          version: reference.version,
          latest: replacedBy.version,
        })}
        {replacedBy.changes ? ` · ${replacedBy.changes}` : ''}
      </T>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button size="sm" kind="secondary" title={t('Go to latest')} onPress={onLatest} />
        <Button
          size="sm"
          kind="ghost"
          title={open ? t('Hide this version') : t('Show this version')}
          onPress={() => setOpen((value) => !value)}
        />
      </View>
      {open ? (
        <View style={{ gap: 8 }}>
          {preview ? (
            <Image source={{ uri: preview }} resizeMode="contain" style={{ height: 260, width: '100%' }} />
          ) : null}
          {error ? <T tone="text2">{error}</T> : null}
          {readOnly ? null : (
            <Button
              size="sm"
              title={translate(store.language, 'Restore v{version}', { version: reference.version })}
              disabled={busy}
              onPress={() => {
                setBusy(true)
                void store
                  .invoke(chat.computerId, 'interactive.restore', reference.sessionId, reference.id, reference.version)
                  .catch((e) => setError(e instanceof Error ? e.message : String(e)))
                  .finally(() => setBusy(false))
              }}
            />
          )}
        </View>
      ) : null}
    </View>
  )
}

export function InteractiveContent(props: {
  reference: InteractiveReference
  chat: Chat
  onAsk(text: string): void
  previous?: InteractiveReference
  update?: InteractiveUpdate
}) {
  return (
    <InteractiveContentBrowser
      key={`${props.chat.computerId}:${props.reference.sessionId}:${props.reference.id}:${props.reference.version}`}
      {...props}
    />
  )
}
