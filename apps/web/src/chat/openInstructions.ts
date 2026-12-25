/** Whose standing instructions to show: a chat's, which the person edits, or what a thread started with. */
export interface InstructionsTarget {
  hostId: string
  taskId: string
  /** A thread's text is read only: it keeps what it started with. */
  readOnly: boolean
}

export function openInstructions(target: InstructionsTarget) {
  window.dispatchEvent(new CustomEvent<InstructionsTarget>('ramu:instructions', { detail: target }))
}
