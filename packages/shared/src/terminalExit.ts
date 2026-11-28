/**
 * Like other editors, a shell that exits closes its tab, on the desktop and the phone. One that fails right away stays
 * open, so the error that stopped it can be read.
 */
export function exitClosesTab(code: number, ranMs: number): boolean {
  return code === 0 || ranMs >= 1500
}
