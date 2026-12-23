import { t as translate } from '../../../i18n'
import { errorText } from '../../../lib/errors'
import type { HostApi } from '../../../workspace/HostProvider'

/** Asks the host to move a running command to the background; a refusal comes back in the person's language. */
export async function moveToBackground(invoke: HostApi['invoke'], sessionId: string, toolUseId: string) {
  try {
    await invoke('agent.backgroundTool', sessionId, toolUseId)
  } catch (error) {
    // The host answers in English; its two refusals are in the catalog, and other words pass through.
    throw new Error(translate(errorText(error)), { cause: error })
  }
}
