import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createVoiceLease, type VoiceCapability, type VoiceEngine } from '@ramu/shared/voice/engine'
import { createVoiceCapabilityStore } from '@ramu/shared/voice/capabilityStore'
import { createVoiceSession, type VoiceDraft, type VoiceSession, type VoiceSnapshot } from '@ramu/shared/voice/session'
import { micControl, parseVoiceSettings, type MicControl, type VoiceSettings } from '@ramu/shared/voice/settings'
import { deviceStorage } from '../deviceStorage'
import { reportFeature } from '../telemetry'
import { createDesktopVoiceEngine } from './desktopEngine'

// The desktop keeps only `ramu.*` device keys.
export const VOICE_SETTINGS_KEY = 'ramu.voice-settings'

// One microphone per computer: every composer in this window shares the engine and its lease. Main arbitrates windows.
let sharedEngine: VoiceEngine | undefined
const engine = () => (sharedEngine ??= createDesktopVoiceEngine())
const lease = createVoiceLease()

const read = (): VoiceSettings => {
  try {
    const raw = deviceStorage.getItem(VOICE_SETTINGS_KEY)
    return parseVoiceSettings(raw ? JSON.parse(raw) : null)
  } catch {
    return parseVoiceSettings(null)
  }
}

/** Voice choices belong to this computer's input devices: device storage, never host preferences or a paired host. */
export function useVoiceSettings(): [VoiceSettings, (patch: Partial<VoiceSettings>) => void] {
  const [settings, setSettings] = useState(read)
  useEffect(() => deviceStorage.subscribe((key) => key === VOICE_SETTINGS_KEY && setSettings(read())), [])
  const update = useCallback((patch: Partial<VoiceSettings>) => {
    const next = { ...read(), ...patch }
    if (next.inputDeviceId === undefined) delete next.inputDeviceId
    deviceStorage.setItem(VOICE_SETTINGS_KEY, JSON.stringify(next))
  }, [])
  return [settings, update]
}

const CAPABILITY_KEY = 'ramu.voice-capability'
const capabilities = createVoiceCapabilityStore((language) => engine().transcriber.capability(language))
const remember = (raw: string) => deviceStorage.setItem(CAPABILITY_KEY, raw)
const refreshCapability = (language: string) => capabilities.refresh(language, remember)
const subscribeCapability = (listener: () => void) => {
  const offStore = capabilities.subscribe(listener)
  const offDevice = deviceStorage.subscribe((key) => key === CAPABILITY_KEY && listener())
  return () => {
    offStore()
    offDevice()
  }
}

/**
 * What the engine can do for the chosen language: the last known answer at once, checked again in the background here
 * and when the window returns to the foreground. Undefined while dictation is off or nothing is known yet.
 */
export function useVoiceCapability(settings: VoiceSettings): VoiceCapability | undefined {
  const { enabled, language } = settings
  const capability = useSyncExternalStore(subscribeCapability, () => {
    capabilities.restore(deviceStorage.getItem(CAPABILITY_KEY))
    return enabled ? capabilities.get(language) : undefined
  })
  useEffect(() => {
    if (!enabled) return
    const refresh = () => refreshCapability(language)
    refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [enabled, language])
  return capability
}

export const useMicControl = (settings: VoiceSettings, capability: VoiceCapability | undefined): MicControl =>
  useMemo(() => micControl(settings, capability), [settings, capability])

export interface Dictation {
  snapshot: VoiceSnapshot
  session: VoiceSession
}

/**
 * Dictation for one composer. `getDraft` is read when the transcript arrives, so the composer only keeps its revision
 * current; a scope change (another draft key) discards a take that is still running and keeps the draft.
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
        getInputDeviceId: () => latest.current.settings.inputDeviceId,
        onInsert: (result) => {
          reportFeature('voice_input')
          latest.current.onInsert(result)
        },
      }),
    [],
  )
  const snapshot = useSyncExternalStore(session.subscribe, session.snapshot)
  // A take refused for permission or language means the last known answer is out of date.
  const failure = snapshot.state.phase === 'failed' ? snapshot.state.reason : null
  useEffect(() => {
    if (failure === 'permission' || failure === 'language') refreshCapability(latest.current.settings.language)
  }, [failure])
  const { draftKey } = options
  useEffect(() => () => session.interrupt('scope'), [draftKey, session])
  return { snapshot, session }
}
