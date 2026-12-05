import { z } from 'zod'
import { ADMINISTER_REFUSAL } from '@ramu/shared/devicePermissions'
import { CHANNEL_KINDS, CHANNEL_REACTIONS, type ChannelKind, type ChannelUpdate } from '@ramu/shared/types'
import type { ChannelService } from '../../connectors/channels/service'
import type { RegisterHandlers } from '../types'

const token = z.string().trim().min(8).max(4000).regex(/^\S+$/, 'Paste the token alone')
const entry = z.object({ id: z.string().trim().min(1).max(100), name: z.string().trim().min(1).max(200) })
const reactions = z.enum(CHANNEL_REACTIONS)
const update = z
  .object({
    reactions: reactions.optional(),
    limitUsd: z.number().min(0).max(1000).optional(),
    canAsk: z.array(entry).max(200).optional(),
    groups: z
      .array(entry.extend({ reactions: reactions.optional() }))
      .max(200)
      .optional(),
    owner: z.null().optional(),
  })
  .strict()

/** Chat apps linked to Ramu's chat. Who may talk there decides what runs, so only the host itself changes them. */
export const registerChannelHandlers: RegisterHandlers = (ctx) => {
  const service = (): ChannelService => {
    if (!ctx.channels) throw new Error('Update this host to link chat apps.')
    return ctx.channels
  }
  const administrator = () => ctx.host.canAdministerIntegrations?.() === true
  const admin = () => {
    if (!administrator()) throw new Error(ADMINISTER_REFUSAL)
    return service()
  }
  return {
    'channels.list': {
      args: z.tuple([]),
      run: () => ({ channels: service().list(), canAdminister: administrator() }),
    },
    'channels.add': {
      args: z.tuple([z.enum(CHANNEL_KINDS), token.optional(), token.optional()]),
      run: (kind: ChannelKind, botToken?: string, appToken?: string) => admin().add(kind, botToken, appToken),
    },
    'channels.update': {
      args: z.tuple([z.uuid(), update]),
      run: (id: string, change: ChannelUpdate) => admin().update(id, change),
    },
    'channels.remove': {
      args: z.tuple([z.uuid()]),
      run: async (id: string) => {
        await admin().remove(id)
        return { channels: service().list(), canAdminister: administrator() }
      },
    },
  }
}
