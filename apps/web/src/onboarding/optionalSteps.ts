import type { RamuMethods } from '@ramu/shared/api'
import type { PlatformReadiness, TestDeviceStatus, TestPlatform } from '@ramu/shared/testDevices'

/** `hidden`: this host cannot have it, or is too old to say, so setup does not mention it. */
export type ComputerStep = 'hidden' | 'checking' | 'ready' | 'set-up' | 'unavailable'

export function computerStep(
  status: ReturnType<RamuMethods['computer.status']> | null,
  failed: boolean,
  oldUpdate = false,
): ComputerStep {
  if (!status) return failed ? 'hidden' : 'checking'
  const { runtime, apps } = status
  if (!runtime.available && runtime.reason === 'unsupported') return 'hidden'
  // Without app control there is nothing to install: the whole display works, or the host says why not.
  if (!apps || (!apps.available && apps.reason === 'unsupported')) return runtime.available ? 'ready' : 'unavailable'
  return status.appPermissions?.allGranted && !oldUpdate ? 'ready' : 'set-up'
}

export type TestDeviceStep =
  | { kind: 'hidden' | 'checking' | 'install' | 'turn-on' | 'ready' }
  /** The next thing to get for each platform this host can run. */
  | { kind: 'missing'; next: { platform: TestPlatform; item: PlatformReadiness['missing'][number] }[] }

/** One platform ready is enough; the other's missing tools are not a problem to solve during setup. */
export function testDeviceStep(status: TestDeviceStatus | null, failed: boolean): TestDeviceStep {
  if (!status) return { kind: failed ? 'hidden' : 'checking' }
  const platforms = (['ios', 'android'] as const).filter((platform) => !status[platform].unsupported)
  if (!platforms.length) return { kind: 'hidden' }
  if (!status.installed) return { kind: 'install' }
  if (platforms.some((platform) => status[platform].ready)) return { kind: status.enabled ? 'ready' : 'turn-on' }
  return {
    kind: 'missing',
    next: platforms.flatMap((platform) => {
      const item = status[platform].missing[0]
      return item ? [{ platform, item }] : []
    }),
  }
}
