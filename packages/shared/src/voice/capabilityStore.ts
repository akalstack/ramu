// The last answer of the speech engine per language, shared by every composer on a device. A composer that mounts on
// a thread change draws the microphone from it at once, and the check that follows only changes it when the answer did.

import { UNSUPPORTED_VOICE, type VoiceCapability } from './engine'

type Known = Record<string, VoiceCapability>

const isCapability = (value: unknown): value is VoiceCapability => {
  const entry = value as Partial<VoiceCapability> | null
  return typeof entry?.readiness === 'string' && Array.isArray(entry.languages) && typeof entry.onDevice === 'boolean'
}

export function createVoiceCapabilityStore(check: (language: string) => Promise<VoiceCapability>) {
  let known: Known = {}
  // Answers that are worth keeping across app starts; a first check that failed is remembered only in memory.
  let kept: Known = {}
  let seen: string | null = null
  const listeners = new Set<() => void>()
  const running = new Map<string, { again: boolean }>()
  const publish = (language: string, next: VoiceCapability) => {
    known = { ...known, [language]: next }
    listeners.forEach((listener) => listener())
  }
  const refresh = (language: string, save: (raw: string) => void): void => {
    const current = running.get(language)
    // Asked while a check runs: something may have changed since it started, so one more follows it.
    if (current) return void (current.again = true)
    const run = { again: false }
    running.set(language, run)
    void check(language)
      .then(
        (next) => {
          if (JSON.stringify(next) === JSON.stringify(known[language])) return
          kept = { ...kept, [language]: next }
          publish(language, next)
          save(JSON.stringify(kept))
        },
        () => {
          // A failed check says nothing new. With nothing known, the control stays away until a later check answers.
          if (!known[language]) publish(language, UNSUPPORTED_VOICE)
        },
      )
      .finally(() => {
        running.delete(language)
        if (run.again) refresh(language, save)
      })
  }
  return {
    refresh,
    /** Takes in what is stored on the device: at the first use, and when another window saved a newer answer. */
    restore(raw: string | null | undefined) {
      if (!raw || raw === seen) return
      seen = raw
      try {
        const stored = Object.entries(JSON.parse(raw) as Record<string, unknown>)
        for (const [language, entry] of stored) {
          // An answer already held stays the same object, so reading back our own save draws nothing again.
          if (!isCapability(entry) || JSON.stringify(entry) === JSON.stringify(known[language])) continue
          kept = { ...kept, [language]: entry }
          known = { ...known, [language]: entry }
        }
      } catch {
        // Unreadable: the next check writes it again.
      }
    },
    get: (language: string): VoiceCapability | undefined => known[language],
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}
