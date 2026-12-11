import { useEffect } from 'react'
import { Platform } from 'react-native'
import Constants from 'expo-constants'
import { PROBLEM_STACK_MAX, type ProblemClient } from '@ramu/shared/problems'
import { readPendingCrashesText, savePendingCrashesText } from '../storage'
import { useStoreFields } from './store'

/** This phone as a problem report names it beside the host: the Ramu release, the store build and the system. */
export function phoneClient(): ProblemClient {
  const release = Constants.expoConfig?.extra?.releaseVersion
  const build =
    Platform.OS === 'ios' ? Constants.expoConfig?.ios?.buildNumber : Constants.expoConfig?.android?.versionCode
  return {
    kind: 'phone',
    version: typeof release === 'string' ? release : (Constants.expoConfig?.version ?? 'unknown'),
    ...(build !== undefined ? { build: String(build) } : {}),
    platform: `${Platform.OS} ${String(Platform.Version)}`,
  }
}

type Pending = { message: string; stack: string }
/** Crashes kept until a host takes them; more than this in a row is one loop, already counted. */
const KEPT = 10

function pending(): Pending[] {
  try {
    const value: unknown = JSON.parse(readPendingCrashesText() ?? '[]')
    return Array.isArray(value) ? (value as Pending[]) : []
  } catch {
    return []
  }
}

const listeners = new Set<() => void>()

type Handler = (error: unknown, fatal?: boolean) => void
type ErrorUtilities = { getGlobalHandler(): Handler; setGlobalHandler(handler: Handler): void }

/**
 * Keeps every uncaught JavaScript error on the phone, written at once since a fatal one ends the app, and sends it to
 * an owner host's problem log when one is connected (`usePhoneCrashReports`), this launch or the next.
 */
export function installPhoneCrashReports() {
  const utilities = (globalThis as { ErrorUtils?: ErrorUtilities }).ErrorUtils
  if (!utilities) return
  const previous = utilities.getGlobalHandler()
  utilities.setGlobalHandler((error, fatal) => {
    keepPhoneCrash(error)
    previous(error, fatal)
  })
}

/** Keeps one crash for the next host that takes it; a render error the error screen caught comes here too. */
export function keepPhoneCrash(error: unknown) {
  try {
    const kept = pending()
    if (kept.length >= KEPT) return
    const message =
      error instanceof Error ? `${error.name}: ${error.message}` : typeof error === 'string' ? error : String(error)
    const stack = error instanceof Error ? (error.stack ?? '') : ''
    savePendingCrashesText(
      JSON.stringify([...kept, { message: message.slice(0, 2000), stack: stack.slice(0, PROBLEM_STACK_MAX) }]),
    )
    listeners.forEach((listener) => listener())
  } catch {
    /* Keeping a crash must never cause another. */
  }
}

/** Sends the kept crashes to the selected owner host, or another online one, whenever one is reachable. */
export function usePhoneCrashReports() {
  const { computers, selected, invoke } = useStoreFields((store) => ({
    computers: store.computers,
    selected: store.selected,
    invoke: store.invoke,
  }))
  const owners = computers.filter((pc) => pc.status === 'online' && pc.access !== 'viewer')
  const host = (owners.find((pc) => pc.id === selected) ?? owners[0])?.id
  useEffect(() => {
    if (!host) return
    let sending = false
    const send = async () => {
      const kept = pending()
      if (sending || !kept.length) return
      sending = true
      savePendingCrashesText('[]')
      const left: Pending[] = []
      for (const crash of kept)
        await invoke(host, 'problems.crash', { ...crash, source: 'phone', client: phoneClient() }).catch(
          (error: unknown) => {
            // A host without the problem log never takes it; any other failure tries again later.
            if (!/unknown method|update this host/i.test(String(error))) left.push(crash)
          },
        )
      if (left.length) savePendingCrashesText(JSON.stringify([...left, ...pending()].slice(0, KEPT)))
      sending = false
    }
    void send()
    listeners.add(send)
    return () => void listeners.delete(send)
  }, [host, invoke])
}
