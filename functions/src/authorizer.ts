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

/** The room a token may use, or null: a bad token, or a room the admin closed or blocked */
async function allowedRoom(token: string) {
	const claims = verifyToken(token, Resource.SecretRoomTokenKey.value)
	if (!claims) return null
	const [entry, blocked] = await Promise.all([getRoom(claims.room), isBlocked(claims.room)])
	return roomVerdict(entry, blocked, Date.now() / 1000) === RoomStatus.Closed ? null : claims
}

// SST's helper always answers `isAuthenticated: true`, so it only builds the answer for a token already checked
const allow = realtime.authorizer(async (token) => {
	const claims = verifyToken(token, Resource.SecretRoomTokenKey.value)!
	return { ...grantsFor(claims.role, `${Resource.App.name}/${Resource.App.stage}`, claims.room), refreshAfterInSeconds: REFRESH_SECONDS }
})

interface ConnectEvent {
	protocolData?: { mqtt?: { password?: string } }
}

/** IoT Core asks again every few minutes, so a token that expires or a room closed mid-game also drops the connection then */
export async function handler(event: ConnectEvent, context: { invokedFunctionArn: string }) {
	const token = Buffer.from(event.protocolData?.mqtt?.password ?? '', 'base64').toString()
	// A bad token must not even hold a connection open: with no topics it could read nothing, but it costs connection time
	if (!(await allowedRoom(token))) return { isAuthenticated: false, principalId: 'refused', disconnectAfterInSeconds: REFRESH_SECONDS, refreshAfterInSeconds: REFRESH_SECONDS, policyDocuments: [] }
	return allow(event as never, context as never, () => {}) // the Lambda type wants a callback the helper never calls
}
