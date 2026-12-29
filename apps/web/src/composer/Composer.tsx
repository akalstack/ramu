import { isConversation } from '@ramu/shared/chat/conversations'
import { flushSync } from 'react-dom'
import { Spinner } from '@/components/ui/spinner'
import { ComposerInput, type ComposerInputHandle } from './ComposerInput'
import { SuggestedText } from './SuggestedText'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { Button } from '@/components/ui/button'
import { ArrowUp, CornerDownRight, ListEnd, Paperclip, Play, SkipForward, Square, X } from '@/icons'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

import type { Attachment, FileContext } from '@ramu/shared/types'
import { invoke as ownInvoke, ramu } from '../ipc'
import { HOST_FILES_REPO, shownFilePath } from '@ramu/shared/workspace/fileLinks'
import {
  ComposerSuggestions,
  FILE_DRAG_TYPE,
  MAX_PINNED_FILES,
  useComposerSuggestions,
  type ComposerHelpers,
} from './ComposerSuggestions'
import { ArrivingAttachment, Attachments, type ArrivingFile } from './Attachments'
import {
  arrivingSource,
  attachmentOwner,
  deliverAttachments,
  isTaken,
  settleArriving,
  takeArriving,
  finishUpload,
  removeArriving as dropArriving,
  startUpload,
  updateArriving,
  usePendingAttachments,
} from './pendingAttachments'
import { keepAttachmentImage } from './attachmentImages'
import { uniqueFiles } from './uniqueFiles'
import { registerWorkspaceCheckpoint } from '../workspace/workspaceCheckpoint'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { useOpenFileLink } from '../workspace/useOpenFileLink'
import { Button as DesktopButton } from '@/components/desktop-button'
import { FileIcon } from '../editor/FileIcon'
import { VIEW_ONLY_NOTICE } from './viewerAccess'
import { useViewOnly } from './useViewOnly'
import { DictationStatus, MicButton } from '../voice/DictationControls'
import { useDictation, useMicControl, useVoiceCapability, useVoiceSettings } from '../voice/useDictation'
import { dictationBusy } from '@ramu/shared/voice/dictation'
import { findCredentials, replaceCredentials, secretReference, type CredentialMatch } from '@ramu/shared/secrets'
import { SecretEntry, SecretGuard } from './SecretPanel'
import { stepPromptHistory, type PromptRecall } from '@ramu/shared/chat/promptHistory'
import { pastedThreadLink, typedPullRequest } from '@ramu/shared/chat/linkChips'
import { formatKeys, SEND_AND_NEXT_KEYS, useShortcutOverrides } from '../shortcutOverrides'
import { sendAttachment } from './sendAttachment'
import { readDataUrl } from './readDataUrl'
import { arrivedFiles, resumeUpload, sendWithRetry, subscribeUploads, uploadOf, uploadReason } from './uploads'
import { hostReachable } from '../workspace/computers'
import { isUploading } from '@ramu/shared/outbox'

const MAX_FILE_BYTES = 10 * 1024 * 1024

/** A file's bytes as a `data:` address: what the host is sent, and a picture's preview while it goes. */
const CHIPS_SHOWN = 4
// Keep long documents out of the prompt box while leaving ordinary pastes inline.
const PASTE_ATTACHMENT_CHARACTERS = 4000
const MAX_MESSAGE_CHARACTERS = 1_000_000 // what the background service accepts for one message
const PASTE_ATTACHMENT_LINES = 40

