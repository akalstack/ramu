import { Notification } from 'electron'
import type { SystemNotificationStatus } from '@ramu/shared/api'
import type { CreateBanner } from './banner'
import { t } from './localization'

/** How long a first test keeps trying while macOS shows its prompt, which refuses everything until it is answered. */
const PROMPT_MS = 20_000
const RETRY_MS = 1_000
/** A notification that reports neither way by then counts as not shown. */
const REPORT_MS = 5_000

/**
 * Whether this computer lets Ramu notify. Electron cannot read the permission, and on macOS the first use of its
 * notification API, `isSupported` included, raises the system prompt. So nothing here touches it until the person asks,
 * and the state is what the last notification met: shown, or refused.
 */
export class SystemNotifications {
  private testing: Promise<SystemNotificationStatus> | null = null
  /** Kept so the test is not collected before it reports. */
  private current: Notification | null = null

  constructor(
    private readonly options: {
      platform: NodeJS.Platform
      appId: string
      /** The last outcome, kept across restarts. */
      saved(): string | undefined
      save(outcome: 'allowed' | 'blocked'): void
      openExternal(url: string): Promise<void>
      banner: CreateBanner
    },
  ) {}

  private get outcome() {
    const saved = this.options.saved()
    return saved === 'allowed' || saved === 'blocked' ? saved : null
  }

  private get settingsUrl() {
    if (this.options.platform === 'darwin')
      return `x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=${this.options.appId}`
    return this.options.platform === 'win32' ? 'ms-settings:notifications' : null
  }

  /** Null where the system has no notifications to send. */
  status(): SystemNotificationStatus | null {
    const mac = this.options.platform === 'darwin'
    if (!mac && !Notification.isSupported()) return null
    // Only macOS asks first.
    return { state: this.outcome ?? (mac ? 'unasked' : 'allowed'), settings: this.settingsUrl !== null }
  }

  /** Learns from a notification sent for its own reasons. One refused before the person was asked says nothing yet. */
  watch(notification: Notification) {
    notification.on('show', () => this.options.save('allowed'))
    notification.on('failed', () => {
      if (this.outcome) this.options.save('blocked')
    })
  }

  /** Sends a test, which on macOS asks for the permission the first time. */
  test(): Promise<SystemNotificationStatus> {
    this.testing ??= this.run().finally(() => (this.testing = null))
    return this.testing
  }

  private async run(): Promise<SystemNotificationStatus> {
    const before = this.status()
    if (!before) throw new Error('This computer has no system notifications.')
    const until = before.state === 'unasked' ? Date.now() + PROMPT_MS : 0
    let shown = await this.send()
    while (!shown && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS))
      shown = await this.send()
    }
    this.options.save(shown ? 'allowed' : 'blocked')
    return { ...before, state: shown ? 'allowed' : 'blocked' }
  }

  private send(): Promise<boolean> {
    return new Promise((resolve) => {
      const notification = this.options.banner({
        title: t('Notifications are on'),
        body: t('Ramu tells you here when a thread needs you.'),
      })
      this.current = notification
      const timer = setTimeout(() => resolve(false), REPORT_MS)
      const settle = (shown: boolean) => {
        clearTimeout(timer)
        resolve(shown)
      }
      notification.on('show', () => settle(true))
      notification.on('failed', () => settle(false))
      notification.show()
    })
  }

  async openSettings() {
    if (!this.settingsUrl) throw new Error('Open your system’s notification settings to change this.')
    await this.options.openExternal(this.settingsUrl)
  }
}
