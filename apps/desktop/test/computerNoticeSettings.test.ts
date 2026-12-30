import { beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_COMPUTER_NOTICES } from '@ramu/shared/chat/computerNotices'
import { DEFAULT_NOTIFICATION_PREFERENCES } from '@ramu/shared/chat/noticeRouting'
import { ComputerNoticeSettings } from '../src/main/computerNoticeSettings'

const electron = vi.hoisted(() => ({ bounces: 0, created: [] as { silent?: boolean }[] }))
vi.mock('electron', () => ({
  app: { dock: { bounce: () => electron.bounces++ } },
  Notification: class {
    constructor(options: { silent?: boolean }) {
      electron.created.push(options)
    }
  },
}))
const { createBanners } = await import('../src/main/banner')

beforeEach(() => Object.assign(electron, { bounces: 0, created: [] }))

function setup(hostNotifications: () => Promise<object | undefined>, saved?: string) {
  const state = { saved }
  const settings = new ComputerNoticeSettings({
    saved: () => state.saved,
    save: (value) => (state.saved = value),
    hostNotifications,
  })
  return { settings, state }
}

it('takes the host’s choices once, so a later change for the phone leaves the computer alone', async () => {
  let host = { ...DEFAULT_NOTIFICATION_PREFERENCES, notifyFinished: true, notifyReviews: false }
  const { settings } = setup(async () => host)
  expect((await settings.read()).events).toMatchObject({ finished: 'banner', reviews: 'off', 'needs-you': 'banner' })
  host = { ...host, notifyFinished: false, notifyApprovals: false, notifyQuestions: false }
  expect((await settings.read()).events).toMatchObject({ finished: 'banner', 'needs-you': 'banner' })
})

it('uses the defaults while the host does not answer, and asks it again', async () => {
  const host = vi.fn(async (): Promise<object | undefined> => {
    throw new Error('offline')
  })
  const { settings, state } = setup(host)
  expect(await settings.read()).toEqual(DEFAULT_COMPUTER_NOTICES)
  expect(state.saved).toBeUndefined()
  host.mockResolvedValue({ ...DEFAULT_NOTIFICATION_PREFERENCES, notifyFinished: true })
  expect((await settings.read()).events.finished).toBe('banner')
})

it('follows the sound choice, and bounces the Dock only when asked to, for what needs the person', () => {
  let notices = DEFAULT_COMPUTER_NOTICES
  const banner = createBanners(() => notices)
  const content = { title: 'A thread', body: 'Needs your input' }
  banner(content, true)
  expect(electron).toMatchObject({ bounces: 0, created: [{ silent: false }] })
  notices = { ...notices, sound: false, bounceDock: true }
  banner(content)
  expect(electron.bounces).toBe(0)
  banner(content, true)
  expect(electron.bounces).toBe(1)
  expect(electron.created.slice(1).every((options) => options.silent)).toBe(true)
})
