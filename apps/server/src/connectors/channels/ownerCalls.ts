import { maskSensitive, OUTWARD_CONTENT_LIMIT } from '@ramu/shared/outwardActions'
import { plainValues } from '@ramu/shared/personTools'
import { redactSecrets } from '@ramu/shared/secrets'
import { clipText } from '@ramu/shared/text'
import type { UserRequests } from '../../agent/userRequests'
import type { McpConnectorService } from '../mcp/service'
import type { PersonCallRequest } from '../mcp/sessionTools'
import type { ChatBridge } from './chatBridge'
import type { ChannelService } from './service'

/** How long a call by someone who can ask waits for the owner. What they wanted is stale after that. */
export const OWNER_ANSWER_MS = 30 * 60_000

/**
 * Asks the owner about a call by someone who can ask: on a card in that person's thread, and in the owner's direct
 * messages. The call waits with the agent, so what comes of it is told in the answer to the message that wanted it.
 */
export async function askOwnerAboutCall(
  host: {
    requestPermission: UserRequests['requestPermission']
    askerSaid: ChatBridge['askerSaid']
    channels: Pick<ChannelService, 'allowToolFor' | 'askOwnerAboutCall' | 'callerName'>
  },
  call: PersonCallRequest,
  waitMs = OWNER_ANSWER_MS,
): Promise<boolean> {
  const { sessionId, chatApp, lasting } = call
  const said = host.askerSaid(sessionId)
  const asker = {
    name: host.channels.callerName(chatApp) ?? said?.name ?? '?',
    wrote: clipText(said?.wrote ?? '', 2000),
    server: call.serverName,
    tool: call.tool,
    values: clipText(maskSensitive(redactSecrets(plainValues(call.arguments))), OUTWARD_CONTENT_LIMIT),
  }
  // Apps that do not know `asker` show this.
  const detail = `${asker.name} wrote: ${asker.wrote}\n\n${asker.tool}\n${asker.values}`
  let told: ReturnType<ChannelService['askOwnerAboutCall']> | undefined
  try {
    return await host.requestPermission(sessionId, `${call.serverName}: ${call.tool}`, detail, call.signal, {
      asker,
      expiresMs: waitMs,
      ...(lasting ? { always: () => host.channels.allowToolFor(chatApp, call.connectionId, call.tool) } : {}),
      onCard: (requestId) => {
        told = host.channels.askOwnerAboutCall(chatApp, { asker, lasting, request: { sessionId, requestId } })
        told.catch((error: unknown) => console.error('Asking the owner in a chat app:', error))
      },
    })
  } catch (error) {
    if (error instanceof Error && /in time/.test(error.message))
      throw new Error(
        'The owner did not answer in time, so this did not run. Tell the person it ran out of time, and do not try it again.',
        { cause: error },
      )
    throw error
  } finally {
    void told?.then(
      (over) => over(),
      () => {},
    )
  }
}

/**
 * Servers that everyone in a chat app could use, from an earlier release or switched on by an older app, become
 * **Asks me first** for the people who may ask there now. People come first, so stopping halfway only repeats it.
 */
export function adoptSharedServers(mcp: McpConnectorService, channels: Pick<ChannelService, 'adoptSharedServer'>) {
  for (const { id, scope, split } of mcp.policy.snapshot().connections) {
    const shared = scope.channels?.filter((use) => use.others) ?? []
    if (!shared.length) continue
    // An identity's own account on a server never reached a chat app.
    if (!split)
      channels.adoptSharedServer(
        id,
        shared.map((use) => use.id),
      )
    const kept = scope.hostWide ? [] : scope.channels!.map((use) => ({ ...use, others: false }))
    mcp.setScope(id, {
      projectIds: scope.projectIds,
      hostWide: scope.hostWide,
      ...(kept.length ? { channels: kept } : {}),
    })
  }
}
