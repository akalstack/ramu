import { ciWaitRefusal } from '@ramu/shared/ciWaitCommands'
import type { HeavyKind } from '@ramu/shared/heavyCommands'
import { laneOf, type CommandQueue } from '../background/commandQueue'

/**
 * Where a provider that asks before it runs a command (Codex, OpenCode, the ACP agents) has its heavy commands wait:
 * the answer to that request is held until the host has room, as Claude's Bash hook holds the call itself. A provider
 * that runs a command without asking cannot be held here.
 */
export interface CommandGate {
  /** Whether the command would wait its turn: an install, a whole test suite or a build. */
  heavy(command: string | undefined): boolean
  /**
   * Refusal message when a command waits/polls on CI for a pull request this session follows with check delivery
   * enabled, or null when the command may run.
   */
  ciWait?(command: string | undefined): string | null
  /**
   * Resolves true once a heavy command has room, and false when the session stopped while it waited. `toolUseId` is
   * the call the command runs in, so its room frees when that call ends; without it the room frees with the turn.
   */
  admit(command: string, toolUseId?: string): Promise<boolean>
  /** A tool call ended: the room its command held goes to the next in line. */
  ended(toolUseId: string): void
}

export function commandGate(
  queue: CommandQueue,
  owner: { taskId: string; sessionId: string },
  kindOf: (command: string) => HeavyKind | null,
  deliversChecks: () => boolean = () => false,
): CommandGate {
  const rooms = new Map<string, string>()
  return {
    heavy: (command) => !!command && !!kindOf(command),
    ciWait: (command) => (deliversChecks() ? ciWaitRefusal(command) : null),
    async admit(command, toolUseId) {
      try {
        const room = await queue.acquire(
          { ...owner, command, ...(toolUseId ? { toolUseId } : {}) },
          undefined,
          laneOf(kindOf(command) ?? 'build'),
        )
        if (toolUseId) rooms.set(toolUseId, room.id)
        return true
      } catch {
        return false
      }
    },
    ended(toolUseId) {
      const room = rooms.get(toolUseId)
      if (!room) return
      rooms.delete(toolUseId)
      queue.release(room)
    },
  }
}

/**
 * Runs `go` at once for a light command, or once a heavy one has room; never when the session stopped meanwhile.
 * Runners call it where they accept a command, so the provider starts the command only then.
 */
export function whenRoom(
  gate: CommandGate | undefined,
  command: string | undefined,
  toolUseId: string | undefined,
  go: () => void,
): void {
  if (!gate || !command || !gate.heavy(command)) return go()
  void gate.admit(command, toolUseId).then((room) => {
    if (room) go()
  })
}
