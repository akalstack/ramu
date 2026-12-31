import { z } from 'zod'
import { CHAT_CONTEXT_MAX, type ChatContextItem } from '@ramu/shared/chat/chatContext'
import { CHAT_INSTRUCTIONS_MAX } from '@ramu/shared/chat/chatInstructions'
import type { PauseButton } from '@ramu/shared/chat/chatPause'
import { administerRefusal } from '@ramu/shared/devicePermissions'
import { administerBlockField } from '../administer'
import {
  CHANNEL_KINDS,
  CHANNEL_NOTIFICATIONS,
  CHANNEL_REACTIONS,
  type ChannelKind,
  type ChannelNotifications,
  type ChannelPersonUpdate,
  type ChannelUpdate,
} from '@ramu/shared/types'
import type { RepositoryReader } from '@ramu/shared/chatRepositories'
import type { PersonServerChange } from '@ramu/shared/personTools'
import { CALLED_MAX, NOTE_MAX, SAID_MAX } from '../../connectors/channels/people'
import type { ChannelService } from '../../connectors/channels/service'
import type { VoiceNotes } from '../../voice/voiceNotes'
import { conversationThreadKey } from '../../workspace/channelThreads'
import { id } from '../schemas'
import type { RegisterHandlers } from '../types'

const token = z.string().trim().min(8).max(4000).regex(/^\S+$/, 'Paste the token alone')
const entry = z.object({ id: z.string().trim().min(1).max(100), name: z.string().trim().min(1).max(200) })
const reactions = z.enum(CHANNEL_REACTIONS)
const notifications = z.enum(CHANNEL_NOTIFICATIONS)
const profileText = z.string().max(500)
const accountId = z.string().trim().min(1).max(100)
const personUpdate = z
  .object({
    called: z.string().max(CALLED_MAX).optional(),
    about: z.string().max(NOTE_MAX).optional(),
    tone: z.string().max(200).optional(),
    said: z.string().max(SAID_MAX).optional(),
    access: z.enum(['can-ask', 'use-tools', 'none']).optional(),
  })
  .strict()
const toolUse = z.enum(['ask', 'free'])
const serverChange = z
  .object({
    use: toolUse.nullable().optional(),
    careful: z.boolean().optional(),
    tool: z
      .object({ name: z.string().min(1).max(200), use: toolUse.nullable() })
      .strict()
      .optional(),
  })
  .strict()
const update = z
  .object({
    reactions: reactions.optional(),
    notifications: notifications.optional(),
    limitUsd: z.number().min(0).max(1000).optional(),
    canAsk: z.array(entry).max(200).optional(),
    groups: z
      .array(
        entry.extend({
          reactions: reactions.optional(),
          notifications: notifications.optional(),
          about: profileText.optional(),
          role: profileText.optional(),
          tone: profileText.optional(),
        }),
      )
      .max(200)
      .optional(),
    owner: z.null().optional(),
  })
  .strict()

