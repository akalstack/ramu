/** A thread started on a linked host that pausing its chat could not stop. */
export interface StillRunning {
  title: string
  host: string
}

export interface PauseState {
  paused: boolean
  /** What keeps running all the same, named so the person is not told everything stopped when it did not. */
  running: StillRunning[]
}
