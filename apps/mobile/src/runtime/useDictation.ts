import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import { createVoiceLease, type VoiceCapability, type VoiceEngine } from '@ramu/shared/voice/engine'
import { createVoiceCapabilityStore } from '@ramu/shared/voice/capabilityStore'
import { createVoiceSession, type VoiceDraft, type VoiceSession, type VoiceSnapshot } from '@ramu/shared/voice/session'
import { micControl, parseVoiceSettings, type MicControl, type VoiceSettings } from '@ramu/shared/voice/settings'
import { createPhoneVoiceEngine } from './voiceEngine'
import { useStore } from './store'

// One microphone per phone: every composer shares the engine and its lease.
let sharedEngine: VoiceEngine | undefined
const engine = () => (sharedEngine ??= createPhoneVoiceEngine())
const lease = createVoiceLease()

/** Downloads a missing speech model on the phone (an explicit action); resolves when it is installed. */
export const prepareVoiceModel = (language: string, signal: AbortSignal, onProgress?: (progress: number) => void) =>
  engine().transcriber.prepare(language, { signal, onProgress })

const SETTINGS_KEY = 'voice-settings'

/** Device-local voice choices, kept with the phone's other local preferences and never sent to a host. */
export function useVoiceSettings(): [VoiceSettings, (patch: Partial<VoiceSettings>) => void] {
  const { drafts, setDraft } = useStore()
  const stored = drafts[SETTINGS_KEY]
  const settings = useMemo(() => {
    try {
      return parseVoiceSettings(stored ? JSON.parse(stored) : null)
    } catch {
      return parseVoiceSettings(null)
    }
  }, [stored])
  const update = useCallback(
    (patch: Partial<VoiceSettings>) => setDraft(SETTINGS_KEY, JSON.stringify({ ...settings, ...patch })),
    [settings, setDraft],
  )
  return [settings, update]
}

const CAPABILITY_KEY = 'voice-capability'
const capabilities = createVoiceCapabilityStore((language) => engine().transcriber.capability(language))

/**
 * What the engine can do for the chosen language: the last known answer at once, checked again in the background here
 * and when the app returns to the foreground (permission or model changed in system settings). Undefined while
 * dictation is off or nothing is known yet.
 */
export function useVoiceCapability(settings: VoiceSettings, refreshKey?: unknown): VoiceCapability | undefined {
  const { drafts, setDraft } = useStore()
  const stored = drafts[CAPABILITY_KEY]
  const latestSetDraft = useRef(setDraft)
  latestSetDraft.current = setDraft
  const { enabled, language } = settings
  const capability = useSyncExternalStore(capabilities.subscribe, () => {
    capabilities.restore(stored)
    return enabled ? capabilities.get(language) : undefined
  })
  useEffect(() => {
    if (!enabled) return
    const refresh = () => capabilities.refresh(language, (raw) => latestSetDraft.current(CAPABILITY_KEY, raw))
    refresh()
    const subscription = AppState.addEventListener('change', (state) => state === 'active' && refresh())
    return () => subscription.remove()
  }, [enabled, language, refreshKey])
  return capability
}

export function useMicControl(settings: VoiceSettings, capability: VoiceCapability | undefined): MicControl {
  return useMemo(() => micControl(settings, capability), [settings, capability])
}

export interface Dictation {
  snapshot: VoiceSnapshot
  session: VoiceSession
}

/**
 * Dictation for one composer. `getDraft` is read when the transcript arrives, so the composer only has to keep its
 * revision current; a scope change (another draft key) discards a take that is still running.
 */
export function useDictation(options: {
  draftKey: string
  settings: VoiceSettings
  getDraft: () => VoiceDraft
  onInsert: (result: { text: string; caret: number }) => void
}): Dictation {
  const latest = useRef(options)
  latest.current = options
  const session = useMemo(
    () =>
      createVoiceSession({
        engine: engine(),
        lease,
        getDraft: () => latest.current.getDraft(),
        getLanguage: () => latest.current.settings.language,
        onInsert: (result) => latest.current.onInsert(result),
      }),
    [],
  )
  const snapshot = useSyncExternalStore(session.subscribe, session.snapshot)
  // A take refused for permission or language means the last known answer is out of date.
  const failure = snapshot.state.phase === 'failed' ? snapshot.state.reason : null
  const { setDraft } = useStore()
  const latestSetDraft = useRef(setDraft)
  latestSetDraft.current = setDraft
  useEffect(() => {
    if (failure === 'permission' || failure === 'language')
      capabilities.refresh(latest.current.settings.language, (raw) => latestSetDraft.current(CAPABILITY_KEY, raw))
  }, [failure])
  const { draftKey } = options
  useEffect(
    () => () => session.interrupt('scope'),
    // The take belongs to this draft; another thread or host (or leaving the screen) discards it and keeps the draft.
    [draftKey, session],
  )
  useEffect(() => {
    const subscription = AppState.addEventListener(
      'change',
      (state) => state !== 'active' && session.interrupt('system'),
    )
    return () => subscription.remove()
  }, [session])
  return { snapshot, session }
}
