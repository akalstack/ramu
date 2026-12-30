import type { PowerMonitor } from 'electron'

/** How long after the last key or pointer, in any app, the person still counts as at this computer. */
const IDLE_SECONDS = 120

/**
 * Whether a person is using this computer now, in whatever app. A locked screen, another user's session or a computer
 * going to sleep means nobody, whatever was typed a moment ago; so does a system that cannot say.
 */
export function watchComputerUse(
  monitor: PowerMonitor,
  /** The screen locked, or the computer goes to sleep. */
  leave: () => void,
  session: { platform: NodeJS.Platform; wayland: boolean } = {
    platform: process.platform,
    wayland: !!process.env.WAYLAND_DISPLAY || process.env.XDG_SESSION_TYPE === 'wayland',
  },
): { inUse: () => boolean } {
  // Apart from each other: a computer woken to its lock screen is still locked.
  const away = new Set<'locked' | 'asleep' | 'switched'>()
  const gone = (why: 'locked' | 'asleep' | 'switched') => () => {
    away.add(why)
    leave()
  }
  monitor.on('lock-screen', gone('locked'))
  monitor.on('unlock-screen', () => away.delete('locked'))
  monitor.on('suspend', gone('asleep'))
  monitor.on('resume', () => away.delete('asleep'))
  if (session.platform === 'darwin') {
    monitor.on('user-did-resign-active', gone('switched'))
    monitor.on('user-did-become-active', () => away.delete('switched'))
  }
  return {
    // Under Wayland an app may be told that input was just now, always.
    inUse: () =>
      !away.size &&
      !(session.platform === 'linux' && session.wayland) &&
      monitor.getSystemIdleState(IDLE_SECONDS) === 'active',
  }
}
