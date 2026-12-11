// Gathering finished threads' reports for the thread that started them. No imports, so the phone's settings model
// loads it without a bundler.

/** How long a finished thread's report waits for the others before its starting thread is woken once. */
export const DEFAULT_REPORTS_TOGETHER_SECONDS = 75

/** The waits the setting offers, with the words each shows. */
export const REPORTS_TOGETHER_CHOICES: readonly { value: number; label: string }[] = [
  { value: 0, label: 'Off' },
  { value: 30, label: '30 seconds' },
  { value: 60, label: '1 minute' },
  { value: 75, label: '75 seconds' },
  { value: 90, label: '90 seconds' },
  { value: 120, label: '2 minutes' },
  { value: 300, label: '5 minutes' },
]
