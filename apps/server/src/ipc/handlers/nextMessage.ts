import { z } from 'zod'
import { nearestEffort } from '@ramu/shared/providers/routing'
import { lightWorkModel, resolveWorkModel, threadWorkModel, withWorkModel } from '@ramu/shared/providers/workModel'
import type { AppPreferences, ModelPreferences } from '@ramu/shared/types'
import {
  NEXT_MESSAGE_KINDS,
  nextMessagePoint,
  nextMessagePrompt,
  parseNextMessages,
  stillRunning,
  type NextMessageFacts,
} from '@ramu/shared/chat/nextMessage'
import { status as gitStatus } from '../../workspace/git'
import { id } from '../schemas'
import type { RegisterHandlers } from '../types'

/** How much of the conversation's end a suggestion reads: the last exchange or two, about 2,000 tokens. */
const SUGGESTION_CONTEXT = 8_000

/**
 * A predicted next message for a thread whose turn just ended. It is made when a device asks, so only threads someone
 * has open spend a request, and once per turn: every device that asks gets the same answer.
 */
export const registerNextMessageHandlers: RegisterHandlers = ({ workspace, agents }) => {
  const made = new Map<string, { at: number; answer: Promise<string[]> }>()

  const facts = async (sessionId: string, cwd: string): Promise<NextMessageFacts> => {
    const goal = agents.getGoal(sessionId)
    const changed = await gitStatus(cwd).then(
      (status) => status.entries.length,
      () => 0,
    )
    const running = stillRunning(agents.eventsOfKinds(sessionId, ['agent']))
    return {
      ...(goal && goal.status !== 'completed' && !goal.closed ? { goal: goal.objective.slice(0, 500) } : {}),
      ...(changed ? { uncommittedFiles: changed } : {}),
      ...(running.length ? { stillRunning: running } : {}),
    }
  }

  const predict = async (sessionId: string): Promise<string[]> => {
    const session = agents.get(sessionId)
    const known = await facts(sessionId, session.cwd)
    try {
      // The end of the visible conversation on the maintenance model at its lightest effort: a few thousand tokens per
      // turn. A fork of the thread's own session re-read the whole conversation each turn, since its tools and
      // instructions differ from the thread's and so miss the thread's prompt cache. With no maintenance model chosen,
      // a light model of the thread's provider: on the thread's own model most suggestions ran on Opus. Choosing Same as
      // thread still keeps the thread's model.
      const preferences = workspace.getAppState<Partial<AppPreferences>>('app-preferences', {})
      const catalogs = await agents.catalog()
      const offered = (provider: string) =>
        catalogs.filter((catalog) => catalog.provider === provider).flatMap((catalog) => catalog.models)
      const choice = preferences.intelligence?.maintenanceModel ?? null
      const settings = withWorkModel(
        session.settings,
        choice === null
          ? (lightWorkModel(session.settings, offered(session.settings.provider)) ?? threadWorkModel(session.settings))
          : resolveWorkModel(choice, {
              thread: session.settings,
              models: workspace.getAppState<ModelPreferences | null>('model-preferences', null),
            }),
      )
      const model = offered(settings.provider).find((entry) => entry.id === settings.model)
      const reply = await agents.analyze(
        nextMessagePrompt(known, (await agents.asideContext(sessionId)).slice(-SUGGESTION_CONTEXT)),
        model ? { ...settings, effort: nearestEffort('low', model) } : settings,
        2000,
        { timeoutMs: 20_000, defer: false, purpose: 'suggestion' },
      )
      return parseNextMessages(reply.message)
    } catch {
      // A suggestion is a convenience: a failed or refused request shows nothing rather than an error.
      return []
    }
  }

  return {
    'agent.nextMessages': {
      args: z.tuple([id]),
      run: async (sessionId: string): Promise<string[]> => {
        const session = agents.get(sessionId)
        const preferences = workspace.getAppState<Partial<AppPreferences>>('app-preferences', {})
        if (preferences.suggestNextMessage !== true || session.parentId) return []
        const point = nextMessagePoint(agents.eventsOfKinds(sessionId, NEXT_MESSAGE_KINDS), session.state)
        if (!point) {
          made.delete(sessionId)
          return []
        }
        const existing = made.get(sessionId)
        if (existing?.at === point.at) return existing.answer
        const answer = predict(sessionId)
        made.set(sessionId, { at: point.at, answer })
        const suggestions = await answer
        // The person may have sent something while it was being made; an answer for an older point is dropped.
        return nextMessagePoint(agents.eventsOfKinds(sessionId, NEXT_MESSAGE_KINDS), agents.get(sessionId).state)
          ?.at === point.at
          ? suggestions
          : []
      },
    },
  }
}
