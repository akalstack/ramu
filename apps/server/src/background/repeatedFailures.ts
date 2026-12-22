/** Past this the oldest is forgotten, and would be logged once more. */
const MAX_KNOWN = 500

/**
 * Logs what fails on every try, such as a poll while a service refuses, in one line when it starts or changes rather
 * than with its stack each time: a day of those hid everything else in the service log.
 */
export class RepeatedFailures {
  private readonly last = new Map<string, string>()
  constructor(private readonly label: string) {}

  failed(key: string, error: unknown): void {
    const message = (error instanceof Error ? error.message : String(error)).split('\n')[0]!.slice(0, 300)
    if (this.last.get(key) === message) return
    this.last.delete(key)
    if (this.last.size >= MAX_KNOWN) this.last.delete(this.last.keys().next().value!)
    this.last.set(key, message)
    console.error(`${this.label}: ${key ? `${key} ` : ''}${message}`)
  }

  worked(key: string): void {
    this.last.delete(key)
  }
}
