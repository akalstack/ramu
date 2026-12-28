/** The line in a thread whose waiting messages another thread's agent sent, as copy keys. */
export const QUEUE_SENT_LINES = {
  sent: 'Waiting messages sent by “{0}”.',
  stopped: 'Turn stopped by “{0}” to send messages.',
}

/** What a transcript says when another thread's agent changed or took back its own waiting message, filled with its title. */
export const QUEUE_CHANGED_LINES = {
  edited: '“{0}” changed a message of its own that was waiting.',
  removed: '“{0}” took back a message of its own that was waiting.',
} as const
