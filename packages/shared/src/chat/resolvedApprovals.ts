import { COMMAND_TOOLS, FILE_TOOLS } from '@ramu/shared/approvalCard'
import { toolKind } from '@ramu/shared/chat/agentTools'
import type { OutwardAction } from '../outwardActions'
import type { AgentEvent, ApprovalBrief } from '../types'

export type PermissionRequestEvent = Extract<AgentEvent, { kind: 'permission-request' }>
export type ToolUseEvent = Extract<AgentEvent, { kind: 'tool-use' }>

export interface RequestResolution {
  outcome: string
  pattern?: string
  savedApprovalId?: string
}

export type ApprovalOutcomeState = 'allowed' | 'denied' | 'cancelled' | 'expired'
export type SavedApprovalScope = 'project' | 'user' | 'destination'

export interface ApprovalOutcomeInfo {
  state: ApprovalOutcomeState
  savedScope: SavedApprovalScope | null
  /** Short English catalog key for the collapsed row (e.g. 'Allowed', 'Allowed for this repository', 'Denied'). */
  label: string
  /** Explicit English catalog key for the expanded detail view (e.g. 'Allowed once', 'Allowed for this repository'). */
  detailLabel: string
  /** Short mark label for folded tool rows ('Allowed' | 'Denied' | 'Cancelled' | 'Expired'). */
  markLabel: 'Allowed' | 'Denied' | 'Cancelled' | 'Expired'
  /** Saved command pattern when one was recorded at resolution time. */
  pattern?: string
}

/** Input shape accepted by `resolvedApprovalDetail`, usable from both raw events and mobile transcript items. */
export interface ResolvedApprovalInput {
  toolName?: string
  title?: string
  detail?: string
  approvalCommand?: string
  brief?: ApprovalBrief
  approvalFullAccess?: { reason?: string }
  approvalReviewRule?: string
  outward?: OutwardAction
  cwd?: string
}

export interface ResolvedApprovalDetail {
  toolName: string
  /** Full unclipped command, file path or request input, shown monospaced and copyable. */
  target: string | null
  targetKind: 'command' | 'path' | 'input' | null
  /** Why the provider or Ramu's policy asked (decisionReason, summary/description). */
  reasons: string[]
  fullAccess?: { reason?: string }
  reviewRule?: string
  /** Extra full details beyond target and reasons (such as a thread prompt or edit preview). */
  extraDetails: { kind: 'markdown' | 'code'; text: string } | null
  cwd?: string
  outcome: ApprovalOutcomeInfo
}

export interface MatchedApproval {
  event: PermissionRequestEvent
  outcome: string
  pattern?: string
  savedApprovalId?: string
}

export interface MatchedApprovals {
  /** Resolved approvals folded onto a tool call, keyed by `toolUseId`. */
  byToolUseId: Map<string, MatchedApproval>
  /** Exact `permission-request` events that folded into a tool call and should not render standalone. */
  folded: Set<PermissionRequestEvent>
}

/**
 * How each permission, question or elicitation request was settled, including any saved command pattern.
 * Mirrors `requestOutcomes`: native providers may reuse a permission id after restarting their process.
 */
export function requestResolutions(events: readonly AgentEvent[]): Map<string, RequestResolution> {
  const resolutions = new Map<string, RequestResolution>()
  for (const event of events) {
    if (event.kind === 'permission-request') resolutions.delete(event.requestId)
    else if (event.kind === 'request-resolved')
      resolutions.set(event.requestId, {
        outcome: event.outcome,
        ...(event.pattern ? { pattern: event.pattern } : {}),
        ...(event.savedApprovalId ? { savedApprovalId: event.savedApprovalId } : {}),
      })
  }
  return resolutions
}

