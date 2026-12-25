import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const system = vi.hoisted(() => ({ touched: 0, supported: true, answers: [] as ('show' | 'failed' | null)[] }))
vi.mock('electron', () => ({
  Notification: class {
    static isSupported = () => {
      system.touched++
      return system.supported
    }
    private handlers = new Map<string, () => void>()
    constructor() {
      system.touched++
    }
    on(event: string, handler: () => void) {
      this.handlers.set(event, handler)
    }
    show() {
      const answer = system.answers.length > 1 ? system.answers.shift() : system.answers[0]
      if (answer) this.handlers.get(answer)?.()
    }
  },
}))
vi.mock('../src/main/localization', () => ({ t: (text: string) => text }))
const { SystemNotifications } = await import('../src/main/systemNotifications')
const { Notification } = await import('electron')

beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(system, { touched: 0, supported: true, answers: ['show'] })
})
afterEach(() => vi.useRealTimers())

function setup(platform: NodeJS.Platform, saved?: string) {
  const state = { saved, opened: [] as string[] }
  const notifications = new SystemNotifications({
    platform,
    appId: 'app.test',
    saved: () => state.saved,
    save: (outcome) => (state.saved = outcome),
    openExternal: async (url) => void state.opened.push(url),
    banner: (content) => new Notification(content),
  })
  return { notifications, state }
}

it('reads the state on a Mac without touching the API that raises the prompt', () => {
  expect(setup('darwin').notifications.status()).toEqual({ state: 'unasked', settings: true })
  expect(setup('darwin', 'allowed').notifications.status()?.state).toBe('allowed')
  expect(setup('darwin', 'blocked').notifications.status()?.state).toBe('blocked')
  expect(system.touched).toBe(0)
})

it('has nothing to ask for elsewhere, and no row where the system has no notifications', () => {
  expect(setup('win32').notifications.status()).toEqual({ state: 'allowed', settings: true })
  expect(setup('linux').notifications.status()).toEqual({ state: 'allowed', settings: false })
  system.supported = false
  expect(setup('linux').notifications.status()).toBeNull()
})

it('keeps trying while the prompt is open, then remembers that it was allowed', async () => {
  system.answers = ['failed', 'failed', 'show']
  const { notifications, state } = setup('darwin')
  const result = notifications.test()
  expect(notifications.test()).toBe(result)
  await vi.advanceTimersByTimeAsync(3_000)
  expect(await result).toEqual({ state: 'allowed', settings: true })
  expect(state.saved).toBe('allowed')
})

it('ends as blocked when the prompt is refused, ignored or never reports', async () => {
  for (const answer of ['failed', null] as const) {
    system.answers = [answer]
    const { notifications, state } = setup('darwin')
    const result = notifications.test()
    await vi.advanceTimersByTimeAsync(30_000)
    expect((await result).state).toBe('blocked')
    expect(state.saved).toBe('blocked')
  }
})

it('tests a blocked computer once, and finds it allowed after the person changed it', async () => {
  const { notifications } = setup('darwin', 'blocked')
  system.answers = ['failed']
  expect((await notifications.test()).state).toBe('blocked')
  system.answers = ['show']
  expect((await notifications.test()).state).toBe('allowed')
})

it('learns from real notifications, but not from one refused before the person was asked', () => {
  const real = (target: ReturnType<typeof setup>, answer: 'show' | 'failed') => {
    system.answers = [answer]
    const notification = new Notification()
    target.notifications.watch(notification)
    notification.show()
    return target.state.saved
  }
  expect(real(setup('darwin'), 'failed')).toBeUndefined()
  expect(real(setup('darwin'), 'show')).toBe('allowed')
  expect(real(setup('darwin', 'allowed'), 'failed')).toBe('blocked')
})

it('opens the notification settings where the system has a page for them', async () => {
  const mac = setup('darwin')
  await mac.notifications.openSettings()
  expect(mac.state.opened[0]).toMatch(/^x-apple\.systempreferences:.*Notifications.*app\.test$/)
  await expect(setup('linux').notifications.openSettings()).rejects.toThrow()
})
