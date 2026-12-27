// Copied from moviola functions/src/authorizer.ts (plus the closed-room check)
// IoT Core authorizer: the browser connects with its room token as the MQTT password.
import { Resource } from 'sst'
import { realtime } from 'sst/aws/realtime'
import { RoomStatus, roomVerdict } from './rooms.js'
import { getRoom, isBlocked } from './store.js'
import { verifyToken } from './token.js'
import { grantsFor } from './topics.js'

/** IoT Core asks again this often, so a room the admin closes drops its open connections within minutes */
const REFRESH_SECONDS = 5 * 60

export const handler = realtime.authorizer(async (token) => {
	const claims = verifyToken(token, Resource.SecretRoomTokenKey.value)
	if (!claims) return { subscribe: [], publish: [] }
	const [entry, blocked] = await Promise.all([getRoom(claims.room), isBlocked(claims.room)])
	if (roomVerdict(entry, blocked, Date.now() / 1000) === RoomStatus.Closed) return { subscribe: [], publish: [] }
	return { ...grantsFor(claims.role, `${Resource.App.name}/${Resource.App.stage}`, claims.room), refreshAfterInSeconds: REFRESH_SECONDS }
})
