import { readLogWrap, saveLogWrap } from '../storage'
import { deviceFlag } from './deviceFlag'

const wrap = deviceFlag(readLogWrap, saveLogWrap)

export const setLogWrap = wrap.set

/** Whether every log on this phone wraps its long lines: each tool's and each background command's. */
export const useLogWrap = wrap.useValue
