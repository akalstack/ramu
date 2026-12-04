/**
 * Whether the owner lock of a data folder still belongs to a running service. A lock written before the computer last
 * started is left over from before that restart even when its process ID is alive again: the system hands out the same
 * IDs after a restart, so an unrelated process can hold it and would keep every service from starting.
 */
export function ownerIsLive(
  pid: number,
  writtenAtMs: number,
  system: { alive: (pid: number) => boolean; bootedAtMs: number },
): boolean {
  return writtenAtMs >= system.bootedAtMs && system.alive(pid)
}