/** Classifies a resolved approval outcome into display labels and saved-rule scope. */
export function approvalOutcome(outcome: string | undefined, pattern?: string): ApprovalOutcomeInfo {
  const extra = pattern ? { pattern } : {}
  if (outcome && (outcome.startsWith('allowed') || outcome === 'approved' || outcome === 'allow')) {
    if (outcome === 'allowed-project')
      return {
        state: 'allowed',
        savedScope: 'project',
        label: 'Allowed for this repository',
        detailLabel: 'Allowed for this repository',
        markLabel: 'Allowed',
        ...extra,
      }
    if (outcome === 'allowed-user')
      return {
        state: 'allowed',
        savedScope: 'user',
        label: 'Allowed for this user',
        detailLabel: 'Allowed for this user',
        markLabel: 'Allowed',
        ...extra,
      }
    if (outcome === 'allowed-destination')
      return {
        state: 'allowed',
        savedScope: 'destination',
        label: 'Allowed for this destination',
        detailLabel: 'Allowed for this destination',
        markLabel: 'Allowed',
        ...extra,
      }
    if (outcome === 'allowed-auto')
      return {
        state: 'allowed',
        savedScope: null,
        label: 'Allowed by Auto',
        detailLabel: 'Allowed by Auto',
        markLabel: 'Allowed',
        ...extra,
      }
    if (outcome === 'allowed-thread')
      return {
        state: 'allowed',
        savedScope: null,
        label: 'Allowed in this thread',
        detailLabel: 'Allowed in this thread',
        markLabel: 'Allowed',
        ...extra,
      }
    if (outcome.endsWith('-forgotten'))
      return {
        state: 'allowed',
        savedScope: null,
        label: 'Allowed',
        detailLabel: 'Allowed',
        markLabel: 'Allowed',
      }
    return {
      state: 'allowed',
      savedScope: null,
      label: 'Allowed',
      detailLabel: 'Allowed once',
      markLabel: 'Allowed',
      ...extra,
    }
  }
  if (outcome === 'denied')
    return { state: 'denied', savedScope: null, label: 'Denied', detailLabel: 'Denied', markLabel: 'Denied' }
  if (outcome === 'cancelled')
    return {
      state: 'cancelled',
      savedScope: null,
      label: 'Cancelled',
      detailLabel: 'Cancelled',
      markLabel: 'Cancelled',
    }
  return { state: 'expired', savedScope: null, label: 'Expired', detailLabel: 'Expired', markLabel: 'Expired' }
}

const READ_PATH_TOOLS = new Set([
  'Read',
  'read',
  'read_file',
  'readfile',
  'view_file',
  'viewfile',
  'open_file',
  'Grep',
  'grep',
  'Glob',
  'glob',
  'LS',
  'ls',
  'list_dir',
])

const COMMAND_JSON_KEYS = ['command', 'CommandLine', 'cmd']
const PATH_JSON_KEYS = ['file_path', 'absolute_path', 'path', 'notebook_path', 'dir_path']
const OTHER_INPUT_JSON_KEYS = ['url', 'query', 'pattern']

const looksLikePath = (value: string) => /^([/~]|[A-Za-z]:[\\/])/.test(value) && !value.includes('\n')

function parseJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim()
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null
  try {
    const parsed: unknown = JSON.parse(trimmed)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function firstStringField(record: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return null
}

/** Strips an exact or truncated copy of `shown` from `detail` so the leftover text holds only the reason. */
function stripShownFromDetail(detail: string, shown: string | null): string {
  const trimmed = detail.trim()
  if (!trimmed || !shown) return trimmed
  if (trimmed === shown) return ''
  if (trimmed.includes(shown)) return trimmed.replace(shown, '').trim()
  // `summarizeInput` truncates long commands/paths with an ellipsis; drop any line that is just a truncated prefix of `shown`.
  const normalizedShown = shown.trim()
  const lines = trimmed.split('\n').filter((line) => {
    const candidate = line.trim()
    if (!candidate) return false
    const stripped = candidate.endsWith('…')
      ? candidate.slice(0, -1).trimEnd()
      : candidate.endsWith('...')
        ? candidate.slice(0, -3).trimEnd()
        : null
    return !(stripped && stripped.length >= 24 && normalizedShown.startsWith(stripped))
  })
  return lines.join('\n').trim()
}

/**
 * Extracts the full unclipped target (command, path, or input), the reason(s) it asked, and the outcome for a resolved
 * approval. Works for both full `permission-request` events and older/cached mobile items.
 */
export function resolvedApprovalDetail(
  request: ResolvedApprovalInput,
  outcome: string | undefined,
  pattern?: string,
): ResolvedApprovalDetail {
  const brief = request.brief
  const toolName = request.toolName?.trim() ?? ''
  const rawDetail = request.detail?.trim() ?? ''
  let target: string | null = null
  let targetKind: ResolvedApprovalDetail['targetKind'] = null
  let leftoverDetail = rawDetail

  const explicitCommand = brief?.command?.trim() || request.approvalCommand?.trim() || null
  const explicitPath = brief?.file?.path?.trim() || null

  if (explicitCommand) {
    target = explicitCommand
    targetKind = 'command'
    leftoverDetail = stripShownFromDetail(rawDetail, explicitCommand)
  } else if (explicitPath) {
    target = explicitPath
    targetKind = 'path'
    leftoverDetail = stripShownFromDetail(rawDetail, explicitPath)
  } else if (rawDetail) {
    const json = parseJsonObject(rawDetail)
    if (json) {
      const cmd = firstStringField(json, COMMAND_JSON_KEYS)
      const path = firstStringField(json, PATH_JSON_KEYS)
      if (cmd) {
        target = cmd
        targetKind = 'command'
        leftoverDetail =
          typeof json.description === 'string' && json.description.trim() !== cmd ? json.description.trim() : ''
      } else if (path) {
        target = path
        targetKind = 'path'
        leftoverDetail =
          typeof json.description === 'string' && json.description.trim() !== path ? json.description.trim() : ''
      } else {
        target = rawDetail
        targetKind = 'input'
        leftoverDetail = ''
      }
    } else {
      const lines = rawDetail
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
      const lastLine = lines.at(-1) ?? ''
      const firstLine = lines[0] ?? ''
      if (lines.length > 1 && looksLikePath(lastLine)) {
        target = lastLine
        targetKind = 'path'
        leftoverDetail = lines.slice(0, -1).join('\n').trim()
      } else if (lines.length > 1 && looksLikePath(firstLine)) {
        target = firstLine
        targetKind = 'path'
        leftoverDetail = lines.slice(1).join('\n').trim()
      } else if (COMMAND_TOOLS.has(toolName)) {
        target = rawDetail
        targetKind = 'command'
        leftoverDetail = ''
      } else if (FILE_TOOLS.has(toolName) || READ_PATH_TOOLS.has(toolName) || looksLikePath(rawDetail)) {
        target = rawDetail
        targetKind = 'path'
        leftoverDetail = ''
      } else {
        target = rawDetail
        targetKind = 'input'
        leftoverDetail = ''
      }
    }
  }

  const reasons: string[] = []
  const addReason = (text: string | undefined | null) => {
    const clean = text?.trim()
    if (!clean) return
    if (target && clean === target) return
    if (reasons.includes(clean)) return
    reasons.push(clean)
  }
  addReason(leftoverDetail)
  addReason(brief?.summary)

  const extraDetails =
    brief?.details?.trim() && brief.details.trim() !== target && !reasons.includes(brief.details.trim())
      ? { kind: brief.detailsAs ?? ('markdown' as const), text: brief.details.trim() }
      : null

  return {
    toolName,
    target,
    targetKind,
    reasons,
    ...(request.approvalFullAccess ? { fullAccess: request.approvalFullAccess } : {}),
    ...(request.approvalReviewRule ? { reviewRule: request.approvalReviewRule } : {}),
    extraDetails,
    ...(request.cwd ? { cwd: request.cwd } : {}),
    outcome: approvalOutcome(outcome, pattern),
  }
}

/** Events that separate distinct turns/work segments and must never be crossed when matching by adjacency. */
export const SEGMENT_BREAK = new Set<AgentEvent['kind']>([
  'user',
  'text',
  'content',
  'result',
  'error',
  'plan',
  'question',
  'elicitation',
  'secret-request',
  'compaction',
  'recovery',
  'earlier-work',
])

const GENERIC_EDIT_NAMES = new Set(['edit', 'patch', 'apply_patch', 'applypatch', 'filechange'])

function sameToolName(permToolName: string, tool: ToolUseEvent): boolean {
  const perm = permToolName.trim().toLowerCase()
  const call = tool.name.trim().toLowerCase()
  if (!perm || !call) return false
  if (perm === call) return true
  const callKind = toolKind(tool)
  if (tool.toolKind && perm === tool.toolKind.toLowerCase()) return true
  if (COMMAND_TOOLS.has(permToolName) && callKind === 'execute') return true
  if (FILE_TOOLS.has(permToolName) && callKind === 'edit') {
    // Do not cross-match explicit Edit vs Write unless one side uses a generic provider label.
    if (GENERIC_EDIT_NAMES.has(perm) || GENERIC_EDIT_NAMES.has(call)) return true
    return perm.replace(/[^a-z]/g, '') === call.replace(/[^a-z]/g, '')
  }
  if (READ_PATH_TOOLS.has(permToolName) && callKind === 'read')
    return perm.replace(/[^a-z]/g, '') === call.replace(/[^a-z]/g, '') || perm === 'read' || call === 'read'
  return false
}

const normalizeInput = (value: string) => value.replace(/\r\n/g, '\n').trim()

function permissionInputs(event: PermissionRequestEvent): string[] {
  const out = new Set<string>()
  const add = (value: string | undefined | null) => {
    const clean = value ? normalizeInput(value) : ''
    if (clean) out.add(clean)
  }
  add(event.brief?.command)
  add(event.approvalCommand)
  add(event.brief?.file?.path)
  const detail = event.detail?.trim() ?? ''
  if (detail) {
    const json = parseJsonObject(detail)
    if (json) {
      add(firstStringField(json, COMMAND_JSON_KEYS))
      add(firstStringField(json, PATH_JSON_KEYS))
      add(firstStringField(json, OTHER_INPUT_JSON_KEYS))
    } else {
      add(detail)
      for (const line of detail.split('\n')) add(line)
    }
  }
  if (event.title && !/^Allow\b.*\?$/i.test(event.title.trim())) add(event.title)
  return [...out]
}

function toolInputs(tool: ToolUseEvent): string[] {
  const out = new Set<string>()
  const add = (value: string | undefined | null) => {
    const clean = value ? normalizeInput(value) : ''
    if (clean) out.add(clean)
  }
  if (tool.input) {
    const json = parseJsonObject(tool.input)
    if (json) {
      add(firstStringField(json, COMMAND_JSON_KEYS))
      add(firstStringField(json, PATH_JSON_KEYS))
      add(firstStringField(json, OTHER_INPUT_JSON_KEYS))
    } else {
      add(tool.input)
    }
  }
  add(tool.summary)
  for (const loc of tool.locations ?? []) add(loc.path)
  return [...out]
}

function truncatedPrefixMatch(a: string, b: string): boolean {
  for (const [short, long] of [
    [a, b],
    [b, a],
  ] as const) {
    const base = short.endsWith('…')
      ? short.slice(0, -1).trimEnd()
      : short.endsWith('...')
        ? short.slice(0, -3).trimEnd()
        : null
    if (base && base.length >= 24 && long.startsWith(base)) return true
  }
  return false
}

function sameToolInput(permission: PermissionRequestEvent, tool: ToolUseEvent): boolean {
  const left = permissionInputs(permission)
  const right = toolInputs(tool)
  if (!left.length || !right.length) return false
  const cwdPrefix = permission.cwd ? `${permission.cwd.replace(/[\\/]+$/, '')}/` : null
  for (const a of left) {
    for (const b of right) {
      if (a === b) return true
      if (truncatedPrefixMatch(a, b)) return true
      if (cwdPrefix && (a === `${cwdPrefix}${b}` || b === `${cwdPrefix}${a}`)) return true
    }
  }
  return false
}

/**
 * Matches resolved permission requests to the visible tool calls they belong to, so consecutive tool work stays in one
 * group with the approval folded onto its tool row.
 *
 * Pass 1 matches by exact `toolUseId` when the event carries one.
 * Pass 2 falls back to same-work-segment adjacency + tool name + input match for older hosts and providers without
 * `toolUseId`. When matching is uncertain or no tool call exists (e.g. denied before running, or a Ramu ask), the
 * approval stays standalone rather than guessing.
 */
export function matchResolvedApprovals(
  events: readonly AgentEvent[],
  visibleToolUseIds?: ReadonlySet<string>,
): MatchedApprovals {
  const byToolUseId = new Map<string, MatchedApproval>()
  const folded = new Set<PermissionRequestEvent>()
  const resolutions = requestResolutions(events)

  // Only the latest occurrence of a reused requestId is active, mirroring mobile/desktop transcript handling.
  const latestPermissionIndex = new Map<string, number>()
  events.forEach((event, index) => {
    if (event.agentId && event.kind !== 'agent') return
    if (event.kind === 'permission-request') latestPermissionIndex.set(event.requestId, index)
  })

  // Partition main-lane events into contiguous work segments separated by messages/replies/results.
  const segments: number[] = new Array(events.length).fill(0)
  let segment = 0
  const toolEntries: { index: number; segment: number; event: ToolUseEvent }[] = []
  const toolById = new Map<string, { index: number; segment: number; event: ToolUseEvent }>()
  const permissionEntries: {
    index: number
    segment: number
    event: PermissionRequestEvent
    resolution: RequestResolution
  }[] = []

  events.forEach((event, index) => {
    if (event.agentId && event.kind !== 'agent') {
      segments[index] = segment
      return
    }
    if (SEGMENT_BREAK.has(event.kind)) {
      segment++
      segments[index] = segment
      segment++
      return
    }
    segments[index] = segment
    if (event.kind === 'tool-use') {
      if (visibleToolUseIds && !visibleToolUseIds.has(event.toolUseId)) return
      const entry = { index, segment, event }
      toolEntries.push(entry)
      toolById.set(event.toolUseId, entry)
    } else if (event.kind === 'permission-request' && latestPermissionIndex.get(event.requestId) === index) {
      const resolution = resolutions.get(event.requestId)
      if (!resolution || resolution.outcome === 'allowed-auto') return
      // Non-tool asks (new project, host link, generic permissions) never fold onto a tool call.
      if (event.projectLocation || event.hostLink || event.toolName === 'Permissions') return
      permissionEntries.push({ index, segment, event, resolution })
    }
  })

  // Pass 1: deterministic `toolUseId` match.
  const unmatched: typeof permissionEntries = []
  for (const entry of permissionEntries) {
    const id = entry.event.toolUseId
    if (id && toolById.has(id) && !byToolUseId.has(id)) {
      byToolUseId.set(id, {
        event: entry.event,
        outcome: entry.resolution.outcome,
        ...(entry.resolution.pattern ? { pattern: entry.resolution.pattern } : {}),
        ...(entry.resolution.savedApprovalId ? { savedApprovalId: entry.resolution.savedApprovalId } : {}),
      })
      folded.add(entry.event)
    } else if (!id) {
      unmatched.push(entry)
    }
    // If an event explicitly carries a `toolUseId` that does not match any visible tool call (e.g. hidden or denied
    // before tool-use), keep it standalone rather than matching a different tool call by accident.
  }

  // Pass 2: adjacency + tool name + input within the same contiguous work segment.
  for (const entry of unmatched) {
    const candidates = toolEntries.filter(
      (tool) =>
        tool.segment === entry.segment &&
        !byToolUseId.has(tool.event.toolUseId) &&
        sameToolName(entry.event.toolName, tool.event) &&
        sameToolInput(entry.event, tool.event),
    )
    if (!candidates.length) continue
    // Pick the nearest matching tool call in the segment; on a tie, prefer the call that preceded the ask.
    candidates.sort((a, b) => {
      const distA = Math.abs(a.index - entry.index)
      const distB = Math.abs(b.index - entry.index)
      if (distA !== distB) return distA - distB
      return a.index - b.index
    })
    const best = candidates[0]!
    byToolUseId.set(best.event.toolUseId, {
      event: entry.event,
      outcome: entry.resolution.outcome,
      ...(entry.resolution.pattern ? { pattern: entry.resolution.pattern } : {}),
      ...(entry.resolution.savedApprovalId ? { savedApprovalId: entry.resolution.savedApprovalId } : {}),
    })
    folded.add(entry.event)
  }

  return { byToolUseId, folded }
}
