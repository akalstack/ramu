import { z } from 'zod'
import { NO_PROJECT, type AgentSettings, type Routine, type RoutineInput } from '@ramu/shared/types'
import { routineProjectId, routineSchema } from './routines'

// Where a routine an agent makes or changes runs and where its result goes, which the person rarely says in words.

/**
 * A routine as `routine_create` and `routine_update` take it. Its repository has no default here: `.default().optional()`
 * still fills the default in, and a routine that named none would read as one that asked for no repository. Saved
 * routines keep it as `projectId`.
 */
export const routineToolInput = routineSchema
  .omit({ projectId: true, sourceTaskId: true, targetTaskId: true, answerTaskId: true })
  .extend({
    repositoryId: routineProjectId.optional(),
    inThisThread: z.boolean().optional(),
    replyHere: z
      .boolean()
      .optional()
      .describe(
        'Only in a chat app conversation. false keeps the results or the reminder in Ramu; left out, they come to this conversation.',
      ),
  })
type ToolInput = z.infer<typeof routineToolInput>
export type ToolRoutine = Omit<ToolInput, 'repositoryId'> & { projectId?: string }

/** The routine a tool call describes, with its repository under the name routines are saved with. */
export const routineOf = <T extends ToolInput>({ repositoryId, ...value }: T) => ({
  ...value,
  ...(repositoryId === undefined ? {} : { projectId: repositoryId }),
})

/** The thread whose agent makes or changes the routine. */
export interface ToolPlace {
  taskId: string
  projectId: string
  workspaceId: string | null
  settings: AgentSettings
  /** It is a conversation: a project, or a chat app conversation's own thread. */
  conversation: boolean
  /** It is a chat app conversation's own thread, whose turns are answered in that app. */
  chatApp: boolean
}

/** A message sent as written, with no thread and no model call. */
const messageOnly = (value: ToolRoutine) => !value.prompt && !value.once

/** A wait tells the thread that asked, as Schedule a message does, unless it only reads in threads of its own. */
const tellsHere = (value: ToolRoutine): boolean =>
  value.inThisThread ?? (value.once === true && !value.readOnly && value.replyHere !== false)

/** Asked for in a conversation, new work also comes back there, unless a repository or threads of its own were named. */
const sendsHere = (value: ToolRoutine, place: ToolPlace): boolean =>
  // A message has no thread to run in; in a chat app it is posted to the conversation instead.
  !(place.chatApp && messageOnly(value)) &&
  (tellsHere(value) ||
    (place.conversation &&
      value.inThisThread === undefined &&
      value.replyHere !== false &&
      !!value.prompt &&
      !value.readOnly &&
      !value.deliver &&
      (value.projectId === undefined || value.projectId === NO_PROJECT) &&
      !value.workspaceId))

const saved = ({ inThisThread: _here, replyHere: _reply, ...value }: ToolRoutine) => value

/** Each run is a message in this thread, from its own agent with its own settings. */
const here = (value: ToolRoutine, place: ToolPlace): RoutineInput => ({
  ...saved(value),
  projectId: place.projectId,
  workspaceId: place.workspaceId,
  settings: place.settings,
  sourceTaskId: place.taskId,
  targetTaskId: place.taskId,
})

/** The conversation its results are posted to, unless they go elsewhere or stay in Ramu. */
const answering = (value: ToolRoutine, taskId: string | null | undefined): Pick<RoutineInput, 'answerTaskId'> =>
  taskId && value.replyHere !== false && !value.deliver && (value.prompt || !value.once) ? { answerTaskId: taskId } : {}

/** A new routine, as the agent of `place` asked for it. */
export function createdRoutine(value: ToolRoutine, place: ToolPlace): RoutineInput {
  if (sendsHere(value, place)) return here(value, place)
  const ownProject = !value.projectId || value.projectId === place.projectId
  return {
    ...saved(value),
    projectId: value.projectId ?? place.projectId,
    workspaceId: value.workspaceId === undefined && ownProject ? place.workspaceId : value.workspaceId,
    sourceTaskId: place.taskId,
    ...answering(value, place.chatApp ? place.taskId : null),
  }
}

/** An update replaces the routine, but not where it runs or answers unless the replacement says so. */
export function updatedRoutine(
  value: ToolRoutine,
  old: Routine,
  place: ToolPlace,
  isChatApp: (taskId: string) => boolean,
): RoutineInput {
  const sourceTaskId = old.sourceTaskId ?? place.taskId
  const moves = value.projectId !== undefined && value.projectId !== old.projectId
  const kept =
    !!old.targetTaskId &&
    value.inThisThread === undefined &&
    value.replyHere !== false &&
    !moves &&
    !value.readOnly &&
    !value.deliver &&
    !!(value.prompt || value.once)
  if (kept)
    return {
      ...saved(value),
      projectId: old.projectId,
      workspaceId: old.workspaceId,
      sourceTaskId,
      targetTaskId: old.targetTaskId,
    }
  // Work that was never sent here stays where it is, unless this update names this conversation or drops its repository.
  if (sendsHere(value, place) && (tellsHere(value) || moves)) return { ...here(value, place), sourceTaskId }
  const before = old.answerTaskId ?? (old.targetTaskId && isChatApp(old.targetTaskId) ? old.targetTaskId : null)
  return {
    ...saved(value),
    projectId: value.projectId ?? old.projectId,
    workspaceId: value.workspaceId === undefined && !moves ? old.workspaceId : value.workspaceId,
    sourceTaskId,
    ...answering(value, before ?? (place.chatApp && value.replyHere ? place.taskId : null)),
  }
}
