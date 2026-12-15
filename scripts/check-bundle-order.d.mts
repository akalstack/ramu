// Types for the server test that imports check-bundle-order.mjs.
export function earlyUses(code: string, fileName?: string): { name: string; line: number; definedAt: number }[]
