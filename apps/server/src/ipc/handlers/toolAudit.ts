import { z } from 'zod'
import { resolveWorkModel, upkeepChoice, withWorkModel } from '@ramu/shared/providers/workModel'
import { DEFAULT_AGENT_SETTINGS, type ModelPreferences, type SkillInstallPreview } from '@ramu/shared/types'
import {
  AUDIT_CATEGORIES,
  auditBudget,
  auditPrompt,
  cleanupPrompt,
  readCleanup,
  readToolAudit,
  type ToolAudit,
  type ToolAuditFile,
  type ToolAuditKind,
} from '@ramu/shared/toolAudit'
import { need } from '../helpers'
import { id } from '../schemas'
import type { RegisterHandlers } from '../types'

const target = z.union([
  z.object({ kind: z.literal('skill'), stageId: id }),
  z.object({ kind: z.literal('skill'), skillId: id }),
  z.object({ kind: z.literal('plugin'), stageId: id }),
  z.object({ kind: z.literal('plugin'), connectorId: id }),
  z.object({
    kind: z.literal('mcp'),
    connectionId: z.string().min(1).max(200),
    /** The tools the server listed when it was last checked; their descriptions are what agents read. */
    tools: z
      .array(z.object({ name: z.string().min(1).max(200), description: z.string().max(4000).optional() }))
      .max(300)
      .optional(),
  }),
])
export type ToolAuditTarget = z.infer<typeof target>

const finding = z.object({
  severity: z.enum(['high', 'medium', 'low']),
  category: z.enum(AUDIT_CATEGORIES).optional(),
  where: z.string().max(200),
  issue: z.string().min(1).max(600),
})

/**
 * A safety read of a skill, connector or MCP server by the host's maintenance model, before or after it is installed. The
 * model runs isolated in an empty folder with every tool request refused, so what it reads cannot act through it.
 */
export const registerToolAuditHandlers: RegisterHandlers = ({
  workspace,
  agents,
  storedPreferences,
  externalSkills,
  connectors,
  getMcpConnector,
}) => {
  const settings = () =>
    withWorkModel(
      DEFAULT_AGENT_SETTINGS,
      resolveWorkModel(upkeepChoice(storedPreferences().intelligence), {
        models: workspace.getAppState<ModelPreferences | null>('model-preferences', null),
      }),
    )
  const material = (input: ToolAuditTarget): { kind: ToolAuditKind; name: string; files: ToolAuditFile[] } => {
    if (input.kind === 'skill')
      return {
        kind: 'skill',
        ...need(externalSkills).auditFiles(
          'stageId' in input ? { stageId: input.stageId } : { skillId: input.skillId },
        ),
      }
    if (input.kind === 'plugin') {
      if (!connectors) throw new Error('Update this host for connectors')
      return {
        kind: 'plugin',
        ...connectors.auditFiles('stageId' in input ? { stageId: input.stageId } : { connectorId: input.connectorId }),
      }
    }
    if (!getMcpConnector) throw new Error('Update this host for MCP servers')
    const connection = getMcpConnector()
      .policy.snapshot()
      .connections.find((entry) => entry.id === input.connectionId)
    if (!connection) throw new Error('That MCP server is no longer here.')
    const { transport } = connection
    return {
      kind: 'mcp',
      name: connection.name,
      files: [
        {
          path: transport.type === 'http' ? 'Address' : 'Command',
          text:
            transport.type === 'http'
              ? transport.url
              : [`${[transport.command, ...transport.args].join(' ')}`, `Runs in ${transport.cwd}`].join('\n'),
        },
        ...(input.tools ?? []).map((tool) => ({ path: `Tool ${tool.name}`, text: tool.description ?? '' })),
      ],
    }
  }
  return {
    'tools.audit': {
      args: z.tuple([target]),
      run: async (input: ToolAuditTarget): Promise<ToolAudit> => {
        const { kind, name, files } = material(input)
        const { files: kept, skipped } = auditBudget(files)
        const reply = await agents.analyze(auditPrompt(kind, name, kept), settings(), 20_000, {
          timeoutMs: 120_000,
          defer: false,
          purpose: 'tool-review',
        })
        return readToolAudit(reply.message, reply.model, skipped)
      },
    },
    'tools.clean': {
      args: z.tuple([z.object({ kind: z.literal('skill'), stageId: id }), z.array(finding).min(1).max(20)]),
      run: async (
        input: { kind: 'skill'; stageId: string },
        findings: z.infer<typeof finding>[],
      ): Promise<{ preview: SkillInstallPreview; model: string }> => {
        const skills = need(externalSkills)
        const { name, files } = skills.auditFiles({ stageId: input.stageId })
        const { files: kept, skipped } = auditBudget(files)
        // A file the model never saw could still hold what it was asked to remove, so a part-read skill is not cleaned.
        const whole = new Map(files.map((file) => [file.path, file.text]))
        if (skipped.length || kept.some((file) => file.text !== whole.get(file.path)))
          throw new Error(
            'This skill is too long for AI to clean. Install it as it is, or edit a copy after installing.',
          )
        const { prompt, fence } = cleanupPrompt(name, kept, findings)
        const reply = await agents.analyze(prompt, settings(), 400_000, {
          timeoutMs: 300_000,
          defer: false,
          purpose: 'tool-review',
        })
        const cleanup = readCleanup(
          reply.message,
          fence,
          files.map((file) => file.path),
        )
        return { preview: skills.restage(input.stageId, cleanup), model: reply.model }
      },
    },
  }
}
