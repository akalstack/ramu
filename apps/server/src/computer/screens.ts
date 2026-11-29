import { isTestDevice, testDeviceScreen, threadOfScreen } from '@ramu/shared/computerStatus'
import type { ComputerService } from './service'
import type { ComputerSession } from './session'

/**
 * A thread's two screens: the computer it was granted and its own test device. Each has its own service, so control,
 * refusals, screenshots and stops on one never touch the other. Clients name a device's screen `test-device:<thread>`;
 * a bare thread id is its computer, or its device while it has no computer, which is how released clients reach it.
 */
export class ThreadScreens {
  constructor(
    readonly computer: ComputerService,
    readonly devices: ComputerService,
  ) {}

  /** The service and exact name of the screen a client asked for, whether or not it has a session. */
  find(screen: string): { service: ComputerService; threadId: string; screen: string } {
    const threadId = threadOfScreen(screen)
    const device = isTestDevice(screen) || (!this.computer.session(threadId) && !!this.devices.session(threadId))
    return device
      ? { service: this.devices, threadId, screen: testDeviceScreen(threadId) }
      : { service: this.computer, threadId, screen: threadId }
  }

  session(screen: string): ComputerSession | undefined {
    const { service, threadId } = this.find(screen)
    return service.session(threadId)
  }

  /** Only the screen named, never the other one: a video that started on a computer must not carry on as a device. */
  exact(screen: string): ComputerSession | undefined {
    return (isTestDevice(screen) ? this.devices : this.computer).session(threadOfScreen(screen))
  }

  endRun(threadId: string, runId: string) {
    this.computer.endRun(threadId, runId)
    this.devices.endRun(threadId, runId)
  }
}
