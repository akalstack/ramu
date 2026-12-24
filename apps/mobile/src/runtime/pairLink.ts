/** A pairing link the page was opened with. Only a browser has one here: the apps receive theirs as a route. */
export const takePairLink = (): string | null => null
export const onPairLink =
  (_listener: () => void): (() => void) =>
  () => {}
