/** One folder of a started thread's checkout that is still on the host's disk. */
export interface TouchedCheckout {
  repoId: string
  repoName: string
  /** The thread's own branch, or the one its project's checkout has out; null for a plain folder or a detached head. */
  branch: string | null
}

/** A thread this chat started on its own host, with the checkouts that survive. */
export interface TouchedLocal {
  taskId: string
  checkouts: TouchedCheckout[]
}

/** A thread this chat started on a linked host, as that host's pairing knows it. */
export interface TouchedRemote {
  /** The linked host's durable id, which this app's own host list names it by; null until that host has said it. */
  hostId: string | null
  hostName: string
  /** Its id on that host; null while the host has not started it yet. */
  taskId: string | null
  title: string
  state: 'pending' | 'started' | 'failed'
}

/**
 * What the host answers an older app's Files for a chat: the threads the chat started and what is left of their work.
 * Apps now list a chat's threads beside it and no longer ask.
 */
export interface TouchedProjects {
  threads: TouchedLocal[]
  /** Threads on this host whose checkout is gone; the section says so instead of listing them. */
  gone: { taskId: string; title: string }[]
  remote: TouchedRemote[]
}
