// Each thread's rows in a file of their own, so saving one that changed does not write every other one again. The
// profile names the file that holds each thread's rows: a new file is complete before a profile that names it is
// saved, so a save cut short leaves the last one whole. No React Native imports, so Node tests cover it.

export interface ThreadCopyFiles {
  read(name: string): string | null
  write(name: string, text: string): Promise<void>
  remove(name: string): void
  list(): string[]
}

interface Thread {
  id: string
  items?: readonly unknown[]
}
/** A thread as the profile holds it: its rows are in a file of their own (`copy`), so `items` is empty. */
type Kept<T> = T & { items: []; copy?: string }

export interface ThreadPlan<T> {
  chats: Kept<T>[]
  writes: { name: string; text: string }[]
}

export function threadCopies(files: ThreadCopyFiles, unique: () => string) {
  /** The rows each file holds, by thread. A thread whose rows are still this very array is not written again. */
  let planned = new Map<string, { rows: readonly unknown[]; name: string }>()
  /** Files known to be complete. */
  const written = new Set<string>()
  /** What the last two profiles name. The older one is still there to fall back to. */
  let named: [Set<string>, Set<string>] = [new Set(), new Set()]

  return {
    /** Puts each thread's rows back. One that cannot be read opens without them, and its host gives them again. */
    restore<T extends Thread>(chats: readonly (T & { copy?: string })[]): T[] {
      const current = new Set<string>()
      const restored = chats.map((chat) => {
        const { copy, ...thread } = chat
        if (!copy) return thread as unknown as T
        current.add(copy)
        try {
          const rows: unknown = JSON.parse(files.read(copy) ?? 'null')
          if (!Array.isArray(rows)) return thread as unknown as T
          written.add(copy)
          planned.set(chat.id, { rows, name: copy })
          return { ...thread, items: rows } as unknown as T
        } catch {
          return thread as unknown as T
        }
      })
      named = [current, current]
      return restored
    },

    /** What to save for these threads as they are now: the rows that changed, and the profile's threads without rows. */
    plan<T extends Thread>(chats: readonly T[], rowsOf: (chat: T) => readonly unknown[] = (chat) => chat.items ?? []) {
      const next = new Map<string, { rows: readonly unknown[]; name: string }>()
      const plan: ThreadPlan<T> = { chats: [], writes: [] }
      for (const chat of chats) {
        const rows = chat.items ?? []
        if (!rows.length) {
          plan.chats.push({ ...chat, items: [] })
          continue
        }
        let held = planned.get(chat.id)
        if (held?.rows !== rows) {
          held = { rows, name: unique() }
          plan.writes.push({ name: held.name, text: JSON.stringify(rowsOf(chat)) })
        }
        next.set(chat.id, held)
        plan.chats.push({ ...chat, items: [], copy: held.name })
      }
      planned = next
      return plan
    },

    /**
     * Writes the plan's files, then the profile that names them, and only then removes what no saved profile names.
     * Nothing is named that was not written: after a failure the next plan writes every thread again. `only` leaves
     * nothing of earlier profiles, for a host that was removed.
     */
    async commit<T>(plan: ThreadPlan<T>, saveProfile: () => Promise<void>, only = false): Promise<void> {
      const names = new Set(plan.chats.flatMap((chat) => (chat.copy ? [chat.copy] : [])))
      try {
        for (const { name, text } of plan.writes) {
          await files.write(name, text)
          written.add(name)
        }
        for (const name of names)
          if (!written.has(name)) throw new Error('Could not finish saving phone data. Try again.')
        await saveProfile()
      } catch (error) {
        planned = new Map()
        throw error
      }
      named = [only ? names : named[1], names]
      // A later plan may already count on a file that no saved profile names yet.
      const waiting = new Set([...planned.values()].map((held) => held.name))
      for (const name of files.list())
        if (!named[0].has(name) && !named[1].has(name) && !waiting.has(name)) {
          try {
            files.remove(name)
            written.delete(name)
          } catch (error) {
            // A leftover copy is removed after the next save, unless this save is to leave nothing behind.
            if (only) throw error
          }
        }
    },
  }
}
