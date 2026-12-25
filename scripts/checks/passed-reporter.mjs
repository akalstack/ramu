// A Vitest reporter that names the test files that passed, for test-cache.mjs.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

export default class PassedFiles {
  onTestRunEnd(modules, errors, reason) {
    // An error outside any test (an unhandled rejection) says nothing about which file caused it.
    const passed = errors.length || reason === 'interrupted' ? [] : modules.filter((one) => one.state() === 'passed')
    writeFileSync(
      join(process.env.RAMU_TEST_RECORD, `passed-${process.pid}.json`),
      JSON.stringify(passed.map((one) => one.moduleId)),
    )
  }
}
