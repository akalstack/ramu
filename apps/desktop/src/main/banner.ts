import { app, Notification } from 'electron'
import type { ComputerNotices } from '@ramu/shared/chat/computerNotices'

/** Makes a system notification with the person's choices for this computer; the caller shows it. `silent` plays no sound. */
export type CreateBanner = (
  content: { title: string; body: string; silent?: boolean },
  needsPerson?: boolean,
) => Notification

/**
 * Every system notification Ramu sends on this computer is made here, so each one follows the sound choice, and the Dock
 * bounces once for one that needs the person when they asked for it.
 */
export const createBanners =
  (notices: () => ComputerNotices): CreateBanner =>
  (content, needsPerson = false) => {
    const { sound, bounceDock } = notices()
    // `app.dock` exists only on macOS, where a bounce does nothing while Ramu is in front.
    if (needsPerson && bounceDock) app.dock?.bounce('informational')
    return new Notification({ ...content, silent: !sound || content.silent === true })
  }
