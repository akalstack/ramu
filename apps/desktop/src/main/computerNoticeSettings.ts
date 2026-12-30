import {
  computerNoticesFrom,
  computerNoticesFromHost,
  DEFAULT_COMPUTER_NOTICES,
  savedComputerNotices,
  type ComputerNotices,
} from '@ramu/shared/chat/computerNotices'
import { noticeSwitches, type NotificationPreferences } from '@ramu/shared/chat/noticeRouting'

/**
 * This computer's notification choices, kept with its other device settings. A computer that has none yet takes them
 * once from its own host's switches, which decided for the computer too before it had choices of its own.
 */
export class ComputerNoticeSettings {
  private taking: Promise<void> | null = null

  constructor(
    private readonly options: {
      saved(): string | undefined
      save(value: string): void
      hostNotifications(): Promise<Partial<NotificationPreferences> | undefined>
    },
  ) {}

  /** What is known now, for a notification that cannot wait. */
  current(): ComputerNotices {
    return computerNoticesFrom(this.options.saved()) ?? DEFAULT_COMPUTER_NOTICES
  }

  async read(): Promise<ComputerNotices> {
    if (!computerNoticesFrom(this.options.saved())) {
      this.taking ??= this.takeFromHost().finally(() => (this.taking = null))
      await this.taking
    }
    return this.current()
  }

  /** A host that does not answer leaves nothing saved, so the next read asks again. */
  private async takeFromHost() {
    const notifications = await this.options.hostNotifications().catch(() => undefined)
    if (!notifications || computerNoticesFrom(this.options.saved())) return
    this.options.save(savedComputerNotices(computerNoticesFromHost(noticeSwitches(notifications))))
  }
}
