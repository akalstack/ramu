/** The pending confirmation (or name prompt) shown in the repository dialog. */
export type Confirmation =
  | { kind: 'discard'; paths: string[] }
  | { kind: 'undo'; oid: string; title: string }
  | { kind: 'stash'; paths?: string[] }
  | { kind: 'drop-stash'; oid: string; title: string }

/** Runs a Git operation under the repository's busy flag, reports failures and refreshes. */
export type GitRun = (fn: () => Promise<unknown>) => Promise<void>
