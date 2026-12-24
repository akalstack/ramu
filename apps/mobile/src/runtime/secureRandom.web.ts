/** The browser's secure random source. */
export async function secureRandom(): Promise<(bytes: number) => Uint8Array> {
  return (bytes) => crypto.getRandomValues(new Uint8Array(bytes))
}
