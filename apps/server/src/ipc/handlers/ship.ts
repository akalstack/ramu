import { z } from 'zod'
import { FINISH_LINES, type FinishLine, type ShipOptions } from '@ramu/shared/ship'
import { FULL_SUITE_PLACES, type FullSuitePlace } from '@ramu/shared/landing'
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
    'ship.setFullSuite': {
      args: z.tuple([id, z.enum(FULL_SUITE_PLACES).nullable()]),
      run: (projectId: string, place: FullSuitePlace | null) => {
        ship().setFullSuite(project(projectId), place)
        return ship().projectStatus(projectId)
      },
    },
  }
}
