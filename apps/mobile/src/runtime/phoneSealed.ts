// The phone's one set of sealed connections, with the system's random source.
import { bytesSocket } from './byteSocket'
import { sealedHosts } from './sealedHosts'
import { secureRandom } from './secureRandom'

export const phoneSealed = sealedHosts({ random: secureRandom, sockets: bytesSocket })
