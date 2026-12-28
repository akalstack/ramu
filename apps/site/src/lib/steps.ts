/** Whether a part shows during a step: `3`, `2-4`, `5-` or several, with commas. */
export const covers = (spec: string, step: number) =>
  spec.split(',').some((part) => {
    const [from, to = from] = part.split('-')
    return step >= Number(from) && step <= (to === '' ? Infinity : Number(to))
  })

/** The state a part has at a step, from the states it takes on: `0:run 3:ask 5:done`. */
export const stateAt = (spec: string, step: number) =>
  spec
    .split(' ')
    .map((part) => part.split(':'))
    .findLast(([from]) => step >= Number(from))?.[1] ?? ''