/** Chat apps linked to this host. Who may talk there decides what runs, so only the host itself changes them. */
export const registerChannelHandlers: RegisterHandlers = (ctx) => {
  const service = (): ChannelService => {
    if (!ctx.channels) throw new Error('Update this host to link chat apps.')
    return ctx.channels
  }
  const administrator = () => ctx.host.canAdministerIntegrations?.() === true
  const admin = () => {
    if (!administrator()) throw new Error(administerRefusal(ctx.host.administerBlock?.()))
    return service()
  }
  const voiceNotes = (): VoiceNotes => {
    admin()
    if (!ctx.voiceNotes) throw new Error('Update this host to write down voice notes.')
    return ctx.voiceNotes
  }
  return {
    'channels.list': {
      args: z.tuple([]),
      run: () => ({
        channels: service().list(),
        canAdminister: administrator(),
        ...administerBlockField(ctx.host),
        inAppChat: true,
        issueProjects: true as const,
        ...(ctx.voiceNotes ? { voiceNotes: ctx.voiceNotes.status() } : {}),
      }),
    },
    // Any owner device may start a chat: it is a thread like any other, sending nothing outside.
    'chats.start': {
      args: z.tuple([]),
      run: async () => {
        if (!ctx.inAppChat) throw new Error('Update this host to use projects.')
        return { taskId: await ctx.inAppChat.start() }
      },
    },
    'chats.enable': {
      args: z.tuple([z.boolean()]),
      // Projects are always on. An older app can still ask to turn them off, which changes nothing.
      run: () => ({ inAppChat: true }),
    },
    'chats.clear': {
      args: z.tuple([id]),
      run: async (taskId: string) => {
        if (!ctx.threadClear) throw new Error('Update this host to clear projects’ conversations.')
        if (ctx.workspace.getAppState(conversationThreadKey(taskId), null) === null)
          throw new Error('Only a project can be cleared this way.')
        return { cleared: (await ctx.threadClear.clear(taskId)).cleared }
      },
    },
    'chats.instructions': {
      args: z.tuple([id]),
      run: (taskId: string) => {
        if (!ctx.chatInstructions) throw new Error('Update this host to use project instructions.')
        ctx.workspace.getTask(taskId)
        return ctx.chatInstructions.view(taskId)
      },
    },
    'chats.setInstructions': {
      args: z.tuple([id, z.string().max(CHAT_INSTRUCTIONS_MAX)]),
      run: (taskId: string, text: string) => {
        if (!ctx.chatInstructions) throw new Error('Update this host to use project instructions.')
        return ctx.chatInstructions.set(taskId, text, 'person')
      },
    },
    'chats.context': {
      args: z.tuple([id]),
      run: (taskId: string) => {
        if (!ctx.chatContext) throw new Error('Update this host to use project context.')
        ctx.workspace.getTask(taskId)
        return ctx.chatContext.view(taskId)
      },
    },
    'chats.setContext': {
      args: z.tuple([
        id,
        z
          .array(
            z.discriminatedUnion('kind', [
              z.object({ kind: z.literal('repository'), id }),
              z.object({ kind: z.literal('folder'), path: z.string().min(1).max(4096) }),
            ]),
          )
          .max(CHAT_CONTEXT_MAX),
      ]),
      run: (taskId: string, items: ChatContextItem[]) => {
        if (!ctx.chatContext) throw new Error('Update this host to use project context.')
        return ctx.chatContext.set(taskId, items, (path) => ctx.hostFolders.inspect(path))
      },
    },
    'chats.pause': {
      args: z.tuple([id]),
      run: (taskId: string) => {
        if (!ctx.chatPause) throw new Error('Update this host to pause projects.')
        return ctx.chatPause.pauseChat(taskId, { device: ctx.host.callerName?.() })
      },
    },
    'chats.pauseFrom': {
      args: z.tuple([id, z.enum(['menu', 'threads'])]),
      run: (taskId: string, button: PauseButton) => {
        if (!ctx.chatPause) throw new Error('Update this host to pause projects.')
        return ctx.chatPause.pauseChat(taskId, { device: ctx.host.callerName?.(), button })
      },
    },
    'chats.resume': {
      args: z.tuple([id]),
      run: (taskId: string) => {
        if (!ctx.chatPause) throw new Error('Update this host to pause projects.')
        return ctx.chatPause.resume(taskId)
      },
    },
    'chats.pauseState': {
      args: z.tuple([id]),
      run: (taskId: string) => {
        if (!ctx.chatPause) throw new Error('Update this host to pause projects.')
        return ctx.chatPause.state(taskId)
      },
    },
    'channels.chatTargets': {
      args: z.tuple([]),
      run: () => ctx.channels?.chatTargets() ?? [],
    },
    'channels.add': {
      args: z.tuple([z.enum(CHANNEL_KINDS), token.optional(), token.optional()]),
      run: (kind: ChannelKind, botToken?: string, appToken?: string) => admin().add(kind, botToken, appToken),
    },
    'channels.setToken': {
      args: z.tuple([z.uuid(), token.or(z.literal('')).optional(), token.or(z.literal('')).optional()]),
      run: (id: string, botToken?: string, appToken?: string) => admin().setToken(id, botToken, appToken),
    },
    // Neither changes who may talk or what runs: one connects again, the other writes to the owner alone.
    'channels.retry': {
      args: z.tuple([z.uuid()]),
      run: (id: string) => service().retry(id),
    },
    'channels.test': {
      args: z.tuple([z.uuid()]),
      run: async (id: string) => {
        await service().test(id)
        return { sent: true as const }
      },
    },
    'channels.openAnswer': { args: z.tuple([z.uuid()]), run: (session: string) => service().openAnswer(session) },
    'channels.leaveUnanswered': {
      args: z.tuple([z.uuid()]),
      run: (session: string) => service().leaveUnanswered(session),
    },
    'channels.update': {
      args: z.tuple([z.uuid(), update]),
      run: (id: string, change: ChannelUpdate) => admin().update(id, change),
    },
    // Any owner device may change how loud a chat app is: it changes nothing about who may talk or what runs.
    'channels.notifications': {
      args: z.tuple([z.uuid(), notifications]),
      run: (id: string, value: ChannelNotifications) => service().update(id, { notifications: value }),
    },
    // People hold the owner's private notes, so only the host itself reads or changes them.
    'channels.people': {
      args: z.tuple([]),
      run: () => (administrator() ? service().peopleList() : { people: [], learned: [] }),
    },
    'channels.person.update': {
      args: z.tuple([z.uuid(), personUpdate]),
      run: (id: string, update: ChannelPersonUpdate) => admin().updatePerson(id, update),
    },
    /** The MCP servers a person can be given, with the tools that are on. */
    'channels.voiceNotes': {
      args: z.tuple([z.object({ on: z.boolean().optional(), language: z.string().max(10).optional() }).strict()]),
      run: (change: { on?: boolean; language?: string }) => voiceNotes().set(change),
    },
    'channels.voiceNotes.remove': {
      args: z.tuple([]),
      run: () => voiceNotes().remove(),
    },
    'channels.person.servers': {
      args: z.tuple([]),
      run: () => (administrator() ? (ctx.personServers?.() ?? []) : []),
    },
    'channels.person.server': {
      args: z.tuple([z.uuid(), id, serverChange]),
      run: (personId: string, serverId: string, change: PersonServerChange) => {
        if (change.use && !ctx.personServers?.().some((server) => server.id === serverId))
          throw new Error('That server can’t be used in chat apps on this host.')
        return admin().changePersonServer(personId, serverId, change)
      },
    },
    'channels.repository': {
      args: z.tuple([
        z.union([
          z.object({ person: z.uuid() }).strict(),
          z.object({ channel: z.uuid(), group: z.string().min(1).max(100) }).strict(),
        ]),
        id,
        z.boolean(),
      ]),
      run: (reader: RepositoryReader, repositoryId: string, on: boolean) =>
        admin().changeRepository(reader, repositoryId, on),
    },
    'channels.person.add': {
      args: z.tuple([z.uuid(), accountId, z.string().trim().max(200)]),
      run: (channelId: string, id: string, name: string) => admin().addPerson(channelId, id, name),
    },
    'channels.person.link': {
      args: z.tuple([z.uuid(), z.uuid()]),
      run: (intoId: string, fromId: string) => admin().linkPeople(intoId, fromId),
    },
    'channels.person.unlink': {
      args: z.tuple([z.uuid(), z.uuid(), accountId]),
      run: (personId: string, channelId: string, id: string) => admin().unlinkAccount(personId, channelId, id),
    },
    'channels.person.remove': {
      args: z.tuple([z.uuid()]),
      run: (id: string) => admin().removePerson(id),
    },
    'channels.learned.undo': {
      args: z.tuple([z.uuid()]),
      run: (id: string) => admin().undoLearned(id),
    },
    'channels.remove': {
      args: z.tuple([z.uuid()]),
      run: async (id: string) => {
        await admin().remove(id)
        return { channels: service().list(), canAdminister: administrator(), ...administerBlockField(ctx.host) }
      },
    },
  }
}
