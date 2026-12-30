import { EventEmitter } from 'node:events'
import type { PowerMonitor } from 'electron'
import { expect, it, vi } from 'vitest'
import { watchComputerUse } from '../src/main/computerUse'

function computer(session = { platform: 'darwin' as NodeJS.Platform, wayland: false }) {
  const monitor = Object.assign(new EventEmitter(), { state: 'active', getSystemIdleState: () => monitor.state })
  const leave = vi.fn()
  return { monitor, leave, use: watchComputerUse(monitor as unknown as PowerMonitor, leave, session) }
}

it('counts recent input, and nothing when the system says idle, locked or unknown', () => {
  const { monitor, use } = computer()
  expect(use.inUse()).toBe(true)
  for (const state of ['idle', 'locked', 'unknown']) {
    monitor.state = state
    expect(use.inUse()).toBe(false)
  }
})

it('says at once that the person left when the screen locks, whatever was typed a moment ago', () => {
  const { monitor, leave, use } = computer()
  for (const [away, back] of [
    ['lock-screen', 'unlock-screen'],
    ['suspend', 'resume'],
    ['user-did-resign-active', 'user-did-become-active'],
  ] as const) {
    leave.mockClear()
    monitor.emit(away)
    expect(leave).toHaveBeenCalledTimes(1)
    expect(use.inUse()).toBe(false)
    monitor.emit(back)
    expect(use.inUse()).toBe(true)
  }
  // Waking does not unlock.
  monitor.emit('lock-screen')
  monitor.emit('suspend')
  monitor.emit('resume')
  expect(use.inUse()).toBe(false)
})

it('trusts no input time under Wayland', () => {
  expect(computer({ platform: 'linux', wayland: true }).use.inUse()).toBe(false)
  expect(computer({ platform: 'linux', wayland: false }).use.inUse()).toBe(true)
})
