import { z } from 'zod'
import { FINISH_LINES, type FinishLine, type ShipOptions } from '@ramu/shared/ship'
import { FULL_SUITE_PLACES, type FullSuitePlace } from '@ramu/shared/landing'
import type { InsightWindow } from '@ramu/shared/deliveryInsights'
import { projectSettingEditSchema, type ProjectSettingEdit } from '@ramu/shared/projectConfigEdit'
import { id } from '../schemas'
import type { RegisterHandlers } from '../types'

const shipOptionsInput = z
  .object({
    autoShip: z.boolean(),
    sendReplies: z.boolean(),
    autoMerge: z.boolean(),
    push: z.boolean(),
    autoDeploy: z.boolean(),
    archive: z.boolean(),
  })
  .partial()
  .strict()

/** A project's finish line for Ship, kept on the host; the repository's committed `ramu.json` can only lower it. */
export const registerShipHandlers: RegisterHandlers = (ctx) => {
  const ship = () => {
    if (!ctx.ship) throw new Error('Update this host to ship.')
    return ctx.ship
  }
  const project = (projectId: string) => {
    if (!ctx.workspace.listProjects().some((entry) => entry.id === projectId))
      throw new Error('That project is not on this host.')
    return projectId
  }
  return {
    'ship.activity': {
      args: z.tuple([]),
      run: () => ship().activity(),
    },
    'ship.undo': {
      args: z.tuple([z.string().uuid()]),
      run: (activityId: string) => ship().undo(activityId),
    },
    'ship.project': {
      args: z.tuple([id]),
      run: (projectId: string) => ship().projectStatus(project(projectId)),
    },
    'ship.setFinishLine': {
      args: z.tuple([id, z.enum(FINISH_LINES).nullable()]),
      run: (projectId: string, finishLine: FinishLine | null) => {
        ship().setProjectFinishLine(project(projectId), finishLine)
        return ship().projectStatus(projectId)
      },
    },
    'ship.setOptions': {
      args: z.tuple([id, shipOptionsInput]),
      run: (projectId: string, options: Partial<ShipOptions>) => {
        ship().setProjectOptions(project(projectId), options)
        // Live cards show whether production deploys run without asking.
        ctx.liveCards?.forget()
        return ship().projectStatus(projectId)
      },
    },
    'ship.setDelivery': {
      args: z.tuple([
        id,
        z
          .object({ finishLine: z.enum(FINISH_LINES), options: shipOptionsInput })
          .strict()
          .nullable(),
      ]),
      run: (projectId: string, delivery: { finishLine: FinishLine; options: Partial<ShipOptions> } | null) => {
        ship().setDelivery(project(projectId), delivery)
        return ship().projectStatus(projectId)
      },
    },
    'ship.previewProjectEdit': {
      args: z.tuple([id, id, projectSettingEditSchema]),
      run: (projectId: string, repoId: string, edit: ProjectSettingEdit) =>
        ship().previewProjectEdit(project(projectId), repoId, edit),
    },
    'ship.applyProjectEdit': {
      args: z.tuple([id, id, projectSettingEditSchema, z.string().max(262_144).nullable()]),
      run: (projectId: string, repoId: string, edit: ProjectSettingEdit, before: string | null) =>
        ship().applyProjectEdit(project(projectId), repoId, edit, before),
    },
    'ship.setFullSuite': {
      args: z.tuple([id, z.enum(FULL_SUITE_PLACES).nullable()]),
      run: (projectId: string, place: FullSuitePlace | null) => {
        ship().setFullSuite(project(projectId), place)
        return ship().projectStatus(projectId)
      },
    },
    'ship.setPreLandReview': {
      args: z.tuple([id, z.boolean()]),
      run: (projectId: string, on: boolean) => {
        ship().setPreLandReview(project(projectId), on)
        return ship().projectStatus(projectId)
      },
    },
    'ship.previewLanding': {
      args: z.tuple([z.union([z.object({ threadId: id }).strict(), z.object({ repoId: id }).strict()])]),
      run: (target: { threadId: string } | { repoId: string }) => {
        if ('repoId' in target) {
          ctx.workspace.getRepository(target.repoId)
          return ship().previewLanding({ repoId: target.repoId })
        }
        ctx.workspace.getTask(target.threadId)
        return ship().previewLanding({ taskId: target.threadId })
      },
    },
    'ship.insights': {
      args: z.tuple([id, z.union([z.literal(7), z.literal(30)])]),
      run: (repoId: string, days: InsightWindow) => {
        ctx.workspace.getRepository(repoId)
        return ship().deliveryInsights(repoId, days)
      },
    },
  }
}
