import { describe, expect, it } from 'vitest'
import { errorText, isOlderServiceError, OLDER_RAMU } from '../src/lib/errors'

describe('a call an older Ramu does not have', () => {
  it('says the host runs an older Ramu instead of "Unknown method", wherever the error is shown', () => {
    const error = new Error("Error invoking remote method 'ramu:invoke': Error: Unknown method storage.snapshot")
    expect(isOlderServiceError(error)).toBe(true)
    expect(errorText(error)).toBe(OLDER_RAMU)
    expect(errorText('Unknown method resources.host')).toBe(OLDER_RAMU)
  })

  it('leaves every other failure as it was', () => {
    const error = new Error('That action is not available on another host')
    expect(isOlderServiceError(error)).toBe(false)
    expect(errorText(error)).toBe('That action is not available on another host')
    expect(isOlderServiceError(null)).toBe(false)
  })
})