/** Auto-growing prompt box. Enter sends, Shift+Enter adds a line. */
export function Composer({
  value,
  scopeId,
  onChange,
  onSubmit,
  onAlternateSubmit,
  alternateLabel,
  alternateDisabled,
  onSendAndNext,
  sendAndNextLabel,
  placeholder,
  nextMessages,
  history,
  submitLabel,
  submitTitle,
  disabled,
  autoFocus,
  footer,
  controls,
  actions,
  attachments = [],
  onAttachmentsChange,
  attachmentsDraft,
  attachBlocked,
  stop,
  resume,
  chips,
  allowEmpty = false,
  chat = false,
  helpers,
  onShowQuote,
  goals = true,
}: {
  value: string
  scopeId?: string
  onChange: (v: string) => void
  /** Sends the message with `files`: the attached ones, and stand-ins for those still on their way to the host. */
  onSubmit: (context: FileContext[], files: Attachment[]) => void | Promise<void>
  onAlternateSubmit?: (context: FileContext[], files: Attachment[]) => void | Promise<void>
  alternateLabel?: string
  alternateDisabled?: boolean
  onSendAndNext?: (context: FileContext[], files: Attachment[]) => void | Promise<void>
  sendAndNextLabel?: string
  placeholder: string
  /** Predicted next messages for an empty box: the first shows as the placeholder and Tab uses it. */
  nextMessages?: string[]
  submitLabel: string
  /** What sending does, when the label alone does not say it; already translated. */
  submitTitle?: string
  disabled?: boolean
  autoFocus?: boolean
  footer?: ReactNode
  controls?: ReactNode
  actions?: ReactNode
  attachments?: Attachment[]
  onAttachmentsChange?: (files: Attachment[]) => void
  /** The saved draft the attachments belong to; an upload that finishes after the composer closed is added there. */
  attachmentsDraft?: { key: string; host: string }
  /** Why files cannot go with this message, already translated; adding one says so instead. */
  attachBlocked?: string
  /** While a turn is running and the box is empty, the send button becomes a stop button. */
  stop?: { active: boolean; onStop: () => void }
  /**
   * After a stopped turn, an empty box offers a play button to carry on. At a usage limit it is "Try again" instead,
   * through `label` and `title` (English keys).
   */
  resume?: { active: boolean; onResume: () => void; label?: string; title?: string }
  /** Shown above the text, e.g. review comments riding along with this message. */
  chips?: ReactNode
  /** Lets the message go out with no text, because the chips carry the content. */
  allowEmpty?: boolean
  /** Earlier messages, newest first, that ↑ in an empty box recalls one by one and ↓ walks back through. */
  history?: readonly string[]
  /** A chat's own composer, which offers chat-only commands such as /aside. */
  chat?: boolean
  /** What the thread's provider offers through the composer, such as `/compact`. */
  helpers?: ComposerHelpers
  /** Leads a quote back to the message it came from in this thread. */
  onShowQuote?: (quote: string) => void
  /** Offers /goal; a parked thread's brief has no goal to set. */
  goals?: boolean
}) {
  useLanguage()
  const ws = useWorkspace()
  // A thread's own composer is scoped by the thread on screen, as its suggestions are; a new thread has none yet.
  const scope = scopeId ?? ws.ui.activeTaskId ?? undefined
  const threadId = scope && ws.task(scope) ? scope : undefined
  const openFileLink = useOpenFileLink(threadId)
  const [caret, setCaret] = useState(value.length)
  const viewOnly = useViewOnly()
  // `/secret` opens a masked entry above the box; its reference goes where the command was typed.
  const [secretEntry, setSecretEntry] = useState(false)
  const secretAt = useRef(0)
  const openSecretEntry = useCallback(() => setSecretEntry(true), [])
  const suggestions = useComposerSuggestions(
    value,
    caret,
    scopeId,
    chat,
    helpers,
    viewOnly ? undefined : openSecretEntry,
    goals,
  )
  // A prediction shows only in an empty box; Escape hides this turn's until the next one arrives.
  const [dismissed, setDismissed] = useState<string[] | null>(null)
  const predicted = (!value && !disabled && nextMessages !== dismissed && nextMessages?.[0]) || null
  // Enter on the prediction puts it in the draft first; it goes once the draft holds it, as a typed message does.
  const [sendingPrediction, setSendingPrediction] = useState<string | null>(null)
  // Text being composed (Japanese, say) is in the box before it is in the draft, and nothing may be drawn over it.
  const [composing, setComposing] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const submissionPending = useRef(false)
  const submissionOrigin = useRef<{ host: string; scope: string | null } | null>(null)
  // Attachments upload to the host the composer sends to; the native picker runs on this window's own host.
  const { id: checkpointHost, isLocal, invoke } = useHost()
  const [placing, setUploading] = useState(false)
  const currentFiles = useRef(attachments)
  currentFiles.current = attachments
  // Uploads belong to the draft, not to this box: they keep going when the person leaves, and show again on return.
  const [ownId] = useState(() => crypto.randomUUID())
  const owner = attachmentOwner(attachmentsDraft, ownId)
  const pendingFiles = usePendingAttachments(owner, (added) => {
    if (currentFiles.current.length + added.length > 10)
      return setAttachmentError(t('Attach up to 10 files per message.'))
    currentFiles.current = [...currentFiles.current, ...added]
    onAttachmentsChange?.(currentFiles.current)
  })
  const uploading = placing || pendingFiles.running > 0 || attachments.some(isUploading)
  const arrivingFiles = pendingFiles.files
  // A message opened again to be changed can hold files still on their way: each takes its place here once it arrives,
  // and one the app closed on goes on from the copy this device kept.
  const waitingFiles = attachments.filter(isUploading)
  const waitingKey = waitingFiles.map((file) => file.id).join()
  useEffect(() => {
    if (!waitingKey) return
    for (const file of currentFiles.current)
      if (isUploading(file) && !uploadOf(file.id))
        void resumeUpload(checkpointHost, file, invoke, (within) => hostReachable(checkpointHost, within))
    const look = () => {
      const now = arrivedFiles(currentFiles.current)
      if (
        now.some((file, index) => file.id !== currentFiles.current[index]?.id) ||
        now.length !== currentFiles.current.length
      )
        onAttachmentsChange?.((currentFiles.current = now))
    }
    look()
    return subscribeUploads(look)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follows the files on their way, whoever holds them
  }, [waitingKey, checkpointHost])
  // A file just added, or one that just failed, is the last in the row: bring it into view when the row scrolls.
  const filesRef = useRef<HTMLDivElement>(null)
  const fileCount = attachments.length + arrivingFiles.length
  const shownFileCount = useRef(fileCount)
  useEffect(() => {
    if (fileCount > shownFileCount.current && filesRef.current)
      filesRef.current.scrollTop = filesRef.current.scrollHeight
    shownFileCount.current = fileCount
  }, [fileCount])
  const [attachmentError, setAttachmentError] = useState<string | null>(null)
  // Notices about files that did not fit go away on their own.
  useEffect(() => {
    if (!attachmentError) return
    const timer = window.setTimeout(() => setAttachmentError(null), 5000)
    return () => window.clearTimeout(timer)
  }, [attachmentError])
  const [dragging, setDragging] = useState(false)
  const uploadState = useRef(uploading)
  uploadState.current = uploading
  const pinnedCount = useRef(suggestions.pinned.length)
  pinnedCount.current = suggestions.pinned.length
  const skillsOf = useCallback(() => invoke('skills.list', scope!), [invoke, scope])
  const scopeKey = JSON.stringify([checkpointHost, suggestions.scope])
  // Dictation: a take belongs to this host's draft and the revision it started from. An edit, restored draft or
  // another thread never receives its text; the draft is frozen while a take runs. Choices are device-local.
  const [voiceSettings] = useVoiceSettings()
  const voiceCapability = useVoiceCapability(voiceSettings)
  const mic = useMicControl(voiceSettings, voiceCapability)
  const revision = useRef(0)
  const latestValue = useRef(value)
  latestValue.current = value
  useEffect(() => {
    revision.current += 1
  }, [value])
  const dictationKey = JSON.stringify([checkpointHost, suggestions.scope ?? scopeId ?? ''])
  const takeSelection = useRef({ start: 0, end: 0 })
  const dictation = useDictation({
    draftKey: dictationKey,
    settings: voiceSettings,
    getDraft: () => ({ draftKey: dictationKey, revision: revision.current, text: latestValue.current }),
    onInsert: ({ text: next, caret: at }) => {
      const input = ref.current
      const current = latestValue.current
      const start = Math.min(takeSelection.current.start, current.length)
      const end = Math.max(start, Math.min(takeSelection.current.end, current.length))
      const inserted = next.slice(start, next.length - (current.length - end))
      // One edit through the editor, so undo removes the whole transcript.
      if (input) input.setRangeText(inserted, start, end)
      else onChange(next)
      setCaret(at)
      requestAnimationFrame(() => {
        ref.current?.focus()
        ref.current?.setSelectionRange(at, at)
      })
    },
  })
  /** The first suggestion is drawn where the placeholder would be. */
  const suggesting = !!predicted && !composing && dictation.snapshot.state.phase !== 'recording'
  const dictating = dictationBusy(dictation.snapshot.state)
  const recording = dictation.snapshot.state.phase === 'recording' || dictation.snapshot.state.phase === 'limit'
  const startDictation = () => {
    if (mic.kind === 'blocked') {
      if (mic.reason === 'permission-denied') void window.ramu.voice?.openSettings()
      return
    }
    if (mic.kind === 'hidden') return
    const input = ref.current
    const start = input?.selectionStart ?? latestValue.current.length
    takeSelection.current = { start, end: input?.selectionEnd ?? start }
    dictation.session.start({
      draftKey: dictationKey,
      revision: revision.current,
      selection: { ...takeSelection.current },
    })
  }
  const toggleDictation = () => {
    const phase = dictation.snapshot.state.phase
    if (recording) dictation.session.stop()
    else if (phase === 'idle' || phase === 'failed' || phase === 'review') startDictation()
  }
  const toggleRef = useRef(toggleDictation)
  toggleRef.current = toggleDictation
  const micVisible = mic.kind !== 'hidden' && !viewOnly
  // Nothing known yet (first run, or a language never asked about): its place is held so nothing moves.
  const micPending = voiceSettings.enabled && !voiceCapability && !viewOnly
  // The "Dictate message" command (and its shortcut) reaches the composer the person is working in.
  useEffect(() => {
    const onCommand = () => {
      const root = rootRef.current
      if (!micVisible || !root || !root.checkVisibility()) return
      const focused = root.contains(document.activeElement)
      if (!focused && [...document.querySelectorAll('.composer')].filter((el) => el.checkVisibility()).length > 1)
        return
      toggleRef.current()
    }
    window.addEventListener('ramu:dictate', onCommand)
    return () => window.removeEventListener('ramu:dictate', onCommand)
  }, [micVisible])
  // Escape discards a take that is running, wherever focus is.
  useEffect(() => {
    if (!dictating) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      dictation.session.cancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dictating, dictation.session])
  const [submissionFailure, setSubmissionFailure] = useState<{ scope: string; message: string } | null>(null)
  const currentScope = useRef({ host: checkpointHost, scope: suggestions.scope })
  currentScope.current = { host: checkpointHost, scope: suggestions.scope }
  const currentPinned = useRef(suggestions.pinned)
  currentPinned.current = suggestions.pinned
  useEffect(
    () =>
      registerWorkspaceCheckpoint(
        async () =>
          !submissionPending.current &&
          !uploadState.current &&
          !pendingUploads.current &&
          !currentFiles.current.length &&
          !pinnedCount.current,
        checkpointHost,
      ),
    [checkpointHost],
  )
  const uploadQueue = useRef(Promise.resolve())
  const pendingUploads = useRef(0)
  const pastedCount = useRef(0)
  /** Folders dropped here are named by their paths, a line each at the cursor. */
  const insertFolders = (paths: string[]) => {
    const input = ref.current
    if (!input) return
    const text = paths.map((path) => JSON.stringify(path)).join('\n')
    const start = input.selectionStart
    const insertion = `${start && !/\s$/.test(input.value.slice(0, start)) ? '\n' : ''}${text}\n`
    input.setRangeText(insertion, start, input.selectionEnd, 'end')
    setCaret(start + insertion.length)
    input.focus()
  }
  const importFiles = (given?: File[], dropped = false): Promise<boolean> => {
    if (viewOnly || !onAttachmentsChange) return Promise.resolve(false)
    if (attachBlocked) {
      setAttachmentError(attachBlocked)
      return Promise.resolve(false)
    }
    let files = given && uniqueFiles(given, (file) => ramu.pathForFile(file))
    if (!files && !isLocal)
      return new Promise<boolean>((resolve) => {
        const picker = document.createElement('input')
        picker.type = 'file'
        picker.multiple = true
        picker.onchange = () => {
          void importFiles(Array.from(picker.files ?? [])).then(resolve)
        }
        picker.oncancel = () => resolve(false)
        picker.click()
      })
    // Reading a file and sending it to the host takes a moment, longer for a host elsewhere. Each file shows at once
    // as being attached, a picture with its own bytes read here as soon as they are, so a drop or paste is seen to have
    // landed. One that fails stays, with Retry.
    const arriving = (files ?? [])
      .filter((file) => file.size > 0)
      .map((file) => {
        const entry: ArrivingFile = {
          key: crypto.randomUUID(),
          name: file.name,
          isImage: file.type.startsWith('image/'),
        }
        const read = file.size > MAX_FILE_BYTES ? Promise.reject(new Error(file.name)) : readDataUrl(file)
        read.catch(() => {})
        if (entry.isImage)
          void read.then(
            (preview) => updateArriving(uploadOwner, entry.key, { preview }),
            () => {},
          )
        return { entry, file, read }
      })
    const uploadOwner = owner
    const uploadDraft = attachmentsDraft
    startUpload(uploadOwner, arriving)
    const failed = new Map<string, string>()
    const operation = uploadQueue.current.then(async () => {
      setAttachmentError(null)
      try {
        if (files && dropped) {
          const paths = files.map((file) => ramu.pathForFile(file))
          const info = await ramu.invoke('files.dropInfo', paths.filter(Boolean))
          const folders = new Set(info.filter((entry) => entry.kind === 'dir').map((entry) => entry.path))
          if (folders.size) insertFolders([...folders])
          files = files.filter((_, index) => !folders.has(paths[index]!))
        }
        if (
          files &&
          !arriving.some(({ entry }) => isTaken(entry.key)) &&
          files.length + currentFiles.current.length > 10
        )
          throw new Error(t('Attach up to 10 files per message.'))
        for (const file of files ?? [])
          if (!file.size || file.size > MAX_FILE_BYTES)
            throw new Error(t('{0}: files must be nonempty and no larger than 10 MB.', { 0: file.name }))
        let selected: Attachment[]
        if (files) {
          // Each file goes on its own, so one that fails leaves the others attached.
          const results = await Promise.allSettled(
            files.map((file) => {
              const item = arriving.find((entry) => entry.file === file)
              return uploadFile(file, item?.read ?? readDataUrl(file), uploadOwner, item?.entry.key)
            }),
          )
          selected = []
          results.forEach((result, index) => {
            const entry = arriving.find((item) => item.file === files![index])?.entry
            // One a sent message took along is that message's.
            if (entry && isTaken(entry.key)) return
            if (result.status === 'fulfilled') return void selected.push(result.value)
            if (entry) failed.set(entry.key, uploadReason(result.reason))
          })
          // A folder left its path in the text instead: a message that took it goes on without it.
          for (const { entry, file } of arriving)
            if (!files.includes(file)) settleArriving(entry.key, { attachment: null })
        } else {
          // Files chosen in the system's own picker have no stand-in, so Send waits for this one step.
          pendingUploads.current++
          setUploading(true)
          try {
            selected = await ownInvoke('attachments.pick')
          } finally {
            if (--pendingUploads.current === 0) setUploading(false)
          }
        }
        deliverAttachments(uploadOwner, selected, uploadDraft)
        return failed.size === 0
      } catch (error) {
        failed.clear()
        const reason = error instanceof Error ? error.message : errorText(error)
        for (const { entry } of arriving) settleArriving(entry.key, { error: reason })
        if (!arriving.some(({ entry }) => isTaken(entry.key))) setAttachmentError(reason)
        return false
      } finally {
        finishUpload(
          uploadOwner,
          arriving.map((item) => item.entry.key),
          failed,
        )
      }
    })
    uploadQueue.current = operation.then(() => {})
    return operation
  }
  /** Sends one file's bytes to the host; a picture is kept here too, so it shows at once wherever it appears. */
  const uploadFile = async (file: File, read: Promise<string>, uploadOwner: string, key?: string) => {
    try {
      const attachment = await uploadBytes(file, (await read).split(',')[1]!, (progress) => {
        if (key) updateArriving(uploadOwner, key, { progress })
      })
      if (key) settleArriving(key, { attachment })
      return attachment
    } catch (error) {
      if (key) settleArriving(key, { error: uploadReason(error) })
      throw error
    }
  }
  const uploadBytes = async (file: File, encoded: string, onProgress: (progress: number) => void) => {
    const attachment = await sendWithRetry(
      () => sendAttachment(invoke, file, encoded, onProgress),
      (within) => hostReachable(checkpointHost, within),
    )
    // The host keeps these very bytes, so its preview would be this same address: shown at once wherever the file
    // appears, without asking for it back.
    if (attachment.mimeType.startsWith('image/'))
      keepAttachmentImage(checkpointHost, attachment.id, `data:${attachment.mimeType};base64,${encoded}`)
    return attachment
  }
  const removeArriving = (key: string) => dropArriving(owner, key)
  /** Tries a file that did not reach the host again, from the copy this device still holds. */
  const retryArriving = (key: string) => {
    const file = arrivingSource(key)
    if (!file || !onAttachmentsChange) return
    const uploadOwner = owner
    const uploadDraft = attachmentsDraft
    updateArriving(uploadOwner, key, { error: undefined })
    startUpload(uploadOwner)
    const failed = new Map<string, string>()
    const operation = uploadQueue.current.then(async () => {
      try {
        if (currentFiles.current.length >= 10) throw new Error(t('Attach up to 10 files per message.'))
        const attachment = await uploadFile(file, readDataUrl(file), uploadOwner, key)
        if (!isTaken(key)) deliverAttachments(uploadOwner, [attachment], uploadDraft)
      } catch (error) {
        if (!isTaken(key)) failed.set(key, uploadReason(error))
      } finally {
        finishUpload(uploadOwner, [key], failed)
      }
    })
    uploadQueue.current = operation
  }
  const ref = useRef<ComposerInputHandle>(null)
  // How far ↑ has walked back through `history`; only the arrow keys read it.
  const recall = useRef<PromptRecall | null>(null)

  const choose = (index: number) => {
    const choice = suggestions.choices[index]
    if (!choice) return
    const next = suggestions.choose(choice)
    secretAt.current = next.caret
    onChange(next.value)
    setCaret(next.caret)
    requestAnimationFrame(() => {
      ref.current?.focus()
      ref.current?.setSelectionRange(next.caret, next.caret)
    })
  }
  // A draft that looks like it holds a credential waits for the person: save it securely, send it anyway, or edit.
  const [guard, setGuard] = useState<{
    value: string
    matches: CredentialMatch[]
    mode: 'submit' | 'alternate' | 'send-next'
  } | null>(null)
  const [guardBusy, setGuardBusy] = useState(false)
  const [guardError, setGuardError] = useState<string | null>(null)
  /** The draft the person chose to send as it is. */
  const sendAsIs = useRef<string | null>(null)
  const guarding = guard?.value === value ? guard : null
  // Another thread or host has its own draft: neither the entry nor a warning about the last draft carries over.
  useEffect(() => {
    setSecretEntry(false)
    setGuard(null)
  }, [scopeKey])
  const send = async (
    handler: (context: FileContext[], files: Attachment[]) => void | Promise<void>,
    mode: 'submit' | 'alternate' | 'send-next' = 'submit',
  ) => {
    // Lock immediately: repeated Enter presses can arrive before React renders the disabled button.
    if (viewOnly || submissionPending.current) return
    const matches = sendAsIs.current === value ? [] : findCredentials(value)
    if (matches.length) {
      setGuardError(null)
      setGuard({ value, matches, mode })
      return
    }
    const going = arrivingFiles.filter((file) => !file.error).length
    if (attachments.length + going > 10) return setAttachmentError(t('Attach up to 10 files per message.'))
    sendAsIs.current = null
    setGuard(null)
    submissionPending.current = true
    submissionOrigin.current = currentScope.current
    flushSync(() => setSubmitting(true))
    setAttachmentError(null)
    setSubmissionFailure(null)
    const origin = currentScope.current
    const submittedPinned = suggestions.pinned
    // The message takes the files still on their way with it, and goes to the agent once they are there.
    const taken = onAttachmentsChange ? takeArriving(owner, checkpointHost) : []
    const files = [...currentFiles.current, ...taken]
    // Until it is sent the draft holds them too, so a send that fails, or an app that closes, leaves them in the box.
    if (taken.length) onAttachmentsChange?.((currentFiles.current = files))
    try {
      await handler(suggestions.hydrate(), files)
      if (
        currentScope.current.host === origin.host &&
        currentScope.current.scope === origin.scope &&
        currentPinned.current === submittedPinned
      )
        suggestions.clearPinned()
    } catch (error) {
      if (currentScope.current.host === origin.host && currentScope.current.scope === origin.scope)
        setSubmissionFailure({ scope: scopeKey, message: errorText(error) })
    } finally {
      submissionPending.current = false
      setSubmitting(false)
    }
  }
  const submit = () => void send(onSubmit)
  const alternate = () => {
    if (onAlternateSubmit) void send(onAlternateSubmit, 'alternate')
  }
  const sendAndNext = () => {
    if (onSendAndNext) void send(onSendAndNext, 'send-next')
  }
  const saveGuarded = async () => {
    if (!guarding) return
    setGuardBusy(true)
    setGuardError(null)
    try {
      const saved = await invoke(
        'agent.saveSecrets',
        threadId ?? null,
        guarding.matches.map((match) => ({
          label: match.label,
          secret: guarding.value.slice(match.start, match.end),
        })),
      )
      const next = replaceCredentials(
        guarding.value,
        guarding.matches.map((match, index) => ({ match, reference: secretReference(saved[index]!) })),
      )
      setGuard(null)
      onChange(next)
      setCaret(next.length)
      requestAnimationFrame(() => {
        ref.current?.focus()
        ref.current?.setSelectionRange(next.length, next.length)
      })
    } catch (error) {
      setGuardError(errorText(error))
    } finally {
      setGuardBusy(false)
    }
  }
  const sendGuarded = () => {
    if (!guarding) return
    sendAsIs.current = guarding.value
    setGuard(null)
    if (guarding.mode === 'send-next' && onSendAndNext) void send(onSendAndNext, 'send-next')
    else if (guarding.mode === 'alternate' && onAlternateSubmit) void send(onAlternateSubmit, 'alternate')
    else void send(onSubmit)
  }
  const editGuarded = () => {
    const first = guarding?.matches[0]
    setGuard(null)
    requestAnimationFrame(() => {
      ref.current?.focus()
      if (first) ref.current?.setSelectionRange(first.start, first.end)
    })
  }
  const insertSecret = (reference: string) => {
    setSecretEntry(false)
    const input = ref.current
    const current = latestValue.current
    const at = Math.min(secretAt.current, current.length)
    const insertion = `${at && !/\s$/.test(current.slice(0, at)) ? ' ' : ''}${reference} `
    if (input) input.setRangeText(insertion, at, at)
    else onChange(current.slice(0, at) + insertion + current.slice(at))
    setCaret(at + insertion.length)
    requestAnimationFrame(() => {
      ref.current?.focus()
      ref.current?.setSelectionRange(at + insertion.length, at + insertion.length)
    })
  }
  const [shortcutOverrides] = useShortcutOverrides()
  const sendAndNextKeys =
    'composer.sendAndNextThread' in shortcutOverrides
      ? shortcutOverrides['composer.sendAndNextThread']
      : SEND_AND_NEXT_KEYS
  const [heldKeys, setHeldKeys] = useState({ mod: false, shift: false })
  const hasAlternate = !!onAlternateSubmit && !!alternateLabel
  const hasSendAndNext = !!onSendAndNext && !!sendAndNextLabel
  useEffect(() => {
    if (!hasAlternate && !hasSendAndNext) return setHeldKeys({ mod: false, shift: false })
    const sync = (e: KeyboardEvent) => setHeldKeys({ mod: e.metaKey || e.ctrlKey, shift: e.shiftKey })
    const clear = () => setHeldKeys({ mod: false, shift: false })
    window.addEventListener('keydown', sync)
    window.addEventListener('keyup', sync)
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('keydown', sync)
      window.removeEventListener('keyup', sync)
      window.removeEventListener('blur', clear)
    }
  }, [hasAlternate, hasSendAndNext])
  const hasPinned = suggestions.pinned.length > 0
  /** Files that would go with the message now without being on the host yet. */
  const goingFiles = arrivingFiles.filter((file) => !file.error).length + attachments.filter(isUploading).length
  const hasContent = allowEmpty || hasPinned || value.trim().length > 0 || attachments.length > 0 || goingFiles > 0
  const canAlternate = !viewOnly && !submitting && !alternateDisabled && !placing && !dictating && hasContent
  const showStop =
    !submitting &&
    !allowEmpty &&
    !hasPinned &&
    !!stop?.active &&
    !value.trim() &&
    attachments.length === 0 &&
    !goingFiles
  const showSendAndNext = heldKeys.mod && heldKeys.shift && hasSendAndNext
  const showAlternate = !showSendAndNext && heldKeys.mod && hasAlternate
  const showResume =
    !submitting &&
    !allowEmpty &&
    !hasPinned &&
    !showStop &&
    !!resume?.active &&
    !value.trim() &&
    attachments.length === 0 &&
    !goingFiles
  const rootRef = useRef<HTMLDivElement>(null)
  const [showAllChips, setShowAllChips] = useState(false)
  // Explorer entries become context; desktop files become attachments and folders become path references.
  const handleDrop = (dragged: string, files: File[]) => {
    if (viewOnly) return
    if (dragged) {
      pendingUploads.current++
      setUploading(true)
      void (async () => {
        try {
          const item = JSON.parse(dragged) as {
            repoId: string
            path: string
            kind?: 'file' | 'dir'
            items?: { path: string; kind?: 'file' | 'dir' }[]
          }
          if (!item.repoId) return
          const list = item.items?.length
            ? item.items
            : typeof item.path === 'string'
              ? [{ path: item.path, kind: item.kind }]
              : []
          const picked: { repoId: string; path: string }[] = []
          const folders: string[] = []
          let all: { repoId: string; path: string }[] | null = null
          for (const entry of list) {
            if (entry.kind !== 'dir') {
              picked.push({ repoId: item.repoId, path: entry.path })
              continue
            }
            // A folder outside the thread's own is named by its path, as one from Finder is.
            if (item.repoId === HOST_FILES_REPO) {
              folders.push(shownFilePath(item.repoId, entry.path))
              continue
            }
            // A folder adds the files inside it.
            all ??= await invoke('files.all', suggestions.scope ?? '')
            const prefix = entry.path ? `${entry.path}/` : ''
            picked.push(...all.filter((file) => file.repoId === item.repoId && file.path.startsWith(prefix)))
          }
          if (folders.length) insertFolders(folders)
          if (!picked.length) {
            if (folders.length) return
            setAttachmentError(t('Nothing to add: those folders have no files.'))
            return
          }
          const dropped = suggestions.pinMany(picked)
          setAttachmentError(
            dropped
              ? t('Only {0} files can be added as context per message. {1} left out.', {
                  0: MAX_PINNED_FILES,
                  1: dropped,
                })
              : null,
          )
        } catch (error) {
          setAttachmentError(errorText(error))
        } finally {
          if (--pendingUploads.current === 0) setUploading(false)
        }
        requestAnimationFrame(() => ref.current?.focus())
      })()
      return
    }
    if (onAttachmentsChange && files.length) void importFiles(files, true)
  }
  // The whole chat accepts drops (see AgentView); it hands them to the composer in the same pane.
  const latestDrop = useRef(handleDrop)
  latestDrop.current = handleDrop
  useEffect(() => {
    const onChatDrop = (event: Event) => {
      const { root, dragged, files } = (event as CustomEvent<{ root: Element; dragged: string; files: File[] }>).detail
      if (rootRef.current?.closest('[data-chat-drop]') === root) latestDrop.current(dragged, files)
    }
    window.addEventListener('ramu:chat-drop', onChatDrop)
    return () => window.removeEventListener('ramu:chat-drop', onChatDrop)
  }, [])
  const canSendPrediction = !submitting && !disabled && !viewOnly && !placing && !dictating && !guardBusy
  const canSend = canSendPrediction && hasContent
  const canSendAndNext = canSend
  const triggerSendAndNext = () => {
    if (recording) dictation.session.stop()
    else if (onSendAndNext) {
      if (canSendAndNext) sendAndNext()
    } else if (canSend) {
      submit()
    }
  }
  const sendAndNextCommandRef = useRef(triggerSendAndNext)
  sendAndNextCommandRef.current = triggerSendAndNext
  // The "Send and go to next thread that needs you" command reaches the active composer.
  useEffect(() => {
    const onCommand = () => {
      const root = rootRef.current
      if (!root || !root.checkVisibility()) return
      const focused = root.contains(document.activeElement)
      if (!focused && [...document.querySelectorAll('.composer')].filter((el) => el.checkVisibility()).length > 1)
        return
      sendAndNextCommandRef.current()
    }
    window.addEventListener('ramu:send-and-next', onCommand)
    return () => window.removeEventListener('ramu:send-and-next', onCommand)
  }, [])
  useEffect(() => {
    if (sendingPrediction === null || value !== sendingPrediction) return
    setSendingPrediction(null)
    if (canSend) submit()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sends once, when the draft first holds the prediction
  }, [sendingPrediction, value])
  return (
    <>
      <div
        ref={rootRef}
        className={`composer${dragging ? ' dragging' : ''}`}
        onDragOver={(event) => {
          if (
            event.dataTransfer.types.includes(FILE_DRAG_TYPE) ||
            (onAttachmentsChange && event.dataTransfer.types.includes('Files'))
          ) {
            event.preventDefault()
            setDragging(true)
          }
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
        }}
        onDrop={(event) => {
          const dragged = event.dataTransfer.getData(FILE_DRAG_TYPE),
            files = [...event.dataTransfer.files]
          if (dragged || (onAttachmentsChange && files.length)) {
            event.preventDefault()
            setDragging(false)
            handleDrop(dragged, files)
          }
        }}
      >
        {suggestions.visible && <ComposerSuggestions suggestions={suggestions} onChoose={choose} />}
        {secretEntry && !viewOnly && (
          <SecretEntry
            taskId={threadId ?? null}
            onSaved={insertSecret}
            onCancel={() => {
              setSecretEntry(false)
              requestAnimationFrame(() => ref.current?.focus())
            }}
          />
        )}
        {guarding && (
          <SecretGuard
            kinds={guarding.matches.map((match) => match.kind)}
            busy={guardBusy}
            error={guardError}
            onSave={() => void saveGuarded()}
            onSendAnyway={sendGuarded}
            onEdit={editGuarded}
          />
        )}
        {(chips || hasPinned) && (
          <div className="composer-chips [&_.comments-chip-wrap]:m-0 [&_.attachment-chip]:min-h-0 [&_.attachment-chip]:h-6 [&_.attachment-chip]:max-w-[180px] [&_.attachment-chip]:rounded-(--radius-s) [&_.attachment-chip]:text-caption [&_.attachment-chip_.attachment-open.file]:gap-[5px] [&_.attachment-chip_.attachment-open.file]:p-[0_9px_0_7px] [&_.attachment-chip_.attachment-open.file]:h-full [&_.attachment-chip_.attachment-open.file]:items-center [&_.attachment-chip_.attachment-open.file]:text-caption [&_.attachment-chip_.attachment-open.file_svg]:w-[13px] [&_.attachment-chip_.attachment-open.file_svg]:h-[13px] [&_.attachment-chip_.attachment-name]:text-caption [&_.comments-chip-x]:w-[18px] [&_.comments-chip-x]:h-[18px] [&_.comments-chip-x]:right-[3px] [&_.comments-chip-x_svg]:w-[11px] [&_.comments-chip-x_svg]:h-[11px] [&_.chip-more]:h-6 [&_.chip-more]:p-[0_8px] [&_.chip-more]:rounded-(--radius-s) [&_.chip-more]:text-caption [&_.comments-chip:hover_.attachment-open.file]:[mask-image:linear-gradient(to_right,_#000_calc(100%_-_38px),_transparent_calc(100%_-_12px))] [&_.comments-chip:focus-within_.attachment-open.file]:[mask-image:linear-gradient(to_right,_#000_calc(100%_-_38px),_transparent_calc(100%_-_12px))] [&_.attachment-chip_button.comments-chip-x]:w-[18px] [&_.attachment-chip_button.comments-chip-x]:h-[18px] [&_.attachment-chip_button.comments-chip-x]:right-[3px] flex flex-wrap items-center gap-1 mb-2 has-[+.composer-files]:mb-1.5">
            {chips}
            {(showAllChips ? suggestions.pinned : suggestions.pinned.slice(0, CHIPS_SHOWN)).map((file) => (
              <span
                key={`${file.repoId}:${file.path}`}
                className="attachment-chip [&_img]:w-[36px] [&_img]:h-[36px] [&_img]:object-cover [&_img]:rounded-(--radius-xs) [&_button]:flex-none [&_svg]:flex-none [&_.attachment-open.file]:inline-flex [&_.attachment-open.file]:items-center [&_.attachment-open.file]:gap-[7px] [&_.attachment-open.file]:p-[5px_9px] [&_.attachment-open.file]:max-w-[240px] [&_.attachment-open.file]:bg-transparent [&_.attachment-open.file]:[border:0] [&_.attachment-open.file]:text-left [&_.attachment-open.file]:justify-start [&_.attachment-open.file]:cursor-default [&_.attachment-remove]:top-[-7px] [&_.attachment-remove]:right-[-7px] [&:not(.comments-chip)_.attachment-remove]:opacity-0 [&:hover_.attachment-remove]:opacity-100 [&_button.comments-chip-x]:absolute [&_button.comments-chip-x]:top-[50%] [&_button.comments-chip-x]:right-1 [&_button.comments-chip-x]:bottom-auto [&_button.comments-chip-x]:left-auto [&_button.comments-chip-x]:w-5 [&_button.comments-chip-x]:h-5 [&_button.comments-chip-x]:min-w-0 [&_button.comments-chip-x]:min-h-0 [&_button.comments-chip-x]:m-0 [&_button.comments-chip-x]:p-0 [&_button.comments-chip-x]:grid [&_button.comments-chip-x]:place-items-center [&_button.comments-chip-x]:[border:0] [&_button.comments-chip-x]:rounded-full [&_button.comments-chip-x]:[transform:translateY(-50%)] [&_button.comments-chip-x]:opacity-0 [&:hover_button.comments-chip-x]:opacity-100 [&_button.comments-chip-x:focus-visible]:opacity-100 inline-flex items-center gap-[7px] max-w-[240px] min-w-0 [border:1px_solid_transparent] rounded-(--radius-s) text-control whitespace-normal relative p-0 bg-hover comments-chip [&:focus-visible]:[border-color:var(--line-2)] [&_.attachment-open.file]:pr-3 [&:hover_.attachment-open.file]:pr-[30px] [&:hover_.attachment-open.file]:[mask-image:linear-gradient(to_right,_#000_calc(100%_-_52px),_transparent_calc(100%_-_14px))] [&:focus-within_.attachment-open.file]:pr-[30px] [&:focus-within_.attachment-open.file]:[mask-image:linear-gradient(to_right,_#000_calc(100%_-_52px),_transparent_calc(100%_-_14px))] [&:hover_.comments-chip-x]:opacity-100 [outline:0] relative"
                title={`${suggestions.repoName(file.repoId)}/${file.path}`}
              >
                <PinnedFileOpen taskId={threadId} file={file} />
                <Button
                  variant="secondary"
                  size="icon-xs"
                  type="button"
                  className="comments-chip-x [&:focus-visible]:opacity-100 [&:hover]:[background:linear-gradient(var(--hover),_var(--hover)),_linear-gradient(var(--pressed),_var(--pressed)),_var(--surface)] absolute top-[50%] [transform:translateY(-50%)] grid place-items-center [border:0] rounded-full opacity-0 cursor-default w-[22px] h-[22px] right-[5px] [box-shadow:inset_0_0_0_1px_var(--line-2)] text-foreground [background:linear-gradient(var(--pressed),_var(--pressed)),_var(--surface)]"
                  aria-label={t('Remove {0}', { '0': file.path })}
                  onClick={() => {
                    suggestions.unpin(file)
                    setAttachmentError(null)
                  }}
                >
                  <X size={13} />
                </Button>
              </span>
            ))}
            {suggestions.pinned.length > CHIPS_SHOWN && (
              <Button
                variant="secondary"
                type="button"
                className="chip-more [&:hover]:text-foreground [&:hover]:bg-hover [&.clear]:ml-auto [&.clear]:[border-style:solid] p-[0_10px] [border:1px_dashed_var(--line-2)] rounded-(--radius-full) bg-transparent text-muted-foreground text-caption cursor-default"
                onClick={() => setShowAllChips((value) => !value)}
              >
                {showAllChips ? t('Show less') : t('+{0} more', { '0': suggestions.pinned.length - CHIPS_SHOWN })}
              </Button>
            )}
            {suggestions.pinned.length + attachments.length > 1 && (
              <Button
                variant="secondary"
                type="button"
                className="chip-more [&:hover]:text-foreground [&:hover]:bg-hover [&.clear]:ml-auto [&.clear]:[border-style:solid] p-[0_10px] [border:1px_dashed_var(--line-2)] rounded-(--radius-full) bg-transparent text-muted-foreground text-caption cursor-default clear"
                onClick={() => {
                  suggestions.clearPinned()
                  setAttachmentError(null)
                  setShowAllChips(false)
                  if (attachments.length) onAttachmentsChange?.([])
                }}
              >
                {t('Clear all')}
              </Button>
            )}
          </div>
        )}
        {fileCount > 0 && (
          // Two rows of pictures at most; more scroll inside, so the files never push the words out of the box.
          <div ref={filesRef} className="composer-files mb-2 max-h-[118px] overflow-y-auto scroll-fade-y">
            <Attachments
              files={attachments}
              onRemove={(id) => onAttachmentsChange?.(attachments.filter((file) => file.id !== id))}
              trailing={arrivingFiles.map((file) => (
                <ArrivingAttachment
                  key={file.key}
                  file={file}
                  onRetry={arrivingSource(file.key) ? () => retryArriving(file.key) : undefined}
                  onRemove={() => removeArriving(file.key)}
                />
              ))}
            />
          </div>
        )}
        {viewOnly && (
          <div className="text-muted-foreground small text-caption" role="status">
            {t(VIEW_ONLY_NOTICE)}
          </div>
        )}
        {attachmentError && (
          <div className="error text-bad small text-caption" role="alert">
            {attachmentError}
          </div>
        )}
        {submissionFailure?.scope === scopeKey && (
          <div className="error text-bad small text-caption" role="alert">
            {submissionFailure.message}
          </div>
        )}
        {(micVisible || dictation.snapshot.state.phase !== 'idle') && (
          <DictationStatus
            state={dictation.snapshot.state}
            level={dictation.snapshot.level}
            onStop={() => dictation.session.stop()}
            onCancel={() => dictation.session.cancel()}
            onDismiss={() => dictation.session.cancel()}
            onInsert={() => {
              const input = ref.current
              const position = input?.selectionStart ?? latestValue.current.length
              takeSelection.current = { start: position, end: input?.selectionEnd ?? position }
              if (
                !dictation.session.insertReview(
                  { draftKey: dictationKey, revision: revision.current, text: latestValue.current },
                  { ...takeSelection.current },
                )
              )
                dictation.session.cancel()
            }}
            onOpenSettings={() => void window.ramu.voice?.openSettings()}
          />
        )}
        <div
          className="relative"
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
        >
          <ComposerInput
            ref={ref}
            onOpenFile={threadId ? openFileLink : undefined}
            onFindQuote={onShowQuote}
            skills={scope ? skillsOf : undefined}
            readOnly={dictating || submitting || guardBusy}
            autoFocus={autoFocus}
            value={
              submitting &&
              submissionOrigin.current?.host === checkpointHost &&
              submissionOrigin.current?.scope === suggestions.scope
                ? ''
                : value
            }
            data-suggesting={suggesting || undefined}
            placeholder={
              dictation.snapshot.state.phase === 'recording'
                ? t('Listening…')
                : predicted
                  ? `${predicted}  ·  ${t('Enter to send · Tab to edit')}`
                  : t(placeholder)
            }
            pastedAs={(text) => pastedThreadLink(text, ws.tasks)}
            isProject={(id) => ws.tasks.some((task) => task.id === id && isConversation(task))}
            onPaste={(event) => {
              if (!onAttachmentsChange) return
              const files = [...event.clipboardData.files]
              if (files.length) {
                event.preventDefault()
                void importFiles(files)
                return
              }
              const text = event.clipboardData.getData('text/plain')
              if (text.length < PASTE_ATTACHMENT_CHARACTERS && text.split(/\r\n|\r|\n/).length < PASTE_ATTACHMENT_LINES)
                return
              event.preventDefault()
              const number = ++pastedCount.current
              const name = number === 1 ? 'Pasted text.txt' : `Pasted text ${number}.txt`
              void importFiles([new File([text], name, { type: 'text/plain;charset=utf-8' })]).then((attached) => {
                if (attached || !ref.current) return
                // Too big for a message anyway (the attachment error says why): inserting it would only freeze the editor.
                if (text.length > MAX_MESSAGE_CHARACTERS) return
                // Preserve the paste if storage fails or the attachment limit is reached.
                const input = ref.current
                const position = input.selectionStart + text.length
                input.setRangeText(text, input.selectionStart, input.selectionEnd, 'end')
                setCaret(position)
                requestAnimationFrame(() => {
                  input.focus()
                  input.setSelectionRange(position, position)
                })
              })
            }}
            aria-autocomplete="list"
            aria-controls={suggestions.visible ? suggestions.listId : undefined}
            aria-expanded={suggestions.visible}
            aria-activedescendant={
              suggestions.visible && suggestions.choices.length
                ? `${suggestions.listId}-${suggestions.selected}`
                : undefined
            }
            onClick={() => setCaret(ref.current?.selectionStart ?? value.length)}
            onKeyUp={() => setCaret(ref.current?.selectionStart ?? value.length)}
            onChange={(next, position) => {
              onChange(next)
              setCaret(position)
            }}
            onKeyDown={(e) => {
              if (suggestions.visible && !e.nativeEvent.isComposing) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  suggestions.move(e.key === 'ArrowDown' ? 1 : -1)
                  return
                }
                if (e.key === 'Escape') {
                  e.preventDefault()
                  suggestions.dismiss()
                  return
                }
                if (((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') && suggestions.choices.length) {
                  e.preventDefault()
                  choose(suggestions.selected)
                  return
                }
              }
              // `#12` and a space names that pull request as a chip, as choosing it from the list does.
              if (e.key === ' ' && !e.nativeEvent.isComposing && !e.altKey && !e.metaKey && !e.ctrlKey && ref.current) {
                const input = ref.current
                const typed =
                  input.selectionStart === input.selectionEnd &&
                  typedPullRequest(input.value, input.selectionStart, suggestions.pullRequests)
                if (typed) {
                  e.preventDefault()
                  input.setRangeText(typed.insertion, typed.start, typed.end)
                  setCaret(typed.start + typed.insertion.length)
                  return
                }
              }
              if (predicted && !e.nativeEvent.isComposing && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) {
                if (e.key === 'Tab') {
                  e.preventDefault()
                  onChange(predicted)
                  return
                }
                if (e.key === 'Enter' && !hasContent && !recording && canSendPrediction) {
                  e.preventDefault()
                  setSendingPrediction(predicted)
                  onChange(predicted)
                  return
                }
                if (e.key === 'Escape') {
                  e.preventDefault()
                  setDismissed(nextMessages ?? null)
                  return
                }
              }
              if (
                (e.key === 'ArrowUp' || e.key === 'ArrowDown') &&
                history?.length &&
                ref.current &&
                ref.current.selectionStart === ref.current.selectionEnd &&
                !dictating &&
                !submitting &&
                !guardBusy &&
                !e.shiftKey &&
                !e.altKey &&
                !e.metaKey &&
                !e.ctrlKey &&
                !e.nativeEvent.isComposing
              ) {
                const input = ref.current
                const step = stepPromptHistory(history, recall.current, {
                  direction: e.key === 'ArrowUp' ? 'older' : 'newer',
                  value: input.value,
                  caret: input.selectionStart,
                })
                if (step) {
                  e.preventDefault()
                  recall.current = step.recall
                  // Through the box's own edit, so the caret ends after the text and ⌘Z puts back what was there.
                  input.setRangeText(step.value, 0, input.value.length)
                  return
                }
              }
              if (
                e.key === 'Enter' &&
                (e.metaKey || e.ctrlKey) &&
                e.shiftKey &&
                !e.altKey &&
                !e.nativeEvent.isComposing &&
                onSendAndNext
              ) {
                e.preventDefault()
                if (recording) dictation.session.stop()
                else if (canSendAndNext) sendAndNext()
                return
              }
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                if (recording) dictation.session.stop()
                else if ((e.metaKey || e.ctrlKey) && onAlternateSubmit) {
                  if (canAlternate) alternate()
                } else if (canSend) submit()
              }
            }}
          />
          {/* In place of the box's own placeholder, so a long one ends in "…" and its keys stay beside it. */}
          {suggesting && (
            <div
              className="pointer-events-none absolute inset-x-0 top-0 flex min-w-0 pt-[2px] pr-1 text-[length:var(--font-chat)] leading-[1.55] tracking-[-0.006em] text-(--text-3)"
              data-suggestion=""
            >
              <SuggestedText
                text={predicted}
                trigger={
                  <span
                    className="pointer-events-auto min-w-0 cursor-text"
                    onMouseDown={(event) => {
                      event.preventDefault()
                      ref.current?.focus()
                    }}
                  />
                }
              />
              <span className="flex-none whitespace-pre">{`  ·  ${t('Enter to send · Tab to edit')}`}</span>
            </div>
          )}
        </div>
        <div className="composer-bar">
          {onAttachmentsChange && (
            <Button
              variant="ghost"
              size="icon-xs"
              className="icon small-icon hover:bg-fill-hover dark:hover:bg-fill-hover"
              // Files picked in the dialog are copied to the host before they show; until then the button says so.
              // More files can be added while others are still on their way; each shows its own progress in the row.
              aria-label={t('Attach files')}
              title={t('Attach files')}
              disabled={viewOnly || fileCount >= 10}
              onClick={() => void importFiles()}
            >
              <Paperclip size={15} />
            </Button>
          )}
          {controls ? (
            <div className="composer-controls flex min-w-0 flex-1 flex-wrap items-center gap-1">{controls}</div>
          ) : (
            <span className="grow flex-1 min-w-0 text-left" />
          )}
          {(micVisible || micPending) && (
            <MicButton
              placeholder={micPending}
              active={dictating}
              disabled={
                mic.kind === 'blocked' && mic.reason === 'language-unsupported' ? true : dictating && !recording
              }
              title={
                mic.kind === 'blocked'
                  ? mic.reason === 'permission-denied'
                    ? t('Microphone or speech access is off. Turn it on in system settings to dictate.')
                    : t('This computer cannot recognize the chosen language offline.')
                  : dictating
                    ? t('Stop and transcribe')
                    : t('Dictate message')
              }
              onClick={toggleDictation}
            />
          )}
          {actions}
          <Button
            variant={showStop || showResume ? 'secondary' : 'default'}
            size="icon-sm"
            className={`send${showStop ? ' stop' : showResume ? ' resume' : ''}`}
            data-alternate={(showAlternate || showSendAndNext) && !showStop && !showResume ? '' : undefined}
            aria-busy={submitting}
            aria-label={
              submitting
                ? t('Sending')
                : showStop
                  ? t('Stop')
                  : showResume
                    ? t(resume?.label ?? 'Resume')
                    : goingFiles
                      ? t('{0}, goes once its files are uploaded', { 0: t(submitLabel) })
                      : t(submitLabel)
            }
            title={
              submitting
                ? t('Sending')
                : showStop
                  ? t('Stop this turn')
                  : showResume
                    ? t(resume?.title ?? 'Resume where it stopped')
                    : [
                        `${submitTitle ?? t(submitLabel)} (Enter)`,
                        onAlternateSubmit && alternateLabel ? `${t(alternateLabel)} (${formatKeys('mod+enter')})` : '',
                        onSendAndNext && sendAndNextLabel
                          ? `${t(sendAndNextLabel)}${sendAndNextKeys ? ` (${formatKeys(sendAndNextKeys)})` : ''}`
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')
            }
            disabled={viewOnly || (showStop || showResume ? false : !canSend)}
            onClick={
              showStop
                ? stop!.onStop
                : showResume
                  ? resume!.onResume
                  : showSendAndNext && canSendAndNext
                    ? sendAndNext
                    : showAlternate && canAlternate
                      ? alternate
                      : submit
            }
          >
            {submitting ? (
              <Spinner aria-label={t('Sending')} />
            ) : showStop ? (
              <Square size={12} fill="currentColor" strokeWidth={0} />
            ) : showResume ? (
              <Play size={13} fill="currentColor" strokeWidth={0} />
            ) : showSendAndNext ? (
              <SkipForward key="next" className="send-icon" size={16} strokeWidth={2.25} />
            ) : showAlternate ? (
              alternateLabel === 'Queue' ? (
                <ListEnd key="queue" className="send-icon" size={16} strokeWidth={2.25} />
              ) : alternateLabel === 'Steer' ? (
                <CornerDownRight key="steer" className="send-icon" size={16} strokeWidth={2.25} />
              ) : (
                <SkipForward key="next" className="send-icon" size={16} strokeWidth={2.25} />
              )
            ) : (
              <ArrowUp key="send" className="send-icon" size={16} strokeWidth={2.25} />
            )}
          </Button>
        </div>
      </div>
      {footer && (
        <div className="composer-footer [&_.foot-item]:min-w-0 [&_.foot-item]:overflow-hidden [&_.foot-item]:text-ellipsis [&_.path]:font-sans flex-1 flex items-center gap-3 min-w-0 p-[7px_16px_0] text-muted-foreground text-caption">
          {footer}
        </div>
      )}
    </>
  )
}

/** A file pinned to the message, which opens in the editor once the thread exists. */
function PinnedFileOpen({ taskId, file }: { taskId?: string; file: { repoId: string; path: string } }) {
  const ws = useWorkspace()
  const content = (
    <>
      <FileIcon path={file.path} size={15} />
      <span className="attachment-name [&_small]:block [&_small]:text-caption min-w-0 [overflow-wrap:anywhere]">
        {file.path.slice(file.path.lastIndexOf('/') + 1)}
      </span>
    </>
  )
  if (!taskId) return <span className="attachment-open file">{content}</span>
  return (
    <DesktopButton
      variant="ghost"
      type="button"
      className="attachment-open file h-full min-h-0 rounded-[inherit] font-[inherit] text-[length:inherit] hover:bg-transparent"
      aria-label={t('Open {0} in editor', { '0': file.path })}
      onClick={() => ws.openView(taskId, { kind: 'file', repoId: file.repoId, path: file.path })}
    >
      {content}
    </DesktopButton>
  )
}
