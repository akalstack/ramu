// The translator the phone's plain modules are handed. No React Native in here, so they are unit tested.
export type Say = (text: string, values?: Record<string, string | number>) => string
